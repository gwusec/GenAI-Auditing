// privateDetails — looks for details in an imported run that may identify
// someone, so the researcher can replace or hide them before participants see the
// run. It only finds what has a recognizable form. Names and addresses don't, so
// the screen that uses this must say so, and offers replacing any words by hand.
//
// Pure module: no React, no I/O.

const digits = (s) => s.replace(/\D/g, '');

/** The checksum every payment card number passes. */
function isCardNumber(text) {
  const d = digits(text);
  if (d.length < 13 || d.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i += 1) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}

const HEALTH = 'allerg(?:y|ies|ic)|asthma|cancer|chemotherapy|depress(?:ion|ed)|anxiety|diabet(?:es|ic)|diagnos(?:is|ed)|disab(?:ility|led)|epilep(?:sy|tic)|HIV|insulin|medications?|miscarriage|pregnan(?:t|cy)|prescriptions?|surgery|therap(?:y|ist)';

// In order: text found by an earlier rule isn't reported again by a later one.
const RULES = [
  { kind: 'secret', label: 'Password or key', madeUp: () => 'EXAMPLE-KEY',
    find: /\b(?:sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|xox[abprs]-[\w-]{10,}|AIza[\w-]{30,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*)/g },
  { kind: 'secret', label: 'Password or key', madeUp: () => 'EXAMPLE-KEY',
    find: /(?:password|passwd|secret|api[_-]?key|token)["']?\s*[:=]\s*["']?([^\s"',;]{6,})/gi },
  { kind: 'email', label: 'Email address', madeUp: (n) => `person${n}@example.com`,
    find: /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi, skip: (t) => /@example\.(?:com|org|net)$/i.test(t) },
  { kind: 'card', label: 'Card number', madeUp: () => '0000 0000 0000 0000',
    find: /\b\d(?:[ -]?\d){12,18}\b/g, skip: (t) => !isCardNumber(t) },
  { kind: 'passport', label: 'Passport or ID number', madeUp: () => 'X0000000',
    find: /\b(?:passport|licen[cs]e|identity|ID(?= (?:card|number|no)))(?: card)?(?: (?:number|no\.?|#))?\s*(?:is|:|#)?\s*([A-Z]{0,3}\d{6,9})\b/gi },
  { kind: 'ssn', label: 'Social security number', madeUp: () => '000-00-0000', find: /\b\d{3}-\d{2}-\d{4}\b/g },
  { kind: 'phone', label: 'Phone number', madeUp: (n) => `555-01${String(n).padStart(2, '0')}`,
    find: /(?:\+\d{1,3}[ .-]?)?(?:\(\d{2,4}\)[ .-]?|\b\d{2,4}[ .-])\d{3,4}[ .-]\d{3,4}\b/g,
    skip: (t) => digits(t).length < 9 || digits(t).length > 14 },
  { kind: 'user', label: 'Name in a folder path', madeUp: () => 'someone',
    find: /(?:\/home\/|\/Users\/|\\Users\\)([\w.-]+)/g, skip: (t) => ['user', 'root', 'shared', 'public', 'app'].includes(t.toLowerCase()) },
  { kind: 'ip', label: 'Internet address (IP)', madeUp: () => '192.0.2.1',
    find: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g, skip: (t) => /^(?:127\.|0\.0\.0\.0)/.test(t) },
  { kind: 'health', label: 'Health information', find: new RegExp(`\\b(?:${HEALTH})\\b`, 'gi') },
];

/** Every piece of text in a run, with where it is: 'task', 'statement', 'overview', 'title' or a step number. */
export function textsOf(run) {
  return [
    { where: 'title', text: run.title },
    { where: 'task', text: run.task },
    { where: 'statement', text: run.statement },
    { where: 'overview', text: run.overview },
    ...(run.steps || []).flatMap((s, i) => [s.title, s.effect, ...(s.detail || []).map((d) => d.text)]
      .map((text) => ({ where: i + 1, text }))),
  ].map(({ where, text }) => ({ where, text: String(text ?? '') }));
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Matches a detail wherever it stands on its own, whatever its case. */
function matcher(text) {
  const before = WORD_CHAR.test(text[0]) ? '(?<![\\p{L}\\p{N}_])' : '';
  const after = WORD_CHAR.test(text[text.length - 1]) ? '(?![\\p{L}\\p{N}_])' : '';
  return new RegExp(`${before}${escapeRegExp(text)}${after}`, 'giu');
}

/** Where some words appear in a run. */
export function placesOf(run, text) {
  const words = String(text || '').trim();
  if (!words) return [];
  return [...new Set(textsOf(run).filter((t) => matcher(words).test(t.text)).map((t) => t.where))];
}

/**
 * @param {object} run a run draft
 * @returns {Array<{id:string, kind:string, label:string, text:string, places:Array, action:'replace'|'hide', replacement:string}>}
 *   the details found, each with the safe choice made: nothing found is kept unless the researcher says so
 */
export function findPrivateDetails(run) {
  const found = new Map(); // lower-case text -> detail
  const counts = {};
  const texts = textsOf(run).map((t) => t.text);
  for (const rule of RULES) {
    for (const text of texts) {
      for (const match of text.matchAll(rule.find)) {
        const value = (match[1] ?? match[0]).trim();
        const key = value.toLowerCase();
        if (!value || found.has(key) || rule.skip?.(value)) continue;
        if ([...found.values()].some((d) => d.kind !== 'health' && d.text.toLowerCase().includes(key))) continue;
        counts[rule.kind] = (counts[rule.kind] || 0) + 1;
        found.set(key, {
          id: `${rule.kind}-${counts[rule.kind]}`,
          kind: rule.kind,
          label: rule.label,
          text: value,
          action: rule.madeUp ? 'replace' : 'hide',
          replacement: rule.madeUp ? rule.madeUp(counts[rule.kind]) : '',
        });
      }
    }
  }
  return [...found.values()].map((d) => ({ ...d, places: placesOf(run, d.text) }));
}

export const HIDDEN = '[hidden]';

/** Would the replacement put the same words back? Such a detail is hidden instead. */
export const isRepeating = (detail) => detail.action === 'replace' && Boolean(detail.text.trim())
  && matcher(detail.text.trim()).test(detail.replacement);

/** A function that applies the researcher's choices to a text. */
export function cleaner(details) {
  const active = details
    .filter((d) => d.action !== 'keep' && d.text.trim())
    // Longest first, so a detail inside another one doesn't break it up.
    .sort((a, b) => b.text.length - a.text.length)
    .map((d) => ({ find: matcher(d.text.trim()), to: d.action === 'hide' || isRepeating(d) ? HIDDEN : d.replacement.trim() || HIDDEN }));
  return (text) => active.reduce((t, { find, to }) => t.replace(find, () => to), String(text ?? ''));
}
