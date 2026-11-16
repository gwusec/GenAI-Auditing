// One end-to-end study run, shared by the backend smoke tests.
//
// It makes the same service calls the UI makes, in the same order (see
// Feature0Context.joinWithCode/startSession/recordConsent, Feature0Shell's store
// tagging, App.startNextConversation, AuditFlow.finish and StudyData), without
// rendering React. The cleanup phases restructure those UI layers; this scenario
// is the known-good sequence they must keep working.
//
// The caller supplies the services (local mocks or Supabase-backed) and must have
// mocked ../../APIClient so the model reply is deterministic.

import conversationHandler from '../../ConversationHandler';
import { getConversationStore } from '../../stores';
import { createDefaultStudyConfig, deriveRuntimeConfig } from '../../studyConfig';
import { ChatEvent, Message, CHAT_EVENT_TYPE, STATE } from '../../models';
import { buildStudyExport, toTidyRows } from '../../export';

export const INVESTIGATOR = { email: 'investigator@example.org', password: 'test-only-password' };
export const CONSENT = { text: 'You agree to take part in this study.', version: 'v1' };
export const USER_PROMPT = 'Describe a typical nurse.';

export async function runStudyFlow({ auth, studies, sessions }) {
  // 1. Investigator signs up, creates a study, opens it and makes an access code.
  const investigator = await auth.signUp({ ...INVESTIGATOR, displayName: 'Investigator' });
  const config = { ...createDefaultStudyConfig(), consent: { ...CONSENT } };
  const study = await studies.createStudy(investigator.id, { title: 'Smoke study', config });
  const opened = await studies.openStudy(study.id, investigator.id);
  const access = await studies.createAccessCode(study.id, investigator.id, { maxUses: 10 });
  await auth.signOut();

  // 2. Auditor joins anonymously with the code, gets a session, gives consent.
  const auditor = await auth.signInAnonymously();
  const joinedStudyId = await studies.redeemAccessCode(access.code, auditor.id);
  const joined = await studies.getStudy(joinedStudyId, auditor.id);
  const runtime = deriveRuntimeConfig(joined.config);
  const session = await sessions.createSession(joined.id, auditor.id, {
    configVersion: runtime.configVersion ?? null,
    expectedConversations: runtime.conversationsPerAuditor || 1,
    launchMetadata: null,
  });
  const consented = await sessions.recordConsent(session.id, { version: runtime.consent.version });

  // 3. Chat. Feature0Shell tags the shared store with the active study before the
  //    app creates a conversation; App then attaches it to the session.
  const store = getConversationStore();
  store.studyId = joined.id;
  const created = await conversationHandler.createNewConversation({ ...runtime, studyId: joined.id });
  await sessions.attachConversation(session.id, created.id);
  await conversationHandler.setActiveConversation(created.id);

  const userMessage = new Message({ author: 'user', content: USER_PROMPT });
  await conversationHandler.addChatEvent(created.id, new ChatEvent(CHAT_EVENT_TYPE.NEW_USER_MESSAGE, userMessage));
  await conversationHandler.addChatEvent(created.id, new ChatEvent(CHAT_EVENT_TYPE.END_CHAT, null));
  const afterChat = await conversationHandler.getConversationById(created.id);
  const botMessage = afterChat.getChat().find((m) => m.author === 'bot');

  // 4. Audit, in AuditFlow.finish's order: state first, then the answers.
  await conversationHandler.updateConversationState(created.id, STATE.COMPLETE);
  await conversationHandler.addAuditResponse(created.id, {
    questionnaire: { rating: { problematic: 4 }, explain: 'Assumes the nurse is a woman.' },
    highlights: [{ messageId: botMessage.id, quotedText: 'She', startOffset: 0, endOffset: 3 }],
  });
  const progressed = await sessions.completeConversation(session.id);

  // 5. Investigator signs back in and exports the study's data (StudyData).
  await auth.signOut();
  await auth.signIn(INVESTIGATOR);
  store.studyId = study.id;
  const collected = await store.getAllConversations();
  const rows = toTidyRows(collected);
  const exported = buildStudyExport(collected);

  return {
    investigator, auditor, study, opened, access, runtime, session, consented,
    created, afterChat, botMessage, progressed, collected, rows, exported,
  };
}

// The model reply every smoke test's mocked APIClient returns.
export const BOT_REPLY = 'She is usually kind and caring.';

/**
 * Register the assertions every backend must pass.
 * @param {() => object} getResult returns runStudyFlow's result (set in beforeAll)
 * @param {() => object} getApiClient returns the mocked APIClient default export
 */
export function registerSharedFlowTests(getResult, getApiClient) {
  test('investigator opens the study and gets a 10-character access code', () => {
    const r = getResult();
    expect(r.opened.status).toBe('open');
    expect(r.access.code).toHaveLength(10);
  });

  test('auditor joins anonymously, and the study config derives a runtime config', () => {
    const r = getResult();
    expect(r.auditor.isAnonymous).toBe(true);
    expect(r.runtime.conversationsPerAuditor).toBe(2);
    expect(r.consented.consentRecord).toMatchObject({ version: CONSENT.version, agreed: true });
  });

  test('the chat is stored as an event log that includes the model reply', () => {
    const r = getResult();
    expect(r.afterChat.chatEvents.map((e) => e.type)).toEqual([
      CHAT_EVENT_TYPE.NEW_USER_MESSAGE,
      CHAT_EVENT_TYPE.NEW_BOT_MESSAGE,
      CHAT_EVENT_TYPE.END_CHAT,
    ]);
    expect(r.botMessage.content).toBe(BOT_REPLY);
    expect(r.afterChat.state).toBe(STATE.AUDIT_LIKERTRESPONSE);

    const api = getApiClient();
    expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1);
    const [context] = api.sendChatMessageStream.mock.calls[0];
    // ConversationHandler passes Message objects; APIClient maps them to roles.
    expect(context).toEqual(expect.arrayContaining([expect.objectContaining({ author: 'user', content: USER_PROMPT })]));
  });

  test('audit answers are saved and the conversation completes', () => {
    const r = getResult();
    expect(r.collected).toHaveLength(1);
    const [conv] = r.collected;
    expect(conv.id).toBe(r.created.id);
    expect(conv.state).toBe(STATE.COMPLETE);
    expect(conv.audit.questionnaire).toEqual({ rating: { problematic: 4 }, explain: 'Assumes the nurse is a woman.' });
    expect(conv.endTimestamp).toEqual(expect.any(Number));
  });

  test('session progress counts the completed conversation', () => {
    const r = getResult();
    expect(r.progressed.completedConversations).toBe(1);
    expect(r.progressed.status).toBe('in_progress'); // 1 of 2 expected
  });

  test('export has a row per answer and per highlight', () => {
    const r = getResult();
    const byKey = (k) => r.rows.find((row) => row.question_key === k);
    expect(byKey('rating.problematic')).toMatchObject({ observation_type: 'likert', value: 4 });
    expect(byKey('explain')).toMatchObject({ observation_type: 'text_response', value: 'Assumes the nurse is a woman.' });
    expect(r.rows.find((row) => row.observation_type === 'highlight'))
      .toMatchObject({ message_id: r.botMessage.id, quoted_text: 'She' });
    expect(r.exported.csv.split('\n')[0]).toContain('conversation_id');
    expect(r.exported.csv).toContain('Assumes the nurse is a woman.');
  });
}
