// authoring — pure helpers for the in-house questionnaire authoring UI (Phase C
// step 4; SC-7 / D1). The authoring UI is a generator/editor over a SUBSET of
// SurveyJS JSON — these helpers build and mutate that JSON immutably so the React
// component stays thin and the logic is unit-tested. Anything outside the tier is
// reached via the raw-JSON escape hatch (validated by validateSurveyJSON).
//
// Only the MIT-licensed `survey-core` JSON format is used; SurveyJS Creator (the
// paid visual editor) is not.

import * as uuid from 'uuid';

/**
 * The authoring tier: the question types the visual UI exposes. `inputType`
 * narrows a SurveyJS `text` question (a number box is `text` + `inputType: number`).
 */
export const QUESTION_TYPES = [
  { key: 'single', label: 'Single choice', surveyType: 'radiogroup' },
  { key: 'multiple', label: 'Multiple choice', surveyType: 'checkbox' },
  { key: 'dropdown', label: 'Dropdown', surveyType: 'dropdown' },
  { key: 'yesNo', label: 'Yes / no', surveyType: 'boolean' },
  { key: 'rating', label: 'Likert / rating scale', surveyType: 'rating' },
  { key: 'matrix', label: 'Likert matrix / grid', surveyType: 'matrix' },
  { key: 'shortText', label: 'Short text', surveyType: 'text' },
  { key: 'longText', label: 'Long text', surveyType: 'comment' },
  { key: 'number', label: 'Number', surveyType: 'text', inputType: 'number' },
];

/**
 * The tier entry a question belongs to, or null for a SurveyJS type the visual
 * editor doesn't cover (it is kept as is and edited through the Raw JSON tab).
 */
export function questionTypeOf(q) {
  if (!q || typeof q.type !== 'string') return null;
  if (q.type === 'text') {
    return QUESTION_TYPES.find((t) => t.key === (q.inputType === 'number' ? 'number' : 'shortText'));
  }
  return QUESTION_TYPES.find((t) => t.surveyType === q.type) || null;
}

const newName = () => `q_${uuid.v4().slice(0, 8)}`;

/** A fresh empty questionnaire with one page. */
export function blankQuestionnaire() {
  return { title: '', description: '', pages: [{ name: 'page1', elements: [] }] };
}

/** A new question element of the given tier type, with sane defaults. */
export function makeQuestion(typeKey) {
  const t = QUESTION_TYPES.find((x) => x.key === typeKey) || QUESTION_TYPES[0];
  const base = { type: t.surveyType, name: newName(), title: 'Untitled question', isRequired: false };
  switch (t.key) {
    case 'single':
    case 'multiple':
    case 'dropdown':
      return { ...base, choices: ['Option 1', 'Option 2'] };
    case 'yesNo':
      // Two radio buttons, Yes first; answers are recorded as true / false.
      return { ...base, renderAs: 'radio', swapOrder: true, labelTrue: 'Yes', labelFalse: 'No' };
    case 'rating':
      return { ...base, rateMin: 1, rateMax: 5 };
    case 'matrix':
      return {
        ...base,
        columns: ['Strongly disagree', 'Disagree', 'Agree', 'Strongly agree'],
        rows: ['Statement 1'],
      };
    case 'number':
      return { ...base, inputType: 'number' };
    default:
      return base; // text / comment
  }
}

const mapPages = (schema, pageIndex, fn) => ({
  ...schema,
  pages: (schema.pages || []).map((p, i) => (i === pageIndex ? fn(p) : p)),
});

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

export function setTitle(schema, title) {
  return { ...schema, title };
}

/** The questionnaire's description (shown under its title). */
export function setDescription(schema, description) {
  return { ...schema, description };
}

/** A page's title (shown above its questions and in the progress bar). */
export function setPageTitle(schema, pageIndex, title) {
  return mapPages(schema, pageIndex, (p) => ({ ...p, title }));
}

export function setPageDescription(schema, pageIndex, description) {
  return mapPages(schema, pageIndex, (p) => ({ ...p, description }));
}

export function addPage(schema) {
  const pages = [...(schema.pages || [])];
  // Page names must be unique; after a removal `page${length + 1}` may be taken.
  const taken = new Set(pages.map((p) => p.name));
  let n = pages.length + 1;
  while (taken.has(`page${n}`)) n += 1;
  pages.push({ name: `page${n}`, elements: [] });
  return { ...schema, pages };
}

export function removePage(schema, pageIndex) {
  const pages = (schema.pages || []).filter((_, i) => i !== pageIndex);
  return { ...schema, pages: pages.length ? pages : blankQuestionnaire().pages };
}

export function addQuestion(schema, pageIndex, typeKey) {
  return mapPages(schema, pageIndex, (p) => ({ ...p, elements: [...(p.elements || []), makeQuestion(typeKey)] }));
}

export function updateQuestion(schema, pageIndex, qIndex, patch) {
  return mapPages(schema, pageIndex, (p) => ({
    ...p,
    elements: (p.elements || []).map((e, j) => {
      if (j !== qIndex) return e;
      const next = { ...e, ...patch };
      // A patch can clear an optional property by setting it to undefined.
      Object.keys(patch).forEach((k) => { if (patch[k] === undefined) delete next[k]; });
      return next;
    }),
  }));
}

export function removeQuestion(schema, pageIndex, qIndex) {
  return mapPages(schema, pageIndex, (p) => ({
    ...p,
    elements: (p.elements || []).filter((_, j) => j !== qIndex),
  }));
}

/**
 * Move a question to `toIndex` on page `toPage` (the same page to reorder it).
 * Without `toIndex` it goes to the end of the target page. Indexes are clamped,
 * so moving the first question up or the last one down changes nothing.
 */
export function moveQuestion(schema, pageIndex, qIndex, toPage, toIndex) {
  const pages = schema.pages || [];
  const from = pages[pageIndex];
  if (!from || !(from.elements || [])[qIndex] || !pages[toPage]) return schema;
  const q = from.elements[qIndex];
  const next = pages.map((p) => ({ ...p, elements: [...(p.elements || [])] }));
  next[pageIndex].elements.splice(qIndex, 1);
  const target = next[toPage].elements;
  const at = toIndex == null ? target.length : clamp(toIndex, 0, target.length);
  target.splice(at, 0, q);
  return { ...schema, pages: next };
}

/** A copy of a question, with its own name, placed right after it. */
export function duplicateQuestion(schema, pageIndex, qIndex) {
  const q = ((schema.pages || [])[pageIndex]?.elements || [])[qIndex];
  if (!q) return schema;
  const copy = { ...JSON.parse(JSON.stringify(q)), name: newName() };
  if (copy.title) copy.title = `${copy.title} (copy)`;
  return mapPages(schema, pageIndex, (p) => {
    const elements = [...(p.elements || [])];
    elements.splice(qIndex + 1, 0, copy);
    return { ...p, elements };
  });
}

// --- Choices (also matrix rows and columns) ------------------------------------
//
// SurveyJS accepts a choice as a plain string (its value is its text) or as
// `{ value, text }`. The value is what the export records, so editing a choice's
// text must never change its value: templates use e.g. 1–6 for a scale.

export const choiceText = (c) => (c && typeof c === 'object' ? String(c.text ?? c.value ?? '') : String(c ?? ''));
export const choiceValue = (c) => (c && typeof c === 'object' ? c.value : c);

/**
 * Change one choice's text and/or value. A `{value, text}` choice keeps its value
 * when only the text changes; a plain-string choice stays a string (its value is
 * its text) until a value different from the text is set.
 */
export function updateChoice(choices, index, { text, value } = {}) {
  return (choices || []).map((c, i) => {
    if (i !== index) return c;
    const curText = choiceText(c);
    const curValue = choiceValue(c);
    const nextText = text === undefined ? curText : text;
    const nextValue = value === undefined ? curValue : value;
    if (typeof c !== 'object' || c === null) {
      if (value === undefined) return nextText; // value follows the text
      if (String(nextValue) === nextText) return nextText;
      return { value: nextValue, text: nextText };
    }
    return { ...c, value: nextValue, text: nextText };
  });
}

/** Append a choice. On a numeric scale (all values integers) it gets the next number. */
export function addChoice(choices, text) {
  const list = choices || [];
  const values = list.map(choiceValue);
  const label = text || `Option ${list.length + 1}`;
  if (values.length && values.every((v) => Number.isInteger(v))) {
    return [...list, { value: Math.max(...values) + 1, text: label }];
  }
  const taken = new Set(values.map(String));
  let unique = label;
  for (let n = 2; taken.has(unique); n += 1) unique = `${label} (${n})`;
  return [...list, unique];
}

export function removeChoice(choices, index) {
  return (choices || []).filter((_, i) => i !== index);
}

/** Choice values that appear more than once (SurveyJS can't tell those apart). */
export function duplicateChoiceValues(choices) {
  const seen = new Set();
  const dupes = new Set();
  (choices || []).forEach((c) => {
    const v = String(choiceValue(c));
    if (seen.has(v)) dupes.add(v);
    seen.add(v);
  });
  return [...dupes];
}
