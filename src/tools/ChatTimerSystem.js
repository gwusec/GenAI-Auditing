// ChatTimerSystem — the session's time limits: one per conversation (the first
// N conversations, from the study config) and one for the whole session.
//
// Time is kept as clock readings, not counted ticks: the time used so far plus
// the moment the clock last started. Remaining time is always worked out from
// those, so a reload (or a slow tab) neither gains nor loses time, and the
// numbers the sidebar shows are always finite. The clock runs only while the
// app says so (resume); it is paused during the audit, the tutorial and dialogs.
// If the page closes while the clock is running, that time counts: the
// deadline doesn't move.
//
// Events: onTick(snapshot) every second while running and on every change;
// onWarning('chat' | 'overall') once per conversation; onExpired(chatIndex)
// when the conversation's limit is reached; onOverallExpired() when the
// session's is. The conversation ends at whichever limit comes first.

import PHASE_DURATIONS from './timerConfig';

const STATE_VERSION = 2;
const positiveMs = (seconds) => (Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null);
const clampPercent = (remaining, budget) => (budget ? Math.min(100, Math.max(0, (remaining / budget) * 100)) : null);

function readStorage(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch (_) { return null; }
}

/**
 * Where a session's clock is saved in localStorage. Each auditor session gets its
 * own clock; `legacyKey` is the older per-study key, read once so a session that
 * was in progress keeps its time.
 * @param {{studyId?: string|null, sessionId?: string|null, userId?: string|null}} who
 * @returns {{key: string, legacyKey: string|null}}
 */
export function timerStorageKeys({ studyId = null, sessionId = null, userId = null } = {}) {
  const legacyKey = studyId && userId ? `chatTimerState:${studyId}:${userId}` : null;
  const key = studyId && userId
    ? (sessionId ? `chatTimerState:${studyId}:${sessionId}:${userId}` : legacyKey)
    : 'chatTimerState';
  return { key, legacyKey };
}

class ChatTimerSystem {
  /**
   * @param {object} config runtime config timer keys (deriveRuntimeConfig), plus
   *   `timerStorageKey` (where the clock is saved) and optionally
   *   `timerLegacyStorageKey` (an older key to take the saved clock from once)
   */
  constructor(config = {}) {
    // A key the config leaves out gets the default; one it sets to null means no limit.
    const pick = (key) => (key in config ? config[key] : PHASE_DURATIONS[key]);
    const chatSeconds = pick('timerChatsMaxSeconds');
    this.config = {
      overallMs: positiveMs(pick('timerMaxOverallChatTimeSeconds')),
      chatMs: (Array.isArray(chatSeconds) ? chatSeconds : []).map(positiveMs),
      warningMs: (pick('timerWarningChatTimeIsUpSeconds') ?? 0) * 1000,
      minNewChatMs: (pick('timerMinChatTimeRemainingToStartNewChatSeconds') ?? 0) * 1000,
    };
    this.storageKey = config.timerStorageKey || 'chatTimerState';
    this.listeners = { onTick: new Set(), onWarning: new Set(), onExpired: new Set(), onOverallExpired: new Set() };
    this.interval = null;

    const saved = readStorage(this.storageKey)
      ?? (config.timerLegacyStorageKey ? readStorage(config.timerLegacyStorageKey) : null);
    this.clock = this._restore(saved);
    this._persist();
    if (this.clock.hasStarted && !this.clock.isPaused) this._startInterval();
  }

  // --- saved state ------------------------------------------------------------

  _fresh() {
    return {
      version: STATE_VERSION,
      hasStarted: false,
      isPaused: true,
      currentChatIndex: -1,
      overallUsedMs: 0,
      chatUsedMs: 0,
      runningSince: null, // epoch ms the clock last started; null while paused
      chatEnded: false,
      warnedChatIndex: null,
      expiredChatIndex: null,
      overallExpired: false,
    };
  }

  _restore(saved) {
    if (!saved || typeof saved !== 'object') return this._fresh();
    if (saved.version === STATE_VERSION) return { ...this._fresh(), ...saved };
    // Before version 2 the timer saved counted-down remaining times. Turn them
    // into time used; a running clock carries on from now.
    const clock = this._fresh();
    const index = Number.isInteger(saved.currentChatIndex) ? saved.currentChatIndex : -1;
    const chatBudget = this._chatBudget(index);
    clock.hasStarted = Boolean(saved.hasStarted);
    clock.isPaused = saved.isPaused !== false;
    clock.currentChatIndex = index;
    if (this.config.overallMs && Number.isFinite(saved.overallTimeRemaining)) {
      clock.overallUsedMs = Math.max(0, this.config.overallMs - saved.overallTimeRemaining);
    }
    if (chatBudget && Number.isFinite(saved.currentChatTimeRemaining)) {
      clock.chatUsedMs = Math.max(0, chatBudget - saved.currentChatTimeRemaining);
      clock.chatEnded = index >= 0 && saved.currentChatTimeRemaining <= 0;
    }
    clock.runningSince = clock.hasStarted && !clock.isPaused ? Date.now() : null;
    return clock;
  }

  _persist() {
    try { localStorage.setItem(this.storageKey, JSON.stringify(this.clock)); } catch (_) { /* storage full or blocked */ }
  }

  // --- reading the clock ------------------------------------------------------

  /** This conversation's own limit in ms, or null (none; only the session limit applies). */
  _chatBudget(index = this.clock.currentChatIndex) {
    return this.config.chatMs[Math.max(0, index)] ?? null;
  }

  _runningMs(now) {
    return this.clock.runningSince != null ? Math.max(0, now - this.clock.runningSince) : 0;
  }

  /**
   * The timer's state right now. `remainingMs` / `percentRemaining` are what to
   * show: during a conversation, whichever of its own limit and the session's
   * runs out first; otherwise the session's. Both are null when no limit applies.
   */
  snapshot(now = Date.now()) {
    const c = this.clock;
    const running = this._runningMs(now);
    const overallBudget = this.config.overallMs;
    const chatBudget = this._chatBudget();
    const overall = overallBudget == null ? null : Math.max(0, overallBudget - c.overallUsedMs - running);
    const chat = chatBudget == null ? null
      : c.chatEnded ? 0 : Math.max(0, chatBudget - c.chatUsedMs - running);

    const inChat = c.currentChatIndex >= 0 && !c.chatEnded;
    const limits = [];
    if (inChat && chat != null) limits.push({ by: 'chat', ms: chat, budget: chatBudget });
    if (overall != null) limits.push({ by: 'overall', ms: overall, budget: overallBudget });
    const binding = limits.sort((a, b) => a.ms - b.ms)[0] || null;

    return {
      hasStarted: c.hasStarted,
      isPaused: c.isPaused,
      currentChatIndex: c.currentChatIndex,
      overallTimeRemaining: overall,
      currentChatTimeRemaining: chat,
      remainingMs: binding ? binding.ms : null,
      percentRemaining: binding ? clampPercent(binding.ms, binding.budget) : null,
      limitedBy: binding ? binding.by : null,
    };
  }

  /** Same as snapshot(); kept so callers can read `timer.state.isPaused` etc. */
  get state() { return this.snapshot(); }

  getTimeRemaining() {
    const s = this.snapshot();
    return { overall: s.overallTimeRemaining, current: s.currentChatTimeRemaining, currentChatIndex: s.currentChatIndex };
  }

  // Fold the running time into the totals (before pausing or switching chats).
  _settle(now = Date.now()) {
    const ms = this._runningMs(now);
    if (!ms) return;
    this.clock.overallUsedMs += ms;
    if (!this.clock.chatEnded) this.clock.chatUsedMs += ms;
    this.clock.runningSince = now;
  }

  // --- controls ---------------------------------------------------------------

  start() {
    if (this.clock.hasStarted) throw new Error('Timer system has already started.');
    this.clock.hasStarted = true;
    this._persist();
    this._tick();
  }

  pause() {
    if (this.clock.isPaused) return;
    this._settle();
    this.clock.isPaused = true;
    this.clock.runningSince = null;
    this._stopInterval();
    this._persist();
    this._tick();
  }

  resume() {
    // Nothing to run until the session's clock has started.
    if (!this.clock.isPaused || !this.clock.hasStarted) return;
    this.clock.isPaused = false;
    this.clock.runningSince = Date.now();
    this._persist();
    this._startInterval();
    this._tick();
  }

  /**
   * Put the clock on a new conversation (by default the next one; pass its
   * index in the session to be exact). The clock runs once resume() is called.
   * False when there's no time for one.
   */
  startNewChat(index = this.clock.currentChatIndex + 1) {
    if (!this.canStartNewChat(index)) return false;
    this._settle();
    Object.assign(this.clock, { currentChatIndex: index, chatUsedMs: 0, chatEnded: false });
    this._persist();
    this._tick();
    return true;
  }

  /**
   * Is there time for another conversation (by default the next one)? Always
   * for the configured ones; after those, only with enough session time left.
   */
  canStartNewChat(index = this.clock.currentChatIndex + 1) {
    if (index < this.config.chatMs.length) return true;
    const { overallTimeRemaining } = this.snapshot();
    return overallTimeRemaining == null || overallTimeRemaining >= this.config.minNewChatMs;
  }

  /** The conversation ended: its own clock stops (the session clock follows pause/resume). */
  stopPhaseTimer() {
    this._settle();
    this.clock.chatEnded = true;
    this._persist();
    this._tick();
  }

  cleanup() {
    this._stopInterval();
  }

  // --- ticking ----------------------------------------------------------------

  _startInterval() {
    if (!this.interval) this.interval = setInterval(() => this._tick(), 1000);
  }

  _stopInterval() {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
  }

  _tick() {
    const s = this.snapshot();
    const c = this.clock;
    const running = !c.isPaused && c.hasStarted;
    const inChat = c.currentChatIndex >= 0 && !c.chatEnded;

    if (running && inChat) {
      if (s.remainingMs != null && s.remainingMs <= this.config.warningMs && c.warnedChatIndex !== c.currentChatIndex) {
        c.warnedChatIndex = c.currentChatIndex;
        this._persist();
        this.notifyListeners('onWarning', s.limitedBy);
      }
      if (s.currentChatTimeRemaining === 0 && c.expiredChatIndex !== c.currentChatIndex) {
        c.expiredChatIndex = c.currentChatIndex;
        this._persist();
        this.notifyListeners('onExpired', c.currentChatIndex);
      } else if (s.overallTimeRemaining === 0 && !c.overallExpired) {
        c.overallExpired = true;
        this._persist();
        this.notifyListeners('onOverallExpired');
      }
    }
    this.notifyListeners('onTick', s);
  }

  // --- listeners --------------------------------------------------------------

  on(event, callback) {
    if (this.listeners[event]) this.listeners[event].add(callback);
  }

  off(event, callback) {
    if (this.listeners[event]) this.listeners[event].delete(callback);
  }

  notifyListeners(event, data) {
    if (this.listeners[event]) this.listeners[event].forEach((callback) => callback(data));
  }
}

export default ChatTimerSystem;
