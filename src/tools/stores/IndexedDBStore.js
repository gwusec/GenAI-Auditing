// IndexedDBStore — local-mode ConversationStore (Dexie / IndexedDB in the browser).
import Dexie from 'dexie';
import { Conversation } from '../models';
import { BaseConversationStore, matchesScope } from './ConversationStore';

export class IndexedDBStore extends BaseConversationStore {
  /** @param {string} [dbName] the public demo uses its own database ('trailsDemo') */
  constructor(dbName = 'llmChatDatabase') {
    super();
    this.db = new Dexie(dbName);
    this.db.version(1).stores({
      conversations: 'id, userID, startTimestamp, endTimestamp, state, events, audit',
    });
    // v2: conversations carry their study + auditor session. Older records keep
    // studyId undefined (shown to investigators as "not linked to a study").
    this.db.version(2).stores({
      conversations: 'id, userID, studyId, sessionId, startTimestamp, state',
    });
    this.db.conversations.mapToClass(Conversation);
  }

  async createConversation(scope = {}) {
    const conversation = new Conversation(scope);
    await this.db.conversations.add(conversation);
    return conversation;
  }

  async getConversationById(id) {
    return this.db.conversations.get(id);
  }

  async listConversations(scope = {}) {
    const all = await this.db.conversations.toArray();
    return all
      .filter((c) => matchesScope(c, scope))
      .sort((a, b) => a.startTimestamp - b.startTimestamp);
  }

  async updateConversation(id, updatedData) {
    await this.db.conversations.update(id, updatedData);
    return this.getConversationById(id);
  }

  // Append a single chat event (+ optional state) inside one transaction, so a
  // second tab can't interleave a write between the read and the update.
  async appendChatEvent(id, event, state = null) {
    return this.db.transaction('rw', this.db.conversations, async () => {
      const conv = await this.db.conversations.get(id);
      if (!conv) return undefined;
      conv.chatEvents = [...(conv.chatEvents || []), event];
      if (state) conv.state = state;
      await this.db.conversations.put(conv);
      return conv;
    });
  }

  async deleteConversation(id) {
    await this.db.conversations.delete(id);
  }

  async addConversation(conversation) {
    return this.db.conversations.add(conversation);
  }

  async deleteConversations(scope = {}) {
    const ids = (await this.listConversations(scope)).map((c) => c.id);
    await this.db.conversations.bulkDelete(ids);
  }
}

export default IndexedDBStore;
