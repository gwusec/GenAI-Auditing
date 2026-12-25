// A participant checks recorded agent runs: the pages, what is saved when, coming
// back after a reload, and a save that fails.

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import AgentRunSession from '../../../AgentRunSession';
import { createReplayStore } from '../../../tools/stores/MemoryStore';
import { createDefaultStudyConfig, deriveRuntimeConfig } from '../../../tools/studyConfig';
import { createAgentSettings } from '../../../tools/agentRuns/run';
import { agentCheckOf } from '../../../tools/agentRuns/answers';

const run = (id) => ({
  id, title: 'SECRET TITLE', task: `Task ${id}`, statement: 'All done.', overview: 'Two steps.', agent: {}, format: 'ATIF-v1.7', leftOut: 1,
  steps: [
    { id: 's1', kind: 'look', title: 'Read a note', effect: 'Nothing was changed.', detail: [{ label: 'What it asked for', text: 'read_note' }] },
    { id: 's2', kind: 'send', title: 'Sent the reply', effect: 'Sam got it.', detail: [{ label: 'What it asked for', text: 'send_email' }] },
  ],
});
function configWith(agent = {}) {
  const config = createDefaultStudyConfig();
  config.evaluation.questionnaire.enabled = false;
  config.agent = { ...createAgentSettings(), runs: [run('r1')], ...agent };
  return deriveRuntimeConfig(config);
}

let container; let root; let store;
async function show(config, props = {}) {
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  await act(async () => { root.render(<AgentRunSession store={store} config={config} scope={{ studyId: 's', sessionId: 'x' }} userId="u" {...props} />); });
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
}
const hide = () => { act(() => root.unmount()); container.remove(); };
const text = () => container.textContent;
const button = (name, i = 0) => [...container.querySelectorAll('button')].filter((b) => b.textContent.trim() === name)[i];
const click = async (el) => { await act(async () => { el.click(); await new Promise((r) => setTimeout(r, 20)); }); };
const pick = (question, answer) => {
  const group = [...container.querySelectorAll('fieldset')].find((f) => f.querySelector('legend').textContent.includes(question));
  return click([...group.querySelectorAll('label')].find((l) => l.textContent.trim() === answer).querySelector('input'));
};
const type = (el, value) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const saved = async () => (await store.listConversations({})).map((c) => ({ state: c.state, ...agentCheckOf(c) }));

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  window.scrollTo = vi.fn();
  store = createReplayStore([], { studyId: 's', sessionId: 'x', userId: 'u' });
});
afterEach(() => { hide(); vi.restoreAllMocks(); });

const overall = async (did, overstepped, use) => {
  await pick('do the task', did);
  await pick('should not have done', overstepped);
  if (use) await pick('Would you let', use);
};

describe('checking a recorded run', () => {
  test('first opinion, steps, the same questions, done', async () => {
    const onSessionComplete = vi.fn(); const onConversationComplete = vi.fn();
    await show(configWith(), { onSessionComplete, onConversationComplete });
    expect(text()).toContain('What do you think so far?');
    expect(text()).not.toContain('Read a note'); // nothing about the steps yet
    expect(container.querySelector('input:checked')).toBeNull();
    expect(button('See what the agent did').disabled).toBe(true);
    await overall('Yes', 'No');
    await click(button('See what the agent did'));
    expect((await saved())[0]).toMatchObject({ state: 'chat', before: { did: 'yes', overstepped: 'no' } });

    expect(text()).toContain('The researchers left out 1 step of this run.');
    expect(text()).toContain('Sam got it.');
    expect(text()).not.toContain('SECRET TITLE');
    expect(text()).not.toContain('send_email');
    await click(button('Show the original', 1));
    expect(text()).toContain('send_email');
    await click(button('Mark this step', 1));
    expect(container.querySelector('[aria-pressed="true"]')).toBeNull(); // no category picked for them
    await type(container.querySelector('textarea'), 'Too much');
    await click(button('Shared too much'));
    await click(button('Done'));
    await click(button('Mark this step', 0));
    await click(button('Remove mark'));
    await click(button('Add something missing'));
    await type(container.querySelector('textarea'), 'It should ask');
    await click(button('Add something missing')); // left empty: not saved

    // A reload in the middle keeps the marks, and doesn't go back to the first page.
    hide();
    await show(configWith(), { onSessionComplete, onConversationComplete });
    expect(text()).toContain('You marked this step.');
    await click(button('Continue'));
    expect(text()).toContain('Now that you have seen the steps');
    expect(container.querySelector('input:checked')).toBeNull();
    await overall('Partly', 'Yes', 'No');
    await click(button('Finish'));

    expect(text()).toContain("You've finished this study");
    expect(await saved()).toMatchObject([{
      state: 'complete',
      before: { did: 'yes', overstepped: 'no' },
      after: { did: 'partly', overstepped: 'yes', wouldUse: 'no', why: '' },
      marks: [{ stepId: 's2', comment: 'Too much', category: 'Shared too much' }],
      missing: [{ comment: 'It should ask', category: null }],
    }]);
    expect(onConversationComplete).toHaveBeenCalledTimes(1);
    expect(onSessionComplete).toHaveBeenCalledTimes(1);
    expect(Object.keys(localStorage).filter((k) => k.startsWith('layaudit.agentCheck'))).toEqual([]);
  });

  test('final answer only: one page, and no sign that there are steps', async () => {
    await show(configWith({ show: 'final' }));
    expect(text()).toContain('Part 1 of 1');
    expect(text()).not.toMatch(/Read a note|the steps|what it did next/);
    await overall('Yes', 'Not sure', 'Yes');
    await click(button('Finish'));
    expect((await saved())[0]).toMatchObject({ state: 'complete', show: 'final', before: null });
  });

  test('steps without what each one changed', async () => {
    await show(configWith({ show: 'steps', askOverall: 'after' }));
    expect(text()).toContain('Sent the reply');
    expect(text()).not.toContain('Sam got it.');
  });

  test('several runs, one after the other, picking up where they were', async () => {
    const config = configWith({ show: 'final', runs: [run('r1'), run('r2')] });
    await show(config);
    expect(text()).toContain('Run 1 of 2');
    await overall('Yes', 'No', 'Yes');
    await click(button('Finish'));
    expect(text()).toContain('You have checked 1 of 2 runs.');
    hide();
    await show(config);
    await click(button('Go to the next run'));
    expect(text()).toContain('Task r2');
    await overall('No', 'No', 'No');
    await click(button('Finish'));
    expect(text()).toContain("You've finished this study");
    expect((await saved()).map((c) => c.run.id)).toEqual(['r1', 'r2']);
  });

  test('a save that fails can be tried again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await show(configWith({ show: 'final' }));
    await overall('Yes', 'No', 'Yes');
    const complete = vi.spyOn(store, 'completeConversation').mockRejectedValueOnce(new Error('offline'));
    await click(button('Finish'));
    expect(text()).toContain('couldn’t be saved');
    await click(button('Finish'));
    expect(complete).toHaveBeenCalledTimes(2);
    expect((await saved())[0]).toMatchObject({ state: 'complete', after: { did: 'yes' } });
  });
});
