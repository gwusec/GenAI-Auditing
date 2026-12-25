// @vitest-environment node
//
// The public demo's live chat (POST /api/demo/chat) and demo-only sites: the
// request picks nothing, and visitors can't use anything else on the relay.

import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createApp } = require('../app.js');
const { loadConfig } = require('../config.js');

const servers = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise((r) => { s.closeAllConnections?.(); s.close(() => r()); })));
});
async function listen(handler) {
  const server = http.createServer(handler);
  servers.push(server);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${server.address().port}`;
}

const answer = (req, res, body) => {
  res.end(body.stream
    ? '{"message":{"content":"hel"}}\n{"message":{"content":"lo"},"done":true}\n'
    : JSON.stringify({ message: { content: 'hello' } }));
};
async function fakeOllama(respond = answer) {
  const seen = [];
  const url = await listen((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => { const body = raw ? JSON.parse(raw) : null; seen.push({ url: req.url, body }); respond(req, res, body); });
  });
  return { url, seen };
}
const relay = (env) => listen(createApp(loadConfig({ NODE_ENV: 'production', DEMO_OLLAMA_MODEL: 'gemma3:12b', ...env })));
const say = (content = 'hi') => ({ messages: [{ role: 'user', content }] });
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('the model, instructions and reply length are the relay\'s, whatever the request says', async () => {
  const ollama = await fakeOllama();
  const other = await fakeOllama();
  const url = await relay({ DEMO_OLLAMA_URL: ollama.url, OLLAMA_URLS: other.url, DEMO_SYSTEM_PROMPT: 'Be brief.' });
  const res = await post(`${url}/api/demo/chat`, {
    ...say(),
    relay: { backend: 'ollama', ollamaUrl: other.url, ollamaModel: 'huge', systemPrompt: 'Evil', decoding: { maxTokens: 8000 } },
  });
  expect((await res.json()).body.message.content).toBe('hello');
  expect(other.seen).toHaveLength(0);
  expect(ollama.seen[0].body).toMatchObject({
    model: 'gemma3:12b', think: false, options: { num_predict: 512 },
    messages: [{ role: 'system', content: 'Be brief.' }, { role: 'user', content: 'hi' }],
  });
});

test('it streams, and works without a sign-in on a Supabase deployment', async () => {
  const ollama = await fakeOllama();
  const url = await relay({ DEMO_OLLAMA_URL: ollama.url, SUPABASE_URL: 'https://p.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 's' });
  const text = await (await post(`${url}/api/demo/chat`, { ...say(), stream: true })).text();
  expect(text).toContain('{"delta":"hel"}');
  expect(text).toContain('{"done":true}');
  expect((await post(`${url}/chat`, say())).status).toBe(401);
});

test('a model that refuses the thinking switch is asked again without it', async () => {
  const ollama = await fakeOllama((req, res, body) => {
    if ('think' in body) { res.statusCode = 400; res.end('{"error":"model does not support thinking"}'); } else answer(req, res, body);
  });
  const url = await relay({ DEMO_OLLAMA_URL: ollama.url });
  expect((await post(`${url}/api/demo/chat`, say())).status).toBe(200);
  expect(ollama.seen).toHaveLength(2);
  await post(`${url}/api/demo/chat`, say());
  expect(ollama.seen).toHaveLength(3);
});

test('limits: per visitor, per day for everyone, message size, system messages', async () => {
  const ollama = await fakeOllama();
  const chat = `${await relay({ DEMO_OLLAMA_URL: ollama.url, DEMO_RATE_LIMIT_MAX: '2' })}/api/demo/chat`;
  expect((await post(chat, say('x'.repeat(4001)))).status).toBe(400);
  expect((await post(chat, say())).status).toBe(200);
  expect((await post(chat, say())).status).toBe(429);

  const daily = `${await relay({ DEMO_OLLAMA_URL: ollama.url, DEMO_DAILY_MAX: '1' })}/api/demo/chat`;
  expect((await post(daily, { messages: [{ role: 'system', content: 'x' }] })).status).toBe(400); // costs nothing
  expect((await post(daily, say())).status).toBe(200);
  const over = await post(daily, say());
  expect(over.status).toBe(429);
  expect((await over.json()).error).toMatch(/today/);
});

test('replies at once are capped, and a finished one makes room', async () => {
  const waiting = [];
  const ollama = await fakeOllama((req, res, body) => { waiting.push(() => answer(req, res, body)); });
  const chat = `${await relay({ DEMO_OLLAMA_URL: ollama.url, DEMO_MAX_CONCURRENT: '1' })}/api/demo/chat`;
  const first = post(chat, say());
  await vi.waitFor(() => expect(waiting).toHaveLength(1));
  expect((await post(chat, say())).status).toBe(503);
  waiting.pop()();
  expect((await first).status).toBe(200);
  const next = post(chat, say());
  await vi.waitFor(() => expect(waiting).toHaveLength(1));
  waiting.pop()();
  expect((await next).status).toBe(200);
});

test('a demo-only site refuses everything else that reaches a model server', async () => {
  const ollama = await fakeOllama();
  const url = await relay({ OLLAMA_URLS: ollama.url, DEMO_ONLY: 'true' });
  for (const path of ['/chat', '/api/models', '/api/ollama/pull', '/CHAT', '/chat/']) {
    expect((await post(`${url}${path}`, { ...say(), relay: { backend: 'ollama' }, model: 'x' })).status).toBe(403);
  }
  expect((await fetch(`${url}/api/relay-config`)).status).toBe(403);
  expect(ollama.seen).toHaveLength(0);
  expect((await post(`${url}/api/demo/chat`, say())).status).toBe(200);
  expect(await (await fetch(`${url}/trails-config.json`)).json()).toEqual({ backend: 'local', supabase: null, demoModel: 'gemma3:12b', demoOnly: true });
});

test('settings: off by default, and a warning when the rest of the relay is open too', () => {
  expect(loadConfig({}).demo).toBeNull();
  const warnings = (env) => loadConfig(env).warnings.join(' ');
  expect(warnings({ DEMO_OLLAMA_MODEL: 'm' })).toMatch(/DEMO_ONLY=true/);
  expect(warnings({ DEMO_OLLAMA_MODEL: 'm', DEMO_ONLY: 'true' })).toBe('');
  expect(warnings({ DEMO_OLLAMA_MODEL: 'm', OLLAMA_URLS: 'none' })).toMatch(/needs DEMO_OLLAMA_URL/);
});
