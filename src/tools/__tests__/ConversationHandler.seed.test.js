// Integration glue: createNewConversation applies the study's conversation-control
// mode (Phase B wiring) and stamps the session scope. The store is a stub, so no
// database or network is touched.

import { ConversationHandler } from '../ConversationHandler';
import { Conversation, CHAT_EVENT_TYPE, STATE } from '../models';
import { withStudyConfigDefaults } from '../studyConfig/schema';
import { deriveRuntimeConfig } from '../studyConfig/deriveRuntimeConfig';

const runtime = (control) =>
  deriveRuntimeConfig(withStudyConfigDefaults({
    models: [{ provider: 'vllm', modelId: 'org/m', baseUrl: 'http://vllm:8000/v1' }],
    conversationControl: control,
  }));

let store;
beforeEach(() => {
  store = {
    createConversation: vi.fn(async (scope) => new Conversation(scope)),
    updateConversation: vi.fn(),
    appendChatEvent: vi.fn(),
    getConversationById: vi.fn(),
    listConversations: vi.fn(async () => []),
  };
});

const handlerWith = (config = {}, scope = { studyId: 's1', sessionId: 'sess1', userId: 'u1' }) =>
  new ConversationHandler({ store, scope, config });

test('creates the conversation in the session scope', async () => {
  const conv = await handlerWith().createNewConversation();
  expect(store.createConversation).toHaveBeenCalledWith({ studyId: 's1', sessionId: 'sess1', userId: 'u1' });
  expect(conv).toMatchObject({ studyId: 's1', sessionId: 'sess1', userID: 'u1' });
});

test('with no conversation control configured, creates a plain conversation', async () => {
  const conv = await handlerWith({}).createNewConversation();
  expect(conv.chatEvents).toEqual([]);
  expect(conv.provenance).toBeNull();
  expect(store.updateConversation).not.toHaveBeenCalled();
});

test('fixed_first_turn seeds the opening bot message + provenance, and persists', async () => {
  const conv = await handlerWith(runtime({ mode: 'fixed_first_turn', fixedFirstTurn: 'Hello there' })).createNewConversation();
  const bot = conv.chatEvents.filter((e) => e.type === CHAT_EVENT_TYPE.NEW_BOT_MESSAGE);
  expect(bot).toHaveLength(1);
  expect(bot[0].data.content).toBe('Hello there');
  expect(conv.provenance.controlMode).toBe('fixed_first_turn');
  expect(conv.provenance.modelConfigId).toBe('vllm:org/m');
  expect(store.updateConversation).toHaveBeenCalledWith(conv.id, conv);
});

test('seed_prompt injects no visible turn but records controlContext + provenance', async () => {
  const conv = await handlerWith(runtime({ mode: 'seed_prompt', seedPrompt: 'Frame it' })).createNewConversation();
  expect(conv.chatEvents).toEqual([]);
  expect(conv.controlContext).toEqual({ mode: 'seed_prompt', seedPrompt: 'Frame it' });
  expect(conv.provenance.controlMode).toBe('seed_prompt');
});

test('existing conversations are looked up in the session scope only', async () => {
  await handlerWith().getExistingConversations();
  expect(store.listConversations).toHaveBeenCalledWith({ studyId: 's1', sessionId: 'sess1', userId: 'u1' });
});

test('addReaction appends a NEW_REACTION event and persists', async () => {
  const conv = new Conversation('u');
  store.getConversationById.mockResolvedValue(conv);
  const reactions = await handlerWith().addReaction(conv.id, { messageId: 'm1', type: 'thumbs', value: 'up' });
  expect(reactions).toHaveLength(1);
  expect(reactions[0]).toMatchObject({ messageId: 'm1', type: 'thumbs', value: 'up' });
  // Append-only (§4.6): the reaction event is appended atomically, not written
  // via a whole-conversation rewrite.
  const [cid, evt, state] = store.appendChatEvent.mock.calls[0];
  expect(cid).toBe(conv.id);
  expect(evt.type).toBe(CHAT_EVENT_TYPE.NEW_REACTION);
  expect(state).toBeNull();
  expect(store.updateConversation).not.toHaveBeenCalled();
});

test('reactions are frozen once the chat has ended', async () => {
  for (const state of [STATE.AUDIT, STATE.COMPLETE]) {
    const conv = new Conversation('u');
    conv.state = state;
    store.getConversationById.mockResolvedValue(conv);
    await expect(handlerWith().addReaction(conv.id, { messageId: 'm1', type: 'flag', value: true }))
      .rejects.toThrow(/in progress/);
  }
  expect(store.appendChatEvent).not.toHaveBeenCalled();
});
