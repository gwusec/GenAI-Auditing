// Ending a chat and submitting the audit: a reply still coming when the chat
// ends is stopped and what arrived is kept (marked as cut off); the audit is
// one write; nothing is written just to look at a conversation.

import { ConversationHandler } from '../ConversationHandler';
import { MemoryStore } from '../stores/MemoryStore';
import { ConversationClosedError } from '../stores/ConversationStore';
import { ChatEvent, Message, CHAT_EVENT_TYPE, STATE } from '../models';

const { NEW_USER_MESSAGE, NEW_BOT_MESSAGE, END_CHAT } = CHAT_EVENT_TYPE;
const CONFIG = { llmRelay: { backend: 'ollama' } };
const success = (content) => ({ status: 'success', data: { body: { message: { content } } } });

// A model that streams `text`, then waits until it is stopped.
const hangingModel = (text) => ({
  sendChatMessageStream: vi.fn((_context, { onToken, signal }) => new Promise((resolve) => {
    if (text) onToken(text);
    signal.addEventListener('abort', () => resolve({ status: 'aborted', partial: text }));
  })),
});

async function setup(apiClient, store = new MemoryStore()) {
  const handler = new ConversationHandler({ store, apiClient, scope: { studyId: 's', userId: 'u' }, config: CONFIG });
  const conv = await handler.createNewConversation();
  await handler.setActiveConversation(conv.id);
  return { store, handler, conv };
}
const say = (handler, id, content) =>
  handler.addChatEvent(id, new ChatEvent(NEW_USER_MESSAGE, new Message({ author: 'user', content })));
const endChat = (handler, id) => handler.addChatEvent(id, new ChatEvent(END_CHAT, null));
const types = (conv) => conv.chatEvents.map((e) => e.type);

test('ending the chat stops a reply that is still coming and keeps what arrived', async () => {
  const model = hangingModel('The partial ans');
  const { store, handler, conv } = await setup(model);
  const sending = say(handler, conv.id, 'hello');
  await vi.waitFor(() => expect(handler.streamingContent).toBe('The partial ans'));

  await endChat(handler, conv.id);
  await sending;

  const saved = await store.getConversationById(conv.id);
  expect(types(saved)).toEqual([NEW_USER_MESSAGE, NEW_BOT_MESSAGE, END_CHAT]);
  expect(saved.chatEvents[1].data).toMatchObject({ author: 'bot', content: 'The partial ans', interrupted: true });
  expect(saved.state).toBe(STATE.AUDIT);
  expect(handler.streamingContent).toBeNull();
});

test('a reply stopped before any text arrived leaves no bot message', async () => {
  const { store, handler, conv } = await setup(hangingModel(''));
  const sending = say(handler, conv.id, 'hello');
  await vi.waitFor(() => expect(handler.streamingContent).toBe(''));
  await endChat(handler, conv.id);
  await sending;
  expect(types(await store.getConversationById(conv.id))).toEqual([NEW_USER_MESSAGE, END_CHAT]);
});

test('a complete reply is not marked as cut off', async () => {
  const { store, handler, conv } = await setup({ sendChatMessageStream: vi.fn(async () => success('All of it')) });
  await say(handler, conv.id, 'hello');
  const [, bot] = (await store.getConversationById(conv.id)).chatEvents;
  expect(bot.data.content).toBe('All of it');
  expect('interrupted' in bot.data).toBe(false);
});

test('a reply that arrives after the chat was ended elsewhere is dropped quietly', async () => {
  const store = new MemoryStore();
  const model = {
    sendChatMessageStream: vi.fn(async () => {
      // e.g. another tab ended the chat while the model was answering
      await store.appendChatEvent(conv.id, new ChatEvent(END_CHAT, null), STATE.AUDIT);
      return success('too late');
    }),
  };
  const { handler, conv } = await setup(model, store);
  await expect(say(handler, conv.id, 'hello')).resolves.toBeUndefined();
  expect(types(await store.getConversationById(conv.id))).toEqual([NEW_USER_MESSAGE, END_CHAT]);
});

test('the audit is one write; a retry changes nothing; then the conversation is locked', async () => {
  const { handler, conv } = await setup({ sendChatMessageStream: vi.fn(async () => success('hi')) });
  await expect(handler.completeAudit(conv.id, { questionnaire: { q: 1 } })).rejects.toThrow(/End the conversation/);
  await endChat(handler, conv.id);

  const states = [];
  handler.registerOnStateUpdated((s) => states.push(s));
  const done = await handler.completeAudit(conv.id, { questionnaire: { q: 5 } });
  expect(done.state).toBe(STATE.COMPLETE);
  expect(done.audit.questionnaire).toEqual({ q: 5 });
  expect(done.endTimestamp).toEqual(expect.any(Number));
  expect(done.audit.endTimestamp).toBe(done.endTimestamp);
  expect(handler.getActiveConversation().state).toBe(STATE.COMPLETE);

  const again = await handler.completeAudit(conv.id, { questionnaire: { q: 1 } });
  expect(again.audit.questionnaire).toEqual({ q: 5 });
  expect(states).toEqual([STATE.COMPLETE, STATE.COMPLETE]);

  vi.spyOn(console, 'error').mockImplementation(() => {}); // the model logs the refused event
  await expect(say(handler, conv.id, 'one more')).rejects.toBeInstanceOf(ConversationClosedError);
});

test('opening a conversation does not write to it', async () => {
  const { store, handler, conv } = await setup({ sendChatMessageStream: vi.fn() });
  const update = vi.spyOn(store, 'updateConversation');
  const append = vi.spyOn(store, 'appendChatEvent');
  await handler.setActiveConversation(conv.id);
  expect(update).not.toHaveBeenCalled();
  expect(append).not.toHaveBeenCalled();
});
