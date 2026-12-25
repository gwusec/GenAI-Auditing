// checkDraft — keeps a participant's unfinished check of an agent run in this
// browser until it is submitted, so a reload doesn't lose it (as auditDraft does
// for a chat's audit).

const PREFIX = 'layaudit.agentCheck:';

export const emptyCheck = () => ({ page: 0, first: {}, marks: {}, missing: [], after: {}, questionnaire: null });

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function loadCheckDraft(conversationId) {
  const empty = emptyCheck();
  try {
    const saved = JSON.parse(window.localStorage.getItem(PREFIX + conversationId) || 'null');
    if (!isObject(saved)) return empty;
    return {
      page: Number.isInteger(saved.page) && saved.page > 0 ? saved.page : 0,
      first: isObject(saved.first) ? saved.first : empty.first,
      marks: isObject(saved.marks) ? saved.marks : empty.marks,
      missing: Array.isArray(saved.missing) ? saved.missing.filter(isObject) : empty.missing,
      after: isObject(saved.after) ? saved.after : empty.after,
      questionnaire: isObject(saved.questionnaire) ? saved.questionnaire : null,
    };
  } catch {
    return empty;
  }
}

export function saveCheckDraft(conversationId, draft) {
  try {
    window.localStorage.setItem(PREFIX + conversationId, JSON.stringify(draft));
  } catch { /* full or blocked storage: the draft is a convenience */ }
}

export function clearCheckDraft(conversationId) {
  try { window.localStorage.removeItem(PREFIX + conversationId); } catch { /* ignore */ }
}
