// LayAuditContext — gives every component the deployment's LayAuditConfig and its
// Backend, instead of module-level singletons.

import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

const LayAuditContext = createContext(null);

/**
 * @param {{config: import('../config/layauditConfig').LayAuditConfig,
 *          backend: import('./index').Backend, children: React.ReactNode}} props
 */
export function LayAuditProvider({ config, backend, children }) {
  const value = useMemo(() => ({ config, backend }), [config, backend]);
  return <LayAuditContext.Provider value={value}>{children}</LayAuditContext.Provider>;
}

function useLayAudit() {
  const ctx = useContext(LayAuditContext);
  if (!ctx) throw new Error('This component must be rendered inside <LayAuditProvider>.');
  return ctx;
}

/** @returns {import('./index').Backend} */
export const useBackend = () => useLayAudit().backend;

/** @returns {import('../config/layauditConfig').LayAuditConfig} */
export const useLayAuditConfig = () => useLayAudit().config;

/**
 * The relay's setup options (allowed model servers, configured keys): `{ relayConfig, error, loading }`.
 * Pass `enabled: false` to skip asking when the caller can't read them (in a
 * Supabase deployment only investigators can); `relayConfig` is then null.
 */
export function useRelayConfig({ enabled = true } = {}) {
  const { relay } = useBackend();
  const [state, setState] = useState({ relayConfig: null, error: null, loading: enabled });
  useEffect(() => {
    if (!enabled) {
      setState({ relayConfig: null, error: null, loading: false });
      return undefined;
    }
    let cancelled = false;
    setState((s) => (s.loading ? s : { ...s, loading: true }));
    relay.getRelayConfig()
      .then((relayConfig) => { if (!cancelled) setState({ relayConfig, error: null, loading: false }); })
      .catch((err) => { if (!cancelled) setState({ relayConfig: null, error: err.message, loading: false }); });
    return () => { cancelled = true; };
  }, [relay, enabled]);
  return state;
}

export default LayAuditContext;
