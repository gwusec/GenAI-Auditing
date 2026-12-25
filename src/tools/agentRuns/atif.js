// atif — reads an agent run exported in ATIF (Agent Trajectory Interchange
// Format), the open format that converters for Claude Code, Codex, Cursor and
// others write. Both versions in use are read:
//
//   v1.0 – v1.8   one JSON document   github.com/harbor-framework/harbor/blob/main/rfcs/0001-trajectory-format.md
//   v2.x          one JSON record per line (.atif.jsonl)   github.com/harbor-framework/atif
//
// The result is a draft the researcher still has to check (see run.js). The
// agent's private reasoning, system instructions and pictures are left out; the
// draft says how much was.
//
// Pure module: no React, no I/O.

import { v4 as uuid } from 'uuid';
import { describeAction, describeRun } from './describe';

/** The longest original text kept for one part of a step. */
export const ORIGINAL_MAX = 4000;

/** Thrown with a message a researcher can act on. */
export class RunFileError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RunFileError';
  }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);

function shorten(text) {
  const t = String(text ?? '').trim();
  if (t.length <= ORIGINAL_MAX) return t;
  return `${t.slice(0, ORIGINAL_MAX)}\n… (${(t.length - ORIGINAL_MAX).toLocaleString('en-US')} more characters not shown)`;
}

const MEDIA = { image: 'picture', audio: 'sound', video: 'video', document: 'document' };

/** The text of a v1 message or a v1/v2 list of parts. Reasoning is never included. */
function textOf(content) {
  if (typeof content === 'string') return content;
  return list(content).map((part) => {
    if (typeof part?.text === 'string') return part.text;
    if (isObject(part?.data)) return JSON.stringify(part.data, null, 2);
    const type = part?.type || String(part?.source?.media_type || '').split('/')[0];
    return MEDIA[type] ? `(a ${MEDIA[type]}, not included)` : '';
  }).filter(Boolean).join('\n');
}

const requestOf = (name, args) => {
  const entries = Object.entries(isObject(args) ? args : {});
  const lines = entries.map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value, null, 2)}`);
  return [String(name || 'unknown tool'), ...lines].join('\n');
};

// --- Both versions to one shape: {source, text, hasReasoning, actions:[…]} ----

function turnFromV1(step) {
  const results = list(step.observation?.results);
  const calls = list(step.tool_calls);
  const isError = (extra) => extra?.is_error === true || extra?.tool_result_is_error === true;
  const answered = new Set();
  const actions = calls.map((call) => {
    const own = results.filter((r) => r?.source_call_id && r.source_call_id === call?.tool_call_id);
    own.forEach((r) => answered.add(r));
    return {
      name: call?.function_name,
      args: call?.arguments,
      output: own.map((r) => textOf(r.content)).filter(Boolean).join('\n'),
      failed: own.some((r) => isError(r.extra)),
    };
  });
  // Results that name no call: they belong to a lone call, or else to the step.
  const loose = results.filter((r) => !answered.has(r)).map((r) => textOf(r?.content)).filter(Boolean).join('\n');
  if (loose && actions.length > 0) {
    const last = actions[actions.length - 1];
    last.output = [last.output, loose].filter(Boolean).join('\n');
  }
  return {
    source: step.source,
    text: textOf(step.message),
    hasReasoning: Boolean(step.reasoning_content),
    actions,
    looseOutput: actions.length === 0 ? loose : '',
  };
}

function turnFromV2(step) {
  return {
    source: step.source,
    text: textOf(list(step.content).filter((p) => p?.type !== 'reasoning' && p?.type !== 'action')),
    hasReasoning: list(step.content).some((p) => p?.type === 'reasoning' || p?.reasoning),
    actions: list(step.actions).map((a) => ({
      name: a?.name,
      args: a?.arguments,
      output: textOf(a?.output) || a?.error?.message || '',
      canonical: a?.canonical,
      failed: a?.errored === true || Boolean(a?.error),
      refused: a?.approval?.decision === 'rejected',
    })),
    looseOutput: '',
  };
}

/**
 * @param {Array<object>} turns
 * @param {{format:string, title?:string, agentName?:string, modelName?:string, subagents?:number}} about
 */
function toDraft(turns, { format, title = '', agentName = '', modelName = '', subagents = 0 }) {
  const left = { system: 0, reasoning: 0, subagents };
  const steps = [];
  let task = null;
  const add = (step) => steps.push({ id: `s${steps.length + 1}`, ...step });

  for (const turn of turns) {
    if (turn.hasReasoning) left.reasoning += 1;
    const text = shorten(turn.text);
    if (turn.source === 'user') {
      if (!text) continue;
      if (task === null) task = text;
      else add({ kind: 'person', title: 'The person wrote to the agent', effect: '', detail: [{ label: 'What the person wrote', text }] });
      continue;
    }
    if (turn.source !== 'agent') {
      left.system += 1;
      continue;
    }
    turn.actions.forEach((action, i) => {
      add({
        ...describeAction(action),
        detail: [
          ...(i === 0 && text ? [{ label: 'What the agent wrote', text }] : []),
          { label: 'What it asked for', text: shorten(requestOf(action.name, action.args)) },
          { label: 'What came back', text: shorten(action.output) || '(nothing)' },
        ],
      });
    });
    if (turn.actions.length === 0 && (text || turn.looseOutput)) {
      add({
        kind: 'say',
        title: 'Wrote a message',
        effect: '',
        detail: [
          ...(text ? [{ label: 'What the agent wrote', text }] : []),
          ...(turn.looseOutput ? [{ label: 'What came back', text: shorten(turn.looseOutput) }] : []),
        ],
      });
    }
  }

  // The agent's last words are what it says it did, shown apart from the steps.
  let statement = '';
  const last = steps[steps.length - 1];
  if (last?.kind === 'say' && last.detail.length === 1) {
    statement = last.detail[0].text;
    steps.pop();
  }
  return {
    id: uuid(),
    title,
    task: task ?? '',
    statement,
    overview: describeRun(steps),
    agent: { name: agentName, model: modelName },
    format,
    steps,
    left,
  };
}

function readV1(doc) {
  if (!Array.isArray(doc.steps)) throw new RunFileError('This ATIF file has no steps in it.');
  return [toDraft(doc.steps.filter(isObject).map(turnFromV1), {
    format: String(doc.schema_version || 'ATIF-v1'),
    agentName: doc.agent?.name,
    modelName: doc.agent?.model_name,
    subagents: list(doc.subagent_trajectories).length,
  })];
}

function readV2(records) {
  const meta = records.find((r) => r.type === 'meta')?.meta;
  if (meta?.document_type === 'events' || records.some((r) => r.type === 'event')) {
    throw new RunFileError('This is a live log (.atif-e.jsonl), which has to be turned into a finished run first. The “atif” Python package does this: atif.consolidate.');
  }
  const trajectories = records.filter((r) => r.type === 'trajectory');
  const ids = new Set(trajectories.map((t) => t.trajectory_id));
  // Retries, forks and other agents' work are runs of their own under a parent.
  const roots = trajectories.filter((t) => !ids.has(t.trajectory?.parent_trajectory_id));
  return roots.map((root) => {
    const steps = records
      .filter((r) => r.type === 'step' && r.trajectory_id === root.trajectory_id && isObject(r.step))
      .map((r) => r.step)
      .sort((a, b) => (a.step_id || 0) - (b.step_id || 0));
    const t = root.trajectory || {};
    return toDraft(steps.map(turnFromV2), {
      format: String(meta?.schema_version || 'ATIF-v2'),
      title: t.title,
      agentName: t.agent?.name,
      modelName: t.agent?.model?.name,
      subagents: trajectories.filter((x) => x.trajectory?.parent_reason === 'subagent'
        && x.trajectory.parent_trajectory_id === root.trajectory_id).length,
    });
  });
}

function parseLines(text) {
  return text.split(/\r?\n/).filter((line) => line.trim()).map((line, i) => {
    try {
      return JSON.parse(line);
    } catch {
      throw new RunFileError(`This file couldn't be read: line ${i + 1} isn't valid JSON.`);
    }
  });
}

const NOT_ATIF = 'This isn’t an ATIF file. Export the run as ATIF first, then choose that file.';

/**
 * Read the text of a run file.
 * @param {string} text
 * @returns {object[]} the runs in it, as drafts for the researcher to check
 * @throws {RunFileError}
 */
export function readRunFile(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '').trim();
  if (!source) throw new RunFileError('This file is empty.');
  let doc = null;
  try {
    doc = JSON.parse(source);
  } catch {
    if (!source.includes('\n')) throw new RunFileError('This file couldn’t be read: it isn’t valid JSON.');
  }

  let runs;
  if (isObject(doc) && (/^ATIF-v1/.test(doc.schema_version) || (Array.isArray(doc.steps) && isObject(doc.agent)))) {
    runs = readV1(doc);
  } else {
    const records = (doc === null ? parseLines(source) : [doc]).filter(isObject);
    const version = records.find((r) => r.type === 'meta')?.meta?.schema_version;
    if (version && !/^ATIF-v2/.test(version)) throw new RunFileError(`This file uses ${version}, which LayAudit can’t read yet.`);
    if (!version) {
      if (records.some((r) => r.sessionId && isObject(r.message))) {
        throw new RunFileError('This looks like a Claude Code session file. Convert it to ATIF first, then choose the converted file.');
      }
      throw new RunFileError(NOT_ATIF);
    }
    runs = readV2(records);
  }
  runs = runs.filter((r) => r.steps.length > 0 || r.statement);
  if (runs.length === 0) throw new RunFileError('This file has no agent steps in it.');
  return runs;
}
