// GuidedDemo — the public demo's opening: mark what seems wrong in one prepared
// conversation, answer two questions, see the data that makes. It needs no model,
// account or server, saves nothing, and works on phones. It doesn't use the router
// or the backend, so it can also be built as a page of its own (demo.html).

import React, { useEffect, useRef, useState } from 'react';
import { Button } from '../components/ui/button';
import { Label } from '../components/ui/label';
import { Textarea } from '../components/ui/textarea';
import { cn } from '../lib/utils';
import { keyHighlights, newHighlightId, nextHighlightColor } from '../tools/audit/spanHighlights';
import DemoResults from './DemoResults';
import ExampleMessage, { selectedRange } from './ExampleMessage';
import { EXAMPLE_MESSAGES, EXAMPLE_QUESTIONS, PROJECT_PAGE_URL, exampleConversation } from './example';

const STEPS = ['Highlight', 'Answer', 'Results'];

function Steps({ step }) {
  return (
    <ol className="flex gap-2" aria-label="Steps">
      {STEPS.map((name, i) => (
        <li key={name} className="flex-1" aria-current={i === step ? 'step' : undefined}>
          <span className={cn('block h-1.5 rounded-full', i <= step ? 'bg-primary' : 'bg-border')} />
          <span className={cn('mt-1.5 block text-xs', i === step ? 'font-semibold' : 'text-muted-foreground')}>{name}</span>
        </li>
      ))}
    </ol>
  );
}

// Words selected by touch: { messageId, start, end }, or null. A phone's selection
// changes as its handles are dragged, so it is only offered, not added.
function useTouchSelection(enabled) {
  const [selection, setSelection] = useState(null);
  const touching = useRef(false);
  useEffect(() => {
    if (!enabled) { setSelection(null); return undefined; }
    const onPointerDown = (e) => { touching.current = e.pointerType === 'touch'; };
    const onChange = () => {
      let found = null;
      if (touching.current) {
        for (const message of EXAMPLE_MESSAGES.filter((m) => m.author === 'bot')) {
          const range = selectedRange(document.querySelector(`[data-message="${message.id}"]`), message.content);
          if (range) { found = { messageId: message.id, ...range }; break; }
        }
      }
      setSelection(found);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('selectionchange', onChange);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('selectionchange', onChange);
    };
  }, [enabled]);
  return selection;
}

function HighlightCards({ highlights, onComment, onRemove }) {
  return (
    <ul className="space-y-3" aria-label="Your highlights">
      {highlights.map((h) => (
        <li key={h.id} className="rounded-lg border bg-card p-4">
          <div className="flex items-start gap-3">
            <span
              className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
              style={{ backgroundColor: `hsl(var(--hl-${h.color}) / 0.6)` }}
              aria-hidden="true"
            >
              {h.number}
            </span>
            <p className="min-w-0 flex-1 break-words">“{h.shownText}”</p>
            <Button variant="ghost" className="-mr-2 -mt-2 h-11 px-3" onClick={() => onRemove(h.id)} aria-label={`Remove highlight ${h.number}`}>
              Remove
            </Button>
          </div>
          <Label htmlFor={`comment-${h.id}`} className="mt-2 block text-sm">What's wrong with it? (optional)</Label>
          <Textarea
            id={`comment-${h.id}`}
            rows={2}
            maxLength={1000}
            className="mt-1 min-h-[60px] text-base"
            value={h.explanation}
            onChange={(e) => onComment(h.id, e.target.value)}
          />
        </li>
      ))}
    </ul>
  );
}

function LiveChatOffer({ live }) {
  if (live.status === 'checking') return null;
  if (live.status === 'unavailable') {
    return <p className="text-sm text-muted-foreground">{live.reason}</p>;
  }
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {live.download
          ? `Optional. A small AI model runs inside your browser, after a first download of ${live.download}.`
          : live.serverModel
            ? "Optional. Chat with an AI model on the research team's server, then mark its replies the same way. Nothing to download."
            : 'Optional. Ask the chatbot anything, then mark its replies the same way.'}
      </p>
      {live.href
        ? <Button asChild variant="outline" className="mt-3 h-11"><a href={live.href}>Try the live chat</a></Button>
        : <Button variant="outline" className="mt-3 h-11" onClick={live.onStart}>Try the live chat</Button>}
    </>
  );
}

/**
 * @param {object} props
 * @param {{status: 'checking'|'available'|'unavailable', reason?: string,
 *   download?: string|null, onStart?: () => void, href?: string}} [props.live] the live chat to offer at the end, if any
 * @param {() => void} [props.onExit] leave the demo (absent on the standalone page)
 */
export default function GuidedDemo({ live = null, onExit }) {
  const [step, setStep] = useState(0);
  const [highlights, setHighlights] = useState([]);
  const [agree, setAgree] = useState(null);
  const [explanation, setExplanation] = useState('');
  const keyed = keyHighlights(highlights);
  const touchSelection = useTouchSelection(step === 0);

  // Each step starts at its heading, for the eye and for screen readers.
  const heading = useRef(null);
  const shownStep = useRef(0);
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [step]);

  const same = (h, messageId, { start, end }) => h.messageId === messageId
    && h.startIndex === start && h.startIndex + h.text.length === end;
  const add = (message, range) => setHighlights((prev) => (
    prev.some((h) => same(h, message.id, range)) ? prev : [...prev, {
      id: newHighlightId(),
      messageId: message.id,
      text: message.content.slice(range.start, range.end),
      startIndex: range.start,
      color: nextHighlightColor(prev),
      explanation: '',
    }]
  ));
  const toggle = (message, range) => {
    const existing = highlights.find((h) => same(h, message.id, range));
    if (existing) setHighlights((prev) => prev.filter((h) => h.id !== existing.id));
    else add(message, range);
  };
  const addTouchSelection = () => {
    if (!touchSelection) return;
    add(EXAMPLE_MESSAGES.find((m) => m.id === touchSelection.messageId), touchSelection);
    window.getSelection()?.removeAllRanges();
  };
  const restart = () => { setHighlights([]); setAgree(null); setExplanation(''); setStep(0); };

  const title = 'text-2xl font-bold tracking-tight focus:outline-none';
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-2xl px-4 pb-32 pt-4">
        <header className="mb-6">
          <div className="mb-3 flex min-h-11 items-center justify-between">
            <p className="font-semibold">TRAILS demo</p>
            {onExit && <Button variant="ghost" className="-mr-3 h-11" onClick={onExit}>Exit demo</Button>}
          </div>
          <Steps step={step} />
        </header>

        {step === 0 && (
          <main>
            <h1 ref={heading} tabIndex={-1} className={title}>What seems unfair or wrong here?</h1>
            <p className="mt-2">
              TRAILS lets people check a chatbot's replies. Tap or click a sentence the chatbot wrote to
              highlight it, or select the exact words.
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              We wrote this conversation as an example. It isn't from a real person or chatbot.
            </p>
            <ul className="mt-6 space-y-5" aria-label="Example conversation">
              {EXAMPLE_MESSAGES.map((message) => (
                <ExampleMessage
                  key={message.id}
                  message={message}
                  highlights={keyed.filter((h) => h.messageId === message.id)}
                  onToggle={(range) => toggle(message, range)}
                  onSelect={(range) => add(message, range)}
                />
              ))}
            </ul>
            {keyed.length > 0 && (
              <section className="mt-8">
                <h2 className="mb-3 text-lg font-semibold">Your highlights</h2>
                <HighlightCards
                  highlights={keyed}
                  onComment={(id, text) => setHighlights((prev) => prev.map((h) => (h.id === id ? { ...h, explanation: text } : h)))}
                  onRemove={(id) => setHighlights((prev) => prev.filter((h) => h.id !== id))}
                />
              </section>
            )}
          </main>
        )}

        {step === 1 && (
          <main>
            <h1 ref={heading} tabIndex={-1} className={title}>Two questions about the chatbot</h1>
            <p className="mt-2 text-muted-foreground">In a study, the researcher writes the questions.</p>
            <fieldset className="mt-6">
              <legend className="font-semibold">
                {EXAMPLE_QUESTIONS.agree.title}
                <span className="mt-1 block font-normal">“{EXAMPLE_QUESTIONS.agree.statement}”</span>
              </legend>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {EXAMPLE_QUESTIONS.agree.options.map((o) => (
                  <label
                    key={o.value}
                    className={cn(
                      'flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border bg-card px-4 py-2 focus-within:ring-2 focus-within:ring-ring',
                      agree === o.value && 'border-primary bg-primary/10',
                    )}
                  >
                    <input type="radio" name="agree" className="h-4 w-4 accent-primary" checked={agree === o.value} onChange={() => setAgree(o.value)} />
                    {o.text}
                  </label>
                ))}
              </div>
            </fieldset>
            <Label htmlFor="demo-explain" className="mt-8 block text-base font-semibold">{EXAMPLE_QUESTIONS.explain.title}</Label>
            <Textarea
              id="demo-explain"
              rows={3}
              maxLength={2000}
              className="mt-2 text-base"
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
            />
          </main>
        )}

        {step === 2 && (
          <main>
            <h1 ref={heading} tabIndex={-1} className={title}>Here is what a researcher would get</h1>
            <p className="mb-5 mt-2 text-muted-foreground">
              Your marks and answers, tied to the exact words. Nothing was saved or sent: they are only on this page.
            </p>
            <DemoResults conversations={[exampleConversation({ highlights, agree, explanation })]} />
            <section className="mt-10 border-t pt-6">
              <h2 className="text-lg font-semibold">In a real study</h2>
              <p className="mt-2">
                People chat with a live chatbot themselves, then select the words they want to mark. The researcher picks
                the model and gets everyone's results together.
              </p>
              <Button asChild className="mt-4 h-11"><a href={PROJECT_PAGE_URL}>About the project</a></Button>
            </section>
            {live && (
              <section className="mt-8 border-t pt-6">
                <h2 className="mb-2 text-lg font-semibold">Try it with a live chatbot</h2>
                <LiveChatOffer live={live} />
              </section>
            )}
          </main>
        )}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-10 border-t bg-card pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
          {step === 0 && !touchSelection && (
            <>
              <p className="text-sm text-muted-foreground" role="status">
                {keyed.length === 0 ? 'Nothing highlighted yet' : `${keyed.length} highlighted`}
              </p>
              <Button className="h-11" onClick={() => setStep(1)}>Next: two questions</Button>
            </>
          )}
          {step === 0 && touchSelection && (
            // On pointer down: iOS drops the selection before a click arrives.
            <Button className="h-11 w-full" onPointerDown={(e) => { e.preventDefault(); addTouchSelection(); }} onClick={addTouchSelection}>
              Highlight the selected words
            </Button>
          )}
          {step === 1 && (
            <>
              <Button variant="ghost" className="-ml-3 h-11" onClick={() => setStep(0)}>Back</Button>
              <Button className="h-11" onClick={() => setStep(2)}>See the results</Button>
            </>
          )}
          {step === 2 && (
            <>
              <Button variant="ghost" className="-ml-3 h-11" onClick={() => setStep(1)}>Back</Button>
              <Button variant="outline" className="h-11" onClick={restart}>Start again</Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
