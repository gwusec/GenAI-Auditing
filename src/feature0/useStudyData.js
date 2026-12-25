// useStudyData — one study's settings, sessions and conversations, for the
// investigator's data and findings pages. Reads exactly this study's
// conversations from the Backend's store, and keeps the investigators' own
// preview runs out unless asked for.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useBackend } from '../backend/LayAuditContext';
import { useFeature0 } from './Feature0Context';
import { recordConfigVersion } from '../tools/studies/recordConfigVersion';

/**
 * Which conversations are an investigator's own preview. The session says so; one
 * recorded before sessions did (or a conversation without a session) is judged by
 * its user, as before.
 */
export function previewTest(sessions, investigatorIds) {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  return ({ sessionId, userId }) => {
    const preview = byId.get(sessionId)?.preview;
    return typeof preview === 'boolean' ? preview : investigatorIds.has(userId);
  };
}

/** @param {string} studyId */
export default function useStudyData(studyId) {
  const backend = useBackend();
  const { user } = useFeature0();
  const [study, setStudy] = useState({ id: studyId, title: '' });
  const [all, setAll] = useState([]);
  const [allSessions, setAllSessions] = useState([]);
  const [configVersions, setConfigVersions] = useState([]);
  // Investigators' own preview runs are kept out of the data unless asked for.
  const [includePreviews, setIncludePreviews] = useState(false);
  // Local mode only: conversations saved in this browser before conversations
  // recorded their study. They can't be attributed, so they're offered separately.
  const [unlinked, setUnlinked] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const loaded = await backend.studies.getStudy(studyId, user.id);
      if (!loaded) throw new Error('This study was not found, or you do not have access to it.');
      setStudy(loaded);
      const store = backend.conversations;
      // Covers studies last saved before copies of their settings were kept.
      await recordConfigVersion(backend.studies, loaded, user.id);
      const [conversationList, sessionList, versions] = await Promise.all([
        store.listConversations({ studyId }),
        backend.sessions.listSessionsForStudy(studyId),
        backend.studies.listConfigVersions(studyId, user.id),
      ]);
      setAll(conversationList);
      setAllSessions(sessionList);
      setConfigVersions(versions);
      setUnlinked(backend.kind === 'local' ? await store.listConversations({ studyId: null }) : []);
    } catch (err) {
      setError(err.message || 'Could not load conversations for this study.');
      setAll([]);
      setAllSessions([]);
      setConfigVersions([]);
    } finally {
      setLoading(false);
    }
  }, [backend, studyId, user.id]);

  useEffect(() => { load(); }, [load]);

  const investigatorIds = useMemo(() => new Set([study.ownerId, user.id].filter(Boolean)), [study.ownerId, user.id]);
  const isPreview = useMemo(() => previewTest(allSessions, investigatorIds), [allSessions, investigatorIds]);
  const previewCount = useMemo(
    () => all.filter((c) => isPreview({ sessionId: c.sessionId, userId: c.userID })).length,
    [all, isPreview],
  );
  const conversations = useMemo(
    () => (includePreviews ? all : all.filter((c) => !isPreview({ sessionId: c.sessionId, userId: c.userID }))),
    [all, includePreviews, isPreview],
  );
  const sessions = useMemo(
    () => (includePreviews ? allSessions : allSessions.filter((s) => !isPreview({ sessionId: s.id, userId: s.auditorId }))),
    [allSessions, includePreviews, isPreview],
  );

  return {
    study, conversations, sessions, configVersions, unlinked, loading, error, setError, reload: load,
    previewCount, includePreviews, setIncludePreviews,
  };
}
