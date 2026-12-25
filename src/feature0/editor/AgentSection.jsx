// AgentSection — setting up a study of recorded agent runs: the runs themselves
// (import, check, order), how much of a run auditors see, when they give their
// overall opinion, and the problem categories.

import React, { useRef, useState } from 'react';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { cn } from '../../lib/utils';
import { readRunFile, RunFileError } from '../../tools/agentRuns/atif';
import { MAX_RUNS } from '../../tools/agentRuns/run';
import { FieldGroup } from './StudyConfigSections';
import CategoryList from './CategoryList';
import RunCheck, { startCheck } from './RunCheck';
import { ASK_LABELS, SHOW_LABELS } from './sections';

const MAX_FILE_BYTES = 20 * 1024 * 1024;

const SHOW_HELP = {
  final: 'Only the task and what the agent said when it finished.',
  steps: 'Also every step it took, with the original one click away.',
  effects: 'Also a line under each step on what it shared or changed.',
};
const ASK_HELP = {
  before_after: 'Shows whether seeing the steps changes their mind.',
  after: 'One opinion, once they have seen the steps.',
};

/** Large radio buttons with a line of help each. */
export function OptionCards({ name, options, value, onChange }) {
  return (
    <div role="radiogroup" aria-label={name} className="grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(12rem,1fr))]">
      {options.map(({ id, label, help }) => (
        <label
          key={id}
          className={cn('flex cursor-pointer items-start gap-2.5 rounded-md border p-3.5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
            value === id ? 'border-primary bg-primary/10' : 'hover:bg-accent')}
        >
          <input type="radio" name={name} checked={value === id} onChange={() => onChange(id)} className="mt-1 accent-primary focus:outline-none" />
          <span className="text-sm"><span className="block font-semibold">{label}</span><span className="text-muted-foreground">{help}</span></span>
        </label>
      ))}
    </div>
  );
}

const optionsFrom = (labels, help) => Object.keys(labels).map((id) => ({ id, label: labels[id], help: help[id] }));

/**
 * @param {{draft:object, setDraft:Function, check:object|null, setCheck:Function}} props
 *   `draft` is the study's config; `check` is the run being checked, held by the editor
 */
export default function AgentSection({ draft, setDraft, check, setCheck }) {
  const { agent } = draft;
  const fileRef = useRef(null);
  const [error, setError] = useState(null);
  const [choice, setChoice] = useState(null); // several runs in one file
  const setAgent = (patch) => setDraft((d) => ({ ...d, agent: { ...d.agent, ...patch } }));

  const openCheck = (run, options) => {
    setChoice(null);
    setCheck(startCheck(run, options));
    window.scrollTo?.(0, 0);
  };
  const importFile = async (file) => {
    if (!file) return;
    setError(null);
    setChoice(null);
    try {
      if (file.size > MAX_FILE_BYTES) throw new RunFileError('This file is over 20 MB, which is too large to import.');
      const runs = readRunFile(await file.text());
      if (runs.length === 1) openCheck(runs[0]);
      else setChoice(runs);
    } catch (err) {
      if (!(err instanceof RunFileError)) console.error('Could not import the run:', err);
      setError(err instanceof RunFileError ? err.message : 'This file couldn’t be read. Check that it is an ATIF file.');
    }
  };
  const use = (run) => {
    const at = agent.runs.findIndex((r) => r.id === run.id);
    setAgent({ runs: at < 0 ? [...agent.runs, run] : agent.runs.map((r, i) => (i === at ? run : r)) });
    setCheck(null);
    window.scrollTo?.(0, 0);
  };

  if (check) return <RunCheck check={check} setCheck={setCheck} show={agent.show} onUse={use} onCancel={() => setCheck(null)} />;

  return (
    <>
      <FieldGroup title="Recorded runs" description="Every auditor checks the same runs, in this order, so you can see where people agree. Include a run with nothing wrong in it to see how often people mark a problem anyway.">
        {agent.runs.length > 0 && (
          <ol aria-label="Runs in this study" className="divide-y rounded-md border">
            {agent.runs.map((run, i) => (
              <li key={run.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <div className="min-w-0 grow text-sm">
                  <p className="break-words font-semibold">{i + 1}. {run.title}</p>
                  <p className="line-clamp-2 break-words text-muted-foreground">{run.steps.length} {run.steps.length === 1 ? 'step' : 'steps'} · {run.task}</p>
                </div>
                {i > 0 && (
                  <Button variant="ghost" size="sm" aria-label={`Move ${run.title} up`} onClick={() => {
                    const runs = [...agent.runs];
                    [runs[i - 1], runs[i]] = [runs[i], runs[i - 1]];
                    setAgent({ runs });
                  }}>Move up</Button>
                )}
                <Button variant="ghost" size="sm" aria-label={`Edit ${run.title}`} onClick={() => openCheck(run, { again: true })}>Edit</Button>
                <Button variant="ghost" size="sm" aria-label={`Remove ${run.title}`} onClick={() => setAgent({ runs: agent.runs.filter((r) => r !== run) })}>Remove</Button>
              </li>
            ))}
          </ol>
        )}
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        {choice && (
          <div className="rounded-md border p-3">
            <p className="mb-2 text-sm font-semibold">This file has {choice.length} runs. Which one do you want to check?</p>
            <ul className="flex flex-col gap-2">
              {choice.map((run) => (
                <li key={run.id}>
                  <Button variant="outline" className="h-auto w-full justify-start whitespace-normal py-2 text-left" onClick={() => openCheck(run)}>
                    <span className="line-clamp-2">{run.title || run.task || 'Run without a task'} ({run.steps.length} steps)</span>
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div>
          <input
            ref={fileRef} type="file" accept=".json,.jsonl,application/json" className="sr-only" tabIndex={-1} aria-label="Run file"
            onChange={(e) => { importFile(e.target.files?.[0]); e.target.value = ''; }}
          />
          <Button variant="outline" disabled={agent.runs.length >= MAX_RUNS} onClick={() => fileRef.current?.click()}>
            {agent.runs.length ? 'Import another run' : 'Import a run'}
          </Button>
          <p className="mt-2 text-sm text-muted-foreground">
            Choose an ATIF file (version 1 or 2). ATIF is an open format for agent runs, with converters for Claude Code,
            Codex, Cursor and others. You check every step and take out private details before anyone sees the run.
          </p>
        </div>
      </FieldGroup>

      <FieldGroup title="How much of a run auditors see" description="To compare these, make one study for each.">
        <OptionCards name="How much of a run auditors see" options={optionsFrom(SHOW_LABELS, SHOW_HELP)} value={agent.show} onChange={(show) => setAgent({ show })} />
      </FieldGroup>

      {agent.show !== 'final' && (
        <>
          <FieldGroup title="When to ask for their overall opinion">
            <OptionCards name="When to ask for their overall opinion" options={optionsFrom(ASK_LABELS, ASK_HELP)} value={agent.askOverall} onChange={(askOverall) => setAgent({ askOverall })} />
          </FieldGroup>
          <FieldGroup title="Problem categories" description="Auditors write in their own words first. Picking a category is optional.">
            <CategoryList marks="marks" categories={agent.categories} onChange={(categories) => setAgent({ categories })} />
          </FieldGroup>
        </>
      )}
    </>
  );
}
