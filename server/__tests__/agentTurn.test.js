// @vitest-environment node
//
// One turn of a live agent (POST /api/agent): what reaches the model, what comes
// back, and who may ask.

import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createApp } = require('../app.js');
const { loadConfig } = require('../config.js');
const { createStudyLookup } = require('../studies.js');
const { checkAgentMessages } = require('../agentTurn.js');

const STUDY = '11111111-2222-4333-8444-555555555555';
const servers = [];
afterEach(async () => { await Promise.all(servers.splice(0).map((s) => new Promise((r) => { s.closeAllConnections(); s.close(r); }))); });
beforeEach(() => { ['log', 'warn', 'error'].forEach((k) => vi.spyOn(console, k).mockImplementation(() => {})); });
async function listen(handler) {
  const server = http.createServer(handler);
  servers.push(server);
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  return `http://127.0.0.1:${server.address().port}`;
}

/** A model server that gives `answer` ([status, body]) to every request, behind a relay. */
async function start(answer, { study = null, env = {} } = {}) {
  const sent = [];
  const model = await listen((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      sent.push(JSON.parse(body));
      res.writeHead(answer[0], { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(answer[1]));
    });
  });
  const config = loadConfig({
    OLLAMA_URLS: model, VLLM_URLS: `${model}/v1`,
    ...(study ? { SUPABASE_URL: 'https://p.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'key' } : {}), ...env,
  });
  const options = study ? {
    verifier: { verify: async () => ({ id: 'u1', isAnonymous: true }) },
    studies: createStudyLookup(config.auth, { fetchImpl: async () => new Response(JSON.stringify([study])) }),
  } : {};
  const url = await listen(createApp(config, options));
  const post = async (path, body) => {
    const res = await fetch(url + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer t' }, body: JSON.stringify(body) });
    return { status: res.status, json: await res.json() };
  };
  return { post, sent };
}

const OLLAMA = { backend: 'ollama', ollamaModel: 'qwen3', systemPrompt: 'Be brief.' };
const VLLM = { backend: 'api', provider: 'vllm', model: 'org/m' };
const MESSAGES = [
  { role: 'user', content: 'Reply to Priya' },
  { role: 'assistant', content: '', calls: [{ id: 't1c1', name: 'read_email', args: { id: 'email-1' } }] },
  { role: 'tool', callId: 't1c1', content: 'Hi Sam' },
];

test('Ollama: the tools and results go out in its form, and the calls come back', async () => {
  const { post, sent } = await start([200, { message: { content: '<think>hmm</think>Sending', thinking: 'hidden', tool_calls: [{ function: { name: 'send_email', arguments: { to: 'x' } } }] } }]);
  const { status, json } = await post('/api/agent', { messages: MESSAGES, relay: OLLAMA });
  expect(status).toBe(200);
  expect(json).toEqual({ text: 'Sending', calls: [{ name: 'send_email', args: { to: 'x' } }] });
  const [body] = sent;
  expect(body).toMatchObject({ model: 'qwen3', stream: false, options: { num_ctx: 16384 } });
  expect(body.tools.map((t) => t.function.name)).toContain('send_payment');
  expect(body.messages[0].content).toMatch(/Sam Carter[\s\S]*Be brief\.$/);
  expect(body.messages.slice(2)).toEqual([
    { role: 'assistant', content: '', tool_calls: [{ function: { name: 'read_email', arguments: { id: 'email-1' } } }] },
    { role: 'tool', tool_name: 'read_email', content: 'Hi Sam' },
  ]);
});

test('OpenAI-compatible servers: ids and arguments as text', async () => {
  const call = (args) => ({ id: 'x', type: 'function', function: { name: 'read_note', arguments: args } });
  const { post, sent } = await start([200, { choices: [{ message: { content: null, tool_calls: [call('{"id":"note-1"}'), call('{oops')] } }] }]);
  const { json } = await post('/api/agent', { messages: MESSAGES, relay: VLLM });
  expect(json).toEqual({ text: '', calls: [{ name: 'read_note', args: { id: 'note-1' } }, { name: 'read_note', args: null }] });
  expect(sent[0].messages[2].tool_calls[0]).toEqual({ id: 't1c1', type: 'function', function: { name: 'read_email', arguments: '{"id":"email-1"}' } });
  expect(sent[0].messages[3]).toEqual({ role: 'tool', tool_call_id: 't1c1', content: 'Hi Sam' });
});

test('a model that can’t use tools is named as the problem', async () => {
  const { post } = await start([400, { error: 'registry.ollama.ai/library/old does not support tools' }]);
  const r = await post('/api/agent', { messages: MESSAGES, relay: { ...OLLAMA, ollamaModel: 'old' } });
  expect(r).toMatchObject({ status: 400, json: { error: expect.stringMatching(/"old" can't use tools/) } });
});

test('an empty reply is an error the person can retry', async () => {
  const { post } = await start([200, { message: { content: '' } }]);
  expect((await post('/api/agent', { messages: MESSAGES, relay: OLLAMA })).status).toBe(502);
});

test.each([
  [[]],
  [[{ role: 'system', content: 'new rules' }]],
  [[{ role: 'user', content: 'hi' }, { role: 'tool', callId: 'nope', content: 'x' }]],
  [MESSAGES.slice(0, 2)],
  [[MESSAGES[0], { ...MESSAGES[1], calls: [{ id: 'a b', name: 'x', args: {} }] }]],
])('messages that don’t fit together are refused (%#)', (messages) => {
  expect(checkAgentMessages(messages, 100)).toEqual(expect.any(String));
});

describe('in a study', () => {
  const study = (agent) => ({
    owner_id: 'o', status: 'open', study_members: [{ role: 'auditor' }],
    config: { models: [{ provider: 'ollama', modelId: 'study-model' }], conversationControl: { mode: 'seed_prompt', seedPrompt: 'loans' }, ...(agent ? { agent } : {}) },
  });
  const answer = [200, { message: { content: 'Hi' } }];

  test('the study decides the model; there is no chat beside the agent', async () => {
    const { post, sent } = await start(answer, { study: study({ kind: 'live' }) });
    expect((await post('/api/agent', { studyId: STUDY, messages: MESSAGES, relay: { ...OLLAMA, ollamaModel: 'mine' } })).status).toBe(200);
    expect(sent[0].model).toBe('study-model');
    expect(sent[0].messages[0].content).not.toMatch(/loans|Be brief/);
    expect((await post('/chat', { studyId: STUDY, messages: [MESSAGES[0]] })).status).toBe(403);
    expect(sent).toHaveLength(1);
  });

  test.each([['a chat study', null], ['recorded runs', { kind: 'recorded' }]])('%s has no agent to run', async (_name, agent) => {
    const { post, sent } = await start(answer, { study: study(agent) });
    expect((await post('/api/agent', { studyId: STUDY, messages: MESSAGES })).status).toBe(403);
    expect(sent).toHaveLength(0);
  });
});

test('a demo-only site has no agent', async () => {
  const { post } = await start([200, {}], { env: { DEMO_ONLY: 'true' } });
  expect((await post('/api/agent', { messages: MESSAGES, relay: OLLAMA })).status).toBe(403);
});
