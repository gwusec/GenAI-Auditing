// App entry point. Reads this deployment's TrailsConfig once (from the build's
// REACT_APP_* values), builds the Backend (local or Supabase) and hands both to
// the app through TrailsProvider. The gate (sign in / join with a code / try the
// demo), the investigator dashboard and audit sessions live under Feature0Shell.
import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import './index.css';
import Feature0Shell from './feature0/Feature0Shell';
import { ThemeModeProvider } from './theme';
import { loadTrailsConfig } from './config/trailsConfig';
import { createBackend } from './backend';
import { TrailsProvider } from './backend/TrailsContext';
import { RouterProvider } from './router';

const trailsConfig = loadTrailsConfig(process.env);
trailsConfig.warnings.forEach((w) => console.warn(`[TRAILS config] ${w}`));

function ConfigProblems({ problems }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
      <section className="w-full max-w-lg rounded-xl border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-semibold">TRAILS isn&apos;t configured correctly</h1>
        <ul className="mt-3 list-disc pl-5 text-sm text-muted-foreground">
          {problems.map((p) => <li key={p}>{p}</li>)}
        </ul>
        <p className="mt-3 text-sm text-muted-foreground">Fix the build settings and rebuild the app.</p>
      </section>
    </main>
  );
}

const root = ReactDOM.createRoot(document.getElementById('root'));
if (trailsConfig.problems.length) {
  root.render(<ThemeModeProvider><ConfigProblems problems={trailsConfig.problems} /></ThemeModeProvider>);
} else {
  const backend = createBackend(trailsConfig);
  root.render(
    <ThemeModeProvider>
      <TrailsProvider config={trailsConfig} backend={backend}>
        <RouterProvider>
          <Feature0Shell appProps={{ config: {} }} />
        </RouterProvider>
      </TrailsProvider>
    </ThemeModeProvider>
  );
}
