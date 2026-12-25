// The guided example as a page of its own (demo.html, `npm run build:demo`), for any
// static host. Such a page doesn't wait for the app's server to wake up; only the
// optional live chat links to it (REACT_APP_LIVE_DEMO_URL; set it empty to leave the live chat out).

import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import '../index.css';
import { ThemeModeProvider } from '../theme';
import { DEMO_WEBLLM_DOWNLOAD, DEMO_WEBLLM_MODEL } from '../tools/studyConfig/demo';
import GuidedDemo from './GuidedDemo';
import { checkLiveChat } from './liveChatSupport';

const LIVE_DEMO_URL = import.meta.env.REACT_APP_LIVE_DEMO_URL ?? 'https://chatbot-audit.onrender.com/demo/live';

function StandaloneDemo() {
  const [support, setSupport] = useState(null);
  useEffect(() => { if (LIVE_DEMO_URL) checkLiveChat(DEMO_WEBLLM_MODEL).then(setSupport); }, []);
  return (
    <GuidedDemo
      live={LIVE_DEMO_URL ? {
        status: !support ? 'checking' : support.ok ? 'available' : 'unavailable',
        reason: support?.reason,
        download: DEMO_WEBLLM_DOWNLOAD,
        href: LIVE_DEMO_URL,
      } : null}
    />
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <ThemeModeProvider><StandaloneDemo /></ThemeModeProvider>,
);
