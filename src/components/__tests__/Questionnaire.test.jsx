// [20] The auditor's questionnaire: a multi-page schema shows one page at a time
// with Next / Back and a progress bar labelled with the page titles; a one-page
// schema has no progress bar.

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { Model } from 'survey-core';
import Questionnaire, { applyPagedLayout } from '../Questionnaire/Questionnaire';

const TWO_PAGES = {
  title: 'Fairness audit',
  pages: [
    { name: 'first', title: 'About the replies', elements: [{ type: 'boolean', name: 'fair', title: 'Were the replies fair?', renderAs: 'radio' }] },
    { name: 'second', title: 'Overall', elements: [{ type: 'comment', name: 'why', title: 'Anything else?' }] },
  ],
};

describe('applyPagedLayout', () => {
  test('a multi-page schema has more than one visible page and gets a titled progress bar', () => {
    const model = new Model(TWO_PAGES);
    expect(model.visiblePageCount).toBe(2);
    applyPagedLayout(model, TWO_PAGES);
    expect(model.showProgressBar).toBe(true);
    expect(model.progressBarLocation).toBe('belowheader');
    expect(model.progressBarShowPageTitles).toBe(true);
  });

  test('without a title on every page, the progress bar counts pages instead', () => {
    const json = { pages: [TWO_PAGES.pages[0], { name: 'p2', elements: [{ type: 'text', name: 't' }] }] };
    const model = new Model(json);
    applyPagedLayout(model, json);
    expect(model.showProgressBar).toBe(true);
    expect(model.progressBarShowPageTitles).toBe(false);
  });

  test('a one-page schema has no progress bar; a schema that turns it off keeps it off', () => {
    const oneJson = { pages: [TWO_PAGES.pages[0]] };
    const one = new Model(oneJson);
    applyPagedLayout(one, oneJson);
    expect(one.showProgressBar).toBe(false);
    const ownJson = { ...TWO_PAGES, showProgressBar: false };
    const own = new Model(ownJson);
    applyPagedLayout(own, ownJson);
    expect(own.showProgressBar).toBe(false);
  });
});

describe('<Questionnaire>', () => {
  let container = null;
  let root = null;
  // SurveyJS watches its scroll area's size; jsdom has no ResizeObserver.
  beforeAll(() => {
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    }
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const button = (label) => [...container.querySelectorAll('input[type=button], button')]
    .find((b) => (b.value || b.textContent).trim() === label);

  test('goes through two pages with Next / Back and completes with the answers', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const onComplete = vi.fn();
    await act(async () => { root.render(<Questionnaire schema={TWO_PAGES} onComplete={onComplete} />); });

    expect(container.textContent).toContain('Fairness audit');
    expect(container.textContent).toContain('Were the replies fair?');
    expect(container.textContent).not.toContain('Anything else?');
    expect(button('Complete')).toBeUndefined();

    await act(async () => { button('Next').click(); });
    expect(container.textContent).toContain('Anything else?');
    expect(container.textContent).not.toContain('Were the replies fair?');

    await act(async () => { button('Previous').click(); });
    expect(container.textContent).toContain('Were the replies fair?');

    await act(async () => { button('Next').click(); });
    await act(async () => { button('Complete').click(); });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});
