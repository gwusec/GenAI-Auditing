// App entry point. Works out this deployment's settings once: the serving
// relay's /trails-config.json when there is one (Docker, `node server/server.js`),
// otherwise the build's REACT_APP_* values (Vite dev server, static hosting).
// Then renders LayAuditApp, which builds the Backend (local or Supabase) and
// shows the gate, the investigator dashboard, auditor sessions and the demo.
import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import './index.css';
import LayAuditApp from './LayAuditApp';
import { loadLayAuditConfig } from './config/layauditConfig';
import { fetchRuntimeConfig } from './config/runtimeConfig';

async function start() {
  const runtime = await fetchRuntimeConfig();
  const layauditConfig = loadLayAuditConfig(process.env, window.location, runtime);
  layauditConfig.warnings.forEach((w) => console.warn(`[LayAudit config] ${w}`));
  ReactDOM.createRoot(document.getElementById('root')).render(<LayAuditApp config={layauditConfig} />);
}

start();
