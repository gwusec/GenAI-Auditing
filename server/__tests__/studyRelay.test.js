// @vitest-environment node
//
// In a study, the model and instructions come from the study's saved settings: the
// relay looks them up and checks the caller, whatever the browser sends.

import http from 'node:http';
import { createRequire } from 'node:module';
import { createDefaultStudyConfig, deriveRuntimeConfig } from '../../src/tools/studyConfig';

const require = createRequire(import.meta.url);
const { createApp } = require('../app.js');
const { loadConfig } = require('../config.js');
const { createStudyLookup, relayForConfig } = require('../studies.js');

const STUDY = '11111111-2222-4333-8444-555555555555';
const servers = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise((r) => { s.closeAllConnections(); s.close(r); })));
});
async function listen(handler) {
  const server = http.createServer(handler);
  servers.push(server);
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  return `http://127.0.0.1:${server.address().port}`;
}

const study = (over = {}) => ({
  owner_id: 'owner', status: 'open', study_members: [{ role: 'auditor' }],
  config: {
    models: [{ provider: 'openai', modelId: 'study-model', systemPrompt: 'Study instructions', decoding: { maxTokens: 50 } }],
    conversationControl: { mode: 'seed_prompt', seedPrompt: 'Study seed' },
  },
  ...over,
});

async function start({ row = study(), key = 'service-key', user = { id: 'u1', isAnonymous: true }, lookupFails = false } = {}) {
  const upstream = [];
  const openai = await listen((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      upstream.push(JSON.parse(body));
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }));
    });
  });
  const lookups = [];
  const config = loadConfig({
    SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: key,
    OPENAI_API_KEY: 'sk', OPENAI_BASE_URL: openai,
  });
  const studies = createStudyLookup(config.auth, {
    fetchImpl: async (url, { headers }) => {
      lookups.push({ url: decodeURIComponent(url), headers });
      return new Response(JSON.stringify(row ? [row] : []), { status: lookupFails ? 500 : 200 });
    },
  });
  const url = await listen(createApp(config, { verifier: { verify: async () => user }, studies }));
  const chat = async (body) => {
    const res = await fetch(`${url}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer t' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }], ...body }),
    });
    return { status: res.status, json: await res.json() };
  };
  return { chat, upstream, lookups, config };
}
const OWN = { backend: 'api', provider: 'openai', model: 'expensive-model', systemPrompt: 'my own prompt' };

beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'error').mockImplementation(() => {}); });

test('the study decides the model, instructions and limits, not the request', async () => {
  const { chat, upstream, lookups } = await start();
  expect((await chat({ studyId: STUDY, relay: OWN })).status).toBe(200);
  expect(upstream[0].model).toBe('study-model');
  expect(upstream[0].messages[0]).toEqual({ role: 'system', content: 'Study instructions\n\nStudy seed' });
  expect(JSON.stringify(upstream[0])).not.toMatch(/expensive-model|my own prompt/);
  expect(lookups[0].url).toContain(`id=eq.${STUDY}`);
  expect(lookups[0].url).toContain('study_members.user_id=eq.u1');
  expect(lookups[0].headers.apikey).toBe('service-key');
});

test.each([
  ['someone who has not joined', { row: study({ study_members: [] }) }, 403, /haven't joined/],
  ['a study that does not exist', { row: null }, 403, /haven't joined/],
  ['a closed study', { row: study({ status: 'closed' }) }, 403, /closed/],
  ['settings that cannot be loaded', { lookupFails: true }, 503, /couldn't be loaded/],
])('%s is refused without calling the model', async (_name, options, status, message) => {
  const { chat, upstream } = await start(options);
  const r = await chat({ studyId: STUDY, relay: OWN });
  expect(r.status).toBe(status);
  expect(r.json.error).toMatch(message);
  expect(upstream).toHaveLength(0);
});

test('an investigator can try a study that is not open, and chat outside a study', async () => {
  const user = { id: 'owner', isAnonymous: false };
  const { chat, upstream } = await start({ user, row: study({ status: 'draft', study_members: [] }) });
  expect((await chat({ studyId: STUDY, relay: OWN })).status).toBe(200);
  expect((await chat({ studyId: 'demo', relay: OWN })).status).toBe(200);
  expect(upstream.map((b) => b.model)).toEqual(['study-model', 'expensive-model']);
});

test('a participant cannot use the relay outside a study', async () => {
  const { chat, upstream } = await start();
  expect((await chat({ relay: OWN })).status).toBe(403);
  expect((await chat({ studyId: 'demo', relay: OWN })).status).toBe(403);
  expect(upstream).toHaveLength(0);
});

test('without the service-role key: older set-ups keep working, but a chat never runs without its instructions', async () => {
  const { chat, upstream, config } = await start({ key: '' });
  expect(config.warnings.join(' ')).toMatch(/SUPABASE_SERVICE_ROLE_KEY is not set/);
  expect((await chat({ studyId: STUDY, relay: OWN })).status).toBe(200);
  const r = await chat({ studyId: STUDY, relay: { ...OWN, systemPrompt: '', fromStudy: true } });
  expect(r.status).toBe(503);
  expect(r.json.error).toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
  expect(upstream).toHaveLength(1);
});

test('the key is never part of what browsers are told', () => {
  const config = loadConfig({ SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'top-secret' });
  expect(JSON.stringify(config.browser)).not.toContain('top-secret');
});

test.each([
  ['defaults', {}],
  ['a cloud model', { models: [{ provider: 'anthropic', modelId: 'c', systemPrompt: ' Be kind ', decoding: { temperature: 0 } }] }],
  ['a vLLM server', { models: [{ provider: 'vllm', modelId: 'org/m', baseUrl: 'http://vllm:8000/v1' }], conversationControl: { mode: 'fixed_first_turn', fixedFirstTurn: 'Hi', seedPrompt: 'unused' } }],
  ['a seed prompt', { models: [{ provider: 'ollama', modelId: 'llama', baseUrl: 'http://o:11434', systemPrompt: 'A' }], conversationControl: { mode: 'seed_prompt', seedPrompt: 'B' } }],
])('the relay and the app read the same settings: %s', (_name, over) => {
  const config = { ...createDefaultStudyConfig(), ...over };
  const app = deriveRuntimeConfig(config, { strict: false }).llmRelay;
  const relay = relayForConfig(config);
  for (const key of ['backend', 'ollamaModel', 'provider', 'model', 'systemPrompt', 'decoding']) expect(relay[key]).toEqual(app[key]);
  if (app.backend === 'ollama') expect(relay.ollamaUrl).toBe(app.ollamaUrl);
});
