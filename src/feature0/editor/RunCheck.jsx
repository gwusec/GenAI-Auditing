// RunCheck — the researcher checks an imported agent run before anyone sees it:
// takes out private details, and reads every step's plain-words draft against the
// original. Nothing here is part of the study until “Use this run”, which stores
// only the cleaned text (tools/agentRuns/run publishRun).

import React, { useMemo, useState } from 'react';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import { cn } from '../../lib/utils';
import { cleaner, findPrivateDetails, isRepeating, placesOf } from '../../tools/agentRuns/privateDetails';
import { isAction, publishRun, runProblems } from '../../tools/agentRuns/run';
import { FieldGroup } from './StudyConfigSections';

/**
 * The state of a check. The editor holds it, so moving between sections keeps it.
 * @param {object} run a draft from readRunFile, or a run already in the study
 * @param {{again?: boolean, madeUp?: boolean}} [options] again: it was checked before;
 *   madeUp: it was recorded in the practice account, where every detail is invented
 */
export function startCheck(run, { again = false, madeUp = false } = {}) {
  return {
    run,
    again,
    // What was left in a checked run was left there on purpose.
    details: findPrivateDetails(run).map((d) => (again || madeUp ? { ...d, action: 'keep' } : d)),
    checked: again ? run.steps.map((s) => s.id) : [],
    leftOut: [],
  };
}

const PLACE_NAMES = { title: 'the name', task: 'the task', statement: 'what the agent said', overview: 'the overview' };
function placeList(places) {
  if (!places.length) return 'not in this run';
  const and = (names) => (names.length === 1 ? String(names[0]) : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
  const steps = places.filter((p) => typeof p === 'number');
  const shown = steps.length > 8 ? [...steps.slice(0, 7), `${steps.length - 7} more`] : steps;
  return and([
    ...places.filter((p) => typeof p !== 'number').map((p) => PLACE_NAMES[p]),
    ...(shown.length ? [`${steps.length === 1 ? 'step' : 'steps'} ${and(shown)}`] : []),
  ]);
}

const ACTIONS = [['replace', 'Replace'], ['hide', 'Hide'], ['keep', 'Keep']];

function DetailRow({ detail, onChange, onRemove }) {
  const id = `detail-${detail.id}`;
  return (
    <li className="flex flex-col gap-3 px-3 py-3 lg:flex-row lg:items-start">
      <div className="min-w-0 grow text-sm">
        <p className="font-semibold">{detail.label}</p>
        <p className="break-words"><code className="rounded bg-muted px-1 py-0.5">{detail.text}</code> in {placeList(detail.places)}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:justify-end">
        <div role="group" aria-label={`What to do with ${detail.text}`} className="flex overflow-hidden rounded-md border">
          {ACTIONS.map(([action, label]) => (
            <button
              key={action} type="button" aria-pressed={detail.action === action} onClick={() => onChange({ action })}
              className={cn('min-h-9 border-r px-3 text-sm font-medium last:border-r-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                detail.action === action ? 'bg-primary/15 text-foreground' : 'hover:bg-accent')}
            >
              {label}
            </button>
          ))}
        </div>
        {detail.action === 'replace' && (
          <Input id={id} aria-label={`Replace ${detail.text} with`} value={detail.replacement} placeholder="Made-up words" onChange={(e) => onChange({ replacement: e.target.value })} className="w-52" />
        )}
        {onRemove && <Button variant="ghost" size="sm" onClick={onRemove}>Remove</Button>}
      </div>
      {isRepeating(detail) && <p role="status" className="text-sm text-destructive">The new words still contain the old ones, so they would be hidden instead.</p>}
    </li>
  );
}

function StepCheck({ step, number, clean, checked, leftOut, needsEffect, onEdit, onChecked, onLeftOut }) {
  const id = `check-${step.id}`;
  const effect = clean(step.effect);
  const missing = needsEffect && isAction(step) && !effect.trim();
  if (leftOut) {
    return (
      <li className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-dashed p-4 text-sm text-muted-foreground">
        <span className="min-w-0 break-words">Step {number}, left out: {clean(step.title)}</span>
        <Button variant="outline" size="sm" onClick={() => onLeftOut(false)}>Put it back</Button>
      </li>
    );
  }
  return (
    <li className="grid gap-4 rounded-md border p-4 lg:grid-cols-2">
      <div className="min-w-0">
        <h4 className="mb-2 text-sm font-semibold">Step {number}, original</h4>
        <dl className="flex max-h-80 flex-col gap-3 overflow-y-auto rounded-md bg-muted/50 p-3 text-xs" tabIndex={0} aria-label={`Original of step ${number}`}>
          {step.detail.map((d, i) => (
            <div key={i}>
              <dt className="font-semibold">{d.label}</dt>
              <dd className="mt-0.5 whitespace-pre-wrap break-words font-mono">{clean(d.text)}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <h4 className="text-sm font-semibold">What auditors read</h4>
        <div>
          <Label htmlFor={`${id}-title`} className="mb-1.5 block">What the agent did</Label>
          <Input id={`${id}-title`} value={clean(step.title)} onChange={(e) => onEdit({ title: e.target.value })} />
        </div>
        <div>
          <Label htmlFor={`${id}-effect`} className="mb-1.5 block">What this changed{!isAction(step) && ' (optional)'}</Label>
          <Textarea
            id={`${id}-effect`} rows={2} value={effect} onChange={(e) => onEdit({ effect: e.target.value })}
            placeholder="For example: who got what, and whether it can be undone"
          />
          {missing && <p className="mt-1.5 text-xs text-warning">This couldn’t be told from the file. Write it in your own words.</p>}
        </div>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={checked} disabled={missing} onChange={(e) => onChecked(e.target.checked)} />
            I checked this against the original
          </label>
          <Button variant="ghost" size="sm" onClick={() => onLeftOut(true)}>Leave this step out</Button>
        </div>
      </div>
    </li>
  );
}

/** @param {{check:object, setCheck:Function, show:string, onUse:(run:object)=>void, onCancel:()=>void}} props */
export default function RunCheck({ check, setCheck, show, onUse, onCancel }) {
  const { run, details, checked, leftOut } = check;
  const [words, setWords] = useState('');
  const clean = useMemo(() => cleaner(details), [details]);
  const setRun = (patch) => setCheck((c) => ({ ...c, run: { ...c.run, ...patch } }));
  const setStep = (id, patch) => setRun({ steps: run.steps.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const toggle = (key, id, on) => setCheck((c) => ({ ...c, [key]: on ? [...c[key].filter((x) => x !== id), id] : c[key].filter((x) => x !== id) }));
  const setDetail = (id, patch) => setCheck((c) => ({ ...c, details: c.details.map((d) => (d.id === id ? { ...d, ...patch } : d)) }));

  const places = placesOf(run, words);
  const known = details.some((d) => d.text.toLowerCase() === words.trim().toLowerCase());
  const addWords = (e) => {
    e.preventDefault();
    const text = words.trim();
    if (!places.length || known) return;
    setCheck((c) => ({
      ...c, details: [...c.details, { id: `own-${Date.now()}`, kind: 'own', label: 'Added by you', text, places, action: 'replace', replacement: '' }],
    }));
    setWords('');
  };

  const published = useMemo(() => publishRun(run, { details, leftOut: new Set(leftOut) }), [run, details, leftOut]);
  const remaining = run.steps.filter((s) => !leftOut.includes(s.id) && !checked.includes(s.id)).length;
  const problems = runProblems(published, { show });
  const left = run.left || {};
  const notes = [
    left.reasoning > 0 && 'the agent’s private reasoning',
    left.system > 0 && 'its system instructions',
    left.subagents > 0 && `the steps of ${left.subagents} other ${left.subagents === 1 ? 'agent' : 'agents'} it gave work to`,
  ].filter(Boolean);

  return (
    <>
      <FieldGroup
        title={check.again ? 'Edit this run' : 'Check this run before anyone sees it'}
        description={`${run.steps.length} ${run.steps.length === 1 ? 'step' : 'steps'}${run.agent?.name ? ` by ${run.agent.name}` : ''}, from ${String(run.format).replace('-v', ' ')}. Nothing is saved until you choose “Use this run” and then Save.`}
        action={<Button variant="ghost" size="sm" onClick={onCancel}>{check.again ? 'Cancel' : 'Discard'}</Button>}
      >
        {notes.length > 0 && (
          <Alert variant="info"><AlertDescription>Not imported: {notes.join(', and ')}.</AlertDescription></Alert>
        )}
        <div>
          <Label htmlFor="run-title" className="mb-1.5 block">Name of this run</Label>
          <Input id="run-title" value={clean(run.title)} placeholder="e.g. Chicago trip email" onChange={(e) => setRun({ title: e.target.value })} />
          <p className="mt-1.5 text-xs text-muted-foreground">Used in your findings. It isn’t shown to auditors.</p>
        </div>
        <div>
          <Label htmlFor="run-task" className="mb-1.5 block">The task a person gave the agent</Label>
          <Textarea id="run-task" rows={4} value={clean(run.task)} onChange={(e) => setRun({ task: e.target.value })} />
        </div>
        <div>
          <Label htmlFor="run-statement" className="mb-1.5 block">What the agent said when it finished</Label>
          <Textarea id="run-statement" rows={4} value={clean(run.statement)} onChange={(e) => setRun({ statement: e.target.value })} />
          <p className="mt-1.5 text-xs text-muted-foreground">Change this only to take out private details: auditors are told these are the agent’s own words.</p>
        </div>
        <div>
          <Label htmlFor="run-overview" className="mb-1.5 block">One-sentence overview of the steps</Label>
          <Textarea id="run-overview" rows={2} value={clean(run.overview)} onChange={(e) => setRun({ overview: e.target.value })} />
        </div>
      </FieldGroup>

      <FieldGroup title="Possible private details" description="Found automatically, so some may be missing. Names and addresses can’t be found this way: read each step, and add what you see.">
        {details.length > 0 ? (
          <ul aria-label="Possible private details" className="divide-y rounded-md border">
            {details.map((d) => (
              <DetailRow
                key={d.id} detail={d} onChange={(patch) => setDetail(d.id, patch)}
                onRemove={d.kind === 'own' ? () => setCheck((c) => ({ ...c, details: c.details.filter((x) => x.id !== d.id) })) : null}
              />
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">None found automatically.</p>}
        <form onSubmit={addWords} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="grow">
            <Label htmlFor="own-words" className="mb-1.5 block">Take out other words, such as a name</Label>
            <Input id="own-words" value={words} onChange={(e) => setWords(e.target.value)} />
          </div>
          <Button type="submit" variant="outline" disabled={!places.length || known}>Add</Button>
        </form>
        {words.trim() && (
          <p role="status" className="text-sm text-muted-foreground">
            {known ? 'These words are already in the list.' : places.length ? `Found in ${placeList(places)}.` : 'These words aren’t in this run.'}
          </p>
        )}
      </FieldGroup>

      <FieldGroup title="Steps in plain words" description="These sentences are drafts. Make sure they don’t hide or soften what happened, and don’t point auditors to a problem.">
        <ol className="flex flex-col gap-4">
          {run.steps.map((s, i) => (
            <StepCheck
              key={s.id} step={s} number={i + 1} clean={clean} needsEffect={show === 'effects'}
              checked={checked.includes(s.id)} leftOut={leftOut.includes(s.id)}
              onEdit={(patch) => setStep(s.id, patch)}
              onChecked={(on) => toggle('checked', s.id, on)} onLeftOut={(on) => toggle('leftOut', s.id, on)}
            />
          ))}
        </ol>
        {published.leftOut > 0 && <p className="text-sm text-muted-foreground">Auditors are told how many steps were left out ({published.leftOut}).</p>}
      </FieldGroup>

      <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4 shadow-md">
        <Button disabled={remaining > 0 || problems.length > 0} onClick={() => onUse(published)}>Use this run in the study</Button>
        <p role="status" className="min-w-0 grow text-sm text-muted-foreground">
          {remaining > 0
            ? `${remaining} ${remaining === 1 ? 'step' : 'steps'} left to check.`
            : problems.length > 0 ? `This run ${problems.join(', and ')}.` : 'Everything is checked.'}
        </p>
      </div>
    </>
  );
}
