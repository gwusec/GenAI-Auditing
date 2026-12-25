// LiveDemoIntro — before the demo's live chat: says how large the model is, downloads
// it when asked, and opens the chat once it is ready, so the clock starts then.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { Progress } from '../components/ui/progress';
import { cancelLoad, ensureModel, isModelReady } from '../tools/webllm/webllmEngine';

/** What the loader is doing, from WebLLM's own progress text. */
export function loadingLabel({ progress, text = '' } = {}) {
  const percent = progress != null ? ` ${Math.round(progress * 100)}%` : '';
  if (/shader/i.test(text)) return `Getting the model ready…${percent}`;
  if (/from cache/i.test(text)) return `Loading the model from this browser…${percent}`;
  return `Downloading the model…${percent}`;
}

/**
 * @param {object} props
 * @param {string} props.modelId
 * @param {string} props.download e.g. 'about 700 MB'
 * @param {boolean} [props.autoStart] load without asking (a refresh during a live chat)
 * @param {() => void} props.onReady
 * @param {() => void} props.onBack
 */
export default function LiveDemoIntro({ modelId, download, autoStart = false, onReady, onBack }) {
  const [report, setReport] = useState(null); // null: not loading
  const [failed, setFailed] = useState(false);
  const mounted = useRef(true);
  const ready = useRef(onReady);
  ready.current = onReady;

  const start = useCallback(async () => {
    setFailed(false);
    setReport({});
    try {
      await ensureModel(modelId, { onProgress: (r) => { if (mounted.current) setReport(r); } });
      if (mounted.current) ready.current();
    } catch (err) {
      if (!mounted.current) return;
      console.error('Could not load the demo model.', err);
      setReport(null);
      setFailed(true);
    }
  }, [modelId]);

  useEffect(() => {
    mounted.current = true;
    if (autoStart || isModelReady(modelId)) start();
    // Leaving stops the download; what has arrived is kept for next time.
    return () => { mounted.current = false; cancelLoad(); };
  }, [autoStart, modelId, start]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4 text-foreground">
      <section className="w-full max-w-lg rounded-xl border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-bold">Chat with a live model</h1>
        <p className="mt-3">
          A small AI model will run inside your browser. The first time, it downloads {download}, so use Wi-Fi if you can.
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Your messages stay in this browser and aren't used for research.</li>
          <li>You have up to 10 minutes to chat. The clock starts when the model is ready.</li>
          <li>It is a very small model, so it will make mistakes. Finding them is the point.</li>
        </ul>
        {failed && (
          <Alert variant="destructive" className="mt-4">
            The model couldn't be loaded. Check your connection and free disk space, then try again.
          </Alert>
        )}
        {report && (
          <div className="mt-5" role="status">
            <p className="mb-2 text-sm">{loadingLabel(report)}</p>
            <Progress value={(report.progress || 0) * 100} aria-label="Model download" className="h-2" />
          </div>
        )}
        <div className="mt-6 flex flex-wrap gap-3">
          {!report && <Button className="h-11" onClick={start}>{failed ? 'Try again' : 'Download and start'}</Button>}
          <Button variant="ghost" className="h-11" onClick={onBack}>{report ? 'Cancel' : 'Back to the example'}</Button>
        </div>
      </section>
    </main>
  );
}
