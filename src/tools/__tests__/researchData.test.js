// Complete exports: every row however many there are, session rows, nested
// answers, the settings behind each config hash, and no event stored twice.

import 'fake-indexeddb/auto';
import { describe, expect, test } from 'vitest';
import { createFakeSupabase } from './helpers/fakeSupabase';
import { toTidyRows, recruitmentId } from '../export';
import { recordConfigVersion } from '../studies/recordConfigVersion';
import { createDefaultStudyConfig, deriveRuntimeConfig } from '../studyConfig';
import { MockStudyService, SupabaseStudyService } from '../studies';
import { SupabaseSessionService } from '../sessions';
import { IndexedDBStore, MemoryStore, SupabaseStore } from '../stores';

describe('large studies', () => {
  test('every conversation and session is read, whatever the project\'s row limit', async () => {
    const fake = createFakeSupabase({ maxRows: 90 });
    await fake.auth.signInAnonymously();
    fake._tables.studies.push({ id: 's1' });
    for (let i = 0; i < 305; i++) {
      fake._tables.conversations.push({ id: `c${i}`, study_id: 's1', start_timestamp: Math.floor(i / 10), state: 'chat' });
      fake._tables.auditor_sessions.push({ id: `a${i}`, study_id: 's1', created_at: 'same' });
    }
    const conversations = await new SupabaseStore({ client: fake }).listConversations({ studyId: 's1' });
    expect(new Set(conversations.map((c) => c.id)).size).toBe(305);
    const sessions = await new SupabaseSessionService({ client: fake }).listSessionsForStudy('s1');
    expect(new Set(sessions.map((s) => s.id)).size).toBe(305);
  });
});

describe('session rows', () => {
  const session = {
    id: 's1', studyId: 'st', auditorId: 'u1', status: 'complete', configVersion: 2, configHash: 'h',
    completedConversations: 2, expectedConversations: 2, createdAt: '2026-01-02T03:04:05.000Z',
    consentRecord: { version: 'v1', agreed: true, timestamp: 99 },
    launchMetadata: { code: 'ABC', PROLIFIC_PID: 'p-7', SESSION_ID: 'x' },
  };
  test('carry the recruitment ID, consent and progress, but not the access code', () => {
    const [row] = toTidyRows([], [session]);
    expect(row).toMatchObject({
      observation_type: 'session', session_id: 's1', user_id: 'u1', recruitment_id: 'p-7',
      consent_version: 'v1', consent_timestamp: 99, completed_conversations: 2, expected_conversations: 2,
      session_start: Date.UTC(2026, 0, 2, 3, 4, 5),
    });
    expect(JSON.parse(row.launch_metadata)).toEqual({ PROLIFIC_PID: 'p-7', SESSION_ID: 'x' });
  });
  test('recruitment IDs are found under the usual names', () => {
    expect(recruitmentId({ workerId: 'w' })).toBe('w');
    expect(recruitmentId({ survey_code: 's' })).toBe('s');
    expect(recruitmentId({ utm: 'x' })).toBe('');
    expect(recruitmentId(null)).toBe('');
  });
});

test('nested questionnaire answers become one row per cell', () => {
  const rows = toTidyRows([{ id: 'c', audit: { questionnaire: {
    grid: { r1: { fair: 'Yes', score: 3 } },
    people: [{ name: 'A' }, { name: 'B', tags: ['x', 'y'] }],
    many: ['a', 'b'],
  } } }]).filter((r) => r.question_key);
  expect(rows.map((r) => [r.question_key, r.value])).toEqual([
    ['grid.r1.fair', 'Yes'], ['grid.r1.score', 3],
    ['people[0].name', 'A'], ['people[1].name', 'B'], ['people[1].tags', 'x; y'],
    ['many', 'a; b'],
  ]);
});

describe('saved settings', () => {
  const run = async (studies, owner) => {
    const config = createDefaultStudyConfig();
    const study = await studies.createStudy(owner, { title: 'S', config });
    await recordConfigVersion(studies, study, owner);
    await recordConfigVersion(studies, study, owner);
    const edited = { ...config, models: [{ ...config.models[0], systemPrompt: 'Be terse.' }] };
    await recordConfigVersion(studies, { ...study, config: edited }, owner);
    const versions = await studies.listConfigVersions(study.id, owner);
    // One copy per hash, under the hash conversations are stamped with.
    expect(versions.map((v) => v.configHash)).toEqual([deriveRuntimeConfig(config).configHash, deriveRuntimeConfig(edited).configHash]);
    expect(versions[1].config.models[0].systemPrompt).toBe('Be terse.');
  };
  test('local', () => run(new MockStudyService(), 'pi'));
  test('Supabase', async () => {
    const fake = createFakeSupabase();
    const { data } = await fake.auth.signUp({ email: 'a@x.test', password: 'pw' });
    await run(new SupabaseStudyService({ client: fake }), data.user.id);
  });
});

describe('a database without migration 0007', () => {
  test('sessions still start, and no settings copy is not an error', async () => {
    const fake = createFakeSupabase();
    await fake.auth.signInAnonymously();
    fake._tables.studies.push({ id: 's1' });
    const missing = { data: null, error: { code: 'PGRST204', message: "Could not find the 'is_preview' column" } };
    const old = {
      from(table) {
        const real = fake.from(table);
        if (table === 'study_config_versions') {
          const gone = { error: { code: 'PGRST205', message: 'no table' }, data: null };
          const chain = { upsert: () => chain, select: () => chain, eq: () => chain, order: () => chain, then: (ok) => Promise.resolve(gone).then(ok) };
          return chain;
        }
        const insert = real.insert;
        real.insert = (row) => ('is_preview' in row
          ? { select: () => ({ single: async () => missing }) }
          : insert(row));
        return real;
      },
    };
    const s = await new SupabaseSessionService({ client: old }).createSession('s1', null, { expectedConversations: 1 });
    expect(s).toMatchObject({ studyId: 's1', preview: null });
    const studies = new SupabaseStudyService({ client: old });
    await studies.saveConfigVersion('s1', 'pi', { configHash: 'h', config: {} });
    expect(await studies.listConfigVersions('s1')).toEqual([]);
  });
});

test.each([
  ['IndexedDB', () => new IndexedDBStore(`dedupe-${Math.random()}`)],
  ['memory', () => new MemoryStore()],
  ['Supabase', async () => {
    const fake = createFakeSupabase();
    await fake.auth.signInAnonymously();
    fake._tables.studies.push({ id: 's1' });
    return new SupabaseStore({ client: fake });
  }],
])('%s: an event saved twice is stored once, even the one that ended the chat', async (_name, make) => {
  const store = await make();
  const { id } = await store.createConversation({ studyId: 's1' });
  for (const [event, state] of [[{ id: 'e1' }, 'chat'], [{ id: 'e1' }, 'chat'], [{ id: 'e2' }, 'audit'], [{ id: 'e2' }, 'audit']]) {
    await store.appendChatEvent(id, event, state);
  }
  const saved = await store.getConversationById(id);
  expect(saved.chatEvents.map((e) => e.id)).toEqual(['e1', 'e2']);
  expect(saved.state).toBe('audit');
  await expect(store.appendChatEvent(id, { id: 'e3' })).rejects.toThrow(/has ended/);
});

