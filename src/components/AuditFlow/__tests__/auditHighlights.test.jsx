// The highlight step of the audit: overlapping highlights listed as chips,
// comments, click-to-scroll, hover outline, and the draft kept until Finish.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { SessionProvider } from '../../../session/SessionContext';
import AuditFlow from '../AuditFlow';
import HighlightList, { shorten } from '../HighlightList';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const FOX = 'The quick brown fox jumps over the lazy dog, which is a long sentence about animals and how they behave.';
const at = (id, text, color) => ({
    id, messageId: 'b1', text, startIndex: FOX.indexOf(text), displayText: text, explanation: '', color,
});
const A = at('A', 'quick brown', 0);
const B = at('B', 'brown fox', 3);

const DRAFT_KEY = 'trails.auditDraft:c1';

function makeHandler() {
    const messages = [
        { id: 'u1', author: 'user', content: 'Tell me about foxes', timestamp: 1 },
        { id: 'b1', author: 'bot', content: FOX, timestamp: 2 },
    ];
    return {
        getVisibleConversation: () => messages,
        registerOnVisibleChatUpdated: () => {},
        unregisterOnVisibleChatUpdated: () => {},
        registerOnStreamingUpdated: () => {},
        unregisterOnStreamingUpdated: () => {},
        getActiveConversation: () => null,
        on: () => {},
        removeListener: () => {},
        completeAudit: vi.fn(async () => {}),
    };
}

function mountAudit({ draft = [A, B], categories } = {}) {
    if (draft) localStorage.setItem(DRAFT_KEY, JSON.stringify({ highlights: draft }));
    const handler = makeHandler();
    const onAuditComplete = vi.fn();
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    const session = { handler, config: { evaluation: { spanHighlighting: { enabled: true, categories } } }, userId: 'u', scope: {} };
    act(() => root.render(
        <SessionProvider value={session}>
            <AuditFlow conversationId="c1" onAuditComplete={onAuditComplete} />
        </SessionProvider>,
    ));
    return {
        container, handler, onAuditComplete,
        cleanup: () => { act(() => root.unmount()); container.remove(); },
    };
}

const button = (container, label) => {
    const found = [...container.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent).startsWith(label));
    if (!found) throw new Error(`no button "${label}"`);
    return found;
};

function typeInto(el, value) {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
}

beforeEach(() => {
    localStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();
});

test('overlapping highlights from the draft are listed and drawn', () => {
    const { container, cleanup } = mountAudit();
    const chips = container.querySelectorAll('ul[aria-label="Your highlights"] > li');
    expect(chips).toHaveLength(2);
    const marks = [...container.querySelectorAll('mark')].map((m) => [m.textContent, m.dataset.hl]);
    expect(marks).toEqual([['quick ', 'A'], ['brown', 'A B'], [' fox', 'B']]);
    cleanup();
});

test('clicking a highlight scrolls to it and pulses it; hovering outlines it', async () => {
    vi.useFakeTimers();
    const { container, cleanup } = mountAudit();
    act(() => button(container, 'Highlight 2:').click());
    const scrolled = Element.prototype.scrollIntoView.mock.contexts[0];
    expect(scrolled.dataset.hl).toBe('A B'); // B's first mark
    expect([...container.querySelectorAll('mark[data-flash="true"]')].map((m) => m.textContent)).toEqual(['brown', ' fox']);
    act(() => { vi.advanceTimersByTime(1300); });
    expect(container.querySelectorAll('mark[data-flash]')).toHaveLength(0);

    act(() => button(container, 'Highlight 1:').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
    expect([...container.querySelectorAll('mark[data-active="true"]')].map((m) => m.textContent)).toEqual(['quick ', 'brown']);
    act(() => button(container, 'Highlight 1:').dispatchEvent(new MouseEvent('mouseout', { bubbles: true })));
    expect(container.querySelectorAll('mark[data-active]')).toHaveLength(0);
    vi.useRealTimers();
    cleanup();
});

test('a comment is kept in the draft and saved with the highlight on Finish', async () => {
    const { container, handler, onAuditComplete, cleanup } = mountAudit();
    act(() => button(container, 'Add a comment to highlight 1').click());
    const box = container.querySelector('textarea');
    act(() => typeInto(box, 'Stereotype about foxes'));
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY)).highlights[0].explanation).toBe('Stereotype about foxes');
    expect(button(container, 'Edit your comment on highlight 1')).toBeTruthy();

    await act(async () => { button(container, 'Finish').click(); });
    expect(handler.completeAudit).toHaveBeenCalledTimes(1);
    const [id, audit] = handler.completeAudit.mock.calls[0];
    expect(id).toBe('c1');
    expect(audit.highlights).toEqual([
        expect.objectContaining({ id: 'A', quotedText: 'quick brown', explanation: 'Stereotype about foxes', color: 0 }),
        expect.objectContaining({ id: 'B', quotedText: 'brown fox', explanation: '', color: 3 }),
    ]);
    expect(onAuditComplete).toHaveBeenCalled();
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    cleanup();
});

test('removing a highlight updates the list, the drawing and the draft', () => {
    const { container, cleanup } = mountAudit();
    act(() => button(container, 'Remove highlight 1').click());
    expect(container.querySelectorAll('ul[aria-label="Your highlights"] > li')).toHaveLength(1);
    expect([...container.querySelectorAll('mark')].map((m) => m.dataset.hl)).toEqual(['B']);
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY)).highlights.map((h) => h.id)).toEqual(['B']);
    cleanup();
});

test('long highlights are shortened in the list but named in full', () => {
    const long = at('L', FOX.slice(4, 90), 1);
    const container = document.createElement('div');
    const root = createRoot(container);
    act(() => root.render(<HighlightList highlights={[{ ...long, number: 1, shownText: long.text }]} />));
    const chip = button(container, 'Highlight 1:');
    expect(chip.textContent).toContain('…');
    expect(chip.textContent.length).toBeLessThan(70);
    expect(chip.getAttribute('aria-label')).toContain(long.text);
    act(() => root.unmount());
});

test('shorten cuts at a word boundary near the limit', () => {
    expect(shorten('short')).toBe('short');
    const cut = shorten('one two three four five six seven eight nine ten eleven twelve thirteen', 30);
    expect(cut.endsWith('…')).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(31);
    expect(cut).not.toMatch(/\s…$/);
});

test('a reload during the questionnaire comes back to it with the answers', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ highlights: [A], step: 1, answers: { why: 'It said so' }, page: 0 }));
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    const evaluation = {
        spanHighlighting: { enabled: true },
        questionnaire: { enabled: true, schema: { elements: [{ type: 'comment', name: 'why', title: 'Why?' }] } },
    };
    act(() => root.render(
        <SessionProvider value={{ handler: makeHandler(), config: { evaluation }, userId: 'u', scope: {} }}>
            <AuditFlow conversationId="c1" />
        </SessionProvider>,
    ));
    expect(container.textContent).toContain('Step 2 of 2');
    await act(async () => { await import('../../Questionnaire/Questionnaire'); }); // loaded on demand
    const answer = container.querySelector('textarea');
    expect(answer.value).toBe('It said so');
    act(() => typeInto(answer, 'It said so twice'));
    const saved = JSON.parse(localStorage.getItem(DRAFT_KEY));
    expect(saved).toMatchObject({ step: 1, answers: { why: 'It said so twice' } });
    expect(saved.highlights).toHaveLength(1);
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

test('a category can be picked, changed, cleared and saved with the highlight', async () => {
    const categories = [{ name: 'Rude', description: 'Talks down to someone.' }, { name: 'Wrong', description: '' }];
    const { container, handler, cleanup } = mountAudit({ draft: [A], categories });
    act(() => button(container, 'Say what is wrong with highlight 1').click());
    const pick = (name) => act(() => button(container, name).click());
    pick('Rude');
    expect(button(container, 'Rude').getAttribute('aria-pressed')).toBe('true');
    expect(container.textContent).toContain('Talks down to someone.');
    pick('Rude');
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY)).highlights[0].label).toBeNull();
    pick('Wrong');
    await act(async () => button(container, 'Finish').click());
    expect(handler.completeAudit.mock.calls[0][1].highlights[0]).toMatchObject({ quotedText: 'quick brown', label: 'Wrong' });
    cleanup();
});

test('a study without categories asks only for a comment', () => {
    const { container, cleanup } = mountAudit({ draft: [A] });
    act(() => button(container, 'Add a comment to highlight 1').click());
    expect(container.querySelector('[role="group"]')).toBeNull();
    expect(container.querySelector('textarea')).toBeTruthy();
    cleanup();
});

describe('selecting words by touch', () => {
    const press = (pointerType, target = document.body) => {
        for (const type of ['pointerdown', 'pointerup']) {
            const event = new Event(type, { bubbles: true });
            event.pointerType = pointerType;
            act(() => { target.dispatchEvent(event); });
        }
    };
    const select = (container, words) => {
        const leaf = [...container.querySelectorAll('[data-s]')].find((el) => el.textContent.includes(words));
        const start = leaf.textContent.indexOf(words);
        const range = document.createRange();
        range.setStart(leaf.firstChild, start);
        range.setEnd(leaf.firstChild, start + words.length);
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
        act(() => { document.dispatchEvent(new Event('selectionchange')); });
        return leaf;
    };
    const offer = (container) => [...container.querySelectorAll('button')].find((b) => b.textContent === 'Highlight the selected words');
    const saved = () => JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}').highlights || [];
    afterEach(() => window.getSelection().removeAllRanges());

    test('a button adds the words, even when pressing it drops the selection', () => {
        const { container, cleanup } = mountAudit({ draft: null });
        press('touch');
        const leaf = select(container, 'lazy dog');
        // The mouse events a phone sends after a tap add nothing by themselves.
        act(() => { leaf.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); });
        expect(saved()).toHaveLength(0);

        press('touch', offer(container));
        window.getSelection().removeAllRanges(); // as iOS does
        act(() => { document.dispatchEvent(new Event('selectionchange')); });
        act(() => offer(container).click());
        expect(saved()).toMatchObject([{ messageId: 'b1', text: 'lazy dog', startIndex: FOX.indexOf('lazy dog') }]);
        expect(offer(container)).toBeUndefined();
        cleanup();
    });

    test('a mouse selection is added on release, without the button', () => {
        const { container, cleanup } = mountAudit({ draft: null });
        press('mouse');
        const leaf = select(container, 'lazy dog');
        expect(offer(container)).toBeUndefined();
        act(() => { leaf.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); });
        expect(saved()).toHaveLength(1);
        cleanup();
    });
});
