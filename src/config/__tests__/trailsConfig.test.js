// TrailsConfig: one place that turns the build's REACT_APP_* values into the
// deployment's settings (C3).

import { loadTrailsConfig } from '../trailsConfig';

const SUPA = { REACT_APP_SUPABASE_URL: 'https://proj.supabase.co', REACT_APP_SUPABASE_ANON_KEY: 'anon' };
const here = { origin: 'https://trails.example.org' };

describe('loadTrailsConfig', () => {
  test('defaults to the local backend and the same-origin relay', () => {
    const c = loadTrailsConfig({}, here);
    expect(c).toMatchObject({ backend: 'local', supabase: null, relayUrl: 'https://trails.example.org', commercialConnectors: false });
    expect(c.problems).toEqual([]);
  });

  test('REACT_APP_BACKEND=supabase uses the Supabase URL and anon key', () => {
    const c = loadTrailsConfig({ REACT_APP_BACKEND: 'supabase', ...SUPA }, here);
    expect(c.backend).toBe('supabase');
    expect(c.supabase).toEqual({ url: 'https://proj.supabase.co', anonKey: 'anon' });
    expect(c.problems).toEqual([]);
  });

  test('Supabase without its URL/key is a problem the app reports instead of starting', () => {
    expect(loadTrailsConfig({ REACT_APP_BACKEND: 'supabase' }, here).problems.join(' ')).toMatch(/REACT_APP_SUPABASE_URL/);
    expect(loadTrailsConfig({ REACT_APP_BACKEND: 'postgres' }, here).problems.join(' ')).toMatch(/"local" or "supabase"/);
  });

  test('builds made with the old four flags keep working, with a warning', () => {
    const c = loadTrailsConfig({ REACT_APP_PERSISTENCE: 'supabase', REACT_APP_AUTH: 'supabase', ...SUPA }, here);
    expect(c.backend).toBe('supabase');
    expect(c.warnings.join(' ')).toMatch(/REACT_APP_BACKEND/);

    const mixed = loadTrailsConfig({ REACT_APP_AUTH: 'supabase', REACT_APP_PERSISTENCE: 'indexeddb', ...SUPA }, here);
    expect(mixed.backend).toBe('supabase');
    expect(mixed.warnings.join(' ')).toMatch(/Mixed backend flags/);

    expect(loadTrailsConfig({ REACT_APP_PERSISTENCE: 'indexeddb' }, here).backend).toBe('local');
  });

  test('relay URL: explicit setting, then the legacy host:port, then this site', () => {
    expect(loadTrailsConfig({ REACT_APP_RELAY_URL: 'https://relay.example.org/' }, here).relayUrl).toBe('https://relay.example.org');
    expect(loadTrailsConfig({ REACT_APP_LLM_PROXY_HOST_AND_PORT: 'relay:3000' }, here).relayUrl).toBe('http://relay:3000');
  });

  test('commercial connectors accept the usual truthy spellings', () => {
    for (const v of ['true', 'on', '1', 'TRUE']) {
      expect(loadTrailsConfig({ REACT_APP_COMMERCIAL_CONNECTORS: v }, here).commercialConnectors).toBe(true);
    }
    for (const v of ['', 'false', 'no', '0']) {
      expect(loadTrailsConfig({ REACT_APP_COMMERCIAL_CONNECTORS: v }, here).commercialConnectors).toBe(false);
    }
  });
});
