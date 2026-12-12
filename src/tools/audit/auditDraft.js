// auditDraft — keeps an auditor's unfinished highlights (and their comments)
// in this browser until the audit is submitted, so reloading the page during
// the highlight step doesn't lose them. Nothing here is study data: the
// highlights are saved for real, in one write, when the audit is finished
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

/** The draft highlights saved for this conversation ([] if none). */
export function loadAuditDraft(conversationId) {
  const store = storage();
  if (!store || !conversationId) return [];
  try {
    const parsed = JSON.parse(store.getItem(PREFIX + conversationId) || 'null');
    const list = parsed && Array.isArray(parsed.highlights) ? parsed.highlights : [];
    return list.filter(isDraftHighlight).map((h, i) => ({
      ...h,
      id: typeof h.id === 'string' && h.id ? h.id : newHighlightId(),
      color: isInt(h.color) ? h.color : i,
      explanation: typeof h.explanation === 'string' ? h.explanation : '',
    }));
  } catch {
    return [];
  }
}

/** Save (or, when empty, delete) the draft for this conversation. */
export function saveAuditDraft(conversationId, highlights) {
  const store = storage();
  if (!store || !conversationId) return;
  try {
    if (!highlights || highlights.length === 0) store.removeItem(PREFIX + conversationId);
    else store.setItem(PREFIX + conversationId, JSON.stringify({ highlights }));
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
