// IndexedDBStore — local-mode ConversationStore (Dexie / IndexedDB in the browser).
import Dexie from 'dexie';
import { Conversation } from '../models';
import { BaseConversationStore, matchesScope, conversationRules } from './ConversationStore';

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

  // Each write runs in one transaction (read, check the rules, write), so a
  // second tab can't slip a change in between.
  async updateConversation(id, updatedData) {
    return this.db.transaction('rw', this.db.conversations, async () => {
      conversationRules.assertOpen(await this.db.conversations.get(id), updatedData.state);
      await this.db.conversations.update(id, updatedData);
      return this.db.conversations.get(id);
    });
  }

  async appendChatEvent(id, event, state = null) {
    return this.db.transaction('rw', this.db.conversations, async () => {
      const conv = await this.db.conversations.get(id);
      if (conversationRules.hasEvent(conv, event)) return conv;
      conversationRules.assertOpen(conv, state);
      conv.chatEvents = [...(conv.chatEvents || []), event];
      if (state) conv.state = state;
      await this.db.conversations.put(conv);
      return conv;
    });
  }

  async completeConversation(id, result = {}) {
    return this.db.transaction('rw', this.db.conversations, async () => {
      const conv = await this.db.conversations.get(id);
      if (conv && conv.state === 'complete') return conv;
      conversationRules.complete(conv, result);
      await this.db.conversations.put(conv);
      return conv;
    });
  }

  async addConversation(conversation) {
    return this.db.conversations.add(conversation);
  }

  /** Delete every conversation in this database (the demo starts each visit fresh). */
  async clear() {
    await this.db.conversations.clear();
  }
}

export default IndexedDBStore;
