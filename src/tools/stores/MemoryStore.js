// MemoryStore — a ConversationStore that lives only in memory, for view-only
// replay: an exported study is loaded into it and shown, and nothing touches the
// browser's real database (or Supabase). It follows the same rules as the other
// stores, so a replayed conversation that has ended can't be changed.
import { Conversation } from '../models';
import { BaseConversationStore, matchesScope, conversationRules } from './ConversationStore';

const copy = (value) => JSON.parse(JSON.stringify(value));
// Hand out copies (like a database would), as Conversation instances.
const asConversation = (data) => (data ? Object.assign(Object.create(Conversation.prototype), copy(data)) : undefined);

export class MemoryStore extends BaseConversationStore {
  /** @param {object[]} [conversations] conversation objects to start with */
  constructor(conversations = []) {
    super();
    this.rows = new Map();
    for (const c of conversations) this.rows.set(c.id, copy(c));
  }

  async createConversation(scope = {}) {
    const conversation = new Conversation(scope);
    this.rows.set(conversation.id, copy(conversation));
    return asConversation(conversation);
  }

  async getConversationById(id) {
    return asConversation(this.rows.get(id));
  }

  async listConversations(scope = {}) {
    return [...this.rows.values()]
      .filter((c) => matchesScope(c, scope))
      .sort((a, b) => (a.startTimestamp ?? 0) - (b.startTimestamp ?? 0))
      .map(asConversation);
  }

  async updateConversation(id, updatedData) {
    const row = this.rows.get(id);
    conversationRules.assertOpen(row, updatedData.state);
    this.rows.set(id, { ...row, ...copy(updatedData) });
    return this.getConversationById(id);
  }

  async appendChatEvent(id, event, state = null) {
    const row = this.rows.get(id);
    if (conversationRules.hasEvent(row, event)) return;
    conversationRules.assertOpen(row, state);
    row.chatEvents = [...(row.chatEvents || []), copy(event)];
    if (state) row.state = state;
  }

  async completeConversation(id, result = {}) {
    conversationRules.complete(this.rows.get(id), copy(result));
    return this.getConversationById(id);
  }

  async addConversation(conversation) {
    if (this.rows.has(conversation.id)) throw new Error(`Conversation ${conversation.id} already exists`);
    this.rows.set(conversation.id, copy(conversation));
    return conversation.id;
  }
}

/**
 * The store for view-only replay: the exported conversations (an array, or an
 * export object with `conversations`), placed in the replaying session's scope.
 * @param {object[]|{conversations: object[]}} exported
 * @param {import('./ConversationStore').ConversationScope} scope
 */
export function createReplayStore(exported, scope = {}) {
  const conversations = Array.isArray(exported) ? exported : (exported?.conversations || []);
  return new MemoryStore(conversations.map((c) => ({
    ...c,
    studyId: scope.studyId ?? null,
    sessionId: scope.sessionId ?? null,
    userID: scope.userId ?? null,
  })));
}

export default MemoryStore;
