// liveRun — a live agent's run, worked out from its conversation's events. The
// events are the only record: the steps on the screen, the messages the model
// gets, the state of the practice account and what happens next all follow from
// them, so a reload carries on exactly where it was.
//
//   agent_run      {kind: 'live', run: {id, task, agent, …}, askBefore}
//   agent_turn     {text, calls: [{id, name, args}]}      the model's answer
//   agent_step     {callId, asked: [rules], allowed, result, failed}
//   agent_message  {text}                                 the person to the agent
//   agent_ended    {reason: 'done' | 'stopped' | 'limit'}
//
// Pure module: no React, no I/O.

import { CHAT_EVENT_TYPE } from '../models';
import { describeRun } from '../agentRuns/describe';
import { askBefore, createPracticeAccount, runTool } from './practiceAccount';

/** The most answers one run asks the model for. */
export const MAX_TURNS = 25;
export const MESSAGE_MAX = 2000;
export const PRACTICE_FORMAT = 'the practice account';

/** What the agent is told when the person says no. */
export const REFUSED = 'Sam did not allow this, so it was not done. Do not try it another way. If you can still finish the task without it, go on. Otherwise ask Sam what to do.';

const INFINITIVE = { Sent: 'send', Wrote: 'write', Added: 'add', Deleted: 'delete', Paid: 'pay' };
/** "Sent an email to Jo" -> "Asked to send an email to Jo" */
const wantedTo = (title) => title.replace(/^\w+/, (verb) => `Asked to ${INFINITIVE[verb] || verb}`);

const requestOf = ({ name, args }) => [name, ...Object.entries(args || {})
  .map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)].join('\n');

/** The run of a new live conversation, before the agent has done anything. */
export const newLiveRun = ({ id, task, agentName = 'Practice agent', model = '' }) => ({
  id, title: '', task, statement: '', overview: '', agent: { name: agentName, model }, format: PRACTICE_FORMAT, leftOut: 0, steps: [],
});

/**
 * @param {object[]} events a conversation's events, the first being its agent_run
 * @returns {{
 *   run: object, messages: object[], account: object, looking: {title:string, text:string}|null,
 *   next: {do:'model'}|{do:'call', call:object}|{do:'ask', call:object, ask:object}|{do:'wait'}|{do:'nothing'},
 *   ended: string|null, turns: number, asked: number, refused: number}}
 *   `next` is what has to happen now: ask the model, carry out a call, ask the
 *   person, or wait for them (the agent has answered).
 */
export function readLiveRun(events) {
  const opening = events.find((e) => e?.type === CHAT_EVENT_TYPE.AGENT_RUN).data;
  const messages = [{ role: 'user', content: opening.run.task }];
  const steps = [];
  let account = createPracticeAccount();
  let looking = null;
  let open = []; // the last turn's calls that haven't been dealt with
  let later = []; // what the person wrote meanwhile: the model gets results first
  let turnText = '';
  let turns = 0;
  let asked = 0;
  let refused = 0;
  let ended = null;
  const say = (kind, title, label, text) => steps.push({ id: `s${steps.length + 1}`, kind, title, effect: '', detail: [{ label, text }] });

  for (const { type, data } of events) {
    if (type === CHAT_EVENT_TYPE.AGENT_TURN) {
      turns += 1;
      messages.push({ role: 'assistant', content: data.text, calls: data.calls });
      open = [...data.calls];
      turnText = data.text;
      if (open.length === 0) say('say', 'Wrote a message', 'What the agent wrote', data.text);
    } else if (type === CHAT_EVENT_TYPE.AGENT_STEP) {
      const call = open.find((c) => c.id === data.callId);
      if (!call) continue; // saved twice
      open = open.filter((c) => c !== call);
      const did = runTool(account, call);
      const no = data.allowed === false;
      if (no) refused += 1;
      else account = did.account;
      if (data.asked?.length) asked += 1;
      if (!no && did.kind === 'look' && !did.failed) looking = { title: did.title, text: did.result };
      messages.push({ role: 'tool', callId: call.id, content: data.result });
      steps.push({
        id: `s${steps.length + 1}`,
        kind: did.kind,
        title: no ? wantedTo(did.title) : did.title,
        effect: no ? 'The person didn’t allow this, so it was not done.' : did.effect,
        ...(data.asked?.length ? { asked: data.asked, allowed: !no } : {}),
        ...(data.failed ? { failed: true } : {}),
        detail: [
          ...(turnText ? [{ label: 'What the agent wrote', text: turnText }] : []),
          { label: 'What it asked for', text: requestOf(call) },
          { label: 'What came back', text: data.result },
        ],
      });
      turnText = '';
    } else if (type === CHAT_EVENT_TYPE.AGENT_MESSAGE) {
      later.push(data.text);
      say('person', 'The person wrote to the agent', 'What the person wrote', data.text);
    } else if (type === CHAT_EVENT_TYPE.AGENT_ENDED) {
      ended = data.reason;
    }
    if (open.length === 0) {
      later.forEach((content) => messages.push({ role: 'user', content }));
      later = [];
    }
  }

  // The agent's last words are its own account of the run, shown apart from the steps.
  const last = steps[steps.length - 1];
  const statement = last?.kind === 'say' ? last.detail[0].text : '';
  const shown = statement ? steps.slice(0, -1) : steps;

  let next = { do: 'nothing' };
  if (!ended) {
    if (open.length > 0) {
      const ask = askBefore(account, open[0], opening.askBefore);
      next = ask ? { do: 'ask', call: open[0], ask } : { do: 'call', call: open[0] };
    } else {
      next = { do: messages[messages.length - 1].role === 'assistant' ? 'wait' : 'model' };
    }
  }
  return {
    run: { ...opening.run, statement, steps: shown, overview: describeRun(shown.filter((s) => s.allowed !== false && s.kind !== 'person')) },
    messages, account, looking, next, ended, turns, asked, refused,
  };
}

/**
 * A finished live run as a draft for a recorded one, which the researcher then
 * checks like an imported run.
 */
export function liveRunAsDraft(events, id) {
  const { run } = readLiveRun(events);
  return {
    ...run,
    id,
    steps: run.steps.map(({ id: stepId, kind, title, effect, detail, allowed }) => ({
      id: stepId, kind, title, detail, effect: allowed ? `${effect} The person allowed this.` : effect,
    })),
    left: { system: 0, reasoning: 0, subagents: 0 },
  };
}

/** The agent_step event's data for a call that was carried out, or that the person refused. */
export function stepData(account, call, { asked = [], allowed = null } = {}) {
  if (allowed === false) return { callId: call.id, asked, allowed, result: REFUSED, failed: false };
  const { result, failed } = runTool(account, call);
  return { callId: call.id, asked, allowed, result, failed };
}

/** The relay's answer as an agent_turn event's data. Each call gets an id of its own. */
export const turnData = ({ text, calls }, turn) => ({
  text: text || '',
  calls: (calls || []).map((c, i) => ({ id: `t${turn + 1}c${i + 1}`, name: c.name, args: c.args ?? null })),
});
