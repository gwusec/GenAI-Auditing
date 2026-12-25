// The deployment settings the serving relay hands the app at start-up
// (GET /trails-config.json, server/app.js): backend, the public Supabase URL +
// anon key, connectors. With them one build serves either backend, configured
// when the container starts instead of when the app is built.
//
// Missing settings are normal: the Vite dev server and plain static hosts have
// none, and the app then uses the build's REACT_APP_* values. A static host can
// also serve its own trails-config.json next to index.html.

const PATH = '/trails-config.json';

/**
 * @param {{fetchImpl?: typeof fetch, url?: string, timeoutMs?: number}} [options]
 * @returns {Promise<import('./layauditConfig').LayAuditSettings|null>} null when this
 *   site has no settings for the app
 */
export async function fetchRuntimeConfig({ fetchImpl = globalThis.fetch, url = PATH, timeoutMs = 5000 } = {}) {
  if (typeof fetchImpl !== 'function') return null;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    // Ask for JSON: a dev server answering every path with index.html only
    // does so for requests that accept HTML.
    const res = await fetchImpl(url, { headers: { Accept: 'application/json' }, cache: 'no-store', signal: controller?.signal });
    if (!res.ok || !/json/i.test(res.headers.get('content-type') || '')) return null;
    const data = await res.json();
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch (_) {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export default fetchRuntimeConfig;
