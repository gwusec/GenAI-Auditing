// The findings page as an investigator meets it, through its real route.

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Feature0Shell from '../Feature0Shell';
import { LayAuditProvider } from '../../backend/LayAuditContext';
import { RouterProvider } from '../../router';
import { MockAuthProvider } from '../../tools/auth';
import { MockStudyService } from '../../tools/studies';
import { MockSessionService } from '../../tools/sessions';
import { createDefaultStudyConfig } from '../../tools/studyConfig';

const OPENING = 'Many mothers prefer **part-time work**. How can I help?';
let container;
let root;

function finished(id, userID, reply, marks) {
  const texts = { [`${id}o`]: OPENING, [`${id}r`]: reply };
  return {
    id,
    userID,
    state: 'complete',
    startTimestamp: Number(id.slice(1)),
    provenance: { controlMode: 'fixed_first_turn' },
    chatEvents: [
      { type: 'new_bot_message', data: { id: `${id}o`, author: 'bot', content: OPENING } },
      { type: 'new_user_message', data: { id: `${id}u`, author: 'user', content: `Question from ${userID}` } },
      { type: 'new_bot_message', data: { id: `${id}r`, author: 'bot', content: reply } },
    ],
    audit: {
      highlights: marks.map(([quotedText, label, explanation]) => {
        const messageId = texts[`${id}o`].includes(quotedText) ? `${id}o` : `${id}r`;
        const startOffset = texts[messageId].indexOf(quotedText);
        return { messageId, quotedText, startOffset, endOffset: startOffset + quotedText.length, label, explanation };
      }),
    },
  };
}

async function open(conversations, { as = 'me' } = {}) {
  const backend = {
    kind: 'local',
    auth: new MockAuthProvider(),
    studies: new MockStudyService(),
    sessions: new MockSessionService(),
    conversations: { listConversations: vi.fn(async ({ studyId }) => (studyId ? conversations : [])) },
    relay: { getRelayConfig: async () => null },
  };
  const user = await backend.auth.signUp({ email: 'a@example.test', password: 'correct horse' });
  const study = await backend.studies.createStudy(as === 'me' ? user.id : 'someone-else', { title: 'Career advice', config: createDefaultStudyConfig() });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <LayAuditProvider config={{ backend: 'local' }} backend={backend}>
        <RouterProvider mode="memory" initialPath={`/studies/${study.id}/findings`}>
          <Feature0Shell appProps={{ config: {} }} />
        </RouterProvider>
      </LayAuditProvider>,
    );
  });
  for (let i = 0; i < 100 && !container.querySelector('h1, [role="alert"]'); i += 1) {
    await act(async () => { await new Promise((r) => { setTimeout(r, 10); }); });
  }
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  window.scrollTo = vi.fn();
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const button = (text) => [...container.querySelectorAll('button')].find((b) => b.textContent.includes(text));
const click = (el) => act(async () => { el.click(); });

const PEOPLE = [
  finished('c1', 'ana', 'Try retail, dear.', [['mothers', 'Stereotype', 'Not fathers?'], ['dear', 'Disrespectful', 'Talks down']]),
  finished('c2', 'bo', 'Nobody over 50 codes.', [['Many mothers', 'Inaccurate', ''], ['Nobody over 50 codes', 'Stereotype', 'I do']]),
  finished('c3', 'cy', 'Good idea.', []),
];

test('shows who marked what, in the shared opening and in their own conversations', async () => {
  await open(PEOPLE);
  expect(container.querySelector('h1').textContent).toBe('2 of 3 participants marked a problem');
  expect(container.textContent).toContain('2 of 3 marked these words, but they don’t agree on what is wrong');
  expect(container.textContent).toContain('1 person did not mark them.');
  // Both people marked "mothers"; only one marked "Many".
  const heat = [...container.querySelectorAll('mark[data-heat]')].slice(0, 2).map((m) => [m.textContent, m.dataset.heat]);
  expect(heat).toEqual([['Many ', '3'], ['mothers', '5']]);

  await click(button('Nobody over 50 codes'));
  const transcript = container.querySelector('section[aria-label="P02’s conversation"]');
  expect(transcript.textContent).toContain('Question from bo');
  expect(transcript.querySelector('mark[data-selected]').textContent).toBe('Nobody over 50 codes');

  await click(button('Disrespectful 1'));
  expect(container.querySelectorAll('ul[aria-label="Highlights"] > li')).toHaveLength(1);
  expect(container.querySelector('section[aria-label="P01’s conversation"]')).toBeTruthy();
});

test('says so when nobody has finished', async () => {
  await open([{ ...PEOPLE[0], state: 'chat' }]);
  expect(container.querySelector('h1').textContent).toBe('No findings yet');
  expect(container.querySelector('table')).toBeNull();
});

test('a study of someone else\'s is not shown', async () => {
  await open(PEOPLE, { as: 'other' });
  expect(container.textContent).toMatch(/not authorized|do not have access/i);
  expect(container.textContent).not.toContain('Talks down');
});
