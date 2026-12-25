// LayAuditConfig — how this deployment of LayAudit is set up, decided once at
// start-up and passed down; nothing else in the app reads deployment settings.
//
// Where the settings come from:
//   - the app served by the relay (Docker, `node server/server.js`): the relay's
//     /trails-config.json (runtimeConfig.js), so one build serves any backend;
//   - the Vite dev server or a static host without that file: the build's
//     REACT_APP_* values;
//   - LayAudit embedded as a package: the host's `config` prop (LayAuditApp).

/**
 * @typedef {Object} LayAuditConfig
 * @property {'local'|'supabase'} backend where accounts, studies and data live:
 *   `local` = this browser only (one machine, e.g. a lab kiosk); `supabase` =
 *   shared Postgres for multi-participant studies.
 * @property {{url: string, anonKey: string}|null} supabase
 * @property {string} relayUrl base URL of the LayAudit relay (default: this site)
 * @property {boolean} commercialConnectors offer OpenAI / Anthropic / Gemini / vLLM
 *   in the study editor (self-hosted deployments)
 * @property {string|null} demoModel the model the relay offers the public demo's live chat
 * @property {boolean} demoOnly this site offers the demo and nothing else
 * @property {string[]} problems configuration errors; the app shows them instead of starting
 * @property {string[]} warnings
 * @property {'server'|'build'|'host'} source where the settings came from (for
 *   telling an operator where to fix a problem)
 */

/**
 * What a deployment or host may set; every field is optional.
 * @typedef {Object} LayAuditSettings
 * @property {string} [backend] 'local' (default) or 'supabase'
 * @property {{url?: string, anonKey?: string}|null} [supabase]
 * @property {string} [relayUrl]
 * @property {boolean|string} [commercialConnectors]
 * @property {string} [demoModel]
 * @property {boolean|string} [demoOnly]
 */

const truthy = (v) => v === true || ['true', 'on', '1', 'yes'].includes(String(v ?? '').trim().toLowerCase());
const text = (v) => String(v ?? '').trim();
const defaultLocation = () => (typeof window !== 'undefined' ? window.location : {});

/**
 * Check and complete a deployment's settings.
 * @param {LayAuditSettings} [settings]
 * @param {{location?: {origin?: string}, warnings?: string[], source?: string}} [options]
 *   location gives the default relay URL (this site)
 * @returns {LayAuditConfig}
 */
export function createLayAuditConfig(settings = {}, { location = defaultLocation(), warnings = [], source = 'host' } = {}) {
  const problems = [];
  let backend = text(settings.backend).toLowerCase() || 'local';
  if (backend === 'indexeddb' || backend === 'mock') backend = 'local';
  if (backend !== 'local' && backend !== 'supabase') {
    problems.push(`The backend must be "local" or "supabase" (got "${backend}").`);
  }

  const supabaseUrl = text(settings.supabase?.url);
  const supabaseAnonKey = text(settings.supabase?.anonKey);
  if (backend === 'supabase' && !(supabaseUrl && supabaseAnonKey)) {
    problems.push('The Supabase backend needs the Supabase URL and anon key.');
  }

  const relayUrl = text(settings.relayUrl) || location.origin || '';

  return Object.freeze({
    backend,
    supabase: backend === 'supabase' && supabaseUrl && supabaseAnonKey
      ? Object.freeze({ url: supabaseUrl, anonKey: supabaseAnonKey })
      : null,
    relayUrl: relayUrl.replace(/\/+$/, ''),
    commercialConnectors: truthy(settings.commercialConnectors),
    demoModel: text(settings.demoModel) || null,
    demoOnly: truthy(settings.demoOnly),
    problems: Object.freeze(problems),
    warnings: Object.freeze([...warnings]),
    source,
  });
}

/**
 * A build's REACT_APP_* values as settings (plus warnings about old flags).
 * @param {Record<string, string|undefined>} env
 * @returns {{settings: LayAuditSettings, warnings: string[]}}
 */
export function settingsFromEnv(env = {}) {
  const warnings = [];

  // One switch. Builds made before it existed set four separate flags; any of
  // them asking for Supabase still selects the Supabase backend.
  let backend = text(env.REACT_APP_BACKEND).toLowerCase();
  if (!backend) {
    const legacy = ['REACT_APP_PERSISTENCE', 'REACT_APP_AUTH', 'REACT_APP_STUDIES', 'REACT_APP_SESSIONS']
      .filter((k) => env[k])
      .map((k) => [k, text(env[k]).toLowerCase()]);
    const wantsSupabase = legacy.filter(([, v]) => v === 'supabase');
    backend = wantsSupabase.length ? 'supabase' : 'local';
    if (legacy.length) {
      warnings.push('REACT_APP_PERSISTENCE / _AUTH / _STUDIES / _SESSIONS are replaced by REACT_APP_BACKEND=local|supabase.');
    }
    if (wantsSupabase.length && wantsSupabase.length < legacy.length) {
      warnings.push('Mixed backend flags: using Supabase for everything (mixing local and Supabase is no longer supported).');
    }
  }

  return {
    settings: {
      backend,
      supabase: { url: env.REACT_APP_SUPABASE_URL, anonKey: env.REACT_APP_SUPABASE_ANON_KEY },
      relayUrl: text(env.REACT_APP_RELAY_URL)
        || (env.REACT_APP_LLM_PROXY_HOST_AND_PORT ? `http://${text(env.REACT_APP_LLM_PROXY_HOST_AND_PORT)}` : ''),
      commercialConnectors: env.REACT_APP_COMMERCIAL_CONNECTORS,
    },
    warnings,
  };
}

/**
 * The deployment's config: the build's REACT_APP_* values, overridden field by
 * field by the settings the serving relay gave at start-up (when it did).
 * @param {Record<string, string|undefined>} env the build's REACT_APP_* values
 * @param {{origin?: string}} [location] for the default relay URL
 * @param {LayAuditSettings|null} [runtime] from fetchRuntimeConfig()
 * @returns {LayAuditConfig}
 */
export function loadLayAuditConfig(env = {}, location = defaultLocation(), runtime = null) {
  const { settings, warnings } = settingsFromEnv(env);
  const merged = { ...settings };
  const fromServer = Boolean(runtime && typeof runtime === 'object');
  if (fromServer) {
    for (const key of ['backend', 'supabase', 'relayUrl', 'commercialConnectors', 'demoModel', 'demoOnly']) {
      if (runtime[key] !== undefined) merged[key] = runtime[key];
    }
  }
  return createLayAuditConfig(merged, { location, warnings, source: fromServer ? 'server' : 'build' });
}

export default loadLayAuditConfig;
