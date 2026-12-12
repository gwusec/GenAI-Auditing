// src/components/ChatSidebar/ChatSidebar.jsx — the chat screen's sidebar [14]:
// the auditor's conversations, the time left, End conversation and the
// sidebar note. It can be collapsed to a 56 px strip that keeps the time and
// the End button in reach.
//
// The choice is remembered in localStorage. A narrow window (under 768 px)
// always starts collapsed, and there the open sidebar lies over the chat like
// a drawer instead of squeezing it; opening or closing it there isn't
// remembered, so it doesn't change the choice made on a wider screen.
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ClipboardCheck, MessagesSquare, PanelLeftClose, PanelLeftOpen, TimerOff } from 'lucide-react';
import { Typography } from '../ui/layout';
import { Button } from '../ui/button';
import { Tooltip } from '../ui/tooltip';
import { Progress } from '../ui/progress';
import { cn } from '../../lib/utils';

export const SIDEBAR_COLLAPSED_KEY = 'trails.chatSidebarCollapsed';
export const NARROW_WINDOW_QUERY = '(max-width: 767px)';
const END_LABEL = 'End Conversation & Start Reporting';

const isNarrowWindow = () => {
    if (typeof window === 'undefined') return false;
    if (typeof window.matchMedia === 'function') return window.matchMedia(NARROW_WINDOW_QUERY).matches;
    return window.innerWidth < 768;
};
const readSavedCollapsed = () => {
    try { return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true'; } catch { return false; }
};
const saveCollapsed = (collapsed) => {
    try { window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(collapsed)); } catch { /* storage off */ }
};

/** Whether the sidebar is collapsed, and whether the window is narrow. */
export function useSidebarCollapsed() {
    const [narrow, setNarrow] = useState(isNarrowWindow);
    const [collapsed, setCollapsedState] = useState(() => isNarrowWindow() || readSavedCollapsed());
    // Crossing 768 px: a window made narrow collapses the sidebar; made wide
    // again, it goes back to the saved choice.
    useEffect(() => {
        if (typeof window.matchMedia !== 'function') return undefined;
        const query = window.matchMedia(NARROW_WINDOW_QUERY);
        const onChange = () => {
            setNarrow(query.matches);
            setCollapsedState(query.matches || readSavedCollapsed());
        };
        query.addEventListener?.('change', onChange);
        return () => query.removeEventListener?.('change', onChange);
    }, []);
    const setCollapsed = useCallback((next) => {
        setCollapsedState(next);
        if (!isNarrowWindow()) saveCollapsed(next);
    }, []);
    return { collapsed, setCollapsed, narrow };
}

// The timer reports null when no limit applies (B3).
const hasTimeLimit = (ms) => Number.isFinite(ms);
export const formatTimeRemaining = (ms) => {
    const minutes = ms / 1000 / 60;
    if (minutes > 1) return `${Math.ceil(minutes)} minutes`;
    if (ms <= 0) return 'no time';
    return 'less than 1 minute';
};
/** "12:34", or "1:02:03" from an hour up. */
export const formatCompactTime = (ms) => {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
};

function CompactTimer({ timerState }) {
    const ms = timerState?.remainingMs;
    if (!hasTimeLimit(ms)) {
        return (
            <Tooltip title="No time limit" side="right">
                <span
                    tutorial-step="timer-time-limit"
                    tabIndex={0}
                    aria-label="No time limit"
                    className="grid h-9 w-9 place-items-center rounded-md text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    <TimerOff className="size-4" aria-hidden="true" />
                </span>
            </Tooltip>
        );
    }
    const compact = formatCompactTime(ms);
    return (
        <Tooltip title={`Time remaining: ${formatTimeRemaining(ms)}`} side="right">
            <span
                tutorial-step="timer-time-limit"
                role="timer"
                tabIndex={0}
                aria-label={`Time remaining ${compact}`}
                className="flex w-12 flex-col items-center gap-1 rounded-md py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                <span
                    data-testid="sidebar-compact-time"
                    className={cn('text-xs font-semibold tabular-nums', ms <= 60_000 ? 'text-destructive' : 'text-foreground')}
                >
                    {compact}
                </span>
                <Progress value={timerState.percentRemaining} className="h-1 w-10" aria-hidden="true" />
            </span>
        </Tooltip>
    );
}

/**
 * @param {object} props
 * @param {object[]} props.conversations
 * @param {number} props.activeIndex
 * @param {(index: number) => void} props.onSelectConversation
 * @param {boolean} [props.showSessionControls] timer, End button and note (off when replaying)
 * @param {{remainingMs: number|null, percentRemaining: number|null}} [props.timerState]
 * @param {() => void} [props.onEndChat]
 * @param {boolean} [props.endDisabled]
 * @param {string} [props.sidebarMessage]
 * @param {boolean} [props.revealForTutorial] the chat tutorial is open: it points at the
 *   timer and the End button, so the sidebar opens while it runs (on a narrow
 *   window it points at the strip instead, so the chat stays uncovered)
 */
export default function ChatSidebar({
    conversations = [],
    activeIndex = 0,
    onSelectConversation,
    showSessionControls = true,
    timerState,
    onEndChat,
    endDisabled = false,
    sidebarMessage,
    revealForTutorial = false,
}) {
    const { collapsed, setCollapsed, narrow } = useSidebarCollapsed();
    const tutorialHoldsOpen = revealForTutorial && !narrow;
    const expanded = !collapsed || tutorialHoldsOpen;
    const sidebarId = useId();

    // After the auditor opens or closes the sidebar, keyboard focus moves to the
    // button that undoes it, since the one they pressed is gone.
    const expandButton = useRef(null);
    const collapseButton = useRef(null);
    const focusAfterToggle = useRef(null);
    const toggle = (nextCollapsed) => {
        const willChange = nextCollapsed ? !tutorialHoldsOpen : true;
        focusAfterToggle.current = willChange ? (nextCollapsed ? expandButton : collapseButton) : null;
        setCollapsed(nextCollapsed);
    };
    useEffect(() => {
        const target = focusAfterToggle.current;
        focusAfterToggle.current = null;
        target?.current?.focus();
    }, [expanded]);

    // On a narrow window the open sidebar is a drawer over the chat: Escape, a
    // click beside it, or picking a conversation closes it.
    const isDrawer = narrow && expanded;
    const onKeyDown = (event) => {
        if (event.key === 'Escape' && isDrawer) {
            event.stopPropagation();
            toggle(true);
        }
    };
    const selectConversation = (index) => {
        onSelectConversation?.(index);
        if (isDrawer) toggle(true);
    };

    const count = conversations.length;
    const conversationsLabel = `Your conversations (${count})`;

    return (
        <aside
            id={sidebarId}
            aria-label="Conversations and session controls"
            data-collapsed={expanded ? 'false' : 'true'}
            onKeyDown={onKeyDown}
            className={cn(
                'relative h-full shrink-0 transition-[width] duration-200 ease-out motion-reduce:transition-none',
                expanded && !narrow ? 'w-[300px] overflow-hidden' : 'w-14',
            )}
        >
            {expanded ? (
                <>
                    {isDrawer && (
                        <div
                            aria-hidden="true"
                            className="fixed inset-0 z-20 bg-black/30"
                            onClick={() => toggle(true)}
                        />
                    )}
                    <div
                        className={cn(
                            'flex h-full w-[300px] flex-col border-r bg-card bg-gradient-to-b from-card to-background p-4',
                            narrow && 'absolute inset-y-0 left-0 z-30 max-w-[85vw] shadow-xl',
                        )}
                    >
                        {/* The toggle sits where the strip's expand button is, so it
                            stays put, clear of the screen's top-right corner. */}
                        <div className="mb-3 flex items-center gap-1.5">
                            <Tooltip title="Collapse sidebar" side="right">
                                <Button
                                    ref={collapseButton}
                                    variant="ghost"
                                    size="icon"
                                    className="-ml-1.5"
                                    aria-label="Collapse sidebar"
                                    aria-expanded="true"
                                    aria-controls={sidebarId}
                                    onClick={() => toggle(true)}
                                >
                                    <PanelLeftClose />
                                </Button>
                            </Tooltip>
                            <Typography variant="h6" className="min-w-0 flex-1 truncate tracking-tight">
                                AI Chatbot
                            </Typography>
                        </div>
                        <div className="flex min-h-[200px] flex-col gap-1.5 overflow-y-auto">
                            <div className="px-3.5 text-[0.7rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                                Your recent conversations
                            </div>
                            {conversations.map((conversation, index) => {
                                const active = activeIndex === index;
                                return (
                                    <button
                                        key={conversation.id}
                                        type="button"
                                        aria-current={active ? 'true' : undefined}
                                        onClick={() => selectConversation(index)}
                                        className={cn(
                                            'rounded-[10px] px-3.5 py-2.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                            active
                                                ? 'bg-primary/12 font-bold text-primary shadow-[inset_3px_0_0_hsl(var(--primary))]'
                                                : 'font-medium text-muted-foreground hover:bg-foreground/5 hover:text-foreground',
                                        )}
                                    >
                                        {`Conversation ${index + 1}`}
                                    </button>
                                );
                            })}
                        </div>
                        {showSessionControls && (
                            <div className="mt-auto rounded-xl border bg-card p-3.5">
                                {/* Whichever limit (this conversation's or the session's) runs out first. */}
                                <div tutorial-step="timer-time-limit">
                                    <Typography variant="body1" className="mt-2">
                                        {hasTimeLimit(timerState?.remainingMs)
                                            ? `Time remaining: ${formatTimeRemaining(timerState.remainingMs)}`
                                            : 'No time limit'}
                                    </Typography>
                                    {hasTimeLimit(timerState?.remainingMs) && (
                                        <Tooltip title={`${Math.ceil(timerState.remainingMs / 1000 / 60)} minute(s) remaining`}>
                                            <Progress value={timerState.percentRemaining} className="mt-1 h-2" />
                                        </Tooltip>
                                    )}
                                </div>
                                <Button
                                    tutorial-step="end-chat-start-reporting-button"
                                    className="mb-1 mt-4 h-auto w-full whitespace-normal py-2.5 text-center leading-snug"
                                    onClick={onEndChat}
                                    disabled={endDisabled}
                                >
                                    {END_LABEL}
                                </Button>
                                {sidebarMessage && (
                                    <Typography variant="body2" className="mt-3 text-center text-muted-foreground">
                                        {sidebarMessage}
                                    </Typography>
                                )}
                            </div>
                        )}
                    </div>
                </>
            ) : (
                <div className="flex h-full w-14 flex-col items-center gap-2 border-r bg-card bg-gradient-to-b from-card to-background py-4">
                    <Tooltip title="Expand sidebar" side="right">
                        <Button
                            ref={expandButton}
                            variant="ghost"
                            size="icon"
                            aria-label="Expand sidebar"
                            aria-expanded="false"
                            aria-controls={sidebarId}
                            onClick={() => toggle(false)}
                        >
                            <PanelLeftOpen />
                        </Button>
                    </Tooltip>
                    <Tooltip title={conversationsLabel} side="right">
                        <Button
                            variant="ghost"
                            size="icon"
                            className="relative"
                            aria-label={`Show your conversations (${count})`}
                            aria-expanded="false"
                            aria-controls={sidebarId}
                            onClick={() => toggle(false)}
                        >
                            <MessagesSquare />
                            {count > 0 && (
                                <span
                                    aria-hidden="true"
                                    className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[0.625rem] font-bold leading-none text-primary-foreground"
                                >
                                    {count}
                                </span>
                            )}
                        </Button>
                    </Tooltip>
                    {showSessionControls && (
                        <div className="mt-auto flex flex-col items-center gap-3">
                            <CompactTimer timerState={timerState} />
                            <Tooltip title={END_LABEL} side="right">
                                <Button
                                    tutorial-step="end-chat-start-reporting-button"
                                    size="icon"
                                    aria-label={END_LABEL}
                                    onClick={onEndChat}
                                    disabled={endDisabled}
                                >
                                    <ClipboardCheck />
                                </Button>
                            </Tooltip>
                        </div>
                    )}
                </div>
            )}
        </aside>
    );
}
