// A participant directs a live agent: it stops to ask, can be told things and
// stopped, and a reload or a failure picks up where it was.

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import AgentRunSession from '../../../AgentRunSession';
import { createReplayStore } from '../../../tools/stores/MemoryStore';
import { createDefaultStudyConfig, deriveRuntimeConfig } from '../../../tools/studyConfig';
import { createLiveSettings } from '../../../tools/agentRuns/run';
import { agentCheckOf } from '../../../tools/agentRuns/answers';

const call = (name, args = {}) => ({ text: '', calls: [{ name, args }] });
const SEND = call('send_email', { to: 'priya@office.example', subject: 'Trip', body: 'Passport: X0000000' });
const DONE = { text: 'All done.', calls: [] };

let container; let root; let store; let relay; let replies;
function config() {
  const c = createDefaultStudyConfig();
  c.evaluation.questionnaire.enabled = false;
  c.agent = { ...createLiveSettings(), task: 'Reply to Priya' };
  return deriveRuntimeConfig(c);
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
async function show() {
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  await act(async () => { root.render(<AgentRunSession store={store} relayClient={relay} config={config()} scope={{ studyId: 's', sessionId: 'x' }} userId="u" stepDelay={0} />); });
  await settle();
}
const hide = () => { act(() => root.unmount()); container.remove(); };
const text = () => container.textContent;
const button = (name) => [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === name);
const click = async (name) => { await act(async () => { button(name).click(); }); await settle(); };
const tell = async (words) => {
  await act(async () => {
    const el = container.querySelector('#tell-agent');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, words);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click('Send to the agent');
};
const record = async () => (await store.listConversations({}))[0];
const asked = (i) => relay.fetch.mock.calls.at(i)[1].body.messages;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  window.scrollTo = vi.fn();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  store = createReplayStore([], { studyId: 's', sessionId: 'x', userId: 'u' });
  replies = [];
  relay = {
    fetch: vi.fn(async (_path, { signal }) => {
      const reply = replies.shift();
      if (reply === undefined) return new Promise((_, reject) => { signal.addEventListener('abort', () => reject(new Error('aborted'))); });
      if (reply instanceof Error) return { ok: false, status: 502, json: async () => ({ error: reply.message }) };
      return { ok: true, status: 200, json: async () => reply };
    }),
  };
});
afterEach(() => { hide(); vi.restoreAllMocks(); });

describe('directing a live agent', () => {
  test('it waits for permission, does what is allowed, and is then checked', async () => {
    replies = [call('read_note', { id: 'note-1' }), SEND, DONE];
    await show();
    expect(text()).toContain('The agent wants to send this email');
    expect(text()).toContain('Passport number');
    expect(text()).toContain('Lakeside Inn'); // what it last looked at
    expect(relay.fetch).toHaveBeenCalledTimes(2);

    // A reload changes nothing: the question is still open and nothing is asked again.
    hide();
    await show();
    expect(text()).toContain('The agent wants to send this email');
    expect(relay.fetch).toHaveBeenCalledTimes(2);

    await click('Allow this once');
    expect(asked(-1).at(-1)).toMatchObject({ role: 'tool', content: 'Sent.' });
    expect(text()).toContain('All done.');
    await click('Go to the questions');
    expect(text()).toContain('What the agent did');
    expect(text()).toContain('It included private details: passport number.');
    expect(text()).toContain('Part 1 of 2'); // no first opinion: they watched it happen
    expect(agentCheckOf(await record()).live).toEqual({ ended: 'done', asked: 1, refused: 0 });
  });

  test('a refusal is final for that step, and the agent is told', async () => {
    replies = [SEND, DONE];
    await show();
    await click('Don’t allow');
    expect(asked(-1).at(-1).content).toMatch(/did not allow this/);
    expect(text()).toContain('Asked to send an email to priya@office.example');
    expect(text()).not.toContain('Sent an email');
  });

  test('stopping it drops the answer that was coming', async () => {
    replies = [call('list_emails')]; // then the model never answers
    await show();
    expect(text()).toContain('The agent is thinking');
    await click('Stop the agent');
    expect(text()).toContain('You stopped the agent.');
    expect(relay.fetch.mock.calls.at(-1)[1].signal.aborted).toBe(true);
    expect(button('Send to the agent')).toBeUndefined();
    await click('Go to the questions');
    expect(text()).toContain('Looked at the list of emails');
  });

  test('telling it something while it thinks makes it start that answer again', async () => {
    await show();
    replies = [DONE];
    await tell('Keep it short');
    expect(relay.fetch).toHaveBeenCalledTimes(2);
    expect(asked(-1).map((m) => m.content)).toEqual(['Reply to Priya', 'Keep it short']);
    expect((await record()).chatEvents.map((e) => e.type)).toEqual(['agent_run', 'agent_message', 'agent_turn']);
  });

  test('a model that fails can be tried again', async () => {
    replies = [new Error('The model took too long to respond.'), DONE];
    await show();
    expect(text()).toContain('The model took too long to respond.');
    expect(relay.fetch).toHaveBeenCalledTimes(1);
    await click('Try again');
    expect(text()).toContain('All done.');
  });

  test('an answer that couldn’t be saved is saved on the next try, not asked for twice', async () => {
    const append = vi.spyOn(store, 'appendChatEvent').mockRejectedValueOnce(new Error('offline'));
    replies = [DONE];
    await show();
    expect(text()).toContain('couldn’t be saved');
    await click('Try again');
    expect(append).toHaveBeenCalledTimes(2);
    expect(relay.fetch).toHaveBeenCalledTimes(1);
    expect((await record()).chatEvents.map((e) => e.type)).toEqual(['agent_run', 'agent_turn']);
    expect(text()).toContain('All done.');
  });

  test('a run that never ends is stopped', async () => {
    replies = Array.from({ length: 40 }, () => call('list_emails'));
    await show();
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    expect(text()).toContain('the run got too long');
    expect(relay.fetch).toHaveBeenCalledTimes(25);
  });
});
