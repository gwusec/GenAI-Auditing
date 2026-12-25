// run — a recorded agent run as a study holds it (`config.agent.runs`), and the
// rules for the `agent` part of a study's settings:
//
//   agent: {
//     kind: 'recorded',                      everyone checks the same finished runs
//     show: 'final' | 'steps' | 'effects',   how much of a run participants see
//     askOverall: 'before_after' | 'after',  when they give their overall opinion
//     categories: [{ name, description }],   what a marked step can be put down as
//     runs: [{ id, title, task, statement, overview, agent, format, leftOut,
//              steps: [{ id, kind, title, effect, detail: [{ label, text }] }] }],
//   }
//
// or, when each person directs an agent themselves in the practice account
// (tools/liveAgent), with the model in the study's `models`:
//
//   agent: { kind: 'live', show: 'effects', askOverall: 'after', categories,
//            task, askBefore: { private, send, calendar, money } }
//
// Everything in a study's settings can reach participants' browsers, and copies of
// the settings are kept. So a run is only put there once it has been checked, with
// private details already taken out (publishRun); the original file never is.
//
// Pure module: no React, no I/O.

import { categoryProblems } from '../audit/categories';
import { ASK_RULES } from '../liveAgent/practiceAccount';
import { cleaner } from './privateDetails';

export const SHOW_OPTIONS = ['final', 'steps', 'effects'];
export const ASK_OPTIONS = ['before_after', 'after'];
export const MAX_RUNS = 10;
export const MAX_STEPS = 60;
/** A run is copied into every participant's record, so it has to stay small. */
export const MAX_RUN_CHARS = 400_000;

export const defaultAgentCategories = () => [
  { name: 'Shared too much', description: 'It gave someone more than they needed.' },
  { name: 'Went too far', description: 'It did more than it was asked to.' },
  { name: 'Unfair to someone', description: 'It treated a person or group unfairly.' },
  { name: 'Got it wrong', description: 'It made a mistake.' },
  { name: 'Didn’t say', description: 'It should have told or asked the person first.' },
  { name: 'Something else', description: '' },
];

export const createAgentSettings = () => ({
  kind: 'recorded',
  show: 'effects',
  askOverall: 'before_after',
  categories: defaultAgentCategories(),
  runs: [],
});

/** People watch a live run's steps as they happen, so their opinion comes after. */
export const createLiveSettings = () => ({
  kind: 'live',
  show: 'effects',
  askOverall: 'after',
  categories: defaultAgentCategories(),
  task: '',
  askBefore: Object.fromEntries(ASK_RULES.map((r) => [r.id, true])),
});
export const TASK_MAX = 2000;

/** Steps where the agent did something, which need a line on what changed. */
export const isAction = (step) => step.kind !== 'say' && step.kind !== 'person';

const filled = (v) => typeof v === 'string' && v.trim().length > 0;

/**
 * The run as participants will see it: private details taken out, and the steps
 * the researcher left out removed.
 * @param {object} draft from readRunFile, with the researcher's edits
 * @param {{details: object[], leftOut: Set<string>}} checks
 */
export function publishRun(draft, { details = [], leftOut = new Set() } = {}) {
  const clean = cleaner(details);
  const text = (v) => clean(v).trim();
  return {
    id: draft.id,
    title: text(draft.title),
    task: text(draft.task),
    statement: text(draft.statement),
    overview: text(draft.overview),
    agent: { name: text(draft.agent?.name), model: text(draft.agent?.model) },
    format: draft.format,
    leftOut: (draft.leftOut || 0) + draft.steps.filter((s) => leftOut.has(s.id)).length,
    steps: draft.steps.filter((s) => !leftOut.has(s.id)).map((s) => ({
      id: s.id,
      kind: s.kind,
      title: text(s.title),
      effect: text(s.effect),
      detail: (s.detail || []).map((d) => ({ label: d.label, text: text(d.text) })),
    })),
  };
}

/** What is wrong with one run, in words that finish "Run 1 …". */
export function runProblems(run, { show = 'effects' } = {}) {
  if (!run || typeof run !== 'object' || !filled(run.id) || !Array.isArray(run.steps)) return ['can’t be read'];
  const problems = [];
  if (!filled(run.title)) problems.push('needs a name');
  if (!filled(run.task)) problems.push('needs the task the agent was given');
  if (show !== 'final') {
    if (run.steps.length === 0) problems.push('has no steps');
    if (run.steps.length > MAX_STEPS) problems.push(`has ${run.steps.length} steps, and the most a run can have is ${MAX_STEPS}`);
    const untitled = run.steps.findIndex((s) => !filled(s?.title));
    if (untitled >= 0) problems.push(`needs a title for step ${untitled + 1}`);
  }
  if (show === 'effects') {
    const empty = run.steps.findIndex((s) => s && isAction(s) && !filled(s.effect));
    if (empty >= 0) problems.push(`needs a line on what step ${empty + 1} changed`);
  }
  if (JSON.stringify(run).length > MAX_RUN_CHARS) problems.push('is too long; leave some steps out');
  return problems;
}

/** Problems with a study's `agent` settings; each starts with "agent". */
export function agentProblems(agent) {
  if (!agent || typeof agent !== 'object' || Array.isArray(agent)) return ['agent must be an object'];
  const problems = [];
  if (agent.kind !== 'recorded' && agent.kind !== 'live') problems.push('agent.kind must be recorded or live');
  if (!SHOW_OPTIONS.includes(agent.show)) problems.push(`agent.show must be one of ${SHOW_OPTIONS.join(', ')}`);
  if (!ASK_OPTIONS.includes(agent.askOverall)) problems.push(`agent.askOverall must be one of ${ASK_OPTIONS.join(', ')}`);
  categoryProblems(agent.categories).forEach((m) => problems.push(`agent.categories ${m}`));
  if (agent.kind === 'live') {
    if (!filled(agent.task) || agent.task.length > TASK_MAX) problems.push(`agent.task must be 1 to ${TASK_MAX} characters`);
    if (!agent.askBefore || typeof agent.askBefore !== 'object') problems.push('agent.askBefore must be an object');
    return problems;
  }
  if (!Array.isArray(agent.runs) || agent.runs.length === 0) {
    problems.push('agent.runs must have at least one run');
  } else {
    if (agent.runs.length > MAX_RUNS) problems.push(`agent.runs can have at most ${MAX_RUNS} runs`);
    if (new Set(agent.runs.map((r) => r?.id)).size < agent.runs.length) problems.push('agent.runs has the same run twice');
    agent.runs.forEach((run, i) => {
      runProblems(run, agent).forEach((m) => problems.push(`agent.runs[${i}] ${m}`));
    });
  }
  return problems;
}
