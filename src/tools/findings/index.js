// findings — what a study's participants marked, put together across people
// (the findings page). Two rules keep it honest:
//
//   * People, not highlights. Every count is a number of participants, so someone
//     who marks a lot, or has several conversations, counts once.
//   * Agreement only where people saw the same words. That is the fixed opening
//     message (conversation control `fixed_first_turn`). After it, each person has
//     their own conversation, which shows how often a problem came up, not whether
//     people agree. Not marking something isn't counted as disagreeing with it.
//
// Only finished conversations count: highlights are saved when the audit is
// submitted, so an unfinished one says nothing about what its participant saw.
//
// Pure module: no React, no I/O.

import { CHAT_EVENT_TYPE, STATE } from '../models';
import { migrateLegacyHighlight, highlightResolves } from '../audit/spanHighlights';
import { currentReactions } from '../audit/reactions';
import { sameCategory } from '../audit/categories';

const MESSAGE_EVENTS = [CHAT_EVENT_TYPE.NEW_USER_MESSAGE, CHAT_EVENT_TYPE.NEW_BOT_MESSAGE, CHAT_EVENT_TYPE.EDIT_MESSAGE];
const WORD = /[\p{L}\p{M}\p{N}'’_-]/u;
const HAS_WORD = /[\p{L}\p{N}]/u;
export const HEAT_LEVELS = 5;

export const personOf = (c) => String(c.userID || c.userId || c.sessionId || c.id);
export const peopleIn = (marks) => new Set(marks.map((m) => m.person)).size;
export const byStart = (a, b) => (a.startTimestamp || 0) - (b.startTimestamp || 0) || String(a.id).localeCompare(String(b.id));

/** A passage as it looked on screen, without the most common Markdown symbols. */
const plain = (text) => String(text).replace(/[*_`#]+/g, '').replace(/\s+/g, ' ').trim();

/**
 * The conversation as its participant saw it, in order: messages, and a separator
 * where they restarted it.
 */
export function transcriptOf(conversation) {
  return (conversation?.chatEvents || []).flatMap((e) => {
    if (e?.type === CHAT_EVENT_TYPE.RESTART_CHAT) return [{ id: e.id, type: 'separator' }];
    if (!e?.data || !MESSAGE_EVENTS.includes(e.type)) return [];
    const { id, author, content, interrupted } = e.data;
    return [{
      id, author, content: String(content ?? ''), interrupted: Boolean(interrupted), edited: e.type === CHAT_EVENT_TYPE.EDIT_MESSAGE,
    }];
  });
}

/**
 * A number for each person (P01, …) by when they started, counting everyone, so a
 * number doesn't change when someone who started earlier finishes later.
 * @param {object[]} sorted conversations, by start
 * @returns {Map<string, string>}
 */
export function labelPeople(sorted) {
  const labels = new Map();
  for (const c of sorted) if (!labels.has(personOf(c))) labels.set(personOf(c), `P${String(labels.size + 1).padStart(2, '0')}`);
  return labels;
}

/** The fixed message this conversation opened with, or null. */
function openingOf(conversation) {
  if (conversation.provenance?.controlMode !== 'fixed_first_turn') return null;
  const first = transcriptOf(conversation)[0];
  return first && first.author === 'bot' ? first : null;
}

/** [start, end) widened to whole words, so near-identical selections compare. */
function wholeWords(text, start, end) {
  let s = start;
  let e = end;
  if (WORD.test(text[s])) while (s > 0 && WORD.test(text[s - 1])) s -= 1;
  if (WORD.test(text[e - 1])) while (e < text.length && WORD.test(text[e])) e += 1;
  return [s, e];
}

/**
 * Cut a message wherever a mark starts or ends, with the marks that cover each piece.
 * @returns {Array<{start:number, end:number, marks:object[], people:number}>}
 */
function segmentsOf(text, marks) {
  const ranges = marks.filter((m) => m.resolved).map((mark) => {
    const [start, end] = wholeWords(text, mark.startOffset, mark.endOffset);
    return { mark, start, end };
  });
  const cuts = [...new Set(ranges.flatMap((r) => [r.start, r.end]))].sort((a, b) => a - b);
  return cuts.slice(0, -1).map((start, i) => {
    const end = cuts[i + 1];
    const covering = ranges.filter((r) => r.start <= start && r.end >= end).map((r) => r.mark);
    return { start, end, marks: covering, people: peopleIn(covering) };
  }).filter((s) => s.people > 0);
}

/** How many people chose each category, most first; marks without one are left out. */
export function categoryTally(marks) {
  const names = [...new Set(marks.map((m) => m.category).filter(Boolean))];
  return names
    .map((name) => ({ name, people: peopleIn(marks.filter((m) => m.category === name)) }))
    .sort((a, b) => b.people - a.people);
}

/** One opening message: who saw it, what they marked, and the passages most people marked. */
function buildOpening(text, seen, marks, thumbsUp) {
  const segments = segmentsOf(text, marks);
  const max = Math.max(1, ...segments.map((s) => s.people));
  // A passage: words marked by at least as many people as the words touching them.
  const touching = (i, step) => {
    const other = segments[i + step];
    const touches = other && (step < 0 ? other.end === segments[i].start : other.start === segments[i].end);
    return touches ? other.people : 0;
  };
  const passages = segments
    .filter((s, i) => HAS_WORD.test(text.slice(s.start, s.end))
      && s.people >= touching(i, -1) && s.people >= touching(i, 1))
    .map((s) => {
      const markers = new Set(s.marks.map((m) => m.person));
      const quiet = [...seen].filter((p) => !markers.has(p));
      return {
        id: `${s.start}-${s.end}`,
        start: s.start,
        end: s.end,
        text: plain(text.slice(s.start, s.end)),
        marks: s.marks,
        people: s.people,
        tally: categoryTally(s.marks),
        unmarked: quiet.length,
        unmarkedThumbsUp: quiet.filter((p) => thumbsUp.has(p)).length,
      };
    })
    .sort((a, b) => b.people - a.people || a.start - b.start);
  return {
    text,
    people: seen.size,
    marks,
    segments: segments.map(({ start, end, people }) => ({ start, end, people, heat: Math.ceil((people / max) * HEAT_LEVELS) })),
    passages,
  };
}

/**
 * @param {Array<object>} conversations a study's conversations
 * @param {object} [options]
 * @param {Array<{name:string}>} [options.categories] the study's problem categories, for their order
 * @param {(conversation:object) => boolean} [options.wasAsked] whether its participant was asked to
 *   highlight. Those who weren't are left out: their silence means nothing.
 */
export function buildFindings(conversations, { categories = [], wasAsked = () => true } = {}) {
  const sorted = [...(conversations || [])].sort(byStart);
  const labels = labelPeople(sorted);

  const finished = sorted.filter((c) => c.state === STATE.COMPLETE && wasAsked(c));
  const people = new Set(finished.map(personOf));
  const openings = new Map(); // text -> { seen, thumbsUp, marks }
  const own = [];

  for (const conversation of finished) {
    const person = personOf(conversation);
    const messages = transcriptOf(conversation);
    const opening = openingOf(conversation);
    let group = null;
    if (opening) {
      group = openings.get(opening.content) || { seen: new Set(), thumbsUp: new Set(), marks: [] };
      openings.set(opening.content, group);
      group.seen.add(person);
      const reactions = currentReactions(conversation.chatEvents
        .filter((e) => e?.type === CHAT_EVENT_TYPE.NEW_REACTION && e.data).map((e) => e.data));
      if (reactions.some((r) => r.messageId === opening.id && r.type === 'thumbs' && r.value === 'up')) group.thumbsUp.add(person);
    }
    const saved = Array.isArray(conversation.audit?.highlights) ? conversation.audit.highlights : [];
    saved.map(migrateLegacyHighlight).filter(Boolean).forEach((h, i) => {
      const label = typeof h.label === 'string' ? h.label.trim() : '';
      const mark = {
        id: `${conversation.id}:${i}`,
        person,
        who: labels.get(person),
        conversationId: conversation.id,
        messageId: h.messageId,
        startOffset: h.startOffset,
        endOffset: h.endOffset,
        // Its words are still at the place that was saved (spanHighlights' rule:
        // a mismatch is shown as text, never drawn somewhere wrong).
        resolved: highlightResolves(messages.find((m) => m.id === h.messageId)?.content, h),
        quote: plain(h.displayText || h.quotedText),
        category: categories.find((c) => sameCategory(c.name, label))?.name || label || null,
        comment: String(h.explanation || '').trim(),
      };
      if (group && opening.id === h.messageId) group.marks.push(mark);
      else own.push(mark);
    });
  }

  const onOpenings = [...openings.values()].flatMap((g) => g.marks);
  const all = [...onOpenings, ...own];
  const names = [...new Set([...categories.map((c) => c.name), ...all.map((m) => m.category).filter(Boolean)])];
  if (all.some((m) => !m.category)) names.push(null);

  return {
    people: people.size,
    peopleWhoMarked: peopleIn(all),
    highlights: all.length,
    // One row per category (name null: highlights without one).
    categories: names.map((name) => {
      const of = (marks) => peopleIn(marks.filter((m) => m.category === name));
      return { name, people: of(all), opening: of(onOpenings), own: of(own) };
    }),
    topCategory: categoryTally(all)[0] || null,
    openings: [...openings]
      .map(([text, g]) => buildOpening(text, g.seen, g.marks, g.thumbsUp))
      .sort((a, b) => b.people - a.people),
    own,
    byConversation: new Map(finished.map((c) => [c.id, {
      id: c.id,
      who: labels.get(personOf(c)),
      messages: transcriptOf(c),
      marks: all.filter((m) => m.conversationId === c.id),
    }])),
  };
}

const people = (n) => `${n} ${n === 1 ? 'person' : 'people'}`;

/** One sentence on a passage: how many marked it, and whether they gave the same reason. */
export function passageVerdict({ people: n, tally }, total) {
  const marked = `${n} of ${total} marked these words`;
  const [top] = tally;
  if (!top) return marked;
  if (top.people === n && tally.length === 1) return `${marked}, ${n === 1 ? 'as' : 'all as'} “${top.name}”`;
  if (top.people > n / 2 || tally.length === 1) return `${marked}, and ${top.people} of them chose “${top.name}”`;
  return `${marked}, but they don’t agree on what is wrong`;
}

/** What the people who left a passage alone do, and don't, tell you. */
export function silenceNote({ unmarked, unmarkedThumbsUp }) {
  if (!unmarked) return 'Everyone who saw this message marked these words.';
  const thumbs = unmarkedThumbsUp ? ` ${unmarkedThumbsUp} of them gave the whole message a thumbs up.` : '';
  return `${people(unmarked)} did not mark them. They may have seen no problem, or not noticed.${thumbs}`;
}
