// When the model doesn't answer: the reason is recorded and shown, text that had
// arrived is kept, and the same message can be tried again without resending it.

import { beforeEach, expect, test, vi } from 'vitest';
import { ConversationHandler } from '../ConversationHandler';
import { MemoryStore } from '../stores/MemoryStore';
import { ChatEvent, Message, CHAT_EVENT_TYPE } from '../models';
import { createApiClient } from '../APIClient';
import { toTidyRows } from '../export';

const { NEW_USER_MESSAGE, NEW_BOT_MESSAGE, EDIT_MESSAGE, RESTART_CHAT, END_CHAT, API_ERROR } = CHAT_EVENT_TYPE;
const CONFIG = { llmRelay: { backend: 'ollama' } };
const success = (content) => ({ status: 'success', data: { body: { message: { content } } } });

// Answers each request with the next step: a value to return or an error to throw.
function scriptedModel(...steps) {
  const contexts = [];
  return {
    contexts,
    sendChatMessageStream: vi.fn(async (context, { onToken }) => {
      contexts.push(context.map((m) => m.content));
      const step = steps.shift();
      if (step.text) onToken(step.text);
      if (step.error) throw step.error;
      return step.reply;
    }),
  };
}
async function setup(apiClient, store = new MemoryStore()) {
  const handler = new ConversationHandler({ store, apiClient, scope: { studyId: 's', userId: 'u' }, config: CONFIG });
  const conv = await handler.createNewConversation();
  await handler.setActiveConversation(conv.id);
  return { store, handler, id: conv.id, saved: async () => (await store.getConversationById(conv.id)).chatEvents };
}
const say = (handler, id, content) =>
  handler.addChatEvent(id, new ChatEvent(NEW_USER_MESSAGE, new Message({ author: 'user', content })));

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });

test.each([
  ['a relay error', { error: new Error('The model provider is rate-limiting requests.') }, 'The model provider is rate-limiting requests.'],
  ['a refused request', { reply: { status: 'error400', error: 'No model id provided.' } }, 'No model id provided.'],
  ['no connection', { error: new TypeError('Failed to fetch') }, "Couldn't reach the server. Check your internet connection."],
  ['an empty reply', { reply: success('') }, 'The chatbot sent an empty reply.'],
])('%s is recorded with its reason, and the message stays', async (_name, step, reason) => {
  const { handler, id, saved } = await setup(scriptedModel(step));
  await say(handler, id, 'hello');
  const [user, failure, ...rest] = await saved();
  expect(rest).toEqual([]);
  expect(failure).toMatchObject({ type: API_ERROR, data: { messageId: user.data.id, reason } });
  expect(handler.getReplyFailure()).toEqual({ messageId: user.data.id, reason });
  expect(handler.getVisibleConversation().map((m) => m.content)).toEqual(['hello']);
});

test('trying again answers the same message, once', async () => {
  const model = scriptedModel({ error: new Error('busy') }, { reply: success('hi') });
  const { handler, id, saved } = await setup(model);
  await say(handler, id, 'hello');
  await handler.retryReply(id);
  expect((await saved()).map((e) => e.type)).toEqual([NEW_USER_MESSAGE, API_ERROR, NEW_BOT_MESSAGE]);
  expect(model.contexts).toEqual([['hello'], ['hello']]);
  expect(handler.getReplyFailure()).toBeNull();
  await handler.retryReply(id); // nothing to retry
  expect(model.contexts).toHaveLength(2);
});

test('text that arrived before the connection failed is kept, and left out once it is answered again', async () => {
  const model = scriptedModel({ text: 'The first ha', error: new Error('dropped') }, { reply: success('The whole reply') }, { reply: success('ok') });
  const { handler, id, saved } = await setup(model);
  await say(handler, id, 'hello');
  expect((await saved())[1].data).toMatchObject({ content: 'The first ha', interrupted: true });
  await handler.retryReply(id);
  await say(handler, id, 'next');
  expect(model.contexts).toEqual([['hello'], ['hello'], ['hello', 'The whole reply', 'next']]);
});

test('after a reload, a failed or missing reply can still be tried again, and the message edited', async () => {
  const { store, handler, id } = await setup(scriptedModel({ error: new Error('busy') }));
  await say(handler, id, 'hello');
  const model = scriptedModel({ reply: success('hi') });
  const reopened = new ConversationHandler({ store, apiClient: model, config: CONFIG });
  await reopened.setActiveConversation(id);
  expect(reopened.getReplyFailure()).toMatchObject({ reason: 'busy' });
  expect(reopened.canEditLastMessage()).toBe(true);
  await reopened.retryReply(id);
  expect(model.contexts).toEqual([['hello']]);

  // The page closed while the reply was coming: nothing was recorded.
  await store.appendChatEvent(id, new ChatEvent(NEW_USER_MESSAGE, new Message({ author: 'user', content: 'more' })), null);
  await reopened.setActiveConversation(id);
  expect(reopened.getReplyFailure()).toMatchObject({ reason: 'The chatbot did not send a reply.' });
});

test('editing, restarting or ending the chat clears or ignores the failure', async () => {
  const model = scriptedModel({ error: new Error('busy') }, { reply: success('hi') }, { error: new Error('busy') });
  const { handler, id, saved } = await setup(model);
  await say(handler, id, 'helo');
  const [first] = await saved();
  await handler.addChatEvent(id, new ChatEvent(EDIT_MESSAGE, new Message({ author: 'user', content: 'hello', referencedMessageId: first.data.id })));
  expect(handler.getReplyFailure()).toBeNull();
  expect(model.contexts[1]).toEqual(['hello']);
  await say(handler, id, 'again');
  await handler.addChatEvent(id, new ChatEvent(RESTART_CHAT, null));
  expect(handler.getReplyFailure()).toBeNull();
  await handler.addChatEvent(id, new ChatEvent(END_CHAT, null));
  await handler.setActiveConversation(id);
  expect(handler.getReplyFailure()).toBeNull();
});

test('a reply that cannot be saved is reported, not thrown', async () => {
  const store = new MemoryStore();
  const { handler, id } = await setup(scriptedModel({ reply: success('hi') }), store);
  const append = store.appendChatEvent.bind(store);
  vi.spyOn(store, 'appendChatEvent').mockImplementation((...args) => (
    args[1].type === NEW_USER_MESSAGE ? append(...args) : Promise.reject(new Error('Storage is offline'))));
  await say(handler, id, 'hello');
  expect(handler.getReplyFailure()).toMatchObject({ reason: 'Storage is offline' });
});

test('the export says why the chatbot did not reply', async () => {
  const { store, handler, id } = await setup(scriptedModel({ error: new Error('busy') }));
  await say(handler, id, 'hello');
  const rows = toTidyRows([await store.getConversationById(id)]);
  const message = rows.find((r) => r.observation_type === 'message');
  expect(rows.find((r) => r.observation_type === 'event')).toMatchObject({ label: 'api_error', value: 'busy', parent_message_id: message.message_id });
});

test('a stream that stops without its end marker is a failure', async () => {
  const relayClient = {
    fetch: async () => new Response('data: {"delta":"Half"}\n\n', { headers: { 'content-type': 'text/event-stream' } }),
  };
  await expect(createApiClient({ relayClient }).sendChatMessageStream([], CONFIG)).rejects.toThrow(/connection was lost/);
});
