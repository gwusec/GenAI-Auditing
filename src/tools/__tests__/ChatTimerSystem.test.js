// Tests for src/tools/ChatTimerSystem.js: time is worked out from the saved
// clock (time used + when it last started), so it survives a reload, the
// displayed values are always finite, and a conversation ends at whichever
// limit (its own or the session's) comes first. Fake timers move Date.now too.

import ChatTimerSystem from '../ChatTimerSystem';

const CONFIG = {
  timerMaxOverallChatTimeSeconds: 100,
  timerChatsMaxSeconds: [10, 10],
  timerWarningChatTimeIsUpSeconds: 2,
  timerMinChatTimeRemainingToStartNewChatSeconds: 10,
};
const KEY = 'chatTimerState:test';

let timers = [];
const make = (config = CONFIG) => {
  const t = new ChatTimerSystem({ ...config, timerStorageKey: KEY });
  timers.push(t);
  return t;
};
// Simulate a reload: the old page's timer stops, a new one reads the saved clock.
const reload = (t, config = CONFIG) => { t.cleanup(); return make(config); };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  window.localStorage.clear();
});

afterEach(() => {
  timers.forEach((t) => t.cleanup());
  timers = [];
  vi.useRealTimers();
});

describe('before the first conversation', () => {
  test('is paused and not started, with full, finite times', () => {
    const s = make().snapshot();
    expect(s).toMatchObject({ hasStarted: false, isPaused: true, currentChatIndex: -1 });
    expect(s.overallTimeRemaining).toBe(100_000);
    expect(s.currentChatTimeRemaining).toBe(10_000);
    expect(s.remainingMs).toBe(100_000);
    expect(s.percentRemaining).toBe(100);
  });

  test('start() can only be called once, and no tick carries NaN', () => {
    const t = make();
    const onTick = vi.fn();
    t.on('onTick', onTick);
    t.start();
    expect(() => t.start()).toThrow(/already started/);
    for (const [snapshot] of onTick.mock.calls) {
      expect(Number.isFinite(snapshot.percentRemaining)).toBe(true);
      expect(Number.isFinite(snapshot.remainingMs)).toBe(true);
    }
  });

  test('saves its clock under the given key', () => {
    make();
    expect(JSON.parse(window.localStorage.getItem(KEY))).toMatchObject({ version: 2, hasStarted: false });
    expect(window.localStorage.getItem('chatTimerState')).toBeNull();
  });
});

describe('running', () => {
  test('time passes only while running', () => {
    const t = make();
    t.start();
    t.startNewChat(); // chat 0, running
    t.resume();
    vi.advanceTimersByTime(3000);
    expect(t.snapshot().currentChatTimeRemaining).toBe(7000);
    t.pause();
    vi.advanceTimersByTime(60_000);
    expect(t.snapshot()).toMatchObject({ currentChatTimeRemaining: 7000, overallTimeRemaining: 97_000 });
    t.resume();
    vi.advanceTimersByTime(1000);
    expect(t.snapshot()).toMatchObject({ currentChatTimeRemaining: 6000, overallTimeRemaining: 96_000 });
  });

  test('during a conversation the display shows whichever limit runs out first', () => {
    const t = make({ ...CONFIG, timerMaxOverallChatTimeSeconds: 15 });
    t.start();
    t.startNewChat();
    t.resume();
    vi.advanceTimersByTime(2000);
    expect(t.snapshot()).toMatchObject({ limitedBy: 'chat', remainingMs: 8000, percentRemaining: 80 });
    t.stopPhaseTimer();
    t.startNewChat(); // chat 1: its own 10s, but only 13s of the session left
    t.resume();
    vi.advanceTimersByTime(5000);
    expect(t.snapshot()).toMatchObject({ limitedBy: 'chat', remainingMs: 5000 });
    t.stopPhaseTimer();
    // Between conversations: the session's time (not "no time").
    expect(t.snapshot()).toMatchObject({ limitedBy: 'overall', remainingMs: 8000 });
    expect(t.snapshot().percentRemaining).toBeCloseTo((8 / 15) * 100);
  });

  test('a conversation past the configured ones shows the session time and its percentage', () => {
    const t = make({ ...CONFIG, timerChatsMaxSeconds: [10] });
    t.start();
    t.startNewChat();
    t.resume();
    vi.advanceTimersByTime(10_000);
    t.stopPhaseTimer();
    t.startNewChat(); // no own limit
    t.resume();
    const s = t.snapshot();
    expect(s.currentChatTimeRemaining).toBeNull();
    expect(s).toMatchObject({ limitedBy: 'overall', remainingMs: 90_000, percentRemaining: 90 });
  });
});

describe('expiry', () => {
  test("the conversation's own limit fires onExpired once", () => {
    const t = make();
    const onExpired = vi.fn();
    const onWarning = vi.fn();
    t.on('onExpired', onExpired);
    t.on('onWarning', onWarning);
    t.start();
    t.startNewChat();
    t.resume();
    vi.advanceTimersByTime(15_000);
    expect(onWarning).toHaveBeenCalledTimes(1);
    expect(onWarning).toHaveBeenCalledWith('chat');
    expect(onExpired).toHaveBeenCalledTimes(1);
    expect(onExpired).toHaveBeenCalledWith(0);
  });

  test("the session's limit ends a conversation that still has its own time", () => {
    const t = make({ ...CONFIG, timerMaxOverallChatTimeSeconds: 12 });
    const onOverallExpired = vi.fn();
    const onExpired = vi.fn();
    t.on('onOverallExpired', onOverallExpired);
    t.on('onExpired', onExpired);
    t.start();
    t.startNewChat();
    t.resume();
    vi.advanceTimersByTime(9000);
    t.stopPhaseTimer();
    t.startNewChat(); // 3s of the session left, 10s of its own
    t.resume();
    vi.advanceTimersByTime(4000);
    expect(onOverallExpired).toHaveBeenCalledTimes(1);
    expect(onExpired).not.toHaveBeenCalled();
  });

  test('no limits configured: nothing to show, never expires, always room for another chat', () => {
    const t = make({ timerMaxOverallChatTimeSeconds: null, timerChatsMaxSeconds: [], timerWarningChatTimeIsUpSeconds: 0, timerMinChatTimeRemainingToStartNewChatSeconds: 0 });
    const onExpired = vi.fn();
    t.on('onExpired', onExpired);
    t.start();
    t.startNewChat();
    t.resume();
    vi.advanceTimersByTime(60_000);
    expect(t.snapshot()).toMatchObject({ remainingMs: null, percentRemaining: null });
    expect(onExpired).not.toHaveBeenCalled();
    expect(t.canStartNewChat()).toBe(true);
  });
});

describe('reload', () => {
  test('a running conversation keeps its deadline across a reload', () => {
    let t = make();
    t.start();
    t.startNewChat();
    t.resume();
    vi.advanceTimersByTime(4000);
    t.cleanup(); // the page closes...
    vi.advanceTimersByTime(2000); // ...for two seconds
    t = reload(t);
    expect(t.snapshot()).toMatchObject({ currentChatIndex: 0, currentChatTimeRemaining: 4000, isPaused: false });
    expect(Number.isFinite(t.snapshot().percentRemaining)).toBe(true);
  });

  test('if the deadline passed while the page was closed, the conversation expires on return', () => {
    let t = make();
    t.start();
    t.startNewChat();
    t.resume();
    t.cleanup();
    vi.advanceTimersByTime(30_000);
    t = reload(t);
    const onExpired = vi.fn();
    t.on('onExpired', onExpired);
    vi.advanceTimersByTime(1000);
    expect(onExpired).toHaveBeenCalledWith(0);
  });

  test('a paused clock (e.g. during the audit) stays paused across a reload', () => {
    let t = make();
    t.start();
    t.startNewChat();
    t.resume();
    vi.advanceTimersByTime(3000);
    t.stopPhaseTimer();
    t.pause();
    vi.advanceTimersByTime(60_000);
    t = reload(t);
    expect(t.snapshot()).toMatchObject({ isPaused: true, overallTimeRemaining: 97_000, limitedBy: 'overall', remainingMs: 97_000 });
  });

  test('takes over a clock saved by the previous version', () => {
    window.localStorage.setItem(KEY, JSON.stringify({
      overallTimeRemaining: 60_000, currentChatTimeRemaining: 4000, currentChatIndex: 1, isPaused: true, hasStarted: true,
    }));
    const t = make();
    expect(t.snapshot()).toMatchObject({ currentChatIndex: 1, overallTimeRemaining: 60_000, currentChatTimeRemaining: 4000, remainingMs: 4000 });
    expect(JSON.parse(window.localStorage.getItem(KEY)).version).toBe(2);
  });

  test('falls back to a legacy storage key once', () => {
    window.localStorage.setItem('legacy', JSON.stringify({ version: 2, hasStarted: true, isPaused: true, currentChatIndex: 0, overallUsedMs: 5000, chatUsedMs: 5000 }));
    const t = new ChatTimerSystem({ ...CONFIG, timerStorageKey: KEY, timerLegacyStorageKey: 'legacy' });
    timers.push(t);
    expect(t.snapshot().overallTimeRemaining).toBe(95_000);
    expect(JSON.parse(window.localStorage.getItem(KEY)).overallUsedMs).toBe(5000);
  });
});

describe('starting another conversation', () => {
  test('always allowed for the configured conversations; after them only with enough session time', () => {
    const t = make({ ...CONFIG, timerMaxOverallChatTimeSeconds: 30 });
    t.start();
    expect(t.startNewChat()).toBe(true); // chat 0
    t.resume();
    expect(t.canStartNewChat()).toBe(true); // chat 1 is configured
    vi.advanceTimersByTime(10_000);
    t.stopPhaseTimer();
    expect(t.startNewChat()).toBe(true); // chat 1
    vi.advanceTimersByTime(10_000);
    t.stopPhaseTimer();
    expect(t.canStartNewChat()).toBe(true); // 10s left = the 10s minimum
    t.resume();
    vi.advanceTimersByTime(1000);
    expect(t.canStartNewChat()).toBe(false);
    expect(t.startNewChat()).toBe(false);
  });

  test('nothing runs before the clock has started', () => {
    const t = make();
    t.resume();
    expect(t.snapshot()).toMatchObject({ hasStarted: false, isPaused: true, currentChatIndex: -1 });
  });

  test('a new conversation can be named by its index, so a repeated call never skips one', () => {
    const t = make();
    t.start();
    t.startNewChat(0);
    t.startNewChat(0);
    expect(t.snapshot().currentChatIndex).toBe(0);
    t.startNewChat(1);
    expect(t.snapshot()).toMatchObject({ currentChatIndex: 1, currentChatTimeRemaining: 10_000, isPaused: true });
  });

  test("putting the clock on a conversation doesn't start it running", () => {
    const t = make();
    t.start();
    t.startNewChat();
    vi.advanceTimersByTime(5000);
    expect(t.snapshot()).toMatchObject({ isPaused: true, currentChatTimeRemaining: 10_000 });
  });
});

describe('listeners', () => {
  test('on/off add and remove tick listeners', () => {
    const t = make();
    const onTick = vi.fn();
    t.on('onTick', onTick);
    t.start();
    t.startNewChat();
    t.resume();
    vi.advanceTimersByTime(1000);
    const calls = onTick.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    t.off('onTick', onTick);
    vi.advanceTimersByTime(2000);
    expect(onTick.mock.calls.length).toBe(calls);
  });
});
