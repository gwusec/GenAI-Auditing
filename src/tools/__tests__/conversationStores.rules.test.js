// Every ConversationStore follows the rules migration 0006 enforces in Postgres:
// a conversation changes only while its chat is open, the chat can only stay
// open or end, and the audit answers + the complete state are one write that a
// retry can't change. (The Postgres side is tested in
// supabase/__tests__/migrations.test.js; here the Supabase store runs against
// the in-memory fake, which mirrors those RPCs.)

import 'fake-indexeddb/auto';
import { MemoryStore, createReplayStore } from '../stores/MemoryStore';
import { IndexedDBStore } from '../stores/IndexedDBStore';
import { SupabaseStore } from '../stores/SupabaseStore';
import { ConversationClosedError } from '../stores/ConversationStore';
import { ChatEvent, CHAT_EVENT_TYPE, Conversation, Message } from '../models';
import { createFakeSupabase } from './helpers/fakeSupabase';

async function supabaseStore() {
  const fake = createFakeSupabase();
  const { data } = await fake.auth.signUp({ email: 'a@x.test', password: 'pw' });
  const { data: study } = await fake.from('studies').insert({ owner_id: data.user.id, title: 'S' }).select().single();
  return { store: new SupabaseStore({ client: fake }), studyId: study.id };
}

const STORES = [
  ['MemoryStore', async () => ({ store: new MemoryStore(), studyId: 's' })],
  ['IndexedDBStore', async () => ({ store: new IndexedDBStore(`rules-${Math.random()}`), studyId: 's' })],
  ['SupabaseStore', supabaseStore],
];

// A chat event of `type`; message events carry a message.
const event = (type = CHAT_EVENT_TYPE.NEW_USER_MESSAGE) => new ChatEvent(type,
  type === CHAT_EVENT_TYPE.NEW_USER_MESSAGE || type === CHAT_EVENT_TYPE.NEW_BOT_MESSAGE
    ? new Message({ author: type === CHAT_EVENT_TYPE.NEW_USER_MESSAGE ? 'user' : 'bot', content: 'x' })
    : null);

describe.each(STORES)('%s', (_name, make) => {
  let store;
  let conv;
  beforeEach(async () => {
    const made = await make();
    store = made.store;
    conv = await store.createConversation({ studyId: made.studyId, userId: 'u' });
  });

  test('appends while the chat is open; refuses once it has ended', async () => {
    await store.appendChatEvent(conv.id, event());
    await store.appendChatEvent(conv.id, event(CHAT_EVENT_TYPE.END_CHAT), 'audit');
    await expect(store.appendChatEvent(conv.id, event(CHAT_EVENT_TYPE.NEW_BOT_MESSAGE)))
      .rejects.toBeInstanceOf(ConversationClosedError);
    const saved = await store.getConversationById(conv.id);
    expect(saved.chatEvents).toHaveLength(2);
    expect(saved.state).toBe('audit');
  });

  test('an append can only keep the chat open or end it', async () => {
    await expect(store.appendChatEvent(conv.id, event(), 'complete')).rejects.toThrow(/open or end/);
    expect((await store.getConversationById(conv.id)).state).toBe('chat');
  });

  test('completion saves the answers and the state in one write, only after the chat ended', async () => {
    await expect(store.completeConversation(conv.id, { audit: { q: 1 } })).rejects.toThrow(/End the conversation/);
    await store.appendChatEvent(conv.id, event(CHAT_EVENT_TYPE.END_CHAT), 'audit');

    const done = await store.completeConversation(conv.id, { audit: { questionnaire: { q: 5 } }, endTimestamp: 123 });
    expect(done).toBeInstanceOf(Conversation);
    expect(done).toMatchObject({ state: 'complete', endTimestamp: 123 });
    expect(done.audit.questionnaire).toEqual({ q: 5 });

    // A retry (e.g. after a lost response) returns it unchanged.
    const again = await store.completeConversation(conv.id, { audit: { questionnaire: { q: 1 } }, endTimestamp: 999 });
    expect(again.audit.questionnaire).toEqual({ q: 5 });
    expect(again.endTimestamp).toBe(123);
  });

  test('an ended chat cannot be rewritten', async () => {
    const current = await store.getConversationById(conv.id);
    current.chatEvents = [event()];
    await store.updateConversation(conv.id, current); // still open: allowed
    await store.appendChatEvent(conv.id, event(CHAT_EVENT_TYPE.END_CHAT), 'audit');

    const ended = await store.getConversationById(conv.id);
    ended.chatEvents = [];
    await expect(store.updateConversation(conv.id, ended)).rejects.toBeInstanceOf(ConversationClosedError);
    expect((await store.getConversationById(conv.id)).chatEvents).toHaveLength(2);
  });

  test('has no delete', () => {
    expect(store.deleteConversation).toBeUndefined();
    expect(store.deleteConversations).toBeUndefined();
  });
});

describe('MemoryStore', () => {
  test('starts from the given conversations and hands out copies', async () => {
    const store = new MemoryStore([{ id: 'c1', studyId: 's', userID: 'u', state: 'complete', chatEvents: [], audit: {}, startTimestamp: 1 }]);
    const first = await store.getConversationById('c1');
    first.state = 'chat';
    expect((await store.getConversationById('c1')).state).toBe('complete');
    expect((await store.listConversations({ studyId: 's', userId: 'u' })).map((c) => c.id)).toEqual(['c1']);
    await expect(store.appendChatEvent('c1', event())).rejects.toBeInstanceOf(ConversationClosedError);
  });
});

describe('view-only replay (createReplayStore)', () => {
  const exported = [
    { id: 'c1', studyId: 'their-study', userID: 'their-auditor', state: 'complete', chatEvents: [], audit: { q: 1 }, startTimestamp: 2 },
    { id: 'c2', studyId: 'their-study', userID: 'their-auditor', state: 'audit', chatEvents: [], audit: {}, startTimestamp: 1 },
  ];
  const scope = { studyId: 'replay', sessionId: null, userId: 'viewer' };

  test("shows the exported conversations in the viewer's scope, oldest first", async () => {
    for (const data of [exported, { conversations: exported }]) {
      const store = createReplayStore(data, scope);
      expect((await store.listConversations(scope)).map((c) => c.id)).toEqual(['c2', 'c1']);
    }
  });

  test('replayed conversations that have ended stay as they were', async () => {
    const store = createReplayStore(exported, scope);
    await expect(store.appendChatEvent('c1', event())).rejects.toBeInstanceOf(ConversationClosedError);
    await expect(store.appendChatEvent('c2', event())).rejects.toBeInstanceOf(ConversationClosedError);
    expect(exported[0].studyId).toBe('their-study'); // the input isn't changed either
  });

  test('never touches a real store', async () => {
    const real = new IndexedDBStore(`replay-real-${Math.random()}`);
    await real.addConversation({ id: 'mine', studyId: 'replay', userID: 'viewer', state: 'chat', chatEvents: [], audit: {}, startTimestamp: 0 });
    const store = createReplayStore(exported, scope);
    await store.createConversation(scope);
    expect((await real.listConversations()).map((c) => c.id)).toEqual(['mine']);
  });
});
