// TrailsContext — gives every component the deployment's TrailsConfig and its
// Backend, instead of module-level singletons.

import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

const TrailsContext = createContext(null);

/**
 * @param {{config: import('../config/trailsConfig').TrailsConfig,
 *          backend: import('./index').Backend, children: React.ReactNode}} props
 */
export function TrailsProvider({ config, backend, children }) {
  const value = useMemo(() => ({ config, backend }), [config, backend]);
  return <TrailsContext.Provider value={value}>{children}</TrailsContext.Provider>;
}

function useTrails() {
  const ctx = useContext(TrailsContext);
  if (!ctx) throw new Error('This component must be rendered inside <TrailsProvider>.');
  return ctx;
}

/** @returns {import('./index').Backend} */
export const useBackend = () => useTrails().backend;

/** @returns {import('../config/trailsConfig').TrailsConfig} */
export const useTrailsConfig = () => useTrails().config;

/** The relay's setup options (allowed model servers, configured keys): `{ relayConfig, error, loading }`. */
export function useRelayConfig() {
  const { relay } = useBackend();
  const [state, setState] = useState({ relayConfig: null, error: null, loading: true });
  useEffect(() => {
    let cancelled = false;
    relay.getRelayConfig()
      .then((relayConfig) => { if (!cancelled) setState({ relayConfig, error: null, loading: false }); })
      .catch((err) => { if (!cancelled) setState({ relayConfig: null, error: err.message, loading: false }); });
    return () => { cancelled = true; };
  }, [relay]);
  return state;
}

export default TrailsContext;
