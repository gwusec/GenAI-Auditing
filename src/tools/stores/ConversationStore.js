// ConversationStore — the persistence seam. Two implementations: IndexedDBStore
// (local mode, in the browser) and SupabaseStore (Postgres). A Backend
// (src/backend) holds exactly one of them; nothing reads a store from global state.
//
// Every conversation belongs to a scope (study, auditor session, user). Stores
// stamp it on creation and filter by it on reads, so one browser can hold a
// demo, an investigator preview and several studies without them mixing.

/**
 * @typedef {Object} ConversationScope
 * @property {string|null} [studyId]   the study ('demo' for the public demo)
 * @property {string|null} [sessionId] the auditor session, when there is one
 * @property {string|null} [userId]    the auditor (or previewing investigator)
 */

/**
 * @typedef {Object} ConversationStore
 * @property {(scope: ConversationScope) => Promise<object>} createConversation
 * @property {(id: string) => Promise<object|undefined>} getConversationById
 * @property {(scope?: ConversationScope) => Promise<object[]>} listConversations
 *   oldest first. A key that is present filters (`{ studyId: null }` = conversations
 *   saved before conversations carried a study); an absent key doesn't.
 * @property {(id: string, data: object) => Promise<object>} updateConversation
 *   only while the chat is open (throws ConversationClosedError after that)
 * @property {(id: string, event: object, state?: string) => Promise<void>} appendChatEvent
 *   append one chat event (+ optional state: 'chat' or 'audit') without rewriting
 *   the others; only while the chat is open. An event already saved (same id) is
 *   left as it is, so a retry can't store it twice
 * @property {(id: string, result: {audit: object, endTimestamp?: number}) => Promise<object>} completeConversation
 *   save the audit answers and mark the conversation complete in one write. Only
 *   from the audit state; calling it again on a complete one returns it unchanged.
 * @property {(conversation: object) => Promise<any>} addConversation
 *   import an existing conversation object (the local stores; the database only
 *   accepts open chats this way)
 *
 * There is no delete: study data is never removed through the app (migration
 * 0006 gives auditors no delete rule), and view-only replay uses its own
 * in-memory store (MemoryStore) instead of clearing a real one.
 */

/** Does a conversation match a scope? Present keys must match; `userId` matches `userID`. */
export function matchesScope(conversation, scope = {}) {
  const has = (k) => Object.prototype.hasOwnProperty.call(scope, k) && scope[k] !== undefined;
  if (has('studyId') && (conversation.studyId ?? null) !== scope.studyId) return false;
  if (has('sessionId') && (conversation.sessionId ?? null) !== scope.sessionId) return false;
  if (has('userId') && (conversation.userID ?? conversation.userId ?? null) !== scope.userId) return false;
  return true;
}

/**
 * Thrown when something tries to change a conversation whose chat has ended.
 * The Supabase store maps the database's refusal (migration 0006) onto it.
 */
export class ConversationClosedError extends Error {
  constructor(message = 'This conversation has ended; it can no longer be changed') {
    super(message);
    this.name = 'ConversationClosedError';
  }
}

export const isConversationClosedError = (err) =>
  Boolean(err) && (err.name === 'ConversationClosedError' || /has ended; it can no longer be changed/.test(err.message || ''));

const COMPLETABLE_STATES = ['audit', 'audit_likertresponse', 'audit_highlight', 'audit_textresponse'];

/**
 * The rules migrations 0006 and 0007 enforce in Postgres, for the stores that keep data
 * in the browser (IndexedDBStore, MemoryStore), so both backends behave alike.
 */
export const conversationRules = {
  /** Is this event already saved (a retry after a lost response)? Then append nothing. */
  hasEvent(conversation, event) {
    return Boolean(event?.id) && (conversation?.chatEvents || []).some((e) => e?.id === event.id);
  },
  /** Appends and updates: only while the chat is open, and only chat -> audit. */
  assertOpen(conversation, nextState = null) {
    if (!conversation) throw new Error('Conversation not found');
    if (conversation.state !== 'chat') throw new ConversationClosedError();
    if (nextState != null && !['chat', 'audit'].includes(nextState)) {
      throw new Error(`A chat can only stay open or end (got ${nextState})`);
    }
  },
  /** The completed conversation, or the same object if it was already complete (a retry). */
  complete(conversation, { audit = {}, endTimestamp = null } = {}) {
    if (!conversation) throw new Error('Conversation not found');
    if (conversation.state === 'complete') return conversation;
    if (!COMPLETABLE_STATES.includes(conversation.state)) {
      throw new Error('End the conversation before submitting the audit');
    }
    conversation.audit = { ...(conversation.audit || {}), ...(audit || {}) };
    conversation.endTimestamp = endTimestamp ?? Date.now();
    conversation.state = 'complete';
    return conversation;
  },
};

const NOT_IMPLEMENTED = (name) => {
  throw new Error(`ConversationStore.${name}() not implemented by this store`);
};

/** Base class documenting the contract; concrete stores extend it. */
export class BaseConversationStore {
  async createConversation() { return NOT_IMPLEMENTED('createConversation'); }
  async getConversationById() { return NOT_IMPLEMENTED('getConversationById'); }
  async listConversations() { return NOT_IMPLEMENTED('listConversations'); }
  async updateConversation() { return NOT_IMPLEMENTED('updateConversation'); }
  async appendChatEvent() { return NOT_IMPLEMENTED('appendChatEvent'); }
  async completeConversation() { return NOT_IMPLEMENTED('completeConversation'); }
  async addConversation() { return NOT_IMPLEMENTED('addConversation'); }
}

export default BaseConversationStore;
