/// <reference types="vitest" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Migrated from Create React App (react-scripts) to Vite.
//
// Two CRA behaviors are preserved deliberately:
//   1. `process.env.REACT_APP_*` keeps working in the browser (see the `define`
//      shim below) so application source did not have to change.
//   2. The production bundle is emitted to `build/` so the existing Docker image
//      and `server/server.js` static-serving continue to work unchanged.
export default defineConfig(({ mode }) => {
  const isTest = mode === 'test' || !!process.env.VITEST;

  // Collect REACT_APP_* from .env files AND the shell environment, so that both
  //   REACT_APP_BACKEND=supabase npm run dev        (shell var)
  //   REACT_APP_BACKEND=supabase   in a .env file   (dotenv file)
  // behave exactly as they did under CRA.
  const fileEnv = loadEnv(mode, process.cwd(), '');
  const reactAppEnv = {};
  for (const [key, value] of Object.entries({ ...fileEnv, ...process.env })) {
    if (key.startsWith('REACT_APP_')) reactAppEnv[key] = value;
  }
  const shimmedProcessEnv = {
    ...reactAppEnv,
    NODE_ENV: mode === 'production' ? 'production' : 'development',
  };

  // Writes build/trails-build.json with the (public) Supabase URL + anon key the
  // bundle was built with. The relay reads it at start-up so a Supabase build
  // always gets the relay's sign-in checks and a matching CSP entry, even if the
  // operator doesn't repeat these values as runtime env vars (server/config.js).
  const trailsBuildInfo = {
    name: 'trails-build-info',
    apply: 'build',
    generateBundle() {
      const url = reactAppEnv.REACT_APP_SUPABASE_URL || '';
      const key = reactAppEnv.REACT_APP_SUPABASE_ANON_KEY || '';
      const info = url && key ? { supabaseUrl: url, supabaseAnonKey: key } : {};
      this.emitFile({ type: 'asset', fileName: 'trails-build.json', source: `${JSON.stringify(info, null, 2)}\n` });
    },
  };

  // In development the relay is its own process (`npm run relay`, port 3001).
  // The dev server forwards the relay's paths to it, so the app's default
  // same-origin relay URL works without extra settings.
  const devRelay = process.env.TRAILS_DEV_RELAY_URL || 'http://localhost:3001';

  return {
    // include: also transform JSX that lives in `.js` files (CRA allowed this).
    plugins: [react({ include: /\.(jsx?|tsx?)$/ }), trailsBuildInfo],

    // CRA allowed JSX inside `.js` files. Vite's internal esbuild passes (e.g.
    // `vite:define`) default `.js` to plain JS and would error on that JSX, so
    // tell esbuild to parse `src/**/*.js` as JSX. Scoped to src to avoid forcing
    // the JSX loader onto plain-JS dependencies in node_modules.
    esbuild: {
      loader: 'jsx',
      include: /src\/.*\.jsx?$/,
      exclude: [],
    },
    optimizeDeps: {
      esbuildOptions: { loader: { '.js': 'jsx' } },
    },

    // Replace `process.env` in browser code with a static object containing the
    // app's REACT_APP_* vars + NODE_ENV. Any unset REACT_APP_* read resolves to
    // `undefined` (not a crash), matching CRA. Skipped under Vitest, which runs
    // in Node with a real process.env.
    define: isTest ? {} : { 'process.env': JSON.stringify(shimmedProcessEnv) },

    // Also expose REACT_APP_* on import.meta.env for any future code that prefers it.
    envPrefix: 'REACT_APP_',

    server: { port: 3000, proxy: { '/api': devRelay, '/chat': devRelay } },
    preview: { port: 3000 },

    // Keep CRA's output directory so deployment (Docker + server.js) is unaffected.
    // One stylesheet: split ones load in the order screens are opened, which would
    // let SurveyJS's styles override the app's own.
    build: { outDir: 'build', cssCodeSplit: false },

    test: {
      globals: true,
      environment: 'jsdom',
      include: ['src/**/*.{test,spec}.{js,jsx}', 'server/**/*.{test,spec}.{js,jsx}', 'supabase/**/*.{test,spec}.{js,jsx}'],
      // Keep the suite hermetic: run against the mock/IndexedDB backends regardless
      // of a developer's .env (which may hold real Supabase creds for a live build),
      // so the "unconfigured" guardrail tests stay meaningful.
      env: {
        REACT_APP_SUPABASE_URL: '',
        REACT_APP_SUPABASE_ANON_KEY: '',
        REACT_APP_BACKEND: '',
        REACT_APP_PERSISTENCE: '',
        REACT_APP_AUTH: '',
        REACT_APP_STUDIES: '',
        REACT_APP_SESSIONS: '',
      },
    },
  };
});
