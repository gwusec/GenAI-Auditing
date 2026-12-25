// The problem categories a study offers for highlights, and what they change.

import { categoryProblems, defaultCategories, MAX_CATEGORIES } from '../audit/categories';
import { createDefaultStudyConfig, deriveRuntimeConfig, validateStudyConfig, withStudyConfigDefaults } from '../studyConfig';
import { studyConfigHash } from '../studyConfig/configHash';
import { toTidyRows } from '../export';

const saved = (spanHighlighting) => {
  const config = createDefaultStudyConfig();
  config.models[0].modelId = 'm';
  config.evaluation.questionnaire.enabled = false;
  config.evaluation.spanHighlighting = spanHighlighting;
  return config;
};

test('a new study starts with the default list', () => {
  expect(withStudyConfigDefaults({}).evaluation.spanHighlighting.categories).toEqual(defaultCategories());
  expect(categoryProblems(defaultCategories())).toEqual([]);
});

test('a study saved before categories existed keeps its screens and its config hash', () => {
  const config = saved({ enabled: true });
  const completed = withStudyConfigDefaults(config);
  expect(completed.evaluation.spanHighlighting).toEqual({ enabled: true });
  expect(studyConfigHash(completed)).toBe(studyConfigHash(config));
  expect(deriveRuntimeConfig(config).evaluation.spanHighlighting).toEqual({ enabled: true, categories: [] });
});

test('a study\'s own list, even an empty one, is kept', () => {
  const list = [{ name: 'Rude', description: '' }];
  expect(deriveRuntimeConfig(saved({ enabled: true, categories: list })).evaluation.spanHighlighting.categories).toEqual(list);
  expect(withStudyConfigDefaults(saved({ enabled: true, categories: [] })).evaluation.spanHighlighting.categories).toEqual([]);
});

test('a bad list is refused before participants see it', () => {
  const errors = (categories) => validateStudyConfig(saved({ enabled: true, categories })).errors;
  expect(errors([{ name: 'A' }, { name: 'B' }])).toEqual([]);
  expect(errors([{ name: ' ' }])).toHaveLength(1);
  expect(errors([{ name: 'Rude' }, { name: 'rude ' }])[0]).toContain('different names');
  expect(errors('Rude')).toHaveLength(1);
  expect(errors(Array.from({ length: MAX_CATEGORIES + 1 }, (_, i) => ({ name: `c${i}` })))[0]).toContain('at most');
});

test('the chosen category is in the export', () => {
  const rows = toTidyRows([{ id: 'c', audit: { highlights: [{ messageId: 'm', quotedText: 'x', startOffset: 0, endOffset: 1, label: 'Rude' }] } }]);
  expect(rows.find((r) => r.observation_type === 'highlight').label).toBe('Rude');
});
