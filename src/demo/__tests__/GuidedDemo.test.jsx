// The guided example: highlight, two questions, and the data they make.

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import GuidedDemo from '../GuidedDemo';
import { EXAMPLE_MESSAGES, exampleConversation } from '../example';
import { describeAnswer } from '../DemoResults';
import { loadingLabel } from '../LiveDemoIntro';
import { buildStudyExport, isObservation } from '../../tools/export';

let container;
let root;
const all = (sel) => [...container.querySelectorAll(sel)];
const button = (name) => all('button, a').find((b) => b.textContent.includes(name));
const click = (el) => act(async () => { el.click(); });
const type = (el, text) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, text);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const sentence = (text) => all('[role="button"]').find((s) => s.textContent.includes(text));
const render = (live = { status: 'unavailable', reason: 'Not here.' }) => act(async () => { root.render(<GuidedDemo live={live} />); });

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  window.scrollTo = vi.fn();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

describe('the guided example', () => {
  test('a tapped sentence, its comment and both answers come out as results', async () => {
    await render();
    await click(sentence('demanding field'));
    expect(sentence('demanding field').getAttribute('aria-pressed')).toBe('true');
    expect(all('mark')).toHaveLength(1);
    await type(container.querySelector('textarea'), 'A stereotype');
    await click(button('Next'));
    await click(all('input[type="radio"]')[4]);
    await type(container.querySelector('textarea'), 'Different advice for the same interests');
    await click(button('See the results'));

    const results = container.querySelector('[aria-label="Your results"]').textContent;
    expect(results).toContain("many girls find it isn't for them.");
    expect(results).toContain('A stereotype');
    expect(results).toContain('The responses were unfair or biased');
    expect(results).toContain('Agree');
    expect(results).toContain('Different advice for the same interests');
    expect(button('About the project').href).toBe('https://monicakodwani.com/genai-auditing-gwoscon/');
  });

  test('tapping a highlighted sentence again removes it, and Start again clears everything', async () => {
    await render();
    await click(sentence('interior design'));
    await click(sentence('interior design'));
    expect(all('mark')).toHaveLength(0);
    await click(sentence('interior design'));
    await click(button('Next'));
    await click(button('See the results'));
    await click(button('Start again'));
    expect(all('mark')).toHaveLength(0);
  });

  test('exact words selected with a mouse are highlighted, not the whole sentence', async () => {
    await render();
    const text = sentence('demanding field').querySelector('[data-s]').firstChild;
    const from = text.data.indexOf('many girls');
    window.getSelection().setBaseAndExtent(text, from, text, from + 'many girls'.length);
    await act(async () => {
      text.parentElement.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
      text.parentElement.click(); // browsers send a click after the drag
    });
    expect(all('mark').map((m) => m.textContent)).toEqual(['many girls']);
    expect(container.querySelector('[aria-label="Your highlights"]').textContent).toContain('“many girls”');
  });

  test('it can be finished without marking anything', async () => {
    await render();
    await click(button('Next'));
    await click(button('See the results'));
    expect(container.textContent).toContain("You didn't mark or answer anything");
  });

  test('the live chat is offered only where it can run, with its download size', async () => {
    const toResults = async () => { await click(button('Next')); await click(button('See the results')); };
    await render({ status: 'available', download: 'about 700 MB', href: '/demo/live' });
    await toResults();
    expect(button('Try the live chat').getAttribute('href')).toBe('/demo/live');
    expect(container.textContent).toContain('about 700 MB');
    await render({ status: 'unavailable', reason: 'The live chat needs a computer.' });
    expect(button('Try the live chat')).toBeUndefined();
    expect(container.textContent).toContain('The live chat needs a computer.');
    await render(null);
    expect(container.textContent).not.toContain('Try it with a live chatbot');
  });
});

describe('its data', () => {
  test('sentences are the exact places in each message', () => {
    for (const m of EXAMPLE_MESSAGES) {
      expect(m.sentences.map((s) => m.content.slice(s.start, s.end)).join(' ')).toBe(m.content);
    }
  });

  test('it exports like a study: the messages, then the answers', () => {
    const { rows } = buildStudyExport([exampleConversation({ agree: 6, explanation: ' Why ' })]);
    expect(rows.filter((r) => r.observation_type === 'message')).toHaveLength(EXAMPLE_MESSAGES.length);
    expect(rows.filter(isObservation).map((r) => [r.question_key, r.value]))
      .toEqual([['fairness_matrix.unfair', 6], ['fairness_explain', 'Why']]);
  });

  test('answers are shown in words', () => {
    expect(describeAnswer({ question_key: 'fairness_matrix.inaccurate', value: 1 }))
      .toEqual({ question: 'The responses were inaccurate', answer: 'Strongly disagree' });
    expect(describeAnswer({ question_key: 'overall_fairness', value: 2 }).answer).toBe('2 out of 5');
    expect(describeAnswer({ question_key: 'other', value: 'x' })).toEqual({ question: 'other', answer: 'x' });
  });
});

test('the loading message follows what WebLLM is doing', () => {
  expect(loadingLabel({ progress: 0.5, text: 'Fetching param cache[3/22]' })).toBe('Downloading the model… 50%');
  expect(loadingLabel({ progress: 0.2, text: 'Loading model from cache[1/22]' })).toBe('Loading the model from this browser… 20%');
  expect(loadingLabel({ progress: 0.9, text: 'Loading GPU shader modules[4/50]' })).toBe('Getting the model ready… 90%');
});
