// Shown instead of the app when the deployment's settings can't work (e.g. the
// Supabase backend without its URL), with where to fix them.

import React from 'react';

const WHERE_TO_FIX = {
  server: 'Fix the server settings (TRAILS_BACKEND, SUPABASE_URL, SUPABASE_ANON_KEY; see .env.example) and restart it.',
  build: 'Fix the build settings (REACT_APP_BACKEND, REACT_APP_SUPABASE_URL, REACT_APP_SUPABASE_ANON_KEY) and rebuild the app.',
  host: 'Fix the config passed to <LayAuditApp>.',
};

/** @param {{config: import('./layauditConfig').LayAuditConfig}} props */
export default function ConfigProblems({ config }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
      <section className="w-full max-w-lg rounded-xl border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-semibold">LayAudit isn&apos;t configured correctly</h1>
        <ul className="mt-3 list-disc pl-5 text-sm text-muted-foreground">
          {config.problems.map((p) => <li key={p}>{p}</li>)}
        </ul>
        <p className="mt-3 text-sm text-muted-foreground">{WHERE_TO_FIX[config.source] || WHERE_TO_FIX.host}</p>
      </section>
    </main>
  );
}
