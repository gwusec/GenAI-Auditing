// Browser-facing protections: security headers, the Content Security Policy for
// the app this relay serves, and the CORS policy for its API.

// Where WebLLM fetches model weights (Hugging Face, which redirects to its CDN
// hosts) and compiled model libraries (GitHub raw content).
const WEBLLM_SOURCES = ['https://huggingface.co', 'https://*.huggingface.co', 'https://*.hf.co', 'https://raw.githubusercontent.com'];

function originOf(url) {
  try { return new URL(url).origin; } catch (_) { return null; }
}

function buildCsp(config) {
  const connect = ["'self'", ...WEBLLM_SOURCES];
  const supabase = config.supabaseBrowserUrl && originOf(config.supabaseBrowserUrl);
  if (supabase) connect.push(supabase, supabase.replace(/^http/, 'ws')); // REST + realtime
  connect.push(...config.csp.extraConnectSrc);

  return [
    "default-src 'self'",
    // WebLLM compiles WebAssembly; nothing in the bundle uses eval.
    "script-src 'self' 'wasm-unsafe-eval'",
    // SurveyJS and Radix set inline styles.
    "style-src 'self' 'unsafe-inline'",
    // No remote images: a model reply can't make the browser load a tracking URL.
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    `connect-src ${[...new Set(connect)].join(' ')}`,
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

function securityHeaders(config) {
  const csp = buildCsp(config);
  const cspHeader = config.csp.mode === 'report-only' ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy';
  return (req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    if (config.csp.mode !== 'off') res.setHeader(cspHeader, csp);
    next();
  };
}

/**
 * CORS: an explicit ALLOWED_ORIGINS list wins (a bare `*` opts into allow-all).
 * With no list, only same-origin requests (and requests without an Origin
 * header) get CORS approval, which covers the app served by this relay. In
 * explicit development mode with no list, any origin is allowed.
 */
function corsDelegate(config) {
  const origins = config.cors.origins;
  return (req, callback) => {
    const origin = req.headers && req.headers.origin;
    if (!origin) return callback(null, { origin: true });
    if (origins.includes('*') || origins.includes(origin)) return callback(null, { origin: true });
    if (origins.length === 0) {
      if (config.isDevelopment) return callback(null, { origin: true });
      let host = null;
      try { host = new URL(origin).host; } catch (_) { /* malformed Origin */ }
      return callback(null, { origin: host !== null && host === req.headers.host });
    }
    return callback(null, { origin: false });
  };
}

module.exports = { buildCsp, securityHeaders, corsDelegate, WEBLLM_SOURCES };
