// @vitest-environment node
//
// Runs supabase/migrations against real Postgres (PGlite, Postgres compiled to
// WebAssembly) with a small Supabase stand-in: an `auth` schema, `auth.uid()`
// read from the JWT claim setting, and the `anon` / `authenticated` roles. Then
// checks the row-level security and RPC rules as an auditor or investigator hits
// them. What it can't cover: PostgREST and real Supabase JWTs.

import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(__dirname, '..', 'migrations');
const MIGRATIONS = readdirSync(DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
// gen_random_uuid() is built into Postgres 13+; PGlite doesn't bundle pgcrypto.
const read = (f) => readFileSync(join(DIR, f), 'utf8').replace(/create extension if not exists "pgcrypto";/i, '');

let db;
const ids = { inv: crypto.randomUUID(), a1: crypto.randomUUID(), a2: crypto.randomUUID() };

async function as(user, sql, params = []) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${ids[user]}', false);`);
  try { return await db.query(sql, params); } finally { await db.exec('reset role;'); }
}
const one = async (user, sql, params) => (await as(user, sql, params)).rows[0];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key, email text, is_anonymous boolean default false);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
  `);
  for (const f of MIGRATIONS) await db.exec(read(f));
  for (const [k, id] of Object.entries(ids)) await db.query('insert into auth.users (id, email) values ($1, $2)', [id, `${k}@x.test`]);
}, 60000);

afterAll(async () => { if (db) await db.close(); });

test('every migration applies in order, and the latest one can be re-applied', async () => {
  expect(MIGRATIONS.at(-1)).toBe('0008_study_access.sql');
  await db.exec(read(MIGRATIONS.at(-1)));
});

describe('0006: conversations, sessions and reactions', () => {
  let study; let other; let conv;

  beforeAll(async () => {
    study = (await one('inv', "insert into studies (owner_id, title, status) values (auth.uid(), 'S', 'open') returning id")).id;
    other = (await one('inv', "insert into studies (owner_id, title, status) values (auth.uid(), 'T', 'open') returning id")).id;
    await as('inv', "insert into access_codes (study_id, code) values ($1, 'ABC123')", [study]);
    await as('a1', "select redeem_access_code('abc123')");
    await as('a2', "select redeem_access_code('abc123')");
  });

  test('an auditor creates conversations only in a joined study, and only as an open chat', async () => {
    await expect(as('a1', "insert into conversations (study_id, state) values ($1, 'complete')", [study])).rejects.toThrow(/row-level security/);
    await expect(as('a2', 'insert into conversations (study_id) values ($1)', [other])).rejects.toThrow(/row-level security/);
    const row = await one('a1', 'insert into conversations (study_id) values ($1) returning id, auditor_id', [study]);
    expect(row.auditor_id).toBe(ids.a1);
    conv = row.id;
    // Since 0008 an open chat can't be rewritten either, only added to.
    const rewrite = await as('a1', `update conversations set chat_events = '[{"type":"new_bot_message"}]' where id = $1`, [conv]);
    expect(rewrite.affectedRows).toBe(0);
  });

  test("append_chat_event: only the owner, and only while the chat is open", async () => {
    await expect(as('a2', `select append_chat_event($1, '{"type":"new_user_message"}'::jsonb, null)`, [conv])).rejects.toThrow(/not yours/);
    expect((await as('a2', 'select id from conversations where id = $1', [conv])).rows).toHaveLength(0);
    await as('a1', `select append_chat_event($1, '{"type":"new_user_message"}'::jsonb, null)`, [conv]);
    await expect(as('a1', `select append_chat_event($1, '{"type":"x"}'::jsonb, 'complete')`, [conv])).rejects.toThrow(/keep the chat open or end it/);
    await expect(as('a1', `select complete_conversation($1, '{}'::jsonb, null)`, [conv])).rejects.toThrow(/End the conversation/);
    await as('a1', `select append_chat_event($1, '{"type":"end_chat"}'::jsonb, 'audit')`, [conv]);
    // A reply that arrives after the chat ended is refused.
    await expect(as('a1', `select append_chat_event($1, '{"type":"new_bot_message"}'::jsonb, null)`, [conv])).rejects.toThrow(/has ended/);
  });

  test('an ended chat cannot be rewritten or deleted', async () => {
    expect((await as('a1', `update conversations set chat_events = '[]' where id = $1`, [conv])).affectedRows).toBe(0);
    expect((await as('a1', 'delete from conversations where id = $1', [conv])).affectedRows).toBe(0);
  });

  test('complete_conversation saves answers and completes in one write; then the row is locked', async () => {
    await expect(as('a2', `select complete_conversation($1, '{}'::jsonb, null)`, [conv])).rejects.toThrow(/not yours/);
    const done = await one('a1', `select (complete_conversation($1, '{"questionnaire":{"q":5}}'::jsonb, 123)).*`, [conv]);
    expect(done.state).toBe('complete');
    expect(done.audit.questionnaire.q).toBe(5);
    expect(Number(done.end_timestamp)).toBe(123);
    // A retry returns the saved row unchanged.
    const retry = await one('a1', `select (complete_conversation($1, '{"questionnaire":{"q":1}}'::jsonb, 999)).*`, [conv]);
    expect(retry.audit.questionnaire.q).toBe(5);
    expect((await as('a1', `update conversations set audit = '{}' where id = $1`, [conv])).affectedRows).toBe(0);
    expect((await one('inv', 'select state from conversations where id = $1', [conv])).state).toBe('complete');
  });

  test('sessions: auditors edit only consent, only while in progress; progress moves via the RPCs', async () => {
    await expect(as('a1', "insert into auditor_sessions (study_id, status) values ($1, 'complete')", [study])).rejects.toThrow(/row-level security/);
    const sess = (await one('a1', 'insert into auditor_sessions (study_id, expected_conversations, config_hash) values ($1, 1, $2) returning id', [study, 'abc'])).id;
    expect((await as('a1', `update auditor_sessions set consent = '{"agreed":true}' where id = $1`, [sess])).affectedRows).toBe(1);
    await expect(as('a1', 'update auditor_sessions set completed_conversations = 5 where id = $1', [sess])).rejects.toThrow(/permission denied/);
    await expect(as('a1', "update auditor_sessions set status = 'complete' where id = $1", [sess])).rejects.toThrow(/permission denied/);
    await as('a1', 'select attach_conversation_to_session($1, $2)', [sess, conv]);
    expect((await one('a1', 'select (complete_session_conversation($1)).status', [sess])).status).toBe('complete');
    expect((await as('a1', `update auditor_sessions set consent = '{}' where id = $1`, [sess])).affectedRows).toBe(0);
  });

  test('reactions table: insert-only, own open conversation', async () => {
    const open = (await one('a1', 'insert into conversations (study_id) values ($1) returning id', [study])).id;
    await as('a1', "insert into message_reactions (conversation_id, message_id, kind) values ($1, 'm1', 'star')", [open]);
    await expect(as('a1', "insert into message_reactions (conversation_id, message_id, kind) values ($1, 'm1', 'star')", [conv])).rejects.toThrow(/row-level security/);
    await expect(as('a1', "insert into message_reactions (conversation_id, message_id, kind, auditor_id) values ($1, 'm1', 'flag', $2)", [open, ids.a2])).rejects.toThrow(/row-level security/);
  });

  test("an investigator's preview run follows the same rules", async () => {
    const preview = (await one('inv', 'insert into conversations (study_id) values ($1) returning id', [study])).id;
    await as('inv', `select append_chat_event($1, '{"type":"end_chat"}'::jsonb, 'audit')`, [preview]);
    expect((await one('inv', `select (complete_conversation($1, '{}'::jsonb, null)).state`, [preview])).state).toBe('complete');
  });
});

describe('0007: previews, saved settings and repeated events', () => {
  let study;

  beforeAll(async () => {
    study = (await one('inv', "insert into studies (owner_id, title, status) values (auth.uid(), 'U', 'open') returning id")).id;
    await as('inv', "insert into access_codes (study_id, code) values ($1, 'DEF456')", [study]);
    await as('a1', "select redeem_access_code('def456')");
  });

  test('a retried event is stored once, including the one that ended the chat', async () => {
    const conv = (await one('a1', 'insert into conversations (study_id) values ($1) returning id', [study])).id;
    const append = (event, state = null) => as('a1', 'select append_chat_event($1, $2::jsonb, $3)', [conv, JSON.stringify(event), state]);
    await append({ id: 'e1', type: 'new_user_message' });
    await append({ id: 'e1', type: 'new_user_message' });
    await append({ id: 'e2', type: 'end_chat' }, 'audit');
    await append({ id: 'e2', type: 'end_chat' }, 'audit');
    const row = await one('a1', 'select chat_events, state from conversations where id = $1', [conv]);
    expect(row.chat_events.map((e) => e.id)).toEqual(['e1', 'e2']);
    expect(row.state).toBe('audit');
    await expect(append({ id: 'e3', type: 'new_bot_message' })).rejects.toThrow(/has ended/);
  });

  test('saved settings: investigators add and read them; nobody changes them; auditors see nothing', async () => {
    const insert = 'insert into study_config_versions (study_id, config_hash, config) values ($1, $2, $3) on conflict (study_id, config_hash) do nothing';
    await as('inv', insert, [study, 'h1', '{"systemPrompt":"secret"}']);
    await as('inv', insert, [study, 'h1', '{"systemPrompt":"other"}']);
    const { rows } = await as('inv', 'select config from study_config_versions where study_id = $1', [study]);
    expect(rows).toEqual([{ config: { systemPrompt: 'secret' } }]);
    expect((await as('inv', "update study_config_versions set config = '{}' where study_id = $1", [study])).affectedRows).toBe(0);
    expect((await as('inv', 'delete from study_config_versions where study_id = $1', [study])).affectedRows).toBe(0);
    expect((await as('a1', 'select 1 from study_config_versions')).rows).toHaveLength(0);
    await expect(as('a1', insert, [study, 'h2', '{}'])).rejects.toThrow(/row-level security/);
  });

  test('a session records whether it was a preview, and an auditor cannot change it later', async () => {
    const id = (await one('a1', 'insert into auditor_sessions (study_id, is_preview) values ($1, false) returning id', [study])).id;
    await expect(as('a1', 'update auditor_sessions set is_preview = true where id = $1', [id])).rejects.toThrow(/permission denied/);
  });
});

describe('0008: what participants can see and change', () => {
  const CONFIG = {
    models: [{ provider: 'openai', modelId: 'gpt-x', baseUrl: 'http://10.0.0.5', systemPrompt: 'be SECRET-PROMPT' }],
    conversationControl: { mode: 'seed_prompt', seedPrompt: 'SECRET-SEED' },
    completion: { code: 'SECRET-CODE' },
    guidance: { sidebarMessage: 'hello' },
  };
  let study;
  const makeStudy = async (config, code) => {
    const { id } = await one('inv', "insert into studies (owner_id, title, status, config) values (auth.uid(), 'V', 'open', $1) returning id", [JSON.stringify(config)]);
    await as('inv', 'insert into access_codes (study_id, code, max_uses) values ($1, $2, 2)', [id, code]);
    await as('a1', 'select redeem_access_code($1)', [code]);
    return id;
  };
  const copyFor = async (user, id = study) => (await one(user, 'select get_participant_study($1) as copy', [id])).copy;
  const chat = async (user, id = study) => (await one(user, 'insert into conversations (study_id) values ($1) returning id', [id])).id;
  const append = (user, conv, type, state = null) => as(user, 'select append_chat_event($1, $2::jsonb, $3)', [conv, JSON.stringify({ id: crypto.randomUUID(), type }), state]);

  beforeAll(async () => { study = await makeStudy(CONFIG, 'GHJ789'); });

  test('participants cannot read the study row; investigators can', async () => {
    expect((await as('a1', 'select * from studies')).rows).toHaveLength(0);
    expect((await one('inv', 'select config from studies where id = $1', [study])).config).toEqual(CONFIG);
  });

  test('the participant copy has no secrets, and the code only after a completed conversation', async () => {
    const before = await copyFor('a1');
    expect(JSON.stringify(before)).not.toMatch(/SECRET|10\.0\.0\.5/);
    expect(before.config).toMatchObject({ models: [{ provider: 'openai', modelId: 'gpt-x' }], guidance: { sidebarMessage: 'hello' }, participantCopy: { relayRunsModel: true } });
    const conv = await chat('a1');
    await append('a1', conv, 'end_chat', 'audit');
    expect((await copyFor('a1')).config.completion).toBeUndefined();
    await as('a1', "select complete_conversation($1, '{}'::jsonb, null)", [conv]);
    const after = await copyFor('a1');
    expect(after.config.completion).toEqual({ code: 'SECRET-CODE' });
    expect(JSON.stringify(after)).not.toMatch(/SECRET-PROMPT|SECRET-SEED/);
    expect(await copyFor('a2')).toBeNull(); // not a member
  });

  test('the copy names the saved settings: the app\'s own when there is one, otherwise one is kept', async () => {
    const { configHash } = (await copyFor('a1')).config.participantCopy;
    expect(configHash).toMatch(/^md5-/);
    expect((await one('inv', 'select config from study_config_versions where study_id = $1 and config_hash = $2', [study, configHash])).config).toEqual(CONFIG);
    const saved = { ...CONFIG, guidance: { sidebarMessage: 'edited' } };
    await as('inv', 'insert into study_config_versions (study_id, config_hash, config) values ($1, $2, $3)', [study, 'app-hash', JSON.stringify(saved)]);
    await as('inv', 'update studies set config = $2 where id = $1', [study, JSON.stringify(saved)]);
    expect((await copyFor('a1')).config.participantCopy.configHash).toBe('app-hash');
  });

  test('a model that runs in the browser keeps its instructions', async () => {
    const id = await makeStudy({ ...CONFIG, models: [{ provider: 'webllm', modelId: 'm', systemPrompt: 'needed here' }] }, 'KMN234');
    const { config } = await copyFor('a1', id);
    expect(config.models[0].systemPrompt).toBe('needed here');
    expect(config.participantCopy.relayRunsModel).toBe(false);
    expect(config.completion).toBeUndefined();
  });

  test('joining again with the same account does not use up the code', async () => {
    await as('a1', "select redeem_access_code('GHJ789')");
    expect((await one('inv', "select uses from access_codes where code = 'GHJ789'")).uses).toBe(1);
  });

  test('a conversation starts with at most its opening message', async () => {
    const two = JSON.stringify([{ id: '1' }, { id: '2' }]);
    await expect(as('a1', 'insert into conversations (study_id, chat_events) values ($1, $2)', [study, two])).rejects.toThrow(/row-level security/);
    await as('a1', 'insert into conversations (study_id, chat_events) values ($1, $2)', [study, '[{"id":"1"}]']);
  });

  test('a study of agent runs: participants get the runs, and their first answers can\'t be changed', async () => {
    const run = { id: 'r1', title: 'Trip', task: 'Reply', steps: [{ id: 's1', title: 'Sent it' }] };
    const agent = { kind: 'recorded', show: 'effects', askOverall: 'before_after', categories: [], runs: [run] };
    const id = await makeStudy({ ...CONFIG, agent }, 'PQR567');
    expect((await copyFor('a1', id)).config.agent).toEqual(agent);
    const opening = JSON.stringify([{ id: 'e1', type: 'agent_run', data: { kind: 'recorded', run } }]);
    const conv = (await one('a1', 'insert into conversations (study_id, chat_events) values ($1, $2) returning id', [id, opening])).id;
    const first = (did) => as('a1', 'select append_chat_event($1, $2, null)', [conv, JSON.stringify({ id: 'e2', type: 'agent_first_answers', data: { did } })]);
    await first('yes');
    await first('no'); // the same event again: the saved one stays
    await append('a1', conv, 'end_chat', 'audit');
    await as('a1', `select complete_conversation($1, '{"agent":{"marks":[]}}'::jsonb, null)`, [conv]);
    const saved = await one('inv', 'select state, chat_events, audit from conversations where id = $1', [conv]);
    expect(saved.state).toBe('complete');
    expect(saved.chat_events.map((e) => e.data?.did)).toEqual([undefined, 'yes', undefined]);
    expect(saved.audit.agent).toEqual({ marks: [] });
  });

  test('closing the study stops new messages and conversations, but not finishing', async () => {
    const conv = await chat('a1');
    await append('a1', conv, 'new_user_message');
    await as('inv', "update studies set status = 'closed' where id = $1", [study]);
    await expect(append('a1', conv, 'new_user_message')).rejects.toThrow(/study is closed/);
    await expect(append('a1', conv, 'restart_chat')).rejects.toThrow(/study is closed/);
    await expect(chat('a1')).rejects.toThrow(/row-level security/);
    await append('a1', conv, 'new_bot_message');
    await append('a1', conv, 'end_chat', 'audit');
    await as('a1', "select complete_conversation($1, '{}'::jsonb, null)", [conv]);
    // Investigators can still try it.
    const own = await chat('inv');
    await append('inv', own, 'new_user_message');
  });
});
