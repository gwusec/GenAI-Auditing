// src/AgentRunSession.jsx — one participant's session in a study of agent runs: they
// check each of the study's recorded runs in turn, one conversation per run, or
// direct a live agent in the practice account and then check what it did.
//
// The counterpart of AuditSession, which runs chats. It takes the same props, so
// Feature0Shell can show either, and saves through the same ConversationHandler.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createConversationHandler } from './tools/ConversationHandler';
import { STATE } from './tools/models';
import { agentCheckOf } from './tools/agentRuns/answers';
import { newLiveRun } from './tools/liveAgent/liveRun';
import { createAgentModel } from './tools/liveAgent/useLiveRun';
import { SessionProvider } from './session/SessionContext';
import { announceFinished, FinishedCard } from './pages/CompletePage';
import AgentRunFlow from './components/AgentRun/AgentRunFlow';
import LiveRun from './components/AgentRun/LiveRun';
import { Card } from './components/ui/card';
import { Button } from './components/ui/button';
import { Spinner } from './components/ui/spinner';

const EMPTY = Object.freeze({});

/**
 * @param {object} props see AuditSession
 * @param {object} props.config runtime config with `agent` (deriveRuntimeConfig)
 */
export default function AgentRunSession({
  store, relayClient = null, scope: scopeProp = EMPTY, config, userId,
  onConversationStart = null, onConversationComplete = null, onSessionComplete = null, completion = null, stepDelay,
}) {
  const studyId = scopeProp.studyId ?? null;
  const sessionId = scopeProp.sessionId ?? null;
  const scope = useMemo(() => ({ studyId, sessionId, userId: userId ?? null }), [studyId, sessionId, userId]);
  const handler = useMemo(() => createConversationHandler({ store, scope, config }), [store, scope, config]);
  useEffect(() => () => handler.destroy(), [handler]);
  const session = useMemo(() => ({ handler, config, userId: userId ?? null, scope }), [handler, config, userId, scope]);

  const { agent, model, llmRelay } = config;
  const isLive = agent.kind === 'live';
  const runs = useMemo(
    () => (isLive ? [newLiveRun({ id: 'live', task: agent.task, model: model.modelId })] : agent.runs),
    [isLive, agent, model],
  );
  const askModel = useMemo(() => (isLive ? createAgentModel(relayClient, { llmRelay, studyId }) : null), [isLive, relayClient, llmRelay, studyId]);
  const [conversations, setConversations] = useState(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState(null);

  const latest = conversations?.[conversations.length - 1] ?? null;
  const done = (conversations || []).filter((c) => c.state === STATE.COMPLETE);
  const seen = new Set((conversations || []).map((c) => agentCheckOf(c)?.run.id));
  const next = runs.find((run) => !seen.has(run.id)) ?? null;
  const working = latest && latest.state !== STATE.COMPLETE;
  const finished = Boolean(latest) && !working && !next;

  const start = useCallback(async (run) => {
    setStarting(true);
    setError(null);
    try {
      const conversation = await handler.startAgentRun(run);
      if (onConversationStart) {
        try { await onConversationStart(conversation.id); } catch { /* the run can still be checked */ }
      }
      setConversations((prev) => [...(prev || []), conversation]);
    } catch (err) {
      console.error('Could not start the next run:', err);
      setError('This couldn’t be started. The study may have closed. If it is still open, please try again.');
    } finally {
      setStarting(false);
    }
  }, [handler, onConversationStart]);

  // Once per mount: pick up where this participant was, or start the first run.
  const initialized = useRef(false);
  const load = useCallback(async () => {
    setError(null);
    try {
      const existing = await handler.getExistingConversations();
      setConversations(existing);
      if (existing.length === 0) await start(runs[0]);
    } catch (err) {
      console.error('Could not open the study:', err);
      setError('The study couldn’t be opened. Check your connection and try again.');
    }
  }, [handler, start, runs]);
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    load();
  }, [load]);

  const complete = useCallback((conversation) => {
    setConversations((prev) => prev.map((c) => (c.id === conversation.id ? conversation : c)));
    if (onConversationComplete) Promise.resolve(onConversationComplete(conversation.id)).catch(() => { /* non-fatal */ });
  }, [onConversationComplete]);

  const announced = useRef(false);
  useEffect(() => {
    if (!finished || announced.current) return;
    announced.current = true;
    if (onSessionComplete) onSessionComplete();
    announceFinished(conversations);
  }, [finished, onSessionComplete, conversations]);

  // A live run is checked once it is over. Its last event is already saved.
  const checkRun = async () => {
    try {
      const current = await handler.getConversationById(latest.id);
      setConversations((prev) => prev.map((c) => (c.id === current.id ? current : c)));
    } catch (err) {
      console.error('Could not open the questions:', err);
      setConversations(null);
      setError('The questions couldn’t be opened. Check your connection and try again.');
    }
  };

  let screen;
  if (working && agentCheckOf(latest)?.live?.ended === null) {
    screen = (
      <div className="mx-auto max-w-[1200px] px-4 pb-16 pt-14 sm:px-8">
        <LiveRun
          key={latest.id} initialEvents={latest.chatEvents} askModel={askModel} stepDelay={stepDelay}
          save={(event) => handler.addChatEvent(latest.id, event)} onContinue={checkRun}
        />
      </div>
    );
  } else if (working) {
    screen = <AgentRunFlow key={latest.id} conversation={latest} runNumber={conversations.length} runCount={Math.max(runs.length, conversations.length)} onComplete={complete} />;
  } else if (finished) {
    screen = (
      <div className="px-4 pt-16">
        <FinishedCard outcome={{ kind: 'finished' }} completion={completion ?? config.completion ?? null} completionPending={!completion && Boolean(config.completionPending)} />
      </div>
    );
  } else if (error || (latest && next)) {
    screen = (
      <div className="px-4 pt-16">
        <Card className="mx-auto flex w-full max-w-2xl flex-col items-center gap-4 p-6 text-center">
          {error
            ? <p role="alert">{error}</p>
            : <p>You have checked {done.length} of {runs.length} runs. The next one is a different task.</p>}
          <Button size="lg" disabled={starting} onClick={() => (conversations?.length ? start(next) : load())}>
            {error ? 'Try again' : 'Go to the next run'}
          </Button>
        </Card>
      </div>
    );
  } else {
    screen = <div className="flex justify-center py-24"><Spinner size={40} /></div>;
  }

  return (
    <SessionProvider value={session}>
      <main className="min-h-screen bg-background text-foreground">{screen}</main>
    </SessionProvider>
  );
}
