// auditDraft — keeps an auditor's unfinished audit (highlights with their
// comments, questionnaire answers, and the step they were on) in this browser
// until it is submitted, so reloading the page doesn't lose them. Nothing here is
// study data: it is saved for real, in one write, when the audit is finished
// (ConversationHandler.completeAudit), and the draft is then deleted.

import { newHighlightId } from './spanHighlights';

const PREFIX = 'trails.auditDraft:';

const isInt = (n) => Number.isInteger(n);

function storage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null; // storage blocked (e.g. some private modes)
  }
}

// A stored highlight must look like one the highlight step made.
function isDraftHighlight(h) {
  return Boolean(h) && typeof h === 'object'
    && typeof h.messageId === 'string'
    && typeof h.text === 'string' && h.text.length > 0
    && isInt(h.startIndex) && h.startIndex >= 0;
}

function read(conversationId) {
  const store = storage();
  if (!store || !conversationId) return {};
  try {
    return JSON.parse(store.getItem(PREFIX + conversationId) || 'null') || {};
  } catch {
    return {};
  }
}

/** The draft highlights saved for this conversation ([] if none). */
export function loadAuditDraft(conversationId) {
  const { highlights } = read(conversationId);
  try {
    const list = Array.isArray(highlights) ? highlights : [];
    return list.filter(isDraftHighlight).map((h, i) => ({
      ...h,
      id: typeof h.id === 'string' && h.id ? h.id : newHighlightId(),
      color: isInt(h.color) ? h.color : i,
      explanation: typeof h.explanation === 'string' ? h.explanation : '',
      label: typeof h.label === 'string' && h.label ? h.label : null,
    }));
  } catch {
    return [];
  }
}

/**
 * How far the auditor got: the step they were on, and their questionnaire answers
 * so far with the page they were on.
 * @returns {{step: number, answers: object|null, page: number}}
 */
export function loadAuditProgress(conversationId) {
  const { step, answers, page } = read(conversationId);
  return {
    step: isInt(step) && step >= 0 ? step : 0,
    answers: answers && typeof answers === 'object' && !Array.isArray(answers) ? answers : null,
    page: isInt(page) && page >= 0 ? page : 0,
  };
}

/** Save (or, when there is nothing to keep, delete) the draft for this conversation. */
export function saveAuditDraft(conversationId, highlights, { step = 0, answers = null, page = 0 } = {}) {
  const store = storage();
  if (!store || !conversationId) return;
  try {
    const hasHighlights = Boolean(highlights && highlights.length);
    const hasAnswers = Boolean(answers && Object.keys(answers).length);
    if (!hasHighlights && !hasAnswers && !step) store.removeItem(PREFIX + conversationId);
    else store.setItem(PREFIX + conversationId, JSON.stringify({ highlights: highlights || [], step, answers, page }));
  } catch {
    // Full or blocked storage: the draft is a convenience, so carry on.
  }
}

/** Delete the draft once the audit has been saved. */
export function clearAuditDraft(conversationId) {
  const store = storage();
  if (!store || !conversationId) return;
  try { store.removeItem(PREFIX + conversationId); } catch { /* ignore */ }
}
