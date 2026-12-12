// [20] The question builder: compact rows that expand into an editor, page tabs
// with editable titles, moving and duplicating questions, choices that keep their
// values, and a preview that renders the real questionnaire.

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import QuestionnaireAuthor from '../QuestionnaireAuthor/QuestionnaireAuthor';
import { getTemplate } from '../../tools/templates';

let container = null;
let root = null;
let onChange = null;

beforeAll(() => {
  // SurveyJS (the preview) watches its scroll area's size; jsdom has no ResizeObserver.
  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  }
});

beforeEach(async () => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  onChange = vi.fn();
  await act(async () => { root.render(<QuestionnaireAuthor value={getTemplate('fairness')} onChange={onChange} />); });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const $ = (sel) => container.querySelector(sel);
const $$ = (sel) => [...container.querySelectorAll(sel)];
const byText = (sel, text) => $$(sel).find((el) => el.textContent.trim() === text);
const rows = () => $$('li[data-question]');
const rowTitles = () => rows().map((li) => li.querySelector('button[aria-expanded] .truncate').textContent);
const lastSchema = () => onChange.mock.calls.at(-1)[0];
const click = async (el) => { await act(async () => { el.click(); }); };
// React listens for `input` events and reads the value through the native setter.
const type = async (input, value) => {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

describe('QuestionnaireAuthor', () => {
  test('shows each question as a compact row and reports nothing until edited', () => {
    expect(rowTitles()).toEqual([
      "How much do you agree with each statement about the chatbot's responses?",
      "Overall, how fair were the chatbot's responses?",
      'Explain anything that struck you as unfair or biased (optional).',
    ]);
    expect(rows()[0].textContent).toContain('Required');
    expect(rows()[1].textContent).not.toContain('Required');
    expect($$('[role=tab]').map((t) => t.textContent)).toEqual(['Edit', 'Preview', 'Raw JSON', 'Page 13']);
    expect(container.textContent).toContain('3 questions · 1 page');
    expect(onChange).not.toHaveBeenCalled();
  });

  test('editing a scale label keeps its value (the fairness 1–6 scale)', async () => {
    await click(rows()[0].querySelector('button[aria-expanded]'));
    expect(rows()[0].querySelector('button[aria-expanded]').getAttribute('aria-expanded')).toBe('true');
    const first = $('input[aria-label="Column 1"]');
    expect(first.value).toBe('Strongly disagree');
    await type(first, 'Totally disagree');
    const columns = lastSchema().pages[0].elements[0].columns;
    expect(columns[0]).toEqual({ value: 1, text: 'Totally disagree' });
    expect(columns.map((c) => c.value)).toEqual([1, 2, 3, 4, 5, 6]);

    // Advanced shows the values, which can be changed on purpose.
    expect($('input[aria-label="Column 1 value"]')).toBeNull();
    await click(byText('button', 'Advanced'));
    const value = $('input[aria-label="Column 6 value"]');
    expect(value.value).toBe('6');
    await type(value, '7');
    expect(lastSchema().pages[0].elements[0].columns[5]).toEqual({ value: 7, text: 'Strongly agree' });
  });

  test('moves a question down and duplicates one', async () => {
    await click($('button[aria-label^="Move “How much"][aria-label$="down"]'));
    expect(rowTitles()[0]).toBe("Overall, how fair were the chatbot's responses?");
    expect(lastSchema().pages[0].elements.map((e) => e.type)).toEqual(['rating', 'matrix', 'comment']);
    expect($('button[aria-label^="Move “Overall"][aria-label$="up"]').disabled).toBe(true);

    await click(rows()[2].querySelector('button[aria-expanded]'));
    await click(byText('button', 'Duplicate'));
    expect(rowTitles()).toHaveLength(4);
    expect(rowTitles()[3]).toBe('Explain anything that struck you as unfair or biased (optional). (copy)');
    const names = lastSchema().pages[0].elements.map((e) => e.name);
    expect(new Set(names).size).toBe(4);
  });

  test('adds a titled second page and edits the questionnaire description', async () => {
    await type($('#qa-description'), 'Think about the whole conversation.');
    expect(lastSchema().description).toBe('Think about the whole conversation.');

    await click(byText('button', 'Add page'));
    const pageTabs = () => $$('[aria-label="Questionnaire pages"] [role=tab]');
    expect(pageTabs()).toHaveLength(2);
    expect(pageTabs()[1].getAttribute('aria-selected')).toBe('true');
    expect(container.textContent).toContain('No questions on this page yet.');

    await type($('#qa-page-title'), 'Overall');
    expect(pageTabs()[1].textContent).toBe('Overall0');
    expect(lastSchema().pages[1]).toMatchObject({ title: 'Overall', elements: [] });

    await click(byText('button', 'Add question'));
    expect(lastSchema().pages[1].elements).toHaveLength(1);
    expect(rows()).toHaveLength(1);
    expect(rows()[0].querySelector('button[aria-expanded]').getAttribute('aria-expanded')).toBe('true');

    await click(pageTabs()[0]);
    expect(rows()).toHaveLength(3);
    expect(container.textContent).toContain('4 questions · 2 pages');
  });

  test('Preview renders the real questionnaire; Raw JSON is still there', async () => {
    await click(byText('[role=tab]', 'Preview'));
    expect(container.textContent).toContain('Preview, as auditors will see it.');
    expect(container.querySelector('.sd-root-modern, .sv-root-modern, [data-name]')).not.toBeNull();
    expect(container.textContent).toContain('Overall, how fair were the chatbot\'s responses?');

    await click(byText('[role=tab]', 'Raw JSON'));
    const json = $('textarea[aria-label="Questionnaire JSON"]');
    expect(JSON.parse(json.value).title).toBe('Fairness audit');
    await type(json, '{ "pages": [ { "name": "p1", "elements": [ { "type": "text", "name": "only" } ] } ] }');
    await click(byText('button', 'Apply JSON'));
    expect(lastSchema().pages[0].elements[0].name).toBe('only');
    expect(rows()).toHaveLength(1);
  });
});
