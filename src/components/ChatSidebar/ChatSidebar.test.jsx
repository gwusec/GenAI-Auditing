// The chat screen's sidebar [14] collapses to a strip that still shows the time
// left and the End button, remembers the choice, starts collapsed on a narrow
// window, and opens while the chat tutorial points at it.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import ChatSidebar, { SIDEBAR_COLLAPSED_KEY, formatCompactTime } from './ChatSidebar';
import AuditSession from '../../AuditSession';
import { MemoryStore } from '../../tools/stores/MemoryStore';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has no layout: matchMedia answers from a width the test sets.
let windowWidth = 1024;
const mediaListeners = new Set();
function resizeWindow(width) {
    windowWidth = width;
    act(() => mediaListeners.forEach((listener) => listener()));
}

beforeAll(() => {
    window.matchMedia = (media) => ({
        media,
        get matches() { return windowWidth < 768; },
        addEventListener: (_type, listener) => mediaListeners.add(listener),
        removeEventListener: (_type, listener) => mediaListeners.delete(listener),
    });
    // Radix tooltips measure themselves when a trigger takes focus.
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
    // The chat scrolls to its newest message.
    Element.prototype.scrollIntoView ??= () => {};
});

let container = null;
let root = null;
beforeEach(() => {
    windowWidth = 1024;
    mediaListeners.clear();
    localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});
afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

const CONVERSATIONS = [{ id: 'c1' }, { id: 'c2' }];
const TIMER = { remainingMs: 754_000, percentRemaining: 50 }; // 12 min 34 s

function renderSidebar(props = {}) {
    const onEndChat = props.onEndChat ?? vi.fn();
    act(() => root.render(
        <ChatSidebar
            conversations={CONVERSATIONS}
            activeIndex={0}
            onSelectConversation={() => {}}
            timerState={TIMER}
            onEndChat={onEndChat}
            sidebarMessage="On average a user needs about 7 messages."
            {...props}
        />,
    ));
    return { onEndChat };
}
const sidebar = () => container.querySelector('aside');
const button = (label) => container.querySelector(`button[aria-label="${label}"]`);
const isCollapsed = () => sidebar().getAttribute('data-collapsed') === 'true';
const click = (element) => act(() => element.click());

describe('collapsing the sidebar', () => {
    test('starts open on a wide window, with the full controls', () => {
        renderSidebar();
        expect(isCollapsed()).toBe(false);
        expect(container.textContent).toContain('Your recent conversations');
        expect(container.textContent).toContain('Time remaining: 13 minutes');
        expect(container.textContent).toContain('End Conversation & Start Reporting');
        expect(container.textContent).toContain('about 7 messages');
        expect(button('Collapse sidebar').getAttribute('aria-expanded')).toBe('true');
        expect(button('Collapse sidebar').getAttribute('aria-controls')).toBe(sidebar().id);
    });

    test('the toggle remembers its state across visits', () => {
        renderSidebar();
        click(button('Collapse sidebar'));
        expect(isCollapsed()).toBe(true);
        expect(localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBe('true');

        // A reload: a fresh sidebar starts the way it was left.
        act(() => root.unmount());
        root = createRoot(container);
        renderSidebar();
        expect(isCollapsed()).toBe(true);

        click(button('Expand sidebar'));
        expect(isCollapsed()).toBe(false);
        expect(localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBe('false');
    });

    test('keyboard focus moves to the button that undoes the toggle', () => {
        renderSidebar();
        click(button('Collapse sidebar'));
        expect(document.activeElement).toBe(button('Expand sidebar'));
        expect(button('Expand sidebar').getAttribute('aria-expanded')).toBe('false');
        click(button('Expand sidebar'));
        expect(document.activeElement).toBe(button('Collapse sidebar'));
    });

    test('the collapsed strip still shows the time left and the End button', () => {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, 'true');
        const { onEndChat } = renderSidebar();
        expect(isCollapsed()).toBe(true);
        expect(container.querySelector('[data-testid="sidebar-compact-time"]').textContent).toBe('12:34');
        expect(container.querySelector('[role="timer"]').getAttribute('aria-label')).toBe('Time remaining 12:34');
        expect(button('Show your conversations (2)')).not.toBeNull();
        // The full list and the note are out of the way.
        expect(container.textContent).not.toContain('Your recent conversations');
        expect(container.textContent).not.toContain('about 7 messages');

        const end = button('End Conversation & Start Reporting');
        expect(end.getAttribute('tutorial-step')).toBe('end-chat-start-reporting-button');
        click(end);
        expect(onEndChat).toHaveBeenCalledTimes(1);
    });

    test('the strip disables End when the chat cannot end, and says when there is no limit', () => {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, 'true');
        renderSidebar({ endDisabled: true, timerState: { remainingMs: null, percentRemaining: null } });
        expect(button('End Conversation & Start Reporting').disabled).toBe(true);
        expect(container.querySelector('[aria-label="No time limit"]')).not.toBeNull();
        expect(container.querySelector('[role="timer"]')).toBeNull();
    });

    test('the conversations icon opens the sidebar', () => {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, 'true');
        renderSidebar();
        click(button('Show your conversations (2)'));
        expect(isCollapsed()).toBe(false);
        expect(container.textContent).toContain('Conversation 2');
    });

    test('a replay shows no timer or End button, open or collapsed', () => {
        renderSidebar({ showSessionControls: false });
        expect(container.textContent).not.toContain('Time remaining');
        click(button('Collapse sidebar'));
        expect(button('End Conversation & Start Reporting')).toBeNull();
        expect(container.querySelector('[tutorial-step="timer-time-limit"]')).toBeNull();
    });
});

describe('on a narrow window', () => {
    test('starts collapsed even if it was left open, and opening it there is not remembered', () => {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, 'false');
        windowWidth = 500;
        renderSidebar();
        expect(isCollapsed()).toBe(true);

        click(button('Expand sidebar'));
        expect(isCollapsed()).toBe(false);
        expect(localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBe('false');

        // Escape closes the drawer.
        act(() => sidebar().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
        expect(isCollapsed()).toBe(true);
        expect(localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBe('false');
    });

    test('picking a conversation closes the drawer', () => {
        windowWidth = 500;
        const onSelectConversation = vi.fn();
        renderSidebar({ onSelectConversation });
        click(button('Expand sidebar'));
        const second = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Conversation 2');
        click(second);
        expect(onSelectConversation).toHaveBeenCalledWith(1);
        expect(isCollapsed()).toBe(true);
    });

    test('shrinking the window collapses it; widening it restores the saved choice', () => {
        renderSidebar();
        expect(isCollapsed()).toBe(false);
        resizeWindow(600);
        expect(isCollapsed()).toBe(true);
        resizeWindow(1200);
        expect(isCollapsed()).toBe(false);
    });
});

describe('the chat tutorial', () => {
    test('opens a collapsed sidebar while it runs, without changing the saved choice', () => {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, 'true');
        renderSidebar({ revealForTutorial: true });
        expect(isCollapsed()).toBe(false);
        expect(container.querySelector('[tutorial-step="timer-time-limit"]').textContent).toContain('Time remaining');
        renderSidebar({ revealForTutorial: false });
        expect(isCollapsed()).toBe(true);
        expect(localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBe('true');
    });

    test('on a narrow window it points at the strip instead of covering the chat', () => {
        windowWidth = 500;
        renderSidebar({ revealForTutorial: true });
        expect(isCollapsed()).toBe(true);
        expect(container.querySelector('[tutorial-step="timer-time-limit"]').getAttribute('role')).toBe('timer');
        expect(container.querySelector('[tutorial-step="end-chat-start-reporting-button"]')).not.toBeNull();
    });
});

describe('formatCompactTime', () => {
    test.each([
        [754_000, '12:34'],
        [59_400, '1:00'],
        [5_000, '0:05'],
        [0, '0:00'],
        [-3_000, '0:00'],
        [3_723_000, '1:02:03'],
    ])('%i ms is %s', (ms, text) => {
        expect(formatCompactTime(ms)).toBe(text);
    });
});

// The whole chat screen: the first visit shows the tutorial, which opens the
// sidebar the auditor had collapsed and hands it back when it closes.
describe('in the audit session', () => {
    const relayClient = { baseUrl: '', authHeaders: async () => ({}), fetch: vi.fn(), getRelayConfig: vi.fn(async () => ({})) };
    async function settled(find) {
        for (let i = 0; i < 100; i++) {
            const found = find();
            if (found) return found;
            await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
        }
        throw new Error(`Not found. The page shows: ${container.textContent}`);
    }
    const tutorialButton = () => [...container.querySelectorAll('button')]
        .find((b) => b.textContent === 'Next' || b.textContent === 'Close Tutorial');

    test('the tutorial opens the sidebar first and hands it back when it closes', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, 'true');
        await act(async () => {
            root.render(<AuditSession store={new MemoryStore()} relayClient={relayClient} userId="auditor-1" />);
        });
        await settled(tutorialButton);
        expect(isCollapsed()).toBe(false);
        expect(container.querySelector('[tutorial-step="end-chat-start-reporting-button"]').textContent)
            .toBe('End Conversation & Start Reporting');
        // The chat column fills what the sidebar leaves.
        expect(sidebar().nextElementSibling.className).toContain('flex-1');
        expect(sidebar().nextElementSibling.getAttribute('style')).toBeNull();

        while (tutorialButton().textContent === 'Next') click(tutorialButton());
        click(tutorialButton()); // Close Tutorial
        await settled(() => isCollapsed());
        expect(localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBe('true');
        expect(button('End Conversation & Start Reporting').closest('aside')).toBe(sidebar());
        expect(sidebar().querySelector('[tutorial-step="timer-time-limit"]')).not.toBeNull();
    });
});
