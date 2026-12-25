// sourceMarks — tie rendered Markdown text back to the message's own text.
//
// A highlight is a range of the canonical message string (see spanHighlights).
// The auditor, though, selects rendered text: no list markers, no `**`, no
// backticks, and one selection can run across several bullets or paragraphs.
// This module bridges the two:
//
//   rehypeSourceMarks  a rehype plugin for react-markdown. Every rendered text
//                      run is tagged with where it starts in the message
//                      (data-s), and highlighted parts are wrapped in
//                      <trails-audit-mark> one block at a time, so a highlight
//                      that crosses bullets is drawn in each of them. Each
//                      mark names the highlights it belongs to (data-hl), so
//                      overlapping highlights stay distinguishable and one
//                      highlight's marks can be found to scroll to or outline.
//   sourceRangeFromDom turns a DOM selection back into message offsets using
//                      those data-s tags (whichever way the mouse moved).
//   trimRange          drops whitespace at either end of a range.

const isInt = (n) => Number.isInteger(n);

/**
 * For each character of `value` (a rendered text node), the offset in `source`
 * it came from, looking only inside source[from, to). Rendered text is the
 * source minus Markdown syntax (escapes, entities, indentation, the spaces
 * Markdown trims around line breaks), so characters are matched in order.
 * @returns {number[]}
 */
export function alignToSource(value, source, from, to) {
  const slice = source.slice(from, to);
  const exact = slice.indexOf(value);
  if (exact >= 0) return Array.from(value, (_, i) => from + exact + i);
  const map = new Array(value.length);
  let j = from;
  for (let i = 0; i < value.length; i++) {
    let k = j;
    while (k < to && source[k] !== value[i]) k++;
    if (k < to) { map[i] = k; j = k + 1; } else { map[i] = Math.min(j, to - 1); }
  }
  return map;
}

export const HIGHLIGHT_COLORS = 6;

/**
 * Highlights as in-bounds ranges of the source, in the order given (later ones
 * are drawn on top). Each keeps an id (default: its position) and a colour
 * index (default: its position, cycling through HIGHLIGHT_COLORS). `heat` (1-5)
 * and `selected` are passed on for the findings page.
 */
function normalizeRanges(highlights, length) {
  const out = [];
  (highlights || []).forEach((h, i) => {
    if (!h || !isInt(h.start) || !isInt(h.end) || h.start >= h.end || h.start < 0 || h.end > length) return;
    out.push({
      id: h.id != null && h.id !== '' ? String(h.id) : `h${i}`,
      start: h.start,
      end: h.end,
      color: isInt(h.color) ? ((h.color % HIGHLIGHT_COLORS) + HIGHLIGHT_COLORS) % HIGHLIGHT_COLORS : i % HIGHLIGHT_COLORS,
      heat: h.heat,
      selected: h.selected,
    });
  });
  return out;
}

function hasOffsets(node) {
  const p = node.position;
  return Boolean(p && p.start && p.end && isInt(p.start.offset) && isInt(p.end.offset));
}

/**
 * rehype plugin. Options:
 *   source     the exact string given to react-markdown
 *   highlights [{id?, start, end, color?}] in source offsets; ranges may overlap
 *   annotate   tag every text run with data-s so selections can be mapped back
 *              (only needed where the auditor can highlight)
 *   nonce      stamped on every mark as data-k, so the renderer can tell real
 *              highlights from <trails-audit-mark> typed into the message itself
 *
 * A mark's attributes: data-hl (ids of every highlight covering it, oldest
 * first), data-c (colour of the newest one), data-c2 (colour of the one under
 * it, where two or more overlap), data-depth (how many overlap), and data-heat
 * and data-selected where a range asks for them.
 */
export function rehypeSourceMarks({ source, highlights = [], annotate = false, nonce = '' } = {}) {
  return (tree) => {
    if (typeof source !== 'string') return;
    const ranges = normalizeRanges(highlights, source.length);
    if (!annotate && ranges.length === 0) return;
    // The highlights covering offset p, in the order given.
    const covering = (p) => ranges.filter((r) => r.start <= p && p < r.end);
    const keyOf = (list) => list.map((r) => r.id).join(' ');

    const markProps = (list, s) => {
      const top = list[list.length - 1];
      const props = { dataHl: keyOf(list), dataC: top.color, dataDepth: list.length };
      if (list.length > 1) props.dataC2 = list[list.length - 2].color;
      if (top.heat) props.dataHeat = top.heat;
      if (list.some((r) => r.selected)) props.dataSelected = 'true';
      if (nonce) props.dataK = nonce;
      if (annotate) props.dataS = s;
      return props;
    };

    const split = (textNode) => {
      const { value } = textNode;
      const map = alignToSource(value, source, textNode.position.start.offset, textNode.position.end.offset);
      const pieces = [];
      for (let i = 0; i < value.length;) {
        const list = covering(map[i]);
        const key = keyOf(list);
        let j = i + 1;
        while (j < value.length && map[j] === map[j - 1] + 1 && keyOf(covering(map[j])) === key) j++;
        pieces.push({ text: value.slice(i, j), s: map[i], list });
        i = j;
      }
      const out = [];
      for (const p of pieces) {
        const text = { type: 'text', value: p.text };
        if (p.list.length) {
          out.push({ type: 'element', tagName: 'trails-audit-mark', properties: markProps(p.list, p.s), children: [text] });
        } else if (annotate) {
          out.push({ type: 'element', tagName: 'span', properties: { dataS: p.s }, children: [text] });
        } else if (out.length && out[out.length - 1].type === 'text') {
          out[out.length - 1].value += p.text;
        } else {
          out.push(text);
        }
      }
      return out;
    };

    const walk = (node) => {
      if (!Array.isArray(node.children)) return;
      const next = [];
      for (const child of node.children) {
        if (child.type === 'text' && child.value && hasOffsets(child)) next.push(...split(child));
        else { walk(child); next.push(child); }
      }
      node.children = next;
    };
    walk(tree);
  };
}

/**
 * The source offsets a DOM range covers inside `container`, using the data-s
 * tags rehypeSourceMarks adds. Works for any drag direction and for ranges
 * that start or end between elements. Text outside a tagged run (e.g. in
 * another message) is ignored.
 * @param {Element} container the rendered message
 * @param {Range} range usually window.getSelection().getRangeAt(0)
 * @returns {{start:number,end:number}|null}
 */
export function sourceRangeFromDom(container, range) {
  if (!container || !range) return null;
  let start = null;
  let end = null;
  for (const leaf of container.querySelectorAll('[data-s]')) {
    const text = leaf.firstChild;
    if (!text || text.nodeType !== 3 || !text.length || leaf.childNodes.length !== 1) continue;
    if (!range.intersectsNode(text)) continue;
    const a = text === range.startContainer ? range.startOffset : 0;
    const b = text === range.endContainer ? range.endOffset : text.length;
    if (b <= a) continue;
    const s = Number(leaf.getAttribute('data-s'));
    if (!isInt(s)) continue;
    if (start === null) start = s + a;
    end = s + b;
  }
  return start === null ? null : { start, end };
}

/** Shrink a range past whitespace at either end; null if nothing is left. */
export function trimRange(source, range) {
  if (!range || typeof source !== 'string') return null;
  let { start, end } = range;
  while (start < end && /\s/.test(source[start])) start++;
  while (end > start && /\s/.test(source[end - 1])) end--;
  return start < end ? { start, end } : null;
}

/** CSS selector for every mark of one highlight. */
export function highlightSelector(id) {
  const value = String(id).replace(/["\\]/g, '\\$&');
  return `[data-hl~="${value}"]`;
}
