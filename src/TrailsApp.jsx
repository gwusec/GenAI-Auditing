// TrailsApp — the whole TRAILS platform as one component: the start page, the
// investigator dashboard and study editor, auditor sessions and the demo.
// src/index.js renders it with this deployment's settings; a site embedding
// TRAILS (the npm package, src/lib.js) renders it with its own `config`.

import React, { useMemo } from 'react';
import Feature0Shell from './feature0/Feature0Shell';
import { ThemeModeProvider } from './theme';
import { createTrailsConfig } from './config/trailsConfig';
import ConfigProblems from './config/ConfigProblems';
import { createBackend } from './backend';
import { TrailsProvider } from './backend/TrailsContext';
import { RouterProvider } from './router';

// Already checked (loadTrailsConfig / createTrailsConfig), so its warnings and
// source are kept.
const isTrailsConfig = (c) => Boolean(c) && Array.isArray(c.problems) && typeof c.source === 'string';

/**
 * @param {object} props
 * @param {import('./config/trailsConfig').TrailsSettings} [props.config] backend
 *   ('local' | 'supabase'), supabase {url, anonKey}, relayUrl (default: this
 *   site), commercialConnectors
 * @param {'browser'|'memory'} [props.routing] 'browser' (default) puts the
 *   screen in the URL; 'memory' leaves the URL alone
 * @param {string} [props.basePath] with browser routing, the path TRAILS lives
 *   under, e.g. '/trails'
 * @param {string} [props.initialPath] with memory routing, the first screen
 * @param {Function} [props.onSessionComplete] called when an auditor finishes
 *   all of a study's conversations
 */
export default function TrailsApp({ config, routing = 'browser', basePath = '', initialPath = '/', onSessionComplete }) {
  // Settings are compared by value, so a host passing a new object with the
  // same settings on every render keeps the same backend.
  const configKey = JSON.stringify(config ?? {});
  const trailsConfig = useMemo(
    () => (isTrailsConfig(config) ? config : createTrailsConfig(config ?? {})),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [configKey],
  );
  const backend = useMemo(() => (trailsConfig.problems.length ? null : createBackend(trailsConfig)), [trailsConfig]);
  const appProps = useMemo(() => (onSessionComplete ? { onSessionComplete } : {}), [onSessionComplete]);

  return (
    <ThemeModeProvider>
      {backend ? (
        <TrailsProvider config={trailsConfig} backend={backend}>
          <RouterProvider mode={routing} basePath={basePath} initialPath={initialPath}>
            <Feature0Shell appProps={appProps} />
          </RouterProvider>
        </TrailsProvider>
      ) : (
        <ConfigProblems config={trailsConfig} />
      )}
    </ThemeModeProvider>
  );
}

export { TrailsApp };
