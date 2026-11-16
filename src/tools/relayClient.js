// How the browser talks to the relay outside of chat (study setup), plus the
// sign-in header every relay call needs in a Supabase deployment.
//
// The relay checks the caller's Supabase access token (server/auth.js). In local
// mode there is no Supabase client, so no header is added and the relay doesn't
// ask for one.

import { useEffect, useState } from 'react';
import { getSupabaseClient } from './supabaseClient';

/** `{ Authorization: 'Bearer …' }` for the signed-in user, or `{}`. */
export async function relayAuthHeaders() {
  const client = getSupabaseClient();
  if (!client) return {};
  try {
    const { data } = await client.auth.getSession();
    const token = data && data.session && data.session.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch (_) {
    return {};
  }
}

/** fetch() against the relay with the sign-in header; `body` is sent as JSON. */
export async function relayFetch(path, { method = 'GET', body, signal } = {}) {
  const headers = { ...(await relayAuthHeaders()) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
}

let configPromise = null;

/**
 * The relay's setup options: which Ollama / vLLM servers studies may use and
 * which providers have server-side keys. Cached for the page's lifetime.
 * @returns {Promise<{auth:string, ollamaServers:string[], vllmServers:string[], allowOllamaPull:boolean, providers:object}>}
 */
export function getRelayConfig({ refresh = false } = {}) {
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

/** React hook around getRelayConfig(): `{ relayConfig, error, loading }`. */
export function useRelayConfig() {
  const [state, setState] = useState({ relayConfig: null, error: null, loading: true });
  useEffect(() => {
    let cancelled = false;
    getRelayConfig()
      .then((relayConfig) => { if (!cancelled) setState({ relayConfig, error: null, loading: false }); })
      .catch((err) => { if (!cancelled) setState({ relayConfig: null, error: err.message, loading: false }); });
    return () => { cancelled = true; };
  }, []);
  return state;
}
