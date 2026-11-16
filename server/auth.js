// Sign-in checks for the relay.
//
// When the deployment uses Supabase, every relay call must carry the caller's
// Supabase access token (`Authorization: Bearer <token>`). The relay asks
// Supabase who the token belongs to (GET /auth/v1/user) and caches the answer
// briefly. Anonymous sign-ins (code-joined auditors) may chat; study-setup
// endpoints need a real account. In local mode (no Supabase) there are no
// accounts to check, so these middlewares let requests through.

const crypto = require('crypto');

function createAuthVerifier(authConfig, { fetchImpl = globalThis.fetch, cacheMs = 60000, now = () => Date.now(), timeoutMs = 5000 } = {}) {
  if (!authConfig) return null;
  const cache = new Map(); // sha256(token) -> { user, expires }

  async function verify(token) {
    const key = crypto.createHash('sha256').update(token).digest('hex');
    const hit = cache.get(key);
    if (hit && hit.expires > now()) return hit.user;

    let res;
    try {
      res = await fetchImpl(`${authConfig.url}/auth/v1/user`, {
        headers: { apikey: authConfig.anonKey, Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (_) {
      throw new Error('auth-unavailable');
    }
    if (res.status === 401 || res.status === 403) { cache.delete(key); return null; }
    if (!res.ok) throw new Error('auth-unavailable');

    const body = await res.json().catch(() => null);
    if (!body || !body.id) return null;
    const user = { id: body.id, isAnonymous: !!body.is_anonymous };

    if (cache.size >= 5000) {
      const t = now();
      for (const [k, v] of cache) if (v.expires <= t) cache.delete(k);
      if (cache.size >= 5000) cache.clear();
    }
    cache.set(key, { user, expires: now() + cacheMs });
    return user;
  }

  return { verify };
}

/**
 * @param {{verify:(token:string)=>Promise<object|null>}|null} verifier null = local mode (no checks)
 * @param {{allowAnonymous:boolean}} options
 */
function requireUser(verifier, { allowAnonymous }) {
  return async (req, res, next) => {
    if (!verifier) return next();
    const match = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
    if (!match) return res.status(401).json({ statusCode: 401, error: 'Please sign in first.' });

    let user;
    try {
      user = await verifier.verify(match[1]);
    } catch (_) {
      return res.status(503).json({ statusCode: 503, error: 'Could not check your sign-in right now. Please try again.' });
    }
    if (!user) return res.status(401).json({ statusCode: 401, error: 'Your sign-in has expired. Please sign in again.' });
    if (user.isAnonymous && !allowAnonymous) {
      return res.status(403).json({ statusCode: 403, error: 'Only investigator accounts can do this.' });
    }
    req.user = user;
    return next();
  };
}

module.exports = { createAuthVerifier, requireUser };
