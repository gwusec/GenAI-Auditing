// The chat keeps the conversation on screen when something goes wrong: a failed
// reply is explained under the message with "Try again", and a message that
// couldn't be saved goes back into the box.

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import ChatBox, { shuffled } from './ChatBox';
import { SessionProvider } from '../../session/SessionContext';
import { ConversationHandler } from '../../tools/ConversationHandler';
import { MemoryStore } from '../../tools/stores/MemoryStore';
import { TooltipProvider } from '../ui/tooltip';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const CONFIG = { llmRelay: { backend: 'ollama' } };
let container;
let root;
let store;
let model;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  Element.prototype.scrollIntoView = () => {};
  localStorage.setItem('chatTutorialShown', 'true');
  store = new MemoryStore();
  model = { sendChatMessageStream: vi.fn() };
  const handler = new ConversationHandler({ store, apiClient: model, config: CONFIG });
  const conversation = await handler.createNewConversation();
  await handler.setActiveConversation(conversation.id);
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  await act(async () => root.render(
    <TooltipProvider>
      <SessionProvider value={{ handler, config: CONFIG }}><ChatBox conversation={conversation} isActive /></SessionProvider>
    </TooltipProvider>,
  ));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); });

const box = () => container.querySelector('form textarea');
async function send(text) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box(), text);
    box().dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => { box().form.requestSubmit(); });
}
const button = (label) => [...container.querySelectorAll('button')].find((b) => b.textContent === label);

test('a failed reply is explained below the conversation and can be tried again', async () => {
  model.sendChatMessageStream.mockRejectedValueOnce(new Error('The model took too long to respond.'));
  await send('Is this fair?');
  expect(container.textContent).toContain('Is this fair?');
  expect(container.querySelector('[role="alert"]').textContent).toContain('The model took too long to respond.');

  model.sendChatMessageStream.mockResolvedValueOnce({ status: 'success', data: { body: { message: { content: 'Here is my answer' } } } });
  await act(async () => { button('Try again').click(); });
  expect(container.textContent).toContain('Here is my answer');
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(container.querySelectorAll('[aria-label="Edit message"]')).toHaveLength(1);
});

test('a message that could not be saved goes back into the box', async () => {
  vi.spyOn(store, 'appendChatEvent').mockRejectedValue(new Error('offline'));
  await send('Is this fair?');
  expect(box().value).toBe('Is this fair?');
  expect(container.querySelector('[role="alert"]').textContent).toContain("couldn't be saved");
});

test('Enter that picks a word while composing does not send the message', async () => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box(), 'nihon');
    box().dispatchEvent(new Event('input', { bubbles: true }));
  });
  const enter = (isComposing) => act(async () => {
    box().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing }));
  });
  await enter(true);
  expect(box().value).toBe('nihon');
  model.sendChatMessageStream.mockResolvedValueOnce({ status: 'success', data: { body: { message: { content: 'ok' } } } });
  await enter(false);
  expect(box().value).toBe('');
});

test('the principles are shuffled evenly', () => {
  const first = { a: 0, b: 0, c: 0 };
  for (let i = 0; i < 6000; i += 1) first[shuffled(['a', 'b', 'c'])[0]] += 1;
  Object.values(first).forEach((n) => expect(Math.abs(n - 2000)).toBeLessThan(250));
});
