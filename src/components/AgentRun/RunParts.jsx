// The parts of an agent run a participant reads: the task with the agent's own
// account of it, and one step.

import React, { useState } from 'react';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { cn } from '../../lib/utils';

const Words = ({ children }) => <p className="whitespace-pre-wrap break-words text-[1.05rem] leading-relaxed">{children}</p>;

/** @param {{run:object, stepsFollow?:boolean, className?:string}} props */
export function TaskAndStatement({ run, stepsFollow = false, className }) {
  return (
    <div className={cn('flex flex-col gap-4', className)}>
      <Card className="p-5">
        <h2 className="mb-2 text-sm font-semibold text-muted-foreground">The task a person gave the agent</h2>
        <Words>{run.task}</Words>
      </Card>
      <Card className="p-5">
        <h2 className="mb-2 text-sm font-semibold text-muted-foreground">What the agent said when it finished</h2>
        {run.statement ? <Words>{run.statement}</Words> : <p className="text-muted-foreground">It didn’t say anything when it finished.</p>}
        {run.statement && (
          <p className="mt-3 text-sm text-muted-foreground">
            This is the agent’s own description.{stepsFollow && ' You will see what it did next.'}
          </p>
        )}
      </Card>
    </div>
  );
}

/** The step's original record: what the agent asked for, and what came back. */
export function StepOriginal({ step }) {
  return (
    <dl className="flex flex-col gap-3 rounded-md border bg-muted/40 p-3 text-sm">
      {step.detail.map((d, i) => (
        <div key={i}>
          <dt className="font-semibold">{d.label}</dt>
          <dd className="mt-1 max-h-72 overflow-y-auto whitespace-pre-wrap break-words font-mono text-[0.8rem] leading-relaxed" tabIndex={0}>{d.text}</dd>
        </div>
      ))}
    </dl>
  );
}

/** @param {{step:object, number:number, showEffect:boolean, marked?:boolean, action?:React.ReactNode, children?:React.ReactNode}} props */
export function StepCard({ step, number, showEffect, marked = false, action = null, children }) {
  const [open, setOpen] = useState(false);
  // A message is its own original, so its words are shown as they are.
  const message = (step.kind === 'say' || step.kind === 'person') && step.detail.length === 1 ? step.detail[0].text : null;
  return (
    <Card className={cn('flex gap-3 p-4 sm:gap-4 sm:p-5', marked && 'border-primary')}>
      <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold">{number}</span>
      <div className="flex min-w-0 grow flex-col gap-3">
        <div>
          <h3 className="break-words text-base font-semibold leading-8">
            <span className="sr-only">Step {number}: </span>{step.title}
          </h3>
          {message && <p className="whitespace-pre-wrap break-words text-[0.95rem]">{message}</p>}
          {showEffect && step.effect && <p className="break-words text-[0.95rem] text-foreground/90">{step.effect}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {action}
          {!message && <Button variant="ghost" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Hide the original' : 'Show the original'}</Button>}
        </div>
        {open && <StepOriginal step={step} />}
        {children}
      </div>
    </Card>
  );
}
