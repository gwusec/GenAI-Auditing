// [1] The study editor as an investigator meets it, through the real routes
// (/studies/:id/:section): the grouped menu with ✓ / problem counts, Back and
// Next, the questionnaire in its own section, and Review & share.

import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import Feature0Shell from '../../Feature0Shell';
import '../StudyEditor'; // The shell loads it on first use, which can outlast settled() on a slow machine.
import { LayAuditProvider } from '../../../backend/LayAuditContext';
import { RouterProvider } from '../../../router';
import { MockAuthProvider } from '../../../tools/auth';
import { MockStudyService } from '../../../tools/studies';
import { MockSessionService } from '../../../tools/sessions';
import { createDefaultStudyConfig } from '../../../tools/studyConfig';
import { getTemplate } from '../../../tools/templates';

const OLLAMA = 'http://localhost:11434';

let container = null;
let root = null;
let studyId = null;
let studies = null;

async function openEditor(section, { questionnaire = getTemplate('fairness') } = {}) {
  const backend = {
    kind: 'local',
    auth: new MockAuthProvider(),
    studies: new MockStudyService(),
    sessions: new MockSessionService(),
    conversations: null,
    relay: {
      baseUrl: '',
      authHeaders: async () => ({}),
      fetch: vi.fn(async () => ({ ok: true, json: async () => ({ models: [{ name: 'llama3.1' }], status: { ok: true, message: 'Connected' } }) })),
      getRelayConfig: vi.fn(async () => ({ ollamaServers: [OLLAMA] })),
    },
  };
  const user = await backend.auth.signUp({ email: 'investigator@example.test', password: 'test-password-1' });
  const config = createDefaultStudyConfig();
  config.models = [{ ...config.models[0], baseUrl: OLLAMA }];
  config.evaluation.questionnaire.schema = questionnaire;
  const study = await backend.studies.createStudy(user.id, { title: 'Loan advice', config });
  studyId = study.id;
  studies = backend.studies;

  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <LayAuditProvider config={{ backend: 'local' }} backend={backend}>
        <RouterProvider mode="memory" initialPath={`/studies/${study.id}/${section}`}>
          <Feature0Shell appProps={{ config: {} }} />
        </RouterProvider>
      </LayAuditProvider>,
    );
  });
  await settled(() => container.querySelector('h2'));
}

async function settled(find) {
  for (let i = 0; i < 50; i++) {
    const found = find();
    if (found) return found;
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  }
  throw new Error(`Not found. The page shows: ${container.textContent}`);
}

const $ = (sel) => container.querySelector(sel);
const $$ = (sel) => [...container.querySelectorAll(sel)];
const heading = () => $('h2').textContent;
const button = (text) => $$('button').find((b) => b.textContent.trim() === text);
const navItem = (label) => $$('nav[aria-label="Study setup sections"] button').find((b) => b.textContent.startsWith(label));
const click = async (el) => { await act(async () => { el.click(); }); };

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  sessionStorage.clear();
  window.scrollTo = vi.fn();
  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  }
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('the study editor', () => {
  test('groups its sections as Set up / Collect / Launch, each marked ✓ when it has no problems', async () => {
    await openEditor('details');
    const groups = $$('nav[aria-label="Study setup sections"] [role=group]');
    expect(groups.map((g) => g.querySelector('p').textContent)).toEqual(['Set up', 'Collect', 'Launch']);
    expect(groups.map((g) => [...g.querySelectorAll('button')].map((b) => b.textContent))).toEqual([
      ['Details', 'Model', 'Conversation'],
      ['Audit steps', 'Questionnaire'],
      ['Consent & completion', 'Review & share'],
    ]);
    expect($$('nav [aria-label="No issues"]')).toHaveLength(7);
    expect(heading()).toBe('Details');
    expect(navItem('Details').getAttribute('aria-current')).toBe('page');
  });

  test('Back and Next walk through the sections in menu order', async () => {
    await openEditor('details');
    expect($$('button').some((b) => b.textContent.startsWith('Back:'))).toBe(false);
    await click(button('Next: Model'));
    expect(heading()).toBe('Model');
    await click(button('Next: Conversation'));
    await click(button('Next: Audit steps'));
    await click(button('Next: Questionnaire'));
    expect(heading()).toBe('Questionnaire');
    await click(button('Back: Audit steps'));
    expect(heading()).toBe('Audit steps');
    expect(window.scrollTo).toHaveBeenCalled();
  });

  test('the questionnaire has its own section; turning it off shows Off in the menu and in Audit steps', async () => {
    await openEditor('questionnaire');
    expect($$('li[data-question]')).toHaveLength(3);
    expect(button('Save').disabled).toBe(true);

    await click($('[role=switch][aria-label="Ask a questionnaire after each conversation"]'));
    expect($$('li[data-question]')).toHaveLength(0);
    expect(navItem('Questionnaire').textContent).toBe('QuestionnaireOff');
    expect(button('Save').disabled).toBe(false);

    await click(navItem('Audit steps'));
    const questionnaireSwitch = $$('li').find((li) => li.textContent.includes('Answer a questionnaire')).querySelector('[role=switch]');
    expect(questionnaireSwitch.getAttribute('aria-checked')).toBe('false');
  });

  test('problem categories can be added and removed in Audit steps', async () => {
    await openEditor('audit');
    const names = () => $$('ul[aria-label="Problem categories"] li p:first-child').map((p) => p.textContent);
    expect(names()).toHaveLength(5);
    await click($('button[aria-label="Remove Inaccurate"]'));
    const type = async (sel, value) => act(async () => {
      const el = $(sel);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await type('#category-name', 'stereotype');
    expect(button('Add').disabled).toBe(true);
    await type('#category-name', 'Unsafe advice');
    await click(button('Add'));
    expect(names()).toEqual(['Stereotype', 'Disrespectful', 'Leaves people out', 'Something else', 'Unsafe advice']);
    expect(button('Save').disabled).toBe(false);
    await click(navItem('Review & share'));
    expect(container.textContent).toContain('Something else, Unsafe advice');
  });

  test('an empty questionnaire is counted against the Questionnaire section', async () => {
    await openEditor('audit', { questionnaire: null });
    expect(navItem('Questionnaire').querySelector('[aria-label="1 issue"]')).not.toBeNull();
    expect(navItem('Review & share').querySelector('[aria-label="No issues"]')).toBeNull();
    expect(button('Edit the questions')).toBeTruthy();
    await click(button('Edit the questions'));
    expect(heading()).toBe('Questionnaire');
    expect(container.textContent).toMatch(/turned on but has no questions/);
  });

  test('Review & share summarizes the whole study, links to each section, and opens it', async () => {
    await openEditor('share');
    expect(heading()).toBe('Review & share');
    const summary = (section) => $(`[data-summary="${section}"]`).textContent;
    expect(summary('details')).toContain('Loan advice');
    expect(summary('model')).toContain('llama3.1');
    expect(summary('model')).toContain(OLLAMA);
    expect(summary('questionnaire')).toContain('Fairness audit: 3 questions on 1 page');
    expect(summary('audit')).toContain('Highlight problem phrases');
    expect(button('Open study').disabled).toBe(false);
    expect($$('button').some((b) => b.textContent.startsWith('Next:'))).toBe(false);

    await click($('button[aria-label="Edit Conversation"]'));
    expect(heading()).toBe('Conversation');
  });

  test('the draft carries across sections until saved', async () => {
    await openEditor('details');
    const title = $('#study-title');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(title, 'Loan advice, round 2');
      title.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(navItem('Review & share'));
    expect($('[data-summary="details"]').textContent).toContain('Loan advice, round 2');
    expect(button('Open study').disabled).toBe(true);
    expect(container.textContent).toContain('Save your changes first.');
    await click(button('Save'));
    await settled(() => button('Save').disabled && button('Open study') && !button('Open study').disabled);
  });

  test('an unknown section opens Details', async () => {
    await openEditor('nonsense');
    expect(heading()).toBe('Details');
    expect(studyId).toBeTruthy();
  });
});

describe('a study of agent runs', () => {
  const V1 = readFileSync(resolve(process.cwd(), 'src/tools/agentRuns/__tests__/fixtures/trip-email.v1.json'), 'utf8');
  const type = (el, value) => act(async () => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const importText = async (text) => {
    const input = $('input[type=file]');
    Object.defineProperty(input, 'files', { configurable: true, value: [{ size: text.length, text: async () => text }] });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((r) => setTimeout(r, 10)); });
  };

  test('import a run, check every step, and save only the cleaned text', async () => {
    await openEditor('details');
    await click($$('label').find((l) => l.textContent.startsWith('An AI agent')).querySelector('input'));
    expect(navItem('Model')).toBeUndefined();
    await click(navItem('Agent runs'));
    expect(container.textContent).toContain('Import or record at least one run.');

    await importText('not a run');
    expect($$('[role=alert]').some((a) => a.textContent.includes('isn’t valid JSON'))).toBe(true);
    await importText(V1);
    const use = () => button('Use this run in the study');
    expect(use().disabled).toBe(true);
    // What a step changed has to be there before the step can be checked.
    const boxes = () => $$('input[type=checkbox]');
    expect(boxes().map((b) => b.disabled)).toEqual([false, false, false, true, false, true]);
    await type($('#check-s4-effect'), 'A draft for priya.shah@lakeside-mail.com was saved.');
    await click($$('button').filter((b) => b.textContent === 'Leave this step out')[5]);
    for (const b of boxes()) await click(b);
    expect(use().disabled).toBe(true); // no name yet
    await type($('#run-title'), 'Trip');

    // Moving to another section and back keeps the check.
    await click(navItem('Details'));
    await click(navItem('Agent runs'));
    expect($('#run-title').value).toBe('Trip');
    await click(use());
    await click(button('Save'));
    await settled(() => $('[role=status]')?.textContent === 'Saved');

    const saved = JSON.stringify(studies.studies.get(studyId).config);
    expect(saved).toContain('A draft for person1@example.com was saved.');
    expect(saved).not.toMatch(/lakeside-mail|X4417802|allergy/);
    await click(navItem('Review'));
    expect($('[data-summary=agent]').textContent).toContain('1. Trip (5 steps)');
    expect($('[data-summary=model]')).toBeNull();
    expect(button('Open study').disabled).toBe(false);
  });

  test('a live agent needs a task, has a model, and its settings are summarized', async () => {
    await openEditor('details');
    await click($$('label').find((l) => l.textContent.startsWith('An AI agent')).querySelector('input'));
    await click(navItem('Agent runs'));
    await click($$('label').find((l) => l.textContent.startsWith('LiveEach person')).querySelector('input'));
    expect(navItem('Live agent')).toBeDefined();
    expect(navItem('Model')).toBeDefined();
    expect(container.textContent).not.toContain('Record one here');
    await click(navItem('Review'));
    expect(button('Open study').disabled).toBe(true); // no task yet

    await click(navItem('Live agent'));
    await type($('#agent-task'), 'Reply to Priya');
    await click($$('label').find((l) => /calendar/i.test(l.textContent)).querySelector('input'));
    await click(button('Save'));
    await settled(() => $('[role=status]')?.textContent === 'Saved');
    expect(studies.studies.get(studyId).config.agent).toMatchObject({
      kind: 'live', task: 'Reply to Priya', askBefore: { private: true, send: true, calendar: false, money: true },
    });
    await click(navItem('Review'));
    expect($('[data-summary=agent]').textContent).toContain('Reply to Priya');
    expect($('[data-summary=model]')).not.toBeNull();
    expect(button('Open study').disabled).toBe(false);
  });
});
