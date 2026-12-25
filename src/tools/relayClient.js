// RelayClient — how the browser talks to the LayAudit relay (server/), including
// the sign-in header every call needs in a Supabase deployment (the relay checks
// the caller's Supabase access token; see server/auth.js). The Backend creates
// one per app (src/backend); in local mode there is no token and no header.

/**
 * @typedef {Object} RelayClient
 * @property {string} baseUrl
 * @property {() => Promise<Record<string,string>>} authHeaders
 * @property {(path: string, opts?: {method?: string, body?: any, signal?: AbortSignal}) => Promise<Response>} fetch
 * @property {(opts?: {refresh?: boolean}) => Promise<object>} getRelayConfig
 */

/**
 * @param {{baseUrl?: string, getAccessToken?: () => Promise<string|null>}} options
 * @returns {RelayClient}
 */
export function createRelayClient({ baseUrl = '', getAccessToken = async () => null } = {}) {
  const base = String(baseUrl || '').replace(/\/+$/, '');

  async function authHeaders() {
    try {
      const token = await getAccessToken();
      return token ? { Authorization: `Bearer ${token}` } : {};
    } catch (_) {
      return {};
    }
  }

  async function relayFetch(path, { method = 'GET', body, signal } = {}) {
    const headers = { ...(await authHeaders()) };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return fetch(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  }

  // The relay's setup options (allowed Ollama / vLLM servers, which providers
  // have keys). Cached for this client's lifetime.
  let configPromise = null;
  function getRelayConfig({ refresh = false } = {}) {
    if (!configPromise || refresh) {
      configPromise = relayFetch('/api/relay-config')
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || `The relay answered ${res.status}.`);
          return data;
        })
        .catch((err) => {
          configPromise = null; // let the next caller retry
          throw err;
        });
    }
    return configPromise;
  }

  return { baseUrl: base, authHeaders, fetch: relayFetch, getRelayConfig };
}

export default createRelayClient;
