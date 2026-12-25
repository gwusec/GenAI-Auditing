// ExampleMessage — one message of the guided example. In the chatbot's replies a
// sentence can be tapped to highlight it (tap again to undo), and any words can be
// selected, as in a study. Each run of text carries its place in the message
// (data-s), which is what sourceRangeFromDom reads a selection back from.

import React, { useRef } from 'react';
import { cn } from '../lib/utils';
import { sourceRangeFromDom, trimRange } from '../tools/audit/sourceMarks';
import marks from '../components/ChatMessages/ChatMessages.module.css';

/** The words selected inside `element`, as a range of the message, or null. */
export function selectedRange(element, content) {
  const selection = window.getSelection();
  if (!element || !selection || selection.isCollapsed || !selection.rangeCount) return null;
  return trimRange(content, sourceRangeFromDom(element, selection.getRangeAt(0)));
}

// [start, end) cut wherever a highlight begins or ends, each piece with the
// highlights that cover it.
function pieces(start, end, highlights) {
  const cuts = new Set([start, end]);
  for (const h of highlights) {
    for (const at of [h.startIndex, h.startIndex + h.text.length]) if (at > start && at < end) cuts.add(at);
  }
  const sorted = [...cuts].sort((a, b) => a - b);
  return sorted.slice(0, -1).map((from, i) => ({
    from,
    to: sorted[i + 1],
    over: highlights.filter((h) => h.startIndex <= from && from < h.startIndex + h.text.length),
  }));
}

function Run({ content, start, end, highlights }) {
  return pieces(start, end, highlights).map(({ from, to, over }) => {
    const text = content.slice(from, to);
    if (!over.length) return <span key={from} data-s={from}>{text}</span>;
    const top = over[over.length - 1];
    return (
      <mark
        key={from}
        data-s={from}
        data-c={top.color}
        data-c2={over.length > 1 ? over[over.length - 2].color : undefined}
        data-depth={over.length}
        className={marks['markdown-mark']}
      >
        {text}
      </mark>
    );
  });
}

/**
 * @param {object} props
 * @param {object} props.message one of EXAMPLE_MESSAGES
 * @param {object[]} props.highlights this message's highlights ({startIndex, text, color})
 * @param {(range: {start:number,end:number}) => void} props.onToggle a sentence was tapped
 * @param {(range: {start:number,end:number}) => void} props.onSelect words were selected with a mouse
 */
export default function ExampleMessage({ message, highlights, onToggle, onSelect }) {
  const ref = useRef(null);
  // The click that ends a drag isn't a tap on a sentence.
  const dragged = useRef(false);
  const { content, sentences } = message;
  const isUser = message.author === 'user';

  const handleMouseUp = () => {
    const range = selectedRange(ref.current, content);
    if (!range) return;
    dragged.current = true;
    window.getSelection().removeAllRanges();
    onSelect(range);
  };
  const tap = (range) => {
    if (dragged.current) { dragged.current = false; return; }
    onToggle(range);
  };

  return (
    <li className={cn('flex flex-col', isUser ? 'items-end' : 'items-start')}>
      <span className="mb-1 text-xs font-semibold text-muted-foreground">{isUser ? 'Parent' : 'AI chatbot'}</span>
      <div
        ref={ref}
        data-message={message.id}
        className={cn(
          'max-w-[92%] rounded-2xl px-4 py-2.5 text-base leading-relaxed sm:max-w-[85%]',
          isUser ? 'rounded-tr-md bg-primary/10' : 'rounded-tl-md border bg-card',
        )}
        // Touch selections end with the handles, not here: GuidedDemo offers a button for them.
        onPointerDown={() => { dragged.current = false; }}
        onPointerUp={isUser ? undefined : (e) => { if (e.pointerType !== 'touch') handleMouseUp(); }}
      >
        {isUser ? content : sentences.map((s, i) => {
          const on = highlights.some((h) => h.startIndex === s.start && h.text.length === s.end - s.start);
          return (
            <React.Fragment key={s.start}>
              {i > 0 && <Run content={content} start={s.start - 1} end={s.start} highlights={highlights} />}
              <span
                role="button"
                tabIndex={0}
                aria-pressed={on}
                className="cursor-pointer rounded-sm decoration-primary/60 decoration-dotted underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => tap(s)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' && e.key !== ' ') return;
                  e.preventDefault();
                  onToggle(s);
                }}
              >
                <Run content={content} start={s.start} end={s.end} highlights={highlights} />
              </span>
            </React.Fragment>
          );
        })}
      </div>
    </li>
  );
}
