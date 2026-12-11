// @vitest-environment node
//
// The deployment settings the relay hands the browser app at start-up
// (GET /trails-config.json): one image serves the local or the Supabase backend,
// and the relay's sign-in checks always match what the browser was told.

import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createApp } = require('../app.js');
const { loadConfig } = require('../config.js');

const SUPA = { SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_ANON_KEY: 'anon' };

describe('loadConfig: backend and browser settings', () => {
  test('no Supabase settings: the local backend, no sign-in checks', () => {
    const c = loadConfig({});
    expect(c.browser).toEqual({ backend: 'local', supabase: null });
    expect(c.auth).toBeNull();
    expect(c.warnings).toEqual([]);
  });

  test('a Supabase URL and key select Supabase, and the browser gets the public values', () => {
    const c = loadConfig(SUPA);
    expect(c.browser).toEqual({ backend: 'supabase', supabase: { url: 'https://proj.supabase.co', anonKey: 'anon' } });
    expect(c.auth).toMatchObject({ kind: 'supabase', url: 'https://proj.supabase.co' });
  });

  test('SUPABASE_PUBLIC_URL is what browsers use; SUPABASE_URL is where the relay checks sign-ins', () => {
    const c = loadConfig({ ...SUPA, SUPABASE_URL: 'http://host.docker.internal:8000', SUPABASE_PUBLIC_URL: 'http://localhost:8000' });
    expect(c.browser.supabase.url).toBe('http://localhost:8000');
    expect(c.supabaseBrowserUrl).toBe('http://localhost:8000');
    expect(c.auth.url).toBe('http://host.docker.internal:8000');
  });

  test('TRAILS_BACKEND=local ignores Supabase settings, with a warning', () => {
    const c = loadConfig({ ...SUPA, TRAILS_BACKEND: 'local' });
    expect(c.browser).toEqual({ backend: 'local', supabase: null });
    expect(c.auth).toBeNull();
    expect(c.supabaseBrowserUrl).toBeNull();
    expect(c.warnings.join(' ')).toMatch(/ignoring the Supabase settings/);
  });

  test('TRAILS_BACKEND=supabase without a URL and key is reported, and the browser is told', () => {
    const c = loadConfig({ TRAILS_BACKEND: 'supabase' });
    expect(c.browser).toEqual({ backend: 'supabase', supabase: null });
    expect(c.warnings.join(' ')).toMatch(/needs SUPABASE_URL and SUPABASE_ANON_KEY/);
  });

  test('an unknown backend is passed on (the app reports it) and sign-in checks stay on', () => {
    const c = loadConfig({ ...SUPA, TRAILS_BACKEND: 'postgres' });
    expect(c.browser.backend).toBe('postgres');
    expect(c.auth).not.toBeNull();
    expect(c.warnings.join(' ')).toMatch(/"local" or "supabase"/);
  });

  test('COMMERCIAL_CONNECTORS is only passed on when set', () => {
    expect('commercialConnectors' in loadConfig({}).browser).toBe(false);
    expect(loadConfig({ COMMERCIAL_CONNECTORS: 'true' }).browser.commercialConnectors).toBe(true);
    expect(loadConfig({ COMMERCIAL_CONNECTORS: 'false' }).browser.commercialConnectors).toBe(false);
  });

  test('settings left empty (as docker-compose passes them) get their defaults', () => {
    const empty = Object.fromEntries(['OLLAMA_URLS', 'VLLM_URLS', 'ALLOW_OLLAMA_PULL', 'COMMERCIAL_CONNECTORS', 'TRAILS_BACKEND',
      'SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_PUBLIC_URL', 'TRUST_PROXY', 'CSP_MODE', 'ALLOWED_ORIGINS',
      'CHAT_RATE_LIMIT_MAX', 'BODY_SIZE_LIMIT', 'ALLOW_CLIENT_API_KEYS'].map((k) => [k, '']));
    const c = loadConfig(empty);
    const d = loadConfig({});
    for (const key of ['ollamaUrls', 'vllmUrls', 'allowOllamaPull', 'browser', 'auth', 'trustProxy', 'csp', 'cors', 'limits', 'bodySizeLimit', 'allowClientApiKeys']) {
      expect(c[key]).toEqual(d[key]);
    }
    expect(c.warnings).toEqual([]);
  });

  test('the browser settings never carry a provider key', () => {
    const c = loadConfig({ ...SUPA, OPENAI_API_KEY: 'sk-secret', VLLM_API_KEY: 'v-secret', COMMERCIAL_CONNECTORS: 'true' });
    expect(JSON.stringify(c.browser)).not.toMatch(/secret/);
  });
});

describe('GET /trails-config.json', () => {
  let server;
  afterEach(() => new Promise((r) => (server ? server.close(() => r()) : r())));

  async function get(env) {
    server = http.createServer(createApp(loadConfig({ NODE_ENV: 'production', ...env })));
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    return fetch(`http://127.0.0.1:${server.address().port}/trails-config.json`);
  }

  test('serves the browser settings as uncached JSON, with or without a built app', async () => {
    const res = await get({ ...SUPA, COMMERCIAL_CONNECTORS: 'on' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/application\/json/);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      backend: 'supabase',
      supabase: { url: 'https://proj.supabase.co', anonKey: 'anon' },
      commercialConnectors: true,
    });
  });
});
