// SessionContext — one audit session (the AuditSession component): its conversation
// handler, runtime config (from the study config) and who is auditing. Replaces
// the old global AppConfig object and the module-level conversationHandler.

import { createContext, useContext } from 'react';

/**
 * @typedef {Object} AuditSession
 * @property {import('../tools/ConversationHandler').ConversationHandler} handler
 * @property {object} config   runtime config (studyConfig/deriveRuntimeConfig)
 * @property {string|null} userId
 * @property {import('../tools/stores/ConversationStore').ConversationScope} scope
 */

const SessionContext = createContext(null);

export const SessionProvider = SessionContext.Provider;

/** @returns {AuditSession} */
export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession must be used inside an audit session (<AuditSession>).');
  return session;
}

export default SessionContext;
