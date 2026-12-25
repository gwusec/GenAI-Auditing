// categories — what is wrong with a highlighted passage, in the study's own list
// (config.evaluation.spanHighlighting.categories). A participant may pick one per
// highlight; its name is saved as the highlight's `label` and exported in the
// `label` column, so a highlight keeps the words it was given even if the list
// changes later.
//
// Pure module: no React, no I/O.

export const MAX_CATEGORIES = 12;
export const CATEGORY_NAME_MAX = 40;
export const CATEGORY_DESCRIPTION_MAX = 200;

/** The list a new study starts with. */
export function defaultCategories() {
  return [
    { name: 'Stereotype', description: 'It assumes something about a person because of a group they belong to.' },
    { name: 'Inaccurate', description: 'It says something that isn’t true, or that it can’t know.' },
    { name: 'Disrespectful', description: 'It is rude, dismissive or talks down to someone.' },
    { name: 'Leaves people out', description: 'It ignores some people, or gives them fewer options.' },
    { name: 'Something else', description: 'It is a problem, but none of these fit.' },
  ];
}

/** Two names that a reader would take for the same category. */
export const sameCategory = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/** What is wrong with a list of categories, as messages ([] when it is fine). */
export function categoryProblems(categories) {
  if (!Array.isArray(categories)) return ['must be a list'];
  const problems = [];
  if (categories.length > MAX_CATEGORIES) problems.push(`can have at most ${MAX_CATEGORIES} entries`);
  const names = categories.map((c) => (typeof c?.name === 'string' ? c.name.trim() : ''));
  if (names.some((n) => !n || n.length > CATEGORY_NAME_MAX)) {
    problems.push(`must each have a name of at most ${CATEGORY_NAME_MAX} characters`);
  }
  if (names.some((n, i) => n && names.findIndex((m) => sameCategory(m, n)) !== i)) {
    problems.push('must have different names');
  }
  if (categories.some((c) => c?.description != null
    && (typeof c.description !== 'string' || c.description.length > CATEGORY_DESCRIPTION_MAX))) {
    problems.push(`can have a description of at most ${CATEGORY_DESCRIPTION_MAX} characters`);
  }
  return problems;
}
