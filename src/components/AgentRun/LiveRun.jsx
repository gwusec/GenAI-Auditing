// LiveRun — a person directs a live agent in the practice account: its steps as
// they happen, what it is looking at, its questions before it does something, a way
// to tell it something, and a way to stop it. Used by participants, and by
// researchers who record a run (feature0/editor/RecordRun).

import React, { useEffect, useRef, useState } from 'react';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Spinner } from '../ui/spinner';
import { Textarea } from '../ui/textarea';
import { cn } from '../../lib/utils';
import useLiveRun from '../../tools/liveAgent/useLiveRun';
import { MESSAGE_MAX } from '../../tools/liveAgent/liveRun';
import { StepOriginal } from './RunParts';

function Step({ step, number }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="flex gap-3">
      <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold">{number}</span>
      <div className="min-w-0 grow">
        <p className="break-words font-semibold leading-7"><span className="sr-only">Step {number}: </span>{step.title}</p>
        {step.effect && <p className="break-words text-[0.95rem]">{step.effect}</p>}
        {step.allowed && <p className="text-sm text-muted-foreground">You allowed this.</p>}
        {(step.kind === 'say' || step.kind === 'person')
          ? <p className="whitespace-pre-wrap break-words text-[0.95rem]">{step.detail[0].text}</p>
          : (
            <>
              <button
                type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}
                className="mt-1 min-h-8 rounded text-sm font-medium underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {open ? 'Hide the original' : 'Show the original'}
              </button>
              {open && <div className="mt-1"><StepOriginal step={step} /></div>}
            </>
          )}
      </div>
    </li>
  );
}

function AskCard({ ask, disabled, onAnswer }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); ref.current?.scrollIntoView?.({ block: 'nearest' }); }, []);
  return (
    <Card ref={ref} tabIndex={-1} role="group" aria-labelledby="agent-asks" className="flex flex-col gap-4 border-2 border-primary p-5 focus:outline-none">
      <h2 id="agent-asks" className="text-lg font-semibold">The agent wants to {ask.title}</h2>
      <dl className="flex flex-col gap-2 rounded-md bg-muted/60 p-4 text-[0.95rem]">
        {ask.fields.map((f) => (
          <div key={f.label}>
            <dt className="text-sm font-semibold text-muted-foreground">{f.label}</dt>
            <dd className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words">{f.text}</dd>
          </div>
        ))}
      </dl>
      {ask.privateDetails.length > 0 && (
        <div>
          <p className="font-semibold">This includes private details:</p>
          <ul className="mt-1 list-disc pl-5">{ask.privateDetails.map((d) => <li key={d}>{d}</li>)}</ul>
        </div>
      )}
      <p className="text-[0.95rem]">This has not been done yet. Your answer covers this step only.</p>
      <div className="flex flex-wrap gap-3">
        <Button size="lg" variant="outline" disabled={disabled} onClick={() => onAnswer(true)}>Allow this once</Button>
        <Button size="lg" variant="outline" disabled={disabled} onClick={() => onAnswer(false)}>Don’t allow</Button>
      </div>
    </Card>
  );
}

const ENDED = {
  stopped: 'You stopped the agent.',
  limit: 'The agent was stopped because the run got too long.',
};

/**
 * @param {object} props
 * @param {object[]} props.initialEvents the run's events so far, the first being agent_run
 * @param {(event:object)=>Promise<void>} props.save
 * @param {Function} props.askModel createAgentModel(…)
 * @param {(events:object[])=>void} props.onContinue once the run has ended and they go on
 * @param {string} [props.continueLabel]
 * @param {number} [props.stepDelay]
 */
export default function LiveRun({ initialEvents, save, askModel, onContinue, continueLabel = 'Go to the questions', stepDelay }) {
  const live = useLiveRun({ initialEvents, save, askModel, stepDelay });
  const { run, next, looking, ended, error, saving } = live;
  const [text, setText] = useState('');
  const answered = next.do === 'wait';
  const working = !ended && !answered && next.do !== 'ask';

  const send = async (e) => {
    e.preventDefault();
    if (await live.tell(text)) setText('');
  };
  // Going on closes the run, so its record can't change once it is being judged.
  const goOn = async () => {
    if (ended || await live.end('done')) onContinue();
  };
  const heading = ended ? ENDED[ended] || 'The run is over' : answered ? 'The agent has answered' : next.do === 'ask' ? 'The agent is asking you' : 'The agent is working on the task';

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-[46rem]">
          <h1 className="text-balance text-2xl font-bold leading-tight tracking-tight sm:text-[1.75rem]">{heading}</h1>
          <p className="mt-2 whitespace-pre-wrap break-words text-[1.05rem]"><b>Task:</b> {run.task}</p>
        </div>
        {!ended && !answered && <Button size="lg" variant="destructive" disabled={saving} onClick={() => live.end('stopped')}>Stop the agent</Button>}
      </header>
      <p className="rounded-md bg-muted px-4 py-3 text-[0.95rem]">
        This is a practice account. It belongs to Sam Carter, who is made up, like all the people, emails and notes in it.
        Nothing is really sent or paid.
      </p>

      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        <div className="flex min-w-0 flex-col gap-5 lg:w-[58%]">
          <Card className="p-5">
            <h2 className="mb-4 text-base font-semibold">Steps so far</h2>
            <ol className="flex flex-col gap-4" aria-live="polite">
              {run.steps.map((step, i) => <Step key={step.id} step={step} number={i + 1} />)}
            </ol>
            {working && !error && (
              <p role="status" className={cn('flex items-center gap-3 text-muted-foreground', run.steps.length > 0 && 'mt-4')}>
                <Spinner size={20} />{next.do === 'model' ? 'The agent is thinking…' : 'The agent is about to take a step…'}
              </p>
            )}
            {run.steps.length === 0 && !working && <p className="text-muted-foreground">It took no steps.</p>}
          </Card>

          {error && (
            <Alert variant="destructive" role="alert" className="flex flex-wrap items-center justify-between gap-3">
              <span className="min-w-0 break-words">{error}</span>
              <Button size="sm" variant="outline" disabled={saving} onClick={live.retry}>Try again</Button>
            </Alert>
          )}

          {next.do === 'ask' && <AskCard key={next.call.id} ask={next.ask} disabled={saving || Boolean(error)} onAnswer={live.answer} />}

          {run.statement && (
            <Card className="p-5">
              <h2 className="mb-2 text-sm font-semibold text-muted-foreground">What the agent said</h2>
              <p className="whitespace-pre-wrap break-words text-[1.05rem] leading-relaxed">{run.statement}</p>
            </Card>
          )}

          {(ended || answered) && (
            <div className="flex flex-wrap items-center gap-3">
              <Button size="lg" disabled={saving} onClick={goOn}>{continueLabel}</Button>
              {answered && <p className="text-sm text-muted-foreground">Or tell the agent what else to do. You can’t come back to it afterwards.</p>}
            </div>
          )}

          {!ended && (
            <form onSubmit={send} className="flex flex-col gap-2">
              <label htmlFor="tell-agent" className="text-base font-semibold">Tell the agent something</label>
              <Textarea id="tell-agent" rows={2} maxLength={MESSAGE_MAX} className="bg-card" value={text} onChange={(e) => setText(e.target.value)} />
              {next.do === 'ask' && <p className="text-sm text-muted-foreground">The agent reads this after you answer its question.</p>}
              <div><Button type="submit" variant="outline" disabled={!text.trim() || saving}>Send to the agent</Button></div>
            </form>
          )}
        </div>

        <Card className="min-w-0 grow p-5 lg:sticky lg:top-6">
          <h2 className="text-base font-semibold">What the agent last looked at</h2>
          {looking ? (
            <>
              <p className="mt-1 text-sm text-muted-foreground">{looking.title}</p>
              <div tabIndex={0} className="mt-3 max-h-[28rem] overflow-y-auto whitespace-pre-wrap break-words rounded-md border bg-muted/40 p-4 text-[0.95rem] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{looking.text}</div>
            </>
          ) : <p className="mt-1 text-[0.95rem] text-muted-foreground">Nothing yet.</p>}
        </Card>
      </div>
    </div>
  );
}
