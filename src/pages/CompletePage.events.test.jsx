// The end of a session is announced to the page around the app, under the current
// event name and the one from before the tool was called LayAudit.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';

vi.mock('../components/ConversationHistory/ConversationHistory', () => ({ default: () => null }));
import CompletePage from './CompletePage';

const NAMES = ['layaudit:audit-finished', 'trails-chatbot:audit-finished'];
const heard = vi.fn();
const listen = (e) => heard(e.type, e.detail.conversationIds);
afterEach(() => NAMES.forEach((n) => document.removeEventListener(n, listen)));

test('finishing announces the conversation ids once under each name', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  NAMES.forEach((n) => document.addEventListener(n, listen));
  const root = createRoot(document.createElement('div'));
  const page = (conversations) => (
    <CompletePage
      conversations={conversations}
      timerSystem={{ canStartNewChat: () => false }}
      STATE={{ COMPLETE: 'complete' }}
      expectedConversations={1}
    />
  );
  await act(async () => root.render(page([{ id: 'c1', state: 'complete' }])));
  await act(async () => root.render(page([{ id: 'c1', state: 'complete' }])));
  expect(heard.mock.calls).toEqual(NAMES.map((n) => [n, ['c1']]));
  await act(async () => root.unmount());
});
