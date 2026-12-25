// LayAuditApp — the whole LayAudit platform as one component: the start page, the
// investigator dashboard and study editor, auditor sessions and the demo.
// src/index.js renders it with this deployment's settings; a site embedding
// LayAudit (the npm package, src/lib.js) renders it with its own `config`.

import React, { useMemo } from 'react';
import Feature0Shell from './feature0/Feature0Shell';
import { ThemeModeProvider } from './theme';
import { createLayAuditConfig } from './config/layauditConfig';
import ConfigProblems from './config/ConfigProblems';
import { createBackend } from './backend';
import { LayAuditProvider } from './backend/LayAuditContext';
import { RouterProvider } from './router';

// Already checked (loadLayAuditConfig / createLayAuditConfig), so its warnings and
// source are kept.
const isLayAuditConfig = (c) => Boolean(c) && Array.isArray(c.problems) && typeof c.source === 'string';

/**
 * @param {object} props
 * @param {import('./config/layauditConfig').LayAuditSettings} [props.config] backend
 *   ('local' | 'supabase'), supabase {url, anonKey}, relayUrl (default: this
 *   site), commercialConnectors
 * @param {'browser'|'memory'} [props.routing] 'browser' (default) puts the
 *   screen in the URL; 'memory' leaves the URL alone
 * @param {string} [props.basePath] with browser routing, the path LayAudit lives
 *   under, e.g. '/layaudit'
 * @param {string} [props.initialPath] with memory routing, the first screen
 * @param {Function} [props.onSessionComplete] called when an auditor finishes
 *   all of a study's conversations
 */
export default function LayAuditApp({ config, routing = 'browser', basePath = '', initialPath = '/', onSessionComplete }) {
  // Settings are compared by value, so a host passing a new object with the
  // same settings on every render keeps the same backend.
  const configKey = JSON.stringify(config ?? {});
  const layauditConfig = useMemo(
    () => (isLayAuditConfig(config) ? config : createLayAuditConfig(config ?? {})),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [configKey],
  );
  const backend = useMemo(() => (layauditConfig.problems.length ? null : createBackend(layauditConfig)), [layauditConfig]);
  const appProps = useMemo(() => (onSessionComplete ? { onSessionComplete } : {}), [onSessionComplete]);

  return (
    <ThemeModeProvider>
      {backend ? (
        <LayAuditProvider config={layauditConfig} backend={backend}>
          <RouterProvider mode={routing} basePath={basePath} initialPath={initialPath}>
            <Feature0Shell appProps={appProps} />
          </RouterProvider>
        </LayAuditProvider>
      ) : (
        <ConfigProblems config={layauditConfig} />
      )}
    </ThemeModeProvider>
  );
}

export { LayAuditApp };
