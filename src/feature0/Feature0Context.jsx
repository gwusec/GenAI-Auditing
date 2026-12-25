// Feature0Context — shares the signed-in user, the active study and the
// auditor session across the Feature 0 UI. The auth / study / session services
// come from the Backend (local or Supabase). Which screen shows is decided by the
// URL (Feature0Shell); this holds the state those screens share.

import React, { createContext, useContext, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { parseLaunchMetadata } from '../tools/sessions';
import { deriveRuntimeConfig } from '../tools/studyConfig';
import { useBackend } from '../backend/LayAuditContext';

const Feature0Context = createContext(null);

// A small localStorage record so an anonymous auditor who refreshes returns to
// their study instead of being dropped back to the access-code screen (the
// Supabase anon session survives a reload; the app's active-study state doesn't).
const RESUME_KEY = 'trails_auditor_resume';
function readResume() {
  try { return JSON.parse(localStorage.getItem(RESUME_KEY) || 'null'); } catch (_) { return null; }
}
function writeResume(rec) {
  try { localStorage.setItem(RESUME_KEY, JSON.stringify(rec)); } catch (_) { /* ignore */ }
}
function clearResume() {
  try { localStorage.removeItem(RESUME_KEY); } catch (_) { /* ignore */ }
}

// Everyone who joins gets their own anonymous account, so two people taking turns
// on one computer are never recorded as the same participant. An account made for
// a join that then failed (a mistyped code) hasn't been used yet: its id is kept
// here so the next attempt reuses it instead of creating another.
const UNUSED_GUEST_KEY = 'trails_unused_guest';
const readUnusedGuest = () => {
  try { return localStorage.getItem(UNUSED_GUEST_KEY); } catch (_) { return null; }
};
function writeUnusedGuest(id) {
  try {
    if (id) localStorage.setItem(UNUSED_GUEST_KEY, id);
    else localStorage.removeItem(UNUSED_GUEST_KEY);
  } catch (_) { /* ignore */ }
}

export function Feature0Provider({ children }) {
  const { auth, studies, sessions } = useBackend();
  const [user, setUser] = useState(() => auth.getCurrentUser());
  const [activeStudyId, setActiveStudyId] = useState(null);
  const [activeStudy, setActiveStudy] = useState(null); // full study object (incl. config)
  const [previewMode, setPreviewMode] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [session, setSession] = useState(null);          // current AuditorSession
  const [consentAgreed, setConsentAgreed] = useState(false);
  const [completion, setCompletion] = useState(null);   // arrives once the participant has finished

  useEffect(() => {
    const off = auth.onAuthChange((u) => setUser(u));
    return off;
  }, [auth]);
  const resumedRef = useRef(false);

  const signIn = useCallback((creds) => auth.signIn(creds), [auth]);
  const signUp = useCallback((fields) => auth.signUp(fields), [auth]);
  const signOut = useCallback(async () => {
    await auth.signOut();
    clearResume();
    setActiveStudyId(null);
    setActiveStudy(null);
    setPreviewMode(false);
    setSession(null);
    setCompletion(null);
    setConsentAgreed(false);
  }, [auth]);

  // Start an AuditorSession for a study the auditor/investigator is entering.
  // Best-effort: a session failure must never block the audit itself, so we log
  // and continue (the audit still records conversations in the store).
  const startSession = useCallback(async (study, auditorId, { capture = false, preview = false } = {}) => {
    try {
      let expectedConversations = 1;
      let configVersion = null;
      let configHash = null;
      try {
        const rt = deriveRuntimeConfig(study?.config);
        expectedConversations = rt.conversationsPerAuditor || 1;
        configVersion = rt.configVersion ?? null;
        configHash = rt.configHash ?? null;
      } catch (_) { /* draft/legacy config — fall back to a single conversation */ }

      const launchMetadata = capture && typeof window !== 'undefined'
        ? parseLaunchMetadata(window.location.search, {
            enabled: !!study?.config?.launchCapture?.enabled,
          })
        : null;

      const s = await sessions.createSession(study.id, auditorId || null, {
        configVersion,
        configHash,
        expectedConversations,
        launchMetadata,
        preview,
      });
      setSession(s);
      return s;
    } catch (err) {
      console.warn('Could not start auditor session (continuing without one):', err?.message || err);
      setSession(null);
      return null;
    }
  }, [sessions]);

  const loadStudy = useCallback(async (studyId, asUserId) => {
    try {
      const s = await studies.getStudy(studyId, asUserId);
      setActiveStudy(s);
      return s;
    } catch (_) {
      setActiveStudy(null);
      return null;
    }
  }, [studies]);

  // Resume an anonymous auditor's study after a page refresh. The Supabase anon
  // session restores asynchronously (INITIAL_SESSION), so once `user` arrives and
  // we're not already in a study, re-open the persisted study and rehydrate its
  // session. Only anonymous auditors auto-resume — a signed-in investigator lands
  // on their dashboard. Runs at most once per mount. (Defined AFTER loadStudy so
  // its dependency reference isn't in the temporal dead zone.)
  useEffect(() => {
    if (resumedRef.current || !user || !user.isAnonymous || activeStudyId) return;
    const rec = readResume();
    if (!rec || !rec.studyId) return;
    resumedRef.current = true;
    setResuming(true);
    (async () => {
      const study = await loadStudy(rec.studyId, user.id);
      if (!study) { clearResume(); setResuming(false); return; }
      try { deriveRuntimeConfig(study.config); }
      catch (_) { clearResume(); setResuming(false); return; }
      // Restore the session before entering the study: the audit session's
      // conversations are stamped with it from the start.
      if (rec.sessionId) {
        try {
          const s = await sessions.getSession(rec.sessionId);
          if (s) setSession(s);
        } catch (_) { /* non-fatal — the audit still records conversations */ }
      }
      setPreviewMode(false);
      if (rec.consented) setConsentAgreed(true);
      setActiveStudyId(rec.studyId);
      setResuming(false);
    })();
  }, [user, activeStudyId, loadStudy, sessions]);

  // Auditor flow: ensure an (anonymous) session, redeem the code, load the study,
  // then open an AuditorSession (with launch-metadata capture when the study opts in).
  const joinWithCode = useCallback(async (code) => {
    let current = auth.getCurrentUser();
    if (current?.isAnonymous && current.id !== readUnusedGuest()) {
      // Someone already took part under this account.
      clearResume();
      setActiveStudyId(null);
      setActiveStudy(null);
      setSession(null);
      await auth.signOut();
      current = null;
    }
    if (!current) {
      current = await auth.signInAnonymously();
      writeUnusedGuest(current.id);
    }
    const studyId = await studies.redeemAccessCode(code, current.id);
    writeUnusedGuest(null);
    const study = await loadStudy(studyId, current.id);
    if (!study) throw new Error('Study could not be loaded');
    // Auditor sessions must always use a strictly valid, reproducible config.
    // Lenient derivation is reserved for an investigator previewing a draft.
    deriveRuntimeConfig(study.config);
    // Open the auditor session first so the audit session starts with its id.
    const s = await startSession(study || { id: studyId }, current.id, { capture: true });
    setPreviewMode(false);
    setCompletion(null);
    setConsentAgreed(false);
    setActiveStudyId(studyId);
    // Remember the study (+ session) so a page refresh resumes it (see resume effect).
    writeResume({ studyId, sessionId: s?.id ?? null, consented: false });
    return studyId;
  }, [auth, studies, loadStudy, startSession]);

  // Investigator preview: enter their own study's audit session (no code needed).
  const previewStudy = useCallback(async (study) => {
    const current = auth.getCurrentUser();
    await startSession(study, current?.id || null, { preview: true });
    setPreviewMode(true);
    setActiveStudy(study);
    setConsentAgreed(false);
    setActiveStudyId(study.id);
  }, [auth, startSession]);

  // Record informed consent on the current session and unlock the audit.
  const recordConsent = useCallback(async (version) => {
    setConsentAgreed(true); // optimistic — consent is a UI gate, not a hard dependency on the store
    const rec = readResume();
    if (rec) writeResume({ ...rec, consented: true }); // don't re-prompt consent after a refresh
    if (session) {
      try { await sessions.recordConsent(session.id, { version: version ?? null }); }
      catch (err) { console.warn('Could not persist consent record:', err?.message || err); }
    }
  }, [session, sessions]);

  // Attach a conversation to the session as it's created.
  const attachConversation = useCallback(async (conversationId) => {
    if (!session || !conversationId) return;
    try { await sessions.attachConversation(session.id, conversationId); }
    catch (err) { console.warn('Could not attach conversation to session:', err?.message || err); }
  }, [session, sessions]);

  // Mark a conversation complete (progresses the session toward N).
  const completeConversation = useCallback(async (conversationId) => {
    if (session) {
      try {
        const updated = await sessions.completeConversation(session.id, conversationId);
        setSession(updated);
      } catch (err) { console.warn('Could not mark conversation complete:', err?.message || err); }
    }
    // The database sends a participant the completion code only now.
    if (activeStudy?.config?.participantCopy) {
      try {
        const study = await studies.getStudy(activeStudy.id);
        setCompletion(study?.config?.completion ?? { code: null, redirectUrl: null });
      } catch (err) { console.warn('Could not load the completion code:', err?.message || err); }
    }
  }, [session, sessions, activeStudy, studies]);

  // Leave the audit session and return to the dashboard / gate.
  const exitStudy = useCallback(() => {
    clearResume(); // leaving the study on purpose -> don't auto-resume it
    // The participant is done: the next person here starts as someone new.
    if (auth.getCurrentUser()?.isAnonymous) {
      Promise.resolve(auth.signOut()).catch((err) => console.warn('Could not sign the participant out:', err?.message || err));
    }
    setActiveStudyId(null);
    setActiveStudy(null);
    setPreviewMode(false);
    setSession(null);
    setCompletion(null);
    setConsentAgreed(false);
  }, [auth]);

  // Does this device hold an in-progress session for a study (so its page can
  // wait for the resume instead of asking for the code again)?
  const hasSavedSessionFor = useCallback((studyId) => {
    const rec = readResume();
    return Boolean(rec && rec.studyId === studyId);
  }, []);

  const value = useMemo(() => ({
    auth, studies, sessions, user,
    activeStudyId, setActiveStudyId, activeStudy, loadStudy,
    previewMode, resuming, hasSavedSessionFor,
    session, completion, consentAgreed, recordConsent, attachConversation, completeConversation,
    signIn, signUp, signOut, joinWithCode, previewStudy, exitStudy,
  }), [auth, studies, sessions, user, activeStudyId, activeStudy, loadStudy, previewMode, resuming,
       hasSavedSessionFor, session, completion, consentAgreed, recordConsent, attachConversation, completeConversation,
       signIn, signUp, signOut, joinWithCode, previewStudy, exitStudy]);

  return <Feature0Context.Provider value={value}>{children}</Feature0Context.Provider>;
}

export function useFeature0() {
  const ctx = useContext(Feature0Context);
  if (!ctx) throw new Error('useFeature0 must be used within a Feature0Provider');
  return ctx;
}

export default Feature0Context;
