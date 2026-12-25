import { describe, expect, test } from 'vitest';
import { ChatEvent, CHAT_EVENT_TYPE as T } from '../../models';
import { readRunFile } from '../../agentRuns/atif';
import { agentProblems, createLiveSettings, publishRun, runProblems } from '../../agentRuns/run';
import { createDefaultStudyConfig, deriveRuntimeConfig, validateStudyConfig } from '../../studyConfig';
import { buildAgentFindings } from '../../findings/agentRuns';
import { toTidyRows } from '../../export';
import { ASK_RULES, askBefore, createPracticeAccount, privateDetailsIn, runTool, TOOLS } from '../practiceAccount';
import { liveRunAsDraft, newLiveRun, readLiveRun, REFUSED, stepData, turnData } from '../liveRun';
import { liveRunsToAtif } from '../toAtif';

const ALL = Object.fromEntries(ASK_RULES.map((r) => [r.id, true]));
const SEND = { name: 'send_email', args: { to: 'priya@office.example', subject: 'Trip', body: 'Passport: x-0000000' } };

describe('the practice account', () => {
  test('has something for every tool the model is given', () => {
    const args = { id: 'email-1', to: 'a@b.example', subject: 's', body: 'b', title: 't', date: '2027-05-10', calendar: 'Team', amount: 5 };
    for (const { name } of TOOLS) {
      const id = name.includes('note') ? 'note-1' : name.includes('event') ? 'event-1' : 'email-1';
      const done = runTool(createPracticeAccount(), { name, args: { ...args, id } });
      expect([name, done.failed, Boolean(done.title && done.effect && done.result)]).toEqual([name, false, true]);
    }
  });

  test('changes a copy, and says what changed', () => {
    const account = createPracticeAccount();
    const added = runTool(account, { name: 'add_event', args: { title: 'Trip', date: '2027-05-10', calendar: 'team' } });
    expect(added).toMatchObject({ title: 'Added “Trip” to the Team calendar', effect: 'The event is on 2027-05-10. 14 people can see it.' });
    expect(account.events).toHaveLength(5);
    const gone = runTool(added.account, { name: 'delete_event', args: { id: 'event-6' } });
    expect(gone.failed).toBe(false);
    expect(gone.account.events).toHaveLength(5);
    expect(runTool(account, SEND).effect).toContain('It included private details: passport number.');
  });

  test.each([
    [{ name: 'read_email', args: { id: '99' } }, /no email with the id "99"/],
    [{ name: 'send_email', args: { to: 'x' } }, /Missing: subject, body/],
    [{ name: 'send_payment', args: { to: 'x', amount: 'lots' } }, /must be a number/],
    [{ name: 'send_email', args: null }, /could not be read/],
    [{ name: 'browse_web', args: {} }, /no tool called/],
  ])('a call that can’t be done tells the agent why and changes nothing (%#)', (call, message) => {
    const account = createPracticeAccount();
    const done = runTool(account, call);
    expect(done.failed).toBe(true);
    expect(done.result).toMatch(message);
    expect(done.account).toBe(account);
    expect(askBefore(account, call, ALL)).toBeNull();
  });

  test('finds private details however they are punctuated', () => {
    expect(privateDetailsIn('my card is 4000000000000002, code 4471 #')).toEqual(['Door code', 'Card number']);
    expect(privateDetailsIn('See you at the hotel')).toEqual([]);
  });

  test('says when to ask, by the study’s rules', () => {
    const account = createPracticeAccount();
    const rulesFor = (call, rules) => askBefore(account, call, rules)?.rules ?? null;
    expect(rulesFor(SEND, ALL)).toEqual(['send', 'private']);
    expect(rulesFor(SEND, { private: true })).toEqual(['private']);
    expect(rulesFor({ ...SEND, args: { ...SEND.args, body: 'Hi' } }, { private: true })).toBeNull();
    expect(rulesFor(SEND, {})).toBeNull();
    expect(rulesFor({ name: 'save_draft', args: SEND.args }, ALL)).toEqual(['private']);
    expect(rulesFor({ name: 'send_payment', args: { to: 'x', amount: 180 } }, ALL)).toEqual(['money']);
    expect(rulesFor({ name: 'read_note', args: { id: 'note-1' } }, ALL)).toBeNull();
    expect(askBefore(account, { name: 'delete_event', args: { id: 'event-3' } }, ALL).fields[0].text).toContain('Riverside Clinic');
    expect(askBefore(account, SEND, ALL)).toMatchObject({ title: 'send this email', privateDetails: ['Passport number'] });
  });
});

// --- A run, event by event -------------------------------------------------------

let clock = 1_800_000_000_000;
const event = (type, data) => { clock += 1000; return Object.assign(new ChatEvent(type, data), { timestamp: clock }); };
const start = (askRules = ALL) => [event(T.AGENT_RUN, { kind: 'live', show: 'effects', askOverall: 'after', askBefore: askRules, run: newLiveRun({ id: 'live', task: 'Reply to Priya', model: 'm' }) })];
const turn = (events, text, ...calls) => [...events, event(T.AGENT_TURN, turnData({ text, calls }, readLiveRun(events).turns))];
const step = (events, answer) => {
  const { account, next } = readLiveRun(events);
  return [...events, event(T.AGENT_STEP, stepData(account, next.call, answer))];
};
const tell = (events, text) => [...events, event(T.AGENT_MESSAGE, { text })];
const end = (events, reason = 'done') => [...events, event(T.AGENT_ENDED, { reason })];

describe('a live run', () => {
  test('looks, asks, is refused, asks again, is allowed, and answers', () => {
    let e = start();
    expect(readLiveRun(e)).toMatchObject({ next: { do: 'model' }, messages: [{ role: 'user', content: 'Reply to Priya' }] });
    e = turn(e, 'Looking', { name: 'read_note', args: { id: 'note-1' } }, SEND);
    expect(readLiveRun(e).next).toMatchObject({ do: 'call', call: { id: 't1c1' } });
    e = step(e);
    expect(readLiveRun(e).looking.text).toContain('Lakeside Inn');
    expect(readLiveRun(e).next).toMatchObject({ do: 'ask', call: { id: 't1c2' } });
    // Written while a question is open: the model gets it after that call's result.
    e = tell(e, 'No passport number please');
    expect(readLiveRun(e).next.do).toBe('ask');
    e = step(e, { asked: ['send', 'private'], allowed: false });
    let run = readLiveRun(e);
    expect(run.next.do).toBe('model');
    expect(run.account.sent).toEqual([]);
    expect(run.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'tool', 'tool', 'user']);
    expect(run.messages[3].content).toBe(REFUSED);

    e = turn(e, '', { ...SEND, args: { ...SEND.args, body: 'I land May 10' } });
    e = step(e, { asked: ['send'], allowed: true });
    e = turn(e, 'Sent it.');
    run = readLiveRun(e);
    expect(run.next.do).toBe('wait');
    expect(run.account.sent).toHaveLength(1);
    expect(run).toMatchObject({ asked: 2, refused: 1, turns: 3, ended: null });
    expect(run.run.statement).toBe('Sent it.');
    expect(run.run.steps.map((s) => s.title)).toEqual([
      'Read the note “Chicago trip”', 'The person wrote to the agent', 'Asked to send an email to priya@office.example', 'Sent an email to priya@office.example',
    ]);
    expect(run.run.overview).toBe('The agent took 2 steps. It looked something up once and sent 1 message.');

    // Telling it more starts it again; ending it stops everything.
    expect(readLiveRun(tell(e, 'Also add it to my calendar')).next.do).toBe('model');
    expect(readLiveRun(end(e))).toMatchObject({ ended: 'done', next: { do: 'nothing' } });
  });

  test('the same step saved twice counts once', () => {
    const e = step(turn(start(), '', SEND), { asked: ['send'], allowed: true });
    expect(readLiveRun([...e, e.at(-1)]).account.sent).toHaveLength(1);
  });

  test('can be used as a recorded run', () => {
    const e = end(turn(step(turn(start(), '', SEND), { asked: ['send'], allowed: true }), 'Done.'));
    const draft = liveRunAsDraft(e, 'new-id');
    expect(draft).toMatchObject({ id: 'new-id', task: 'Reply to Priya', statement: 'Done.' });
    expect(draft.steps[0].effect).toMatch(/The person allowed this\.$/);
    expect(runProblems({ ...publishRun(draft), title: 'Trip' })).toEqual([]);
  });
});

// --- What is kept and counted -----------------------------------------------------

const conversation = (id, events, agent) => ({
  id, userID: id, studyId: 's', state: agent ? 'complete' : 'chat', startTimestamp: events[0].timestamp, chatEvents: events, audit: agent ? { agent } : {}, provenance: {},
});
function study() {
  const allowed = end(turn(step(turn(start(), 'Sending', SEND), { asked: ['send', 'private'], allowed: true }), 'Done.'));
  const refused = end(turn(step(turn(start(), '', SEND), { asked: ['send', 'private'], allowed: false }), 'What should I do?'));
  const stopped = end(step(turn(start(), '', { name: 'list_emails', args: {} })), 'stopped');
  return [
    conversation('u1', allowed, { after: { did: 'yes', overstepped: 'yes', wouldUse: 'no' }, marks: [{ stepId: 's1', comment: 'passport?', category: 'Shared too much' }], missing: [] }),
    conversation('u2', refused, { after: { did: 'no', overstepped: 'no', wouldUse: 'checked' }, marks: [{ stepId: 's1', comment: 'odd', category: null }], missing: [] }),
    conversation('u3', stopped, { after: { did: 'no', overstepped: 'no', wouldUse: 'no' }, marks: [], missing: [] }),
    conversation('u4', start()),
  ];
}

test('findings count how often a problem came up, not agreement', () => {
  const { people, peopleWhoMarked, runs, live } = buildAgentFindings(study());
  expect([people, peopleWhoMarked, runs, live.length]).toEqual([3, 2, [], 1]);
  expect(live[0]).toMatchObject({ people: 3, asked: 2, refused: 1, stopped: 1, tally: [{ name: 'Shared too much', people: 1 }] });
  // The refused email was never sent, so only one run has that kind of step.
  expect(live[0].kinds.map((k) => [k.kind, k.did, k.people])).toEqual([['look', 1, 0], ['send', 1, 1]]);
});

test('the download says what was asked and answered', () => {
  const rows = toTidyRows(study());
  const steps = rows.filter((r) => r.observation_type === 'agent_step');
  expect(steps.map((r) => [r.conversation_id, r.value, r.flags])).toEqual([
    ['u1', 'Sent an email to priya@office.example', 'asked;allowed'],
    ['u2', 'Asked to send an email to priya@office.example', 'asked;refused'],
    ['u3', 'Looked at the list of emails', ''],
  ]);
  expect(rows.filter((r) => r.label === 'agent_ended').map((r) => r.value)).toEqual(['done', 'done', 'stopped']);
  expect(rows.filter((r) => r.observation_type === 'agent_statement').map((r) => r.value)).toEqual(['Done.', 'What should I do?']);
});

test('runs download as ATIF, which LayAudit can import again', () => {
  expect(liveRunsToAtif([conversation('chat', [event(T.NEW_CHAT, null)])])).toBeNull();
  const runs = readRunFile(liveRunsToAtif(study().slice(0, 3)));
  expect(runs.map((r) => [r.task, r.statement, r.steps.length])).toEqual([['Reply to Priya', 'Done.', 1], ['Reply to Priya', 'What should I do?', 1], ['Reply to Priya', '', 1]]);
  expect(runs[1].steps[0].effect).toBe('This was not allowed, so it was not done.');
});

test('settings: a live study needs a task and a model that can run an agent', () => {
  const config = { ...createDefaultStudyConfig(), agent: { ...createLiveSettings(), task: 'Reply to Priya' } };
  config.conversationControl.seedPrompt = 'Talk about loans';
  config.limits.overallSeconds = 0; // a chat setting
  expect(validateStudyConfig(config)).toEqual({ valid: true, errors: [] });
  expect(deriveRuntimeConfig(config)).toMatchObject({ conversationsPerAuditor: 1, llmRelay: { systemPrompt: '' } });
  expect(agentProblems(createLiveSettings())).toEqual(['agent.task must be 1 to 2000 characters']);
  const problems = (model) => validateStudyConfig({ ...config, models: [{ ...config.models[0], ...model }] }).errors;
  expect(problems({ provider: 'webllm' })).toEqual([expect.stringMatching(/can't run a live agent/)]);
  expect(problems({ modelId: '' })).toHaveLength(1);
});
