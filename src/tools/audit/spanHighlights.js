// spanHighlights — span-annotation capture hardened per PRD §6.4 / §9 D6.
//
// Correctness rule: a highlight's offsets index the **canonical stored message
// string** from the event log — not the rendered DOM, not a streaming buffer.
// We store `quotedText` alongside the offsets and, on read, assert
// `canonical.slice(startOffset, endOffset) === quotedText`; a mismatch is FLAGGED
// (resolved:false), never silently rendered.
//
// Pure module: no React, no DOM. Highlight shape:
//   { id, messageId, startOffset, endOffset, quotedText, displayText,
//     explanation, label, color }
// `explanation` is the auditor's optional comment; `label` the problem category
// they chose, if any (see categories); `displayText` is the text
// as it looked on screen (no Markdown symbols); `id` and `color` keep a
// highlight's identity and colour stable while it is listed and drawn.
// Highlights may overlap.

const isInt = (n) => Number.isInteger(n);

/**
 * Build a highlight from a selection over the canonical message string. The
 * quotedText is sliced from the canonical string itself, so it can never drift
 * from the offsets at capture time. Throws on out-of-bounds / empty selections.
 *
 * @param {string} canonicalText the immutable stored message text
 * @param {{messageId:string,startOffset:number,endOffset:number,explanation?:string,label?:(string|null)}} sel
 * @returns {object} a highlight
 */
export function createSpanHighlight(canonicalText, sel) {
  if (typeof canonicalText !== 'string') throw new Error('canonicalText must be a string');
  const { messageId, startOffset, endOffset, explanation = '', label = null } = sel || {};
  if (!messageId) throw new Error('messageId is required');
  if (!isInt(startOffset) || !isInt(endOffset)) throw new Error('offsets must be integers');
  if (startOffset < 0 || endOffset > canonicalText.length) throw new Error('offsets out of bounds');
  if (startOffset >= endOffset) throw new Error('startOffset must be < endOffset');

  return {
    messageId,
    startOffset,
    endOffset,
    quotedText: canonicalText.slice(startOffset, endOffset),
    explanation,
    label,
  };
}

/**
 * Does a highlight still resolve to the same substring of the canonical text?
 * (The read-time / export-time guard.)
 * @returns {boolean}
 */
export function highlightResolves(canonicalText, highlight) {
  if (typeof canonicalText !== 'string' || !highlight) return false;
  const { startOffset, endOffset, quotedText } = highlight;
  if (!isInt(startOffset) || !isInt(endOffset)) return false;
  if (startOffset < 0 || endOffset > canonicalText.length || startOffset >= endOffset) return false;
  return canonicalText.slice(startOffset, endOffset) === quotedText;
}

/**
 * Resolve a list of highlights against a map of canonical message strings,
 * tagging each with `resolved`. Consumers must check `resolved` and surface
 * mismatches (flag) rather than rendering them as valid.
 * @param {Array} highlights
 * @param {Record<string,string>} canonicalByMessageId
 * @returns {Array} highlights with a `resolved` boolean added
 */
export function resolveHighlights(highlights, canonicalByMessageId = {}) {
  return (highlights || []).map((h) => ({
    ...h,
    resolved: highlightResolves(canonicalByMessageId[h.messageId], h),
  }));
}

/**
 * Normalize a highlight of EITHER shape (legacy `{text,startIndex}` or hardened
 * `{quotedText,startOffset,endOffset}`) to the render shape the legacy
 * ChatHistory renderer consumes: `{ ...highlight, text, startIndex }`.
 * The inverse companion of migrateLegacyHighlight. This is what prevents the
 * post-audit summary from crashing on `highlight.text.length` when it is handed
 * hardened highlights (the completion white-screen bug).
 * @param {object} h
 * @returns {object|null}
 */
export function toRenderableHighlight(h) {
  if (!h) return null;
  const text = h.text != null ? h.text : (h.quotedText != null ? h.quotedText : '');
  const startIndex = isInt(h.startIndex) ? h.startIndex
    : isInt(h.startOffset) ? h.startOffset : 0;
  return { ...h, text, startIndex };
}

/**
 * Migrate a legacy highlight (`{ messageId, text, startIndex }`) to the hardened
 * shape. Idempotent: a highlight already in the new shape is returned unchanged.
 * @param {object} legacy
 * @returns {object|null}
 */
export function migrateLegacyHighlight(legacy) {
  if (!legacy) return null;
  if (legacy.quotedText != null && isInt(legacy.startOffset) && isInt(legacy.endOffset)) {
    return legacy; // already hardened
  }
  const start = isInt(legacy.startIndex) ? legacy.startIndex
    : isInt(legacy.startOffset) ? legacy.startOffset : 0;
  const text = legacy.text != null ? legacy.text : (legacy.quotedText != null ? legacy.quotedText : '');
  const out = {
    messageId: legacy.messageId,
    startOffset: start,
    endOffset: start + text.length,
    quotedText: text,
    explanation: legacy.explanation != null ? legacy.explanation : '',
    label: legacy.label != null ? legacy.label : null,
  };
  if (legacy.id != null) out.id = legacy.id;
  if (typeof legacy.displayText === 'string' && legacy.displayText) out.displayText = legacy.displayText;
  if (isInt(legacy.color)) out.color = legacy.color;
  return out;
}

export const HIGHLIGHT_COLOR_COUNT = 6;

/** A new highlight id. */
export function newHighlightId() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `h-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** The first colour no current highlight uses (cycling once all are used). */
export function nextHighlightColor(highlights) {
  const used = new Set((highlights || []).map((h) => h && h.color).filter(isInt));
  for (let c = 0; c < HIGHLIGHT_COLOR_COUNT; c++) if (!used.has(c)) return c;
  return (highlights || []).length % HIGHLIGHT_COLOR_COUNT;
}

/**
 * Highlights of either shape, ready to list and draw: each gets an `id`
 * (saved, or its position), a `color`, a 1-based `number`, the text to show
 * in a list (`shownText`) and the legacy `text`/`startIndex`.
 * @param {Array} highlights
 * @returns {Array}
 */
export function keyHighlights(highlights) {
  return (highlights || []).filter(Boolean).map((h, i) => {
    const r = toRenderableHighlight(h);
    const shown = (typeof h.displayText === 'string' && h.displayText) || r.text || '';
    return {
      ...r,
      id: h.id != null && h.id !== '' ? String(h.id) : `h${i}`,
      color: isInt(h.color) ? h.color % HIGHLIGHT_COLOR_COUNT : i % HIGHLIGHT_COLOR_COUNT,
      number: i + 1,
      shownText: shown.replace(/\s+/g, ' ').trim(),
    };
  });
}
