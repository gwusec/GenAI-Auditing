// Relay configuration, read once from the environment.
//
// Every security-relevant setting has a safe default:
//   - the relay runs in production mode unless NODE_ENV is exactly "development";
//   - proxy headers (X-Forwarded-For) are ignored unless TRUST_PROXY says otherwise;
//   - the relay only calls model servers listed here. Cloud providers always use
//     their official address (or an operator override); Ollama and vLLM servers
//     must be on OLLAMA_URLS / VLLM_URLS. An address sent by a browser is only
//     ever used to pick one of these, never called directly.

const OFFICIAL_BASE_URLS = Object.freeze({
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  cohere: 'https://api.cohere.com/v1',
});

// Ollama on the machine running the relay: inside Docker that is
// host.docker.internal; outside Docker it is localhost.
const DEFAULT_OLLAMA_URLS = Object.freeze(['http://host.docker.internal:11434', 'http://localhost:11434']);

const RETIRED_SETTINGS = {
  ALLOW_PRIVATE_OLLAMA_URLS: 'list allowed Ollama servers in OLLAMA_URLS instead',
  ALLOW_PRIVATE_API_URLS: 'list allowed vLLM servers in VLLM_URLS instead',
  MAX_CHAT_REQUESTS_PER_SESSION: 'renamed to MAX_CHAT_REQUESTS_PER_USER (still honored)',
};

/**
 * Canonical form of a model-server URL, or null if it isn't one we accept.
 * Keeps scheme, host, port and path (vLLM servers usually end in /v1); drops a
 * trailing slash. Query strings, fragments and credentials are rejected so a
 * configured address can't smuggle extra path or auth into a request.
 */
function normalizeServerUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  let u;
  try { u = new URL(raw.trim()); } catch (_) { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password || u.search || u.hash) return null;
  const path = u.pathname.replace(/\/+$/, '');
  return `${u.protocol}//${u.host}${path}`;
}

function parseList(value) {
  return String(value || '')
    .split(/[,\s]+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

function parseUrlList(name, value, fallback, warnings) {
  if (value === undefined || String(value).trim() === '') return [...fallback];
  if (String(value).trim().toLowerCase() === 'none') return [];
  const out = [];
  for (const item of parseList(value)) {
    const n = normalizeServerUrl(item);
    if (n) { if (!out.includes(n)) out.push(n); } else warnings.push(`${name}: ignoring "${item}" (not a plain http(s) URL)`);
  }
  return out;
}

function parseTrustProxy(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (v === '' || v === 'false' || v === '0') return false;
  if (v === 'true') return true;
  if (/^\d+$/.test(v)) return Number(v);
  return String(value).trim(); // an IP / subnet list, passed to Express as-is
}

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function bool(value) {
  return String(value || '').trim().toLowerCase() === 'true';
}

const truthy = (v) => ['true', 'on', '1', 'yes'].includes(String(v || '').trim().toLowerCase());

/**
 * @param {object} env usually process.env
 * @param {{buildInfo?: {supabaseUrl?:string, supabaseAnonKey?:string}}} options
 *   buildInfo is build/trails-build.json, written by the frontend build. It
 *   carries the (public) Supabase URL and anon key a build was made with (the
 *   Docker image has none), so a Supabase build still gets sign-in checks if
 *   the operator doesn't repeat them as runtime env vars.
 */
function loadConfig(env = process.env, { buildInfo = null } = {}) {
  const warnings = [];
  const nodeEnv = env.NODE_ENV || 'production';
  const isDevelopment = nodeEnv === 'development';

  for (const [name, advice] of Object.entries(RETIRED_SETTINGS)) {
    if (env[name] !== undefined && env[name] !== '') warnings.push(`${name} is no longer used: ${advice}.`);
  }

  const providers = {};
  for (const [name, official] of Object.entries(OFFICIAL_BASE_URLS)) {
    const overrideVar = `${name.toUpperCase()}_BASE_URL`;
    const override = env[overrideVar] ? normalizeServerUrl(env[overrideVar]) : null;
    if (env[overrideVar] && !override) warnings.push(`${overrideVar}: ignoring invalid URL.`);
    providers[name] = Object.freeze({
      baseUrl: override || official,
      apiKey: (name === 'gemini' ? env.GEMINI_API_KEY || env.GOOGLE_API_KEY : env[`${name.toUpperCase()}_API_KEY`]) || '',
      keyEnv: `${name.toUpperCase()}_API_KEY`,
    });
  }

  // Two Supabase addresses can differ: the one browsers use (it goes into the
  // browser config and the CSP) and the one this relay uses to check sign-ins
  // (from inside a container, "localhost" is the container itself).
  // SUPABASE_URL is the relay's; SUPABASE_PUBLIC_URL is the browsers' and
  // defaults to SUPABASE_URL. (REACT_APP_SUPABASE_* are older names.)
  const built = buildInfo || {};
  const supabaseBrowserUrl = normalizeServerUrl(
    env.SUPABASE_PUBLIC_URL || env.REACT_APP_SUPABASE_URL || built.supabaseUrl || env.SUPABASE_URL || '',
  );
  const supabaseUrl = normalizeServerUrl(env.SUPABASE_URL || '') || supabaseBrowserUrl;
  const supabaseAnonKey = String(env.SUPABASE_ANON_KEY || env.REACT_APP_SUPABASE_ANON_KEY || built.supabaseAnonKey || '').trim();
  // Secret: lets the relay read study settings that participants may not see
  // (studies.js). Never sent to browsers.
  const serviceRoleKey = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const supabaseKnown = Boolean(supabaseBrowserUrl && supabaseAnonKey);

  // Where the app keeps accounts and data, decided here at start-up and handed
  // to the browser (GET /trails-config.json), so one image serves either one.
  // Unset: Supabase when its URL and key are known, otherwise local.
  const backendSetting = String(env.TRAILS_BACKEND || '').trim().toLowerCase();
  const backend = backendSetting || (supabaseKnown ? 'supabase' : 'local');
  if (backend !== 'local' && backend !== 'supabase') {
    warnings.push(`TRAILS_BACKEND must be "local" or "supabase" (got "${env.TRAILS_BACKEND}"); the app will show this instead of starting.`);
  } else if (backend === 'supabase' && !supabaseKnown) {
    warnings.push('TRAILS_BACKEND=supabase needs SUPABASE_URL and SUPABASE_ANON_KEY; the app will show this instead of starting.');
  } else if (backendSetting === 'local' && supabaseKnown) {
    warnings.push('TRAILS_BACKEND=local: ignoring the Supabase settings (data stays in each browser; no sign-in checks).');
  }
  const usesSupabase = backend !== 'local' && supabaseKnown;

  // Offer OpenAI / Anthropic / Gemini / vLLM in the study editor. Unset leaves
  // it to the build (REACT_APP_COMMERCIAL_CONNECTORS, default off).
  const commercialConnectors = String(env.COMMERCIAL_CONNECTORS ?? '').trim() === '' ? null : truthy(env.COMMERCIAL_CONNECTORS);

  // The public demo's live chat, answered by an Ollama model the operator picks
  // (POST /api/demo/chat). Anyone may use it, so the request chooses nothing and
  // the limits are its own.
  const ollamaUrls = parseUrlList('OLLAMA_URLS', env.OLLAMA_URLS, DEFAULT_OLLAMA_URLS, warnings);
  const demoModel = String(env.DEMO_OLLAMA_MODEL || '').trim();
  const demoUrlSetting = String(env.DEMO_OLLAMA_URL || '').trim();
  const demoUrl = demoUrlSetting ? normalizeServerUrl(demoUrlSetting) : ollamaUrls[0] || null;
  const demoOnly = truthy(env.DEMO_ONLY);
  if (demoUrlSetting && !demoUrl) warnings.push('DEMO_OLLAMA_URL: not a plain http(s) URL; the demo will not use a server model.');
  else if (demoModel && !demoUrl) warnings.push('DEMO_OLLAMA_MODEL needs DEMO_OLLAMA_URL (or a server in OLLAMA_URLS); the demo will not use it.');
  if (demoUrlSetting && !demoModel) warnings.push('DEMO_OLLAMA_URL does nothing without DEMO_OLLAMA_MODEL.');
  const demo = demoModel && demoUrl ? Object.freeze({
    model: demoModel,
    url: demoUrl,
    systemPrompt: String(env.DEMO_SYSTEM_PROMPT || '').trim(),
    maxTokens: Math.floor(num(env.DEMO_MAX_TOKENS, 512)),
    maxMessages: 60,
    maxMessageChars: 4000, // what a visitor types
    maxTotalChars: 60000,
    perIp: Object.freeze({ max: num(env.DEMO_RATE_LIMIT_MAX, 10), windowMs: 60000 }),
    perDay: Object.freeze({ max: num(env.DEMO_DAILY_MAX, 1000), windowMs: 24 * 3600000 }),
    maxConcurrent: num(env.DEMO_MAX_CONCURRENT, 4),
  }) : null;

  const corsOrigins = parseList(env.ALLOWED_ORIGINS || env.ALLOWED_ORIGIN);
  if (corsOrigins.includes('*')) warnings.push('ALLOWED_ORIGINS=* lets any website call this relay from a visitor\'s browser.');

  const cspMode = ['enforce', 'report-only', 'off'].includes(env.CSP_MODE) ? env.CSP_MODE : 'enforce';

  const config = {
    isDevelopment,
    port: num(env.PORT, 3000),
    bodySizeLimit: env.BODY_SIZE_LIMIT || '1mb',
    requestTimeoutMs: num(env.REQUEST_TIMEOUT_MS, 120000),
    testTimeoutMs: num(env.OLLAMA_TEST_TIMEOUT_MS, 5000),
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    cors: Object.freeze({ origins: corsOrigins }),
    limits: Object.freeze({
      chatPerIp: Object.freeze({ max: num(env.CHAT_RATE_LIMIT_MAX, 20), windowMs: num(env.CHAT_RATE_LIMIT_WINDOW_MS, 60000) }),
      // An agent asks the model again after every step.
      agentPerIp: Object.freeze({ max: num(env.AGENT_RATE_LIMIT_MAX, 120), windowMs: 60000 }),
      setupPerIp: Object.freeze({ max: num(env.SETUP_RATE_LIMIT_MAX, 60), windowMs: num(env.SETUP_RATE_LIMIT_WINDOW_MS, 60000) }),
      chatPerUser: Object.freeze({
        max: num(env.MAX_CHAT_REQUESTS_PER_USER || env.MAX_CHAT_REQUESTS_PER_SESSION, 300),
        windowMs: num(env.SESSION_RATE_WINDOW_MS, 3600000),
      }),
      maxTokensCap: num(env.MAX_TOKENS_CAP, 8192),
      maxMessages: num(env.MAX_CHAT_MESSAGES, 400),
    }),
    providers: Object.freeze(providers),
    ollamaUrls: Object.freeze(ollamaUrls),
    vllmUrls: Object.freeze(parseUrlList('VLLM_URLS', env.VLLM_URLS, [], warnings)),
    vllmApiKey: env.VLLM_API_KEY || '',
    demo,
    demoOnly,
    allowClientApiKeys: bool(env.ALLOW_CLIENT_API_KEYS),
    // Empty counts as unset (docker-compose passes unset settings as "").
    allowOllamaPull: String(env.ALLOW_OLLAMA_PULL ?? '').trim() === '' ? true : bool(env.ALLOW_OLLAMA_PULL),
    auth: usesSupabase
      ? Object.freeze({ kind: 'supabase', url: supabaseUrl, anonKey: supabaseAnonKey, serviceRoleKey })
      : null,
    supabaseBrowserUrl: usesSupabase ? supabaseBrowserUrl : null,
    // What the browser app is told at start-up (public values only).
    browser: Object.freeze({
      backend,
      supabase: usesSupabase ? Object.freeze({ url: supabaseBrowserUrl, anonKey: supabaseAnonKey }) : null,
      ...(commercialConnectors === null ? {} : { commercialConnectors }),
      ...(demo ? { demoModel: demo.model } : {}),
      ...(demoOnly ? { demoOnly: true } : {}),
    }),
    csp: Object.freeze({ mode: cspMode, extraConnectSrc: parseList(env.CSP_CONNECT_SRC) }),
    buildDir: env.BUILD_DIR || null,
    warnings,
  };

  if (config.auth && !serviceRoleKey) {
    warnings.push('SUPABASE_SERVICE_ROLE_KEY is not set: the relay takes the model and instructions from the browser, '
      + 'and participants cannot chat once migration 0008 is applied. See docs/deploy-supabase.md.');
  } else if (config.auth && serviceRoleKey === supabaseAnonKey) {
    warnings.push('SUPABASE_SERVICE_ROLE_KEY is the anon key; use the secret service_role key.');
  }
  if (demo && !config.auth && !demoOnly && !isDevelopment) {
    warnings.push('The demo model is on, but so is the rest of the relay, without sign-in checks: anyone who can reach it can '
      + 'use every allowed model server. On a public address, set DEMO_ONLY=true.');
  }
  const anyKey = Object.values(providers).some((p) => p.apiKey) || config.vllmApiKey;
  if (!config.auth && !demoOnly && anyKey && !isDevelopment) {
    warnings.push('Provider API keys are set but sign-in checks are off (local backend: no Supabase accounts). '
      + 'Anyone who can reach this relay can use those keys; keep it on a trusted network.');
  }
  return Object.freeze(config);
}

module.exports = { loadConfig, normalizeServerUrl, OFFICIAL_BASE_URLS, DEFAULT_OLLAMA_URLS };
