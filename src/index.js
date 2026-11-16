// App entry point: the gate (sign in / join with a code / try the demo), the
// investigator dashboard, and audit sessions all live under Feature0Shell.
import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import './index.css';
import Feature0Shell from './feature0/Feature0Shell';
import { ThemeModeProvider } from './theme';

// Relay base URL. When REACT_APP_LLM_PROXY_HOST_AND_PORT is set, use it (split
// frontend/relay deployments). Otherwise default to the SAME ORIGIN serving this
// app — the self-host/Docker case where the relay serves the build.
const relayBaseUrl =
  (process.env.REACT_APP_LLM_PROXY_HOST_AND_PORT
    ? `http://${process.env.REACT_APP_LLM_PROXY_HOST_AND_PORT}`
    : (typeof window !== 'undefined' ? window.location.origin : ''));

// Props shared by every audit session. The session's runtime config (model,
// timers, questionnaire, guidance) comes from the study config — or the demo's.
const appProps = {
  llmProxyServerUrl: relayBaseUrl,
  config: {},
};

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <ThemeModeProvider>
    <Feature0Shell appProps={appProps} />
  </ThemeModeProvider>
);
