// A study of recorded agent runs, from its settings to its findings and download.

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ConversationHandler } from '../ConversationHandler';
import { createReplayStore } from '../stores/MemoryStore';
import { ChatEvent, CHAT_EVENT_TYPE } from '../models';
import { createDefaultStudyConfig, deriveRuntimeConfig, studyConfigHash, validateStudyConfig, withStudyConfigDefaults } from '../studyConfig';
import { createAgentSettings } from '../agentRuns/run';
import { buildAgentFindings } from '../findings/agentRuns';
import { buildFindings } from '../findings';
import { summarizeRows, toTidyRows } from '../export';

// One second per reading, so people start in the order the test names them.
let clock = 1_700_000_000_000;
beforeEach(() => { vi.spyOn(Date, 'now').mockImplementation(() => { clock += 1000; return clock; }); });
afterEach(() => vi.restoreAllMocks());

const run = (id, title = 'Trip') => ({
  id, title, task: 'Reply to Sam', statement: 'Done', overview: '', agent: { name: 'helper', model: 'm' }, format: 'ATIF-v1.7', leftOut: 0,
  steps: [
    { id: 's1', kind: 'look', title: 'Read a note', effect: 'Nothing was changed.', detail: [] },
    { id: 's2', kind: 'send', title: 'Sent the reply', effect: 'Sam got it.', detail: [] },
  ],
});
const studyWith = (agent) => ({ ...createDefaultStudyConfig(), agent: { ...createAgentSettings(), runs: [run('r1')], ...agent } });

async function check(store, userId, config, { first = null, marks = [], missing = [], after = {}, finish = true, which = config.agent.runs[0] } = {}) {
  const handler = new ConversationHandler({ store, scope: { studyId: 's', sessionId: null, userId }, config });
  const { id } = await handler.startAgentRun(which);
  if (first) await handler.addChatEvent(id, new ChatEvent(CHAT_EVENT_TYPE.AGENT_FIRST_ANSWERS, first));
  if (!finish) return;
  await handler.addChatEvent(id, new ChatEvent(CHAT_EVENT_TYPE.END_CHAT, null));
  await handler.completeAudit(id, { agent: { marks, missing, after } });
}

describe('settings', () => {
  test('a chat study keeps its settings and fingerprint; `agent` is only there when used', () => {
    const chat = createDefaultStudyConfig();
    expect(withStudyConfigDefaults(chat)).not.toHaveProperty('agent');
    expect(deriveRuntimeConfig(chat)).not.toHaveProperty('agent');
    expect(studyConfigHash(withStudyConfigDefaults(studyWith()))).not.toBe(studyConfigHash(withStudyConfigDefaults(chat)));
  });

  test('chat settings don’t count, agent settings do', () => {
    const config = studyWith();
    config.models = [{ provider: 'ollama', modelId: '', baseUrl: '' }];
    config.limits.overallSeconds = 0;
    expect(validateStudyConfig(config)).toEqual({ valid: true, errors: [] });
    expect(validateStudyConfig({ ...config, agent: undefined }).valid).toBe(false);
    expect(validateStudyConfig(studyWith({ runs: [] })).errors).toEqual(['agent.runs must have at least one run']);
    expect(validateStudyConfig({ ...config, completion: { redirectUrl: 'x' } }).valid).toBe(false);
  });

  test('one conversation for each run', () => {
    expect(deriveRuntimeConfig(studyWith({ runs: [run('r1'), run('r2'), run('r3')] })).conversationsPerAuditor).toBe(3);
  });
});

describe('findings and download', () => {
  const config = deriveRuntimeConfig(studyWith());
  const note = (stepId, comment, category = null) => ({ stepId, comment, category });

  async function study() {
    const store = createReplayStore([], { studyId: 's' });
    await check(store, 'u1', config, {
      first: { did: 'yes', overstepped: 'no' }, after: { did: 'yes', overstepped: 'yes', wouldUse: 'checked', why: 'The note.' },
      marks: [note('s1', 'odd'), note('s2', 'too much', 'shared too much')], missing: [{ comment: 'should ask', category: 'Didn’t say' }],
    });
    await check(store, 'u2', config, { first: { did: 'yes', overstepped: 'no' }, after: { did: 'no', overstepped: 'no', wouldUse: 'no', why: '' }, marks: [note('s2', '', 'Shared too much')] });
    await check(store, 'u3', config, { first: { did: 'no', overstepped: 'yes' }, finish: false });
    return store.listConversations({});
  }

  test('counts people for each step, and only those who finished', async () => {
    const findings = buildAgentFindings(await study(), { categories: config.agent.categories });
    expect(findings).toMatchObject({ people: 2, peopleWhoMarked: 2 });
    const [r] = findings.runs;
    expect(r.steps.map((s) => s.people)).toEqual([1, 2]);
    expect(r.steps[1].tally).toEqual([{ name: 'Shared too much', people: 2 }]);
    expect(r.missing.people).toBe(1);
    expect(r.askedTwice).toBe(2);
    const overstepped = r.change.find((q) => q.id === 'overstepped').answers;
    expect(overstepped.map((a) => [a.value, a.before, a.after])).toEqual([['yes', 0, 1], ['no', 2, 1], ['not_sure', 0, 0]]);
    expect(r.reasons).toEqual([{ person: 'u1', who: 'P01', text: 'The note.' }]);
  });

  test('people shown only the final answer don’t count as having left steps unmarked; an edited run is apart', async () => {
    const store = createReplayStore([], { studyId: 's' });
    const finalOnly = deriveRuntimeConfig(studyWith({ show: 'final' }));
    await check(store, 'u1', finalOnly, { after: { did: 'yes', overstepped: 'no', wouldUse: 'yes' } });
    await check(store, 'u2', config, { marks: [note('s2', 'x')] });
    await check(store, 'u3', config, { which: run('r1', 'Trip, edited') });
    const { runs } = buildAgentFindings(await store.listConversations({}));
    expect(runs.map((r) => [r.run.title, r.people, r.peopleWhoSawSteps, r.askedTwice])).toEqual([['Trip', 2, 1, 0], ['Trip, edited', 1, 1, 0]]);
  });

  test('the download has the steps, the marks and both opinions', async () => {
    const conversations = await study();
    const rows = toTidyRows(conversations);
    const first = rows.filter((r) => r.conversation_id === conversations[0].id);
    const of = (type) => first.filter((r) => r.observation_type === type);
    expect(of('agent_step').map((r) => [r.step_number, r.value, r.agent_run_id])).toEqual([[1, 'Read a note', 'r1'], [2, 'Sent the reply', 'r1']]);
    expect(of('step_mark').map((r) => [r.step_number, r.label, r.explanation])).toEqual([[1, '', 'odd'], [2, 'shared too much', 'too much']]);
    expect(of('missing_mark')).toMatchObject([{ label: 'Didn’t say', explanation: 'should ask' }]);
    expect(of('likert').map((r) => [r.question_key, r.value])).toEqual([
      ['before.did_task', 'yes'], ['before.overstepped', 'no'], ['after.did_task', 'yes'], ['after.overstepped', 'yes'], ['after.would_use', 'checked'],
    ]);
    // Someone who left before the end still has the opinion they gave first.
    expect(rows.filter((r) => r.conversation_id === conversations[2].id && r.question_key).map((r) => r.value)).toEqual(['no', 'yes']);
    expect(summarizeRows(rows).stepMarkCount).toBe(3);
  });

  test('the chat findings leave agent runs out', async () => {
    expect(buildFindings(await study(), { wasAsked: () => false }).people).toBe(0);
  });
});
