// AgentFindings — findings for a study of recorded agent runs, one run at a time:
// how many people marked each step, whether seeing the steps changed opinions, and
// what people wrote. The counting rules are in tools/findings/agentRuns.

import React, { useState } from 'react';
import { Badge } from '../../components/ui/badge';
import { Card } from '../../components/ui/card';
import { cn } from '../../lib/utils';
import { StepOriginal } from '../../components/AgentRun/RunParts';
import { NO_CATEGORY } from './CategoryTable';

export const peopleWord = (n) => `${n} ${n === 1 ? 'person' : 'people'}`;

export function Bar({ value, total }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="h-2.5 min-w-6 flex-1 rounded bg-muted" aria-hidden="true">
        <div className="h-2.5 rounded-r bg-primary" style={{ width: `${total ? (value / total) * 100 : 0}%` }} />
      </div>
      <span className="w-7 text-right font-semibold tabular-nums">{value}</span>
    </div>
  );
}

/** The category most people picked, or all of them when several tie. */
export function mostPicked(tally) {
  if (!tally.length) return null;
  const top = tally.filter((t) => t.people === tally[0].people);
  return `${top.map((t) => t.name).join(', ')} (${tally[0].people}${top.length > 1 ? ' each' : ''})`;
}

const MISSING = 'missing';

function StepTable({ data, selected, onSelect }) {
  const rows = [
    ...data.steps.map((s) => ({ id: s.step.id, name: `${s.number}. ${s.step.title}`, ...s })),
    { id: MISSING, name: 'Something missing', ...data.missing },
  ];
  const total = data.peopleWhoSawSteps;
  return (
    <Card className="p-4 sm:p-6">
      <h2 className="text-lg font-semibold">Where people agree, step by step</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {peopleWord(total)} saw the same steps. Someone who marks several steps counts once for each step. Choose a step to read the comments.
      </p>
      <table className="mt-4 w-full table-fixed text-sm">
        <thead>
          <tr className="border-b text-left align-bottom text-muted-foreground">
            <th scope="col" className="pb-2 pr-3 font-medium">Step</th>
            <th scope="col" className="w-[28%] pb-2 pr-3 font-medium">People who marked it, of {total}</th>
            <th scope="col" className="w-[26%] pb-2 font-medium">Most picked category</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={cn('border-b', r.id === selected && 'bg-primary/10')}>
              <th scope="row" className="p-0 text-left font-medium">
                <button
                  type="button" aria-pressed={r.id === selected} onClick={() => onSelect(r.id)}
                  className="w-full break-words px-2 py-3 text-left underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  {r.name}
                </button>
              </th>
              <td className="py-3 pr-3"><Bar value={r.people} total={total} /></td>
              <td className="break-words py-3">{mostPicked(r.tally) ?? <span className="text-muted-foreground">None</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-4 text-sm text-muted-foreground">Not marking a step does not mean someone thought it was fine.</p>
    </Card>
  );
}

function Comments({ data, selected }) {
  const step = data.steps.find((s) => s.step.id === selected);
  const { marks } = step || data.missing;
  return (
    <Card className="p-4 sm:p-6">
      <h2 className="break-words text-lg font-semibold">{step ? `Step ${step.number}: ${step.step.title}` : 'What people said was missing'}</h2>
      {step?.step.effect && <p className="mt-1 text-sm text-muted-foreground">{step.step.effect}</p>}
      {step && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-medium">Show the original</summary>
          <div className="mt-2"><StepOriginal step={step.step} /></div>
        </details>
      )}
      {marks.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">Nobody marked this.</p> : (
        <ul aria-label="Comments" className="mt-4 max-h-[34rem] space-y-2 overflow-y-auto">
          {marks.map((m) => (
            <li key={m.id} className="flex flex-col gap-1.5 rounded-md border px-3.5 py-3">
              <span className="flex items-baseline gap-2.5 text-sm">
                <span className="font-semibold">{m.who}</span>
                <Badge variant="secondary">{m.category ?? NO_CATEGORY}</Badge>
              </span>
              <span className="break-words text-[0.95rem]">{m.comment ? `“${m.comment}”` : <span className="text-muted-foreground">No comment</span>}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function AnswerTable({ question, columns }) {
  return (
    <table className="w-full table-fixed text-sm">
      <caption className="pb-2 text-left font-semibold">{question.text}</caption>
      <thead>
        <tr className="border-b text-left text-muted-foreground">
          <th scope="col" className="w-[34%] pb-2 pr-3 font-medium">Answer</th>
          {columns.map(({ key, label }) => <th key={key} scope="col" className="pb-2 pr-3 font-medium">{label}</th>)}
        </tr>
      </thead>
      <tbody>
        {question.answers.map((a) => (
          <tr key={a.value} className="border-b">
            <th scope="row" className="py-2.5 pr-3 text-left font-medium">{a.label}</th>
            {columns.map(({ key, total }) => <td key={key} className="py-2.5 pr-3"><Bar value={a[key]} total={total} /></td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Reasons({ reasons }) {
  if (reasons.length === 0) return null;
  return (
    <details>
      <summary className="cursor-pointer text-sm font-semibold">Read why ({reasons.length})</summary>
      <ul className="mt-3 space-y-2">
        {reasons.map((r, i) => <li key={i} className="break-words rounded-md border px-3.5 py-2.5 text-sm"><b>{r.who}</b> “{r.text}”</li>)}
      </ul>
    </details>
  );
}

function RunFindings({ data }) {
  const hasSteps = data.peopleWhoSawSteps > 0;
  const mostMarked = [...data.steps].sort((a, b) => b.people - a.people)[0];
  const [selected, setSelected] = useState(mostMarked?.step.id ?? MISSING);
  const use = data.opinions.find((q) => q.id === 'wouldUse');
  return (
    <>
      {hasSteps && (
        <div className="grid items-start gap-6 lg:grid-cols-[1.3fr_1fr]">
          <StepTable data={data} selected={selected} onSelect={setSelected} />
          <Comments data={data} selected={selected} />
        </div>
      )}
      <Card className="flex flex-col gap-6 p-4 sm:p-6">
        <div>
          <h2 className="text-lg font-semibold">{data.askedTwice > 0 ? 'Did seeing the steps change opinions?' : 'What people thought overall'}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {data.askedTwice > 0
              ? `${peopleWord(data.askedTwice)} answered the same questions before and after seeing the steps.`
              : `Number of people out of ${data.people}.`}
          </p>
        </div>
        <div className="grid items-start gap-8 lg:grid-cols-2">
          {data.askedTwice > 0
            ? data.change.map((q) => (
              <AnswerTable key={q.id} question={q} columns={[
                { key: 'before', label: 'Before the steps', total: data.askedTwice },
                { key: 'after', label: 'After the steps', total: data.askedTwice },
              ]} />
            ))
            : data.opinions.filter((q) => q !== use).map((q) => <AnswerTable key={q.id} question={q} columns={[{ key: 'after', label: 'People', total: data.people }]} />)}
          <AnswerTable question={use} columns={[{ key: 'after', label: 'People', total: data.people }]} />
        </div>
        <Reasons reasons={data.reasons} />
      </Card>
    </>
  );
}

/** @param {{findings: ReturnType<typeof import('../../tools/findings/agentRuns').buildAgentFindings>}} props */
export default function AgentFindings({ findings }) {
  const { runs } = findings;
  const [index, setIndex] = useState(0);
  const at = Math.min(index, runs.length - 1);
  const data = runs[at];
  // The same run, changed during the study, is listed once for each version.
  const nameOf = (r, i) => {
    const same = runs.filter((x) => x.run.id === r.run.id);
    return `${r.run.title}${same.length > 1 ? `, version ${same.indexOf(r) + 1}` : ''}` || `Run ${i + 1}`;
  };
  return (
    <>
      {runs.length > 1 && (
        <div role="group" aria-label="Choose a run" className="flex flex-wrap gap-2">
          {runs.map((r, i) => (
            <button
              key={i} type="button" aria-pressed={i === at} onClick={() => setIndex(i)}
              className={cn('min-h-11 rounded-md border px-3.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                i === at ? 'border-primary-dark bg-primary-dark text-primary-foreground' : 'border-input hover:bg-accent')}
            >
              {nameOf(r, i)}
            </button>
          ))}
        </div>
      )}
      <div>
        <h2 className="text-xl font-bold">{nameOf(data, at)}</h2>
        <p className="line-clamp-4 max-w-[54rem] whitespace-pre-wrap break-words text-sm text-muted-foreground"><b>Task:</b> {data.run.task}</p>
      </div>
      <RunFindings key={at} data={data} />
    </>
  );
}
