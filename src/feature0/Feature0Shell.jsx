// Feature0Shell — the app's screens, chosen by the URL (src/router):
//
//   /                      investigator dashboard (signed in) or the gate
//   /join[?code=…]         auditor join (old links /?code=… are redirected here)
//   /demo                  the public demo: a short guided example
//   /demo/live             the demo's optional second step, a live chat (this browser only)
//   /study/:id             an auditor's session in a study they joined
//   /studies/:id[/:section] study editor (sections: details, model, …, share)
//   /studies/:id/findings  what participants marked, across conversations
//   /studies/:id/data      the study's collected data
//   /studies/:id/preview   an investigator trying their own study
//
// A refresh keeps you on the same screen; auditors' sessions resume from this device.

import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '../components/ui/button';
import { Spinner } from '../components/ui/spinner';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Logout as LogoutIcon } from '../components/ui/icons';
import { Feature0Provider, useFeature0 } from './Feature0Context';
import Feature0Gate from './Feature0Gate';
import ConsentGate from './ConsentGate';
import { lazyScreen } from '../lib/lazyScreen';
import { useBackend, useLayAuditConfig } from '../backend/LayAuditContext';
import { createDemoConversationStore } from '../backend';
import { deriveRuntimeConfig } from '../tools/studyConfig';
import { matchPath, useLocation, useNavigate } from '../router';
import { timerStorageKeys } from '../tools/ChatTimerSystem';
import useLiveDemo from '../demo/useLiveDemo';

const AuditSession = lazyScreen(() => import('../AuditSession'));
const AgentRunSession = lazyScreen(() => import('../AgentRunSession'));
const GuidedDemo = lazyScreen(() => import('../demo/GuidedDemo'));
const LiveDemoIntro = lazyScreen(() => import('../demo/LiveDemoIntro'));
const LiveDemoServerIntro = lazyScreen(() => import('../demo/LiveDemoServerIntro'));
const LiveDemoFinished = lazyScreen(() => import('../demo/LiveDemoFinished'));
const StudyDashboard = lazyScreen(() => import('./StudyDashboard'));
const StudyData = lazyScreen(() => import('./StudyData'));
const StudyFindings = lazyScreen(() => import('./findings/StudyFindings'));
const StudyEditor = lazyScreen(() => import('./editor/StudyEditor'));

export function resolveStudyRuntimeConfig({ base, studyConfig, previewMode }) {
  try {
    return { ...base, ...deriveRuntimeConfig(studyConfig) };
  } catch (err) {
    if (!previewMode) {
      console.error('Feature0Shell: refusing to start an auditor with an invalid study config.', err);
      return { ...base, __configError: true };
    }
    console.warn('Feature0Shell: preview config failed strict validation; deriving leniently for investigator preview.', err);
    try {
      return { ...base, ...deriveRuntimeConfig(studyConfig, { strict: false }) };
    } catch (err2) {
      console.error('Feature0Shell: lenient preview config derivation failed.', err2);
      return { ...base, __configError: true };
    }
  }
}

// Small floating control to leave an audit session (demo / preview / auditor).
// `confirm` asks first: a participant who leaves can't come back.
function ExitBar({ label, onExit, confirm = false }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button
        onClick={confirm ? () => setAsking(true) : onExit}
        size="sm"
        className="fixed right-3 top-3 z-[2000] bg-black/70 text-white hover:bg-black/85"
      >
        <LogoutIcon />
        {label}
      </Button>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Leave the study?</DialogTitle>
            <DialogDescription>
              You haven&apos;t finished yet. If you leave now, your participation ends and you can&apos;t come back to
              this conversation. Your messages so far are kept; answers you haven&apos;t submitted are not.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={onExit}>Leave the study</Button>
            <Button onClick={() => setAsking(false)}>Stay</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Centered({ children }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
      <section className="w-full max-w-lg rounded-xl border bg-card p-6 text-center shadow-sm">{children}</section>
    </main>
  );
}

const Loading = () => <main className="flex min-h-screen items-center justify-center bg-background"><Spinner size={40} /></main>;

/** The active study's audit session (auditor or preview): consent gate, then the AuditSession. */
function StudySession({ appProps, onExit }) {
  const backend = useBackend();
  const {
    user, activeStudyId, activeStudy, previewMode, session,
    completion, consentAgreed, recordConsent, attachConversation, completeConversation,
  } = useFeature0();

  const runtimeConfig = useMemo(() => resolveStudyRuntimeConfig({
    base: { ...(appProps.config || {}), studyId: activeStudyId },
    studyConfig: activeStudy?.config,
    previewMode,
  }), [activeStudyId, activeStudy, appProps.config, previewMode]);

  if (runtimeConfig.__configError) {
    return (
      <Centered>
        <h1 className="text-xl font-semibold">Study temporarily unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">This study configuration is invalid. Please contact the investigator before continuing.</p>
        <Button className="mt-5" onClick={onExit}>Exit study</Button>
      </Centered>
    );
  }

  // Consent gate: when the study configures consent text, the auditor must agree
  // before reaching the chat. Recorded on the session as {version, agreed, timestamp}.
  const consent = runtimeConfig.consent;
  if (consent?.text && !consentAgreed) {
    return (
      <>
        <ExitBar label="Exit" onExit={onExit} />
        <ConsentGate text={consent.text} version={consent.version} onAgree={(v) => recordConsent(v)} onDecline={onExit} />
      </>
    );
  }

  // A study of recorded agent runs has no chat: it has a session of its own.
  const Session = runtimeConfig.agent ? AgentRunSession : AuditSession;
  return (
    <>
      <ExitBar label="Exit" onExit={onExit} confirm={!previewMode && session?.status !== 'complete'} />
      <Session
        {...appProps}
        key={`${activeStudyId}:${user.id}`}
        store={backend.conversations}
        relayClient={backend.relay}
        scope={{ studyId: activeStudyId, sessionId: session?.id ?? null }}
        userId={user.id}
        config={runtimeConfig}
        onConversationStart={attachConversation}
        onConversationComplete={completeConversation}
        completion={completion}
      />
    </>
  );
}

/** /study/:id — an auditor's session in a study they joined on this device. */
function AuditorStudy({ studyId, appProps }) {
  const navigate = useNavigate();
  const { user, activeStudyId, previewMode, resuming, hasSavedSessionFor, exitStudy } = useFeature0();

  if (user && activeStudyId === studyId && !previewMode) {
    return <StudySession appProps={appProps} onExit={() => { exitStudy(); navigate('/'); }} />;
  }
  // Waiting for a saved session on this device to be restored.
  if (resuming || (!user && hasSavedSessionFor(studyId))) return <Loading />;
  return (
    <Centered>
      <h1 className="text-xl font-semibold">Join with your access code</h1>
      <p className="mt-2 text-sm text-muted-foreground">This device doesn&apos;t have a session for this study yet.</p>
      <Button className="mt-5" onClick={() => navigate('/join')}>Enter access code</Button>
    </Centered>
  );
}

/** /studies/:id/preview — an investigator runs their own study as an auditor would. */
function PreviewSession({ studyId, appProps }) {
  const navigate = useNavigate();
  const { studies, user, previewStudy, activeStudyId, previewMode, exitStudy } = useFeature0();
  const [error, setError] = React.useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const study = await studies.getStudy(studyId, user.id);
        if (cancelled) return;
        if (!study) { setError('This study was not found, or you do not have access to it.'); return; }
        await previewStudy(study);
      } catch (err) {
        if (!cancelled) setError(err.message);
      }
    })();
    return () => { cancelled = true; exitStudy(); };
  }, [studyId]); // eslint-disable-line react-hooks/exhaustive-deps

  const leave = () => navigate(`/studies/${studyId}/share`);
  if (error) {
    return (
      <Centered>
        <p className="text-sm text-muted-foreground">{error}</p>
        <Button className="mt-5" onClick={() => navigate('/')}>Back to studies</Button>
      </Centered>
    );
  }
  if (activeStudyId !== studyId || !previewMode) return <Loading />;
  return <StudySession appProps={appProps} onExit={leave} />;
}

// The demo's conversations and timer are saved in this browser under one scope.
const DEMO_SCOPE = Object.freeze({ studyId: 'demo' });
const DEMO_USER = 'demo-guest';

// Each visit to the demo starts fresh, so a demo someone left earlier (often with
// its time used up) isn't resumed. A refresh in the same tab keeps the
// conversation; "Exit demo" ends the visit. The visit is marked in sessionStorage,
// which lasts as long as the tab.
const DEMO_VISIT_KEY = 'trails.demoVisit';

async function startDemoVisit(store) {
  try {
    if (sessionStorage.getItem(DEMO_VISIT_KEY)) return;
  } catch (_) { /* no sessionStorage: every load is a new visit */ }
  try {
    await store.clear();
    localStorage.removeItem(timerStorageKeys({ ...DEMO_SCOPE, userId: DEMO_USER }).key);
  } catch (err) {
    console.warn('Could not clear the previous demo; it may resume.', err);
  }
  // Marked only after clearing, so a second start (React's development double
  // effects) can't let the session open before the old demo is gone.
  try { sessionStorage.setItem(DEMO_VISIT_KEY, '1'); } catch (_) { /* see above */ }
}

function hasDemoVisit() {
  try { return Boolean(sessionStorage.getItem(DEMO_VISIT_KEY)); } catch (_) { return false; }
}

function endDemoVisit() {
  try { sessionStorage.removeItem(DEMO_VISIT_KEY); } catch (_) { /* nothing to end */ }
}

/** /demo — the guided example: a prepared conversation, no model and nothing saved. */
function DemoExample() {
  const navigate = useNavigate();
  const { demoOnly } = useLayAuditConfig();
  const live = useLiveDemo();
  return (
    <GuidedDemo
      live={{
        status: live.status,
        reason: live.reason,
        download: live.download,
        serverModel: live.serverModel,
        onStart: () => navigate('/demo/live'),
      }}
      onExit={demoOnly ? undefined : () => navigate('/')}
    />
  );
}

/** /demo/live — the optional live chat: no account, no code, its own database in this browser. */
function DemoSession({ appProps }) {
  const navigate = useNavigate();
  const backend = useBackend();
  const { status, reason, download, serverModel, studyConfig } = useLiveDemo();
  const store = useMemo(() => createDemoConversationStore(), []);
  // The in-browser model is loaded before the session opens, so its clock doesn't
  // run during the download. A refresh in the same tab loads it again by itself.
  const [modelReady, setModelReady] = useState(false);
  const [resuming] = useState(hasDemoVisit);
  const needsModel = Boolean(download) && !modelReady;
  // A model on the server: say where messages go before the first one is sent.
  const [told, setTold] = useState(resuming);
  const needsTelling = Boolean(serverModel) && !told;
  const [visitReady, setVisitReady] = useState(false);
  const canStart = status === 'available' && !needsModel && !needsTelling;
  useEffect(() => {
    if (!canStart) return undefined;
    let cancelled = false;
    startDemoVisit(store).then(() => { if (!cancelled) setVisitReady(true); });
    return () => { cancelled = true; };
  }, [store, canStart]);
  const leave = (to) => { endDemoVisit(); navigate(to); };
  const config = useMemo(() => {
    const derived = resolveStudyRuntimeConfig({
      base: { ...(appProps.config || {}) },
      studyConfig,
      previewMode: false,
    });
    return serverModel ? { ...derived, llmRelay: { backend: 'demo' } } : derived;
  }, [appProps.config, studyConfig, serverModel]);

  if (status === 'checking') return <Loading />;
  if (status === 'unavailable') {
    return (
      <Centered>
        <h1 className="text-xl font-semibold">The live chat can't run here</h1>
        <p className="mt-3 text-sm text-muted-foreground">{reason}</p>
        <Button className="mt-5" onClick={() => leave('/demo')}>See the guided example</Button>
      </Centered>
    );
  }
  if (needsModel) {
    return (
      <LiveDemoIntro
        modelId={studyConfig.models[0].modelId}
        download={download}
        autoStart={resuming}
        onReady={() => setModelReady(true)}
        onBack={() => leave('/demo')}
      />
    );
  }
  if (needsTelling) {
    return <LiveDemoServerIntro model={serverModel} onStart={() => setTold(true)} onBack={() => leave('/demo')} />;
  }
  if (!visitReady) return <Loading />;
  return (
    <>
      <ExitBar label="Exit demo" onExit={() => leave('/')} />
      <AuditSession
        {...appProps}
        key="demo"
        store={store}
        relayClient={backend.relay}
        scope={DEMO_SCOPE}
        userId={DEMO_USER}
        config={config}
        autoTutorial={false}
        renderFinished={(conversations) => (
          <LiveDemoFinished conversations={conversations} onGuided={() => leave('/demo')} />
        )}
      />
    </>
  );
}

function NotFound() {
  const navigate = useNavigate();
  return (
    <Centered>
      <h1 className="text-xl font-semibold">Page not found</h1>
      <Button className="mt-5" onClick={() => navigate('/')}>Go to the start page</Button>
    </Centered>
  );
}

function ShellRoutes({ appProps = {} }) {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { user, activeStudyId, previewMode, session } = useFeature0();
  const isInvestigator = Boolean(user && !user.isAnonymous);
  const { demoOnly } = useLayAuditConfig();
  const toDemo = Boolean(demoOnly) && pathname !== '/demo' && pathname !== '/demo/live';

  // Old join links put the code on the start page: /?code=ABC -> /join?code=ABC.
  const legacyJoin = !toDemo && pathname === '/' && new URLSearchParams(search).has('code');
  // An auditor with a study in progress on this device goes back to it. A finished
  // one doesn't: the next person at this computer has to be able to join.
  const backToStudy = (pathname === '/' || pathname === '/join') && activeStudyId && user?.isAnonymous
    && !previewMode && session?.status !== 'complete';
  useEffect(() => {
    if (toDemo) navigate('/demo', { replace: true });
    else if (legacyJoin) navigate(`/join${search}`, { replace: true });
    else if (backToStudy) navigate(`/study/${activeStudyId}`, { replace: true });
  }, [toDemo, legacyJoin, backToStudy, activeStudyId, search, navigate]);
  if (toDemo || legacyJoin || backToStudy) return <Loading />;

  if (pathname === '/demo') return <DemoExample />;
  if (pathname === '/demo/live') return <DemoSession appProps={appProps} />;
  if (pathname === '/join') return <Feature0Gate initialRole="auditor" />;

  let m = matchPath('/study/:id', pathname);
  if (m) return <AuditorStudy studyId={m.id} appProps={appProps} />;

  m = matchPath('/studies/:id/:section?', pathname);
  if (m) {
    if (!isInvestigator) return <Feature0Gate initialRole="investigator" />;
    if (m.section === 'preview') return <PreviewSession studyId={m.id} appProps={appProps} />;
    if (m.section === 'findings') return <StudyFindings key={m.id} studyId={m.id} />;
    if (m.section === 'data') return <StudyData studyId={m.id} />;
    return <StudyEditor studyId={m.id} section={m.section || 'details'} />;
  }

  if (pathname === '/') return isInvestigator ? <StudyDashboard /> : <Feature0Gate />;
  return <NotFound />;
}

export default function Feature0Shell({ appProps = {} }) {
  return (
    <Feature0Provider>
      <ShellRoutes appProps={appProps} />
    </Feature0Provider>
  );
}
