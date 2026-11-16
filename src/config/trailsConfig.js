// TrailsConfig — how this deployment of TRAILS is set up. Read once at start-up
// and passed down; nothing else in the app reads REACT_APP_* flags. (When TRAILS
// is embedded as a package, the host passes this object instead; see C6.)

/**
 * @typedef {Object} TrailsConfig
 * @property {'local'|'supabase'} backend where accounts, studies and data live:
 *   `local` = this browser only (one machine, e.g. a lab kiosk); `supabase` =
 *   shared Postgres for multi-participant studies.
 * @property {{url: string, anonKey: string}|null} supabase
 * @property {string} relayUrl base URL of the TRAILS relay (default: this site)
 * @property {boolean} commercialConnectors offer OpenAI / Anthropic / Gemini / vLLM
 *   in the study editor (self-hosted deployments)
 * @property {string[]} problems configuration errors; the app shows them instead of starting
 * @property {string[]} warnings
 */

const truthy = (v) => ['true', 'on', '1', 'yes'].includes(String(v || '').trim().toLowerCase());

/**
 * @param {Record<string, string|undefined>} env the build's REACT_APP_* values
 * @param {{origin?: string}} [location] for the default relay URL
 * @returns {TrailsConfig}
 */
export function loadTrailsConfig(env = {}, location = (typeof window !== 'undefined' ? window.location : {})) {
  const problems = [];
  const warnings = [];

  const supabaseUrl = String(env.REACT_APP_SUPABASE_URL || '').trim();
  const supabaseAnonKey = String(env.REACT_APP_SUPABASE_ANON_KEY || '').trim();

  // One switch. Builds made before it existed set four separate flags; any of
  // them asking for Supabase still selects the Supabase backend.
  let backend = String(env.REACT_APP_BACKEND || '').trim().toLowerCase();
  if (!backend) {
    const legacy = ['REACT_APP_PERSISTENCE', 'REACT_APP_AUTH', 'REACT_APP_STUDIES', 'REACT_APP_SESSIONS']
      .filter((k) => env[k])
      .map((k) => [k, String(env[k]).trim().toLowerCase()]);
    const wantsSupabase = legacy.filter(([, v]) => v === 'supabase');
    backend = wantsSupabase.length ? 'supabase' : 'local';
    if (legacy.length) {
      warnings.push('REACT_APP_PERSISTENCE / _AUTH / _STUDIES / _SESSIONS are replaced by REACT_APP_BACKEND=local|supabase.');
    }
    if (wantsSupabase.length && wantsSupabase.length < legacy.length) {
      warnings.push('Mixed backend flags: using Supabase for everything (mixing local and Supabase is no longer supported).');
    }
  }
  if (backend === 'indexeddb' || backend === 'mock') backend = 'local';
  if (backend !== 'local' && backend !== 'supabase') {
    problems.push(`REACT_APP_BACKEND must be "local" or "supabase" (got "${backend}").`);
  }
  if (backend === 'supabase' && !(supabaseUrl && supabaseAnonKey)) {
    problems.push('REACT_APP_BACKEND=supabase needs REACT_APP_SUPABASE_URL and REACT_APP_SUPABASE_ANON_KEY.');
  }

  const relayUrl = String(env.REACT_APP_RELAY_URL || '').trim()
    || (env.REACT_APP_LLM_PROXY_HOST_AND_PORT ? `http://${env.REACT_APP_LLM_PROXY_HOST_AND_PORT}` : '')
    || location.origin
    || '';

  return Object.freeze({
    backend,
    supabase: backend === 'supabase' && supabaseUrl && supabaseAnonKey
      ? Object.freeze({ url: supabaseUrl, anonKey: supabaseAnonKey })
      : null,
    relayUrl: relayUrl.replace(/\/+$/, ''),
    commercialConnectors: truthy(env.REACT_APP_COMMERCIAL_CONNECTORS),
    problems,
    warnings,
  });
}

export default loadTrailsConfig;
