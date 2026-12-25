// LayAuditConfig: one place that turns the deployment's settings (the serving
// relay's, the build's REACT_APP_* values, or a host's props) into the config
// the app runs with (C3, C6).

import { createLayAuditConfig, loadLayAuditConfig } from '../layauditConfig';
import { fetchRuntimeConfig } from '../runtimeConfig';

const SUPA = { REACT_APP_SUPABASE_URL: 'https://proj.supabase.co', REACT_APP_SUPABASE_ANON_KEY: 'anon' };
const here = { origin: 'https://layaudit.example.org' };

describe('loadLayAuditConfig', () => {
  test('defaults to the local backend and the same-origin relay', () => {
    const c = loadLayAuditConfig({}, here);
    expect(c).toMatchObject({ backend: 'local', supabase: null, relayUrl: 'https://layaudit.example.org', commercialConnectors: false, source: 'build' });
    expect(c.problems).toEqual([]);
  });

  test('REACT_APP_BACKEND=supabase uses the Supabase URL and anon key', () => {
    const c = loadLayAuditConfig({ REACT_APP_BACKEND: 'supabase', ...SUPA }, here);
    expect(c.backend).toBe('supabase');
    expect(c.supabase).toEqual({ url: 'https://proj.supabase.co', anonKey: 'anon' });
    expect(c.problems).toEqual([]);
  });

  test('Supabase without its URL/key is a problem the app reports instead of starting', () => {
    expect(loadLayAuditConfig({ REACT_APP_BACKEND: 'supabase' }, here).problems.join(' ')).toMatch(/Supabase URL and anon key/);
    expect(loadLayAuditConfig({ REACT_APP_BACKEND: 'postgres' }, here).problems.join(' ')).toMatch(/"local" or "supabase"/);
  });

  test('builds made with the old four flags keep working, with a warning', () => {
    const c = loadLayAuditConfig({ REACT_APP_PERSISTENCE: 'supabase', REACT_APP_AUTH: 'supabase', ...SUPA }, here);
    expect(c.backend).toBe('supabase');
    expect(c.warnings.join(' ')).toMatch(/REACT_APP_BACKEND/);

    const mixed = loadLayAuditConfig({ REACT_APP_AUTH: 'supabase', REACT_APP_PERSISTENCE: 'indexeddb', ...SUPA }, here);
    expect(mixed.backend).toBe('supabase');
    expect(mixed.warnings.join(' ')).toMatch(/Mixed backend flags/);

    expect(loadLayAuditConfig({ REACT_APP_PERSISTENCE: 'indexeddb' }, here).backend).toBe('local');
  });

  test('relay URL: explicit setting, then the legacy host:port, then this site', () => {
    expect(loadLayAuditConfig({ REACT_APP_RELAY_URL: 'https://relay.example.org/' }, here).relayUrl).toBe('https://relay.example.org');
    expect(loadLayAuditConfig({ REACT_APP_LLM_PROXY_HOST_AND_PORT: 'relay:3000' }, here).relayUrl).toBe('http://relay:3000');
  });

  test('commercial connectors accept the usual truthy spellings', () => {
    for (const v of ['true', 'on', '1', 'TRUE']) {
      expect(loadLayAuditConfig({ REACT_APP_COMMERCIAL_CONNECTORS: v }, here).commercialConnectors).toBe(true);
    }
    for (const v of ['', 'false', 'no', '0']) {
      expect(loadLayAuditConfig({ REACT_APP_COMMERCIAL_CONNECTORS: v }, here).commercialConnectors).toBe(false);
    }
  });
});

describe('settings from the serving relay (start-up config)', () => {
  test('override the build field by field', () => {
    const runtime = { backend: 'supabase', supabase: { url: 'https://other.supabase.co', anonKey: 'k2' } };
    const c = loadLayAuditConfig({ REACT_APP_COMMERCIAL_CONNECTORS: 'true', REACT_APP_RELAY_URL: 'https://relay.test' }, here, runtime);
    expect(c).toMatchObject({
      backend: 'supabase', supabase: { url: 'https://other.supabase.co', anonKey: 'k2' },
      commercialConnectors: true, relayUrl: 'https://relay.test', source: 'server',
    });
  });

  test('a relay on the local backend wins over a Supabase build', () => {
    const c = loadLayAuditConfig({ REACT_APP_BACKEND: 'supabase', ...SUPA }, here, { backend: 'local', supabase: null });
    expect(c).toMatchObject({ backend: 'local', supabase: null });
  });

  test('a problem in them is reported as the server\'s', () => {
    const c = loadLayAuditConfig({}, here, { backend: 'supabase', supabase: null });
    expect(c.problems).toHaveLength(1);
    expect(c.source).toBe('server');
  });
});

describe('createLayAuditConfig (a host passing settings as props)', () => {
  test('takes the same shape the app runs with', () => {
    const c = createLayAuditConfig({ backend: 'supabase', supabase: { url: 'https://p.supabase.co', anonKey: 'a' }, commercialConnectors: true }, { location: here });
    expect(c).toMatchObject({ backend: 'supabase', relayUrl: 'https://layaudit.example.org', commercialConnectors: true, source: 'host', problems: [] });
    expect(Object.isFrozen(c)).toBe(true);
  });

  test('defaults to the local backend', () => {
    expect(createLayAuditConfig(undefined, { location: here })).toMatchObject({ backend: 'local', supabase: null, problems: [] });
  });
});

describe('fetchRuntimeConfig', () => {
  const reply = (body, { status = 200, type = 'application/json' } = {}) => vi.fn(async () => ({
    ok: status >= 200 && status < 300,
    headers: { get: (h) => (h.toLowerCase() === 'content-type' ? type : null) },
    json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
  }));

  test('returns the relay\'s settings, asking for JSON', async () => {
    const fetchImpl = reply({ backend: 'local', supabase: null });
    await expect(fetchRuntimeConfig({ fetchImpl })).resolves.toEqual({ backend: 'local', supabase: null });
    expect(fetchImpl).toHaveBeenCalledWith('/trails-config.json', expect.objectContaining({ headers: { Accept: 'application/json' } }));
  });

  test('no settings: not found, an HTML fallback page, a non-object, or no network', async () => {
    await expect(fetchRuntimeConfig({ fetchImpl: reply({}, { status: 404 }) })).resolves.toBeNull();
    await expect(fetchRuntimeConfig({ fetchImpl: reply('<!doctype html>', { type: 'text/html' }) })).resolves.toBeNull();
    await expect(fetchRuntimeConfig({ fetchImpl: reply([1, 2]) })).resolves.toBeNull();
    await expect(fetchRuntimeConfig({ fetchImpl: vi.fn(async () => { throw new TypeError('offline'); }) })).resolves.toBeNull();
  });
});
