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
 * @property {(id: string, event: object, state?: string) => Promise<void>} appendChatEvent
 *   append one chat event (+ optional state) without rewriting the others
 * @property {(id: string) => Promise<void>} deleteConversation
 * @property {(conversation: object) => Promise<any>} addConversation  import an existing object
 * @property {(scope: ConversationScope) => Promise<void>} deleteConversations
 */

/** Does a conversation match a scope? Present keys must match; `userId` matches `userID`. */
export function matchesScope(conversation, scope = {}) {
  const has = (k) => Object.prototype.hasOwnProperty.call(scope, k) && scope[k] !== undefined;
  if (has('studyId') && (conversation.studyId ?? null) !== scope.studyId) return false;
  if (has('sessionId') && (conversation.sessionId ?? null) !== scope.sessionId) return false;
  if (has('userId') && (conversation.userID ?? conversation.userId ?? null) !== scope.userId) return false;
  return true;
}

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
  async deleteConversation() { return NOT_IMPLEMENTED('deleteConversation'); }
  async addConversation() { return NOT_IMPLEMENTED('addConversation'); }
  async deleteConversations() { return NOT_IMPLEMENTED('deleteConversations'); }
}

export default BaseConversationStore;
