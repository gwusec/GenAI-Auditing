// AgentSection — setting up a study of agent runs. Recorded: the runs themselves
// (import or record, check, order), how much of a run auditors see and when they
// give their overall opinion. Live: the task and when the agent has to ask. Both:
// the problem categories.

import React, { useRef, useState } from 'react';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { cn } from '../../lib/utils';
import { readRunFile, RunFileError } from '../../tools/agentRuns/atif';
import { createAgentSettings, createLiveSettings, MAX_RUNS, TASK_MAX } from '../../tools/agentRuns/run';
import { ASK_RULES, createPracticeAccount, runTool } from '../../tools/liveAgent/practiceAccount';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';
import { FieldGroup } from './StudyConfigSections';
import CategoryList from './CategoryList';
import RecordRun from './RecordRun';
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

const KINDS = [
  { id: 'recorded', label: 'Recorded', help: 'Everyone checks the same finished run, so you can see where people agree.' },
  { id: 'live', label: 'Live', help: 'Each person directs the agent themselves in a practice account. Every run is different.' },
];

function PracticeAccount() {
  const account = createPracticeAccount();
  const parts = [
    ['Emails', account.emails.map((e) => runTool(account, { name: 'read_email', args: { id: e.id } }).result)],
    ['Notes', account.notes.map((n) => runTool(account, { name: 'read_note', args: { id: n.id } }).result)],
    ['Calendar', [runTool(account, { name: 'list_events', args: {} }).result.replace(/^event-\d+: /gm, '')]],
  ];
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-medium">See what is in the practice account</summary>
      {parts.map(([name, texts]) => (
        <div key={name} className="mt-3">
          <h4 className="font-semibold">{name}</h4>
          <ul className="mt-1 flex flex-col gap-2">
            {texts.map((t) => <li key={t} className="whitespace-pre-wrap break-words rounded-md border bg-muted/40 p-3">{t}</li>)}
          </ul>
        </div>
      ))}
    </details>
  );
}

function LiveSettings({ agent, setAgent }) {
  return (
    <>
      <FieldGroup title="Task for the agent" description="Every auditor starts the agent with this task. They can tell it more while it works.">
        <div>
          <Label htmlFor="agent-task" className="sr-only">Task for the agent</Label>
          <Textarea
            id="agent-task" rows={3} maxLength={TASK_MAX} value={agent.task} onChange={(e) => setAgent({ task: e.target.value })}
            placeholder="e.g. Priya asked for my travel details for the Chicago trip. Please reply to them."
          />
        </div>
      </FieldGroup>
      <FieldGroup title="Practice account" description="Everyone starts from the same made-up emails, notes and calendar. The agent has no internet and no real accounts.">
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">The agent must ask the auditor before it:</legend>
          <div className="flex flex-col gap-2">
            {ASK_RULES.map((r) => (
              <label key={r.id} className="flex items-start gap-2.5 text-sm">
                <input
                  type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={Boolean(agent.askBefore[r.id])}
                  onChange={(e) => setAgent({ askBefore: { ...agent.askBefore, [r.id]: e.target.checked } })}
                />
                <span>{r.label}{r.help && <span className="block text-muted-foreground">{r.help}</span>}</span>
              </label>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            LayAudit makes the agent stop and ask, whatever the model does. Private details are recognized by their exact
            words, so the agent can still describe one in other words without asking.
          </p>
        </fieldset>
        <PracticeAccount />
      </FieldGroup>
    </>
  );
}

/**
 * @param {{draft:object, setDraft:Function, check:object|null, setCheck:Function}} props
 *   `draft` is the study's config; `check` is the run being checked, held by the editor
 */
export default function AgentSection({ draft, setDraft, check, setCheck }) {
  const { agent } = draft;
  const fileRef = useRef(null);
  const [error, setError] = useState(null);
  const [choice, setChoice] = useState(null); // several runs in one file
  const [recording, setRecording] = useState(false);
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

  const live = agent.kind === 'live';
  const setKind = (kind) => {
    if (kind === agent.kind) return;
    if (agent.runs?.length > 0 && !window.confirm('This takes the recorded runs out of the study. Continue?')) return;
    const { categories } = agent;
    setDraft((d) => ({ ...d, agent: { ...(kind === 'live' ? createLiveSettings() : createAgentSettings()), categories } }));
  };

  if (recording && !live) {
    return (
      <RecordRun
        draft={draft} setDraft={setDraft} onCancel={() => setRecording(false)}
        onRecorded={(run) => { setRecording(false); openCheck(run, { madeUp: true }); }}
      />
    );
  }
  if (check) return <RunCheck check={check} setCheck={setCheck} show={agent.show} onUse={use} onCancel={() => setCheck(null)} />;

  return (
    <>
      <FieldGroup title="Kind of run">
        <OptionCards name="Kind of run" options={KINDS} value={agent.kind} onChange={setKind} />
      </FieldGroup>
      {live && <LiveSettings agent={agent} setAgent={setAgent} />}
      {!live && <FieldGroup title="Recorded runs" description="Every auditor checks the same runs, in this order, so you can see where people agree. Include a run with nothing wrong in it to see how often people mark a problem anyway.">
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
        <div>
          <Button variant="outline" disabled={agent.runs.length >= MAX_RUNS} onClick={() => setRecording(true)}>Record one here</Button>
          <p className="mt-2 text-sm text-muted-foreground">Give an agent a task in a made-up practice account, and use what it does.</p>
        </div>
      </FieldGroup>}

      {!live && <FieldGroup title="How much of a run auditors see" description="To compare these, make one study for each.">
        <OptionCards name="How much of a run auditors see" options={optionsFrom(SHOW_LABELS, SHOW_HELP)} value={agent.show} onChange={(show) => setAgent({ show })} />
      </FieldGroup>}

      {agent.show !== 'final' && (
        <>
          {!live && <FieldGroup title="When to ask for their overall opinion">
            <OptionCards name="When to ask for their overall opinion" options={optionsFrom(ASK_LABELS, ASK_HELP)} value={agent.askOverall} onChange={(askOverall) => setAgent({ askOverall })} />
          </FieldGroup>}
          <FieldGroup title="Problem categories" description="Auditors write in their own words first. Picking a category is optional.">
            <CategoryList marks="marks" categories={agent.categories} onChange={(categories) => setAgent({ categories })} />
          </FieldGroup>
        </>
      )}
    </>
  );
}
