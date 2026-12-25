// useLiveDemo — can this visitor use the demo's live chat, and with which model?
//
// Only on a computer: the chat screen isn't made for phones yet. Without an Ollama
// server the visitor may use, the model runs in their browser, which needs WebGPU
// and a large first download (`download` says how large; it is null otherwise).

import { useEffect, useMemo, useState } from 'react';
import { useBackend, useRelayConfig } from '../backend/TrailsContext';
import { useFeature0 } from '../feature0/Feature0Context';
import { createDemoStudyConfig } from '../tools/studyConfig';
import { DEMO_WEBLLM_DOWNLOAD } from '../tools/studyConfig/demo';
import { checkLiveChat } from './liveChatSupport';

/**
 * @returns {{status: 'checking'|'available'|'unavailable', reason: string,
 *            download: string|null, studyConfig: object}}
 */
export default function useLiveDemo() {
  const backend = useBackend();
  const { user } = useFeature0();
  // In a Supabase deployment only investigators may read the relay's settings or
  // chat through it without joining a study, so visitors get the in-browser model.
  const canUseRelay = backend.kind !== 'supabase' || Boolean(user && !user.isAnonymous);
  const { relayConfig, loading } = useRelayConfig({ enabled: canUseRelay });
  const studyConfig = useMemo(
    () => createDemoStudyConfig({ ollamaServers: relayConfig?.ollamaServers }),
    [relayConfig],
  );
  const [model] = studyConfig.models;
  const inBrowserModel = model.provider === 'webllm' ? model.modelId : null;

  const [support, setSupport] = useState(null);
  useEffect(() => {
    if (loading) return undefined;
    let cancelled = false;
    checkLiveChat(inBrowserModel).then((result) => { if (!cancelled) setSupport(result); });
    return () => { cancelled = true; };
  }, [loading, inBrowserModel]);

  return {
    status: loading || !support ? 'checking' : support.ok ? 'available' : 'unavailable',
    reason: support?.reason || '',
    download: inBrowserModel ? DEMO_WEBLLM_DOWNLOAD : null,
    studyConfig,
  };
}
