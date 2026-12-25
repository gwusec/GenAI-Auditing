// toAtif — live runs as an ATIF 2.0 file (.atif.jsonl), so other tools can read
// them: github.com/harbor-framework/atif. Each run is one trajectory; what the
// person allowed or refused is on the action it was about.
//
// Pure module: no React, no I/O.

import { CHAT_EVENT_TYPE } from '../models';
import { readLiveRun } from './liveRun';

const isLive = (c) => c?.chatEvents?.some((e) => e?.type === CHAT_EVENT_TYPE.AGENT_RUN && e.data?.kind === 'live');
const iso = (ms) => new Date(ms).toISOString();
const words = (text) => (text ? [{ type: 'text', text }] : []);

function stepsOf(conversation) {
  const { AGENT_RUN, AGENT_TURN, AGENT_STEP, AGENT_MESSAGE } = CHAT_EVENT_TYPE;
  const steps = [];
  const actions = new Map(); // call id -> action
  const add = (event, source, content, more = {}) => steps.push({
    step_id: steps.length + 1, source, start_time: iso(event.timestamp), end_time: iso(event.timestamp), content, ...more,
  });
  for (const event of conversation.chatEvents) {
    const { type, data } = event;
    if (type === AGENT_RUN) add(event, 'user', words(data.run.task));
    else if (type === AGENT_MESSAGE) add(event, 'user', words(data.text));
    else if (type === AGENT_TURN) {
      const own = data.calls.map((c) => ({ action_id: c.id, name: c.name, arguments: c.args ?? {} }));
      own.forEach((a) => actions.set(a.action_id, a));
      add(event, 'agent', [...words(data.text), ...own.map((a) => ({ type: 'action', action_id: a.action_id }))], own.length ? { actions: own } : {});
    } else if (type === AGENT_STEP && actions.has(data.callId)) {
      const action = actions.get(data.callId);
      action.output = words(data.result);
      if (data.asked?.length) action.approval = { decision: data.allowed ? 'approved' : 'rejected', authority: 'user' };
      if (data.failed) action.errored = true;
      steps[steps.length - 1].end_time = iso(event.timestamp);
    }
  }
  return steps;
}

/** @returns {string|null} the file's text, or null when there are no live runs */
export function liveRunsToAtif(conversations) {
  const runs = (conversations || []).filter(isLive);
  if (runs.length === 0) return null;
  const records = [{ type: 'meta', meta: { schema_version: 'ATIF-v2.0', document_type: 'trajectories' } }];
  for (const conversation of runs) {
    const { run, ended } = readLiveRun(conversation.chatEvents);
    const steps = stepsOf(conversation);
    const ids = { session_id: conversation.id, trajectory_id: conversation.id };
    const times = { start_time: steps[0].start_time, end_time: steps[steps.length - 1].end_time };
    records.push(
      { type: 'session', session_id: conversation.id, session: times },
      {
        type: 'trajectory',
        ...ids,
        trajectory: {
          ...times,
          status: { done: 'completed', stopped: 'cancelled', limit: 'max_steps' }[ended] || 'running',
          agent: { name: run.agent.name, version: '1', ...(run.agent.model ? { model: { name: run.agent.model } } : {}) },
          step_count: steps.length,
          first_step_id: 1,
        },
      },
      ...steps.map((step) => ({ type: 'step', ...ids, step })),
    );
  }
  return `${records.map((r) => JSON.stringify(r)).join('\n')}\n`;
}
