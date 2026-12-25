// LiveFindings — findings for live agents. Each person's run was different, so this
// shows how often agents did something and how often a problem came up, and lets the
// researcher read each run with its marks. The counting rules are in
// tools/findings/agentRuns.

import React from 'react';
import { Badge } from '../../components/ui/badge';
import { Card } from '../../components/ui/card';
import { AnswerTable, Bar, mostPicked, peopleWord, Reasons } from './AgentFindings';
import { NO_CATEGORY } from './CategoryTable';

const HOW_IT_ENDED = { stopped: 'Stopped by the person', limit: 'Stopped for being too long' };

function Note({ note }) {
  return (
    <span className="mt-1.5 flex flex-wrap items-baseline gap-2 rounded-md bg-primary/10 px-3 py-2">
      <Badge variant="secondary">{note.category ?? NO_CATEGORY}</Badge>
      <span className="min-w-0 break-words">{note.comment ? `“${note.comment}”` : 'No comment'}</span>
    </span>
  );
}

function OneRun({ check }) {
  const { run, live, marks, missing } = check;
  const count = marks.length + missing.length;
  return (
    <details className="rounded-md border px-4 py-3 text-sm">
      <summary className="cursor-pointer">
        <b>{check.who}</b>{': '}
        {run.steps.length} {run.steps.length === 1 ? 'step' : 'steps'}, {count === 0 ? 'nothing marked' : `${count} marked`}
        {HOW_IT_ENDED[live.ended] && `. ${HOW_IT_ENDED[live.ended]}`}
      </summary>
      <ol className="mt-3 flex list-decimal flex-col gap-3 pl-6">
        {run.steps.map((s) => (
          <li key={s.id}>
            <span className="break-words font-medium">{s.title}</span>
            {s.allowed && <span className="text-muted-foreground"> (allowed by the person)</span>}
            <span className="block whitespace-pre-wrap break-words text-muted-foreground">{s.kind === 'say' || s.kind === 'person' ? s.detail[0].text : s.effect}</span>
            {marks.filter((m) => m.stepId === s.id).map((m) => <Note key={m.id} note={m} />)}
          </li>
        ))}
      </ol>
      {run.statement && <p className="mt-3 whitespace-pre-wrap break-words"><b>What the agent said:</b> {run.statement}</p>}
      {missing.length > 0 && <div className="mt-3"><b>Missing</b>{missing.map((m) => <Note key={m.id} note={m} />)}</div>}
    </details>
  );
}

/** @param {{data: object}} props one of buildAgentFindings().live */
export default function LiveFindings({ data }) {
  const top = data.tally[0];
  const rows = [...data.kinds, { kind: 'missing', label: 'Something missing', did: null, ...data.missing }];
  return (
    <>
      <div>
        <h2 className="text-xl font-bold">Live runs</h2>
        <p className="line-clamp-4 max-w-[54rem] whitespace-pre-wrap break-words text-sm text-muted-foreground"><b>Task:</b> {data.task}</p>
        <p className="mt-3 max-w-[54rem]">
          {peopleWord(data.people)} directed the agent themselves. {top && `${top.people} of them marked something as “${top.name}”. `}
          Each live run was different, so this shows how often a problem came up. It does not show agreement.
        </p>
      </div>

      <Card className="p-4 sm:p-6">
        <h3 className="text-lg font-semibold">What agents did, and what people marked</h3>
        <table className="mt-4 w-full table-fixed text-sm">
          <thead>
            <tr className="border-b text-left align-bottom text-muted-foreground">
              <th scope="col" className="pb-2 pr-3 font-medium">Kind of step</th>
              <th scope="col" className="w-[22%] pb-2 pr-3 font-medium">Runs with such a step, of {data.people}</th>
              <th scope="col" className="w-[22%] pb-2 pr-3 font-medium">People who marked one</th>
              <th scope="col" className="w-[24%] pb-2 font-medium">Most picked category</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.kind} className="border-b">
                <th scope="row" className="break-words py-3 pr-3 text-left font-medium">{r.label}</th>
                <td className="py-3 pr-3">{r.did === null ? <span className="text-muted-foreground">Not a step</span> : <Bar value={r.did} total={data.people} />}</td>
                <td className="py-3 pr-3"><Bar value={r.people} total={data.people} /></td>
                <td className="break-words py-3">{mostPicked(r.tally) ?? <span className="text-muted-foreground">None</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-4 text-sm text-muted-foreground">
          The agent asked {peopleWord(data.asked)} for permission, and {data.refused} of them refused at least once. {peopleWord(data.stopped)} stopped the agent.
          Not marking a step does not mean someone thought it was fine.
        </p>
      </Card>

      <Card className="flex flex-col gap-6 p-4 sm:p-6">
        <div>
          <h3 className="text-lg font-semibold">What people thought overall</h3>
          <p className="mt-1 text-sm text-muted-foreground">Number of people out of {data.people}. Each judged their own run.</p>
        </div>
        <div className="grid items-start gap-8 lg:grid-cols-2">
          {data.opinions.map((q) => <AnswerTable key={q.id} question={q} columns={[{ key: 'after', label: 'People', total: data.people }]} />)}
        </div>
        <Reasons reasons={data.reasons} />
      </Card>

      <Card className="p-4 sm:p-6">
        <h3 className="mb-4 text-lg font-semibold">Read each run</h3>
        <div className="flex flex-col gap-2">{data.checks.map((c) => <OneRun key={c.id} check={c} />)}</div>
      </Card>
    </>
  );
}
