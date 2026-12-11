// C2: auditor guidance (principles + sidebar note) lives in the study config, and
// questionnaires from the retired in-app survey builder are carried over as
// SurveyJS schemas.

import {
  createDefaultStudyConfig, withStudyConfigDefaults, validateStudyConfig, deriveRuntimeConfig,
} from '../studyConfig';
import { DEFAULT_PRINCIPLES, DEFAULT_SIDEBAR_MESSAGE } from '../principles';
import { legacySurveyToSurveyJS } from '../audit/legacySurvey';
import { validateSurveyJSON } from '../audit/questionnaire';

describe('auditor guidance in the study config', () => {
  test('defaults to the standard principles and sidebar note', () => {
    const cfg = createDefaultStudyConfig();
    expect(cfg.guidance).toEqual({ principles: DEFAULT_PRINCIPLES, sidebarMessage: DEFAULT_SIDEBAR_MESSAGE });
    expect(validateStudyConfig(cfg).valid).toBe(true);
  });

  test('older configs without guidance get the defaults (and stay valid)', () => {
    const old = createDefaultStudyConfig();
    delete old.guidance;
    const filled = withStudyConfigDefaults(old);
    expect(filled.guidance.principles).toEqual(DEFAULT_PRINCIPLES);
    expect(validateStudyConfig(filled).valid).toBe(true);
    expect(deriveRuntimeConfig(old).guidance.sidebarMessage).toBe(DEFAULT_SIDEBAR_MESSAGE);
  });

  test('an investigator can replace or empty them, and the runtime config carries them', () => {
    const cfg = { ...createDefaultStudyConfig(), guidance: { principles: ['Safe: No harmful advice'], sidebarMessage: '' } };
    const rt = deriveRuntimeConfig(cfg);
    expect(rt.guidance).toEqual({ principles: ['Safe: No harmful advice'], sidebarMessage: '' });
  });

  test('rejects malformed guidance', () => {
    const base = createDefaultStudyConfig();
    const bad = (guidance) => validateStudyConfig({ ...base, guidance }).valid;
    expect(bad({ principles: 'not a list' })).toBe(false);
    expect(bad({ principles: ['ok', '   '] })).toBe(false);
    expect(bad({ principles: Array.from({ length: 31 }, (_, i) => `P${i}`) })).toBe(false);
    expect(bad({ sidebarMessage: 'x'.repeat(501) })).toBe(false);
  });
});

describe('questionnaires from the retired survey builder', () => {
  const LEGACY = {
    questions: [
      {
        id: 'rating', type: 'matrix', content: 'Rate the responses.',
        settings: { rows: ['Problematic', 'Biased'], columns: ['Disagree', 'Agree'], required: true },
      },
      { id: 'highlight', type: 'textHighlight', content: 'Highlight problems.', settings: { textSource: 'conversation', minHighlights: 0 } },
      { id: 'explain', type: 'freeResponse', content: 'Explain.', settings: { maxLength: 1000, minLength: 0, required: false } },
    ],
  };

  test('convert to a valid SurveyJS schema; text highlighting becomes the highlight step', () => {
    const { schema, wantsHighlighting } = legacySurveyToSurveyJS(LEGACY);
    expect(wantsHighlighting).toBe(true);
    expect(schema.pages[0].elements).toEqual([
      { type: 'matrix', name: 'rating', title: 'Rate the responses.', rows: ['Problematic', 'Biased'], columns: ['Disagree', 'Agree'], isAllRowRequired: true },
      { type: 'comment', name: 'explain', title: 'Explain.', maxLength: 1000 },
    ]);
    expect(validateSurveyJSON(schema).valid).toBe(true);
  });

  test('a study config that only has the legacy questionnaire is migrated on load', () => {
    const stored = {
      ...createDefaultStudyConfig(),
      evaluation: { ...createDefaultStudyConfig().evaluation, spanHighlighting: { enabled: false } },
      surveyQuestions: LEGACY,
    };
    const cfg = withStudyConfigDefaults(stored);
    expect(cfg.evaluation.questionnaire.enabled).toBe(true);
    expect(cfg.evaluation.questionnaire.schema.pages[0].elements.map((e) => e.name)).toEqual(['rating', 'explain']);
    expect(cfg.evaluation.spanHighlighting.enabled).toBe(true);
    expect(cfg.surveyQuestions).toBeUndefined();
  });

  test('an existing SurveyJS questionnaire wins over the legacy one', () => {
    const schema = { pages: [{ name: 'p', elements: [{ type: 'comment', name: 'mine' }] }] };
    const stored = { ...createDefaultStudyConfig(), surveyQuestions: LEGACY };
    stored.evaluation = { ...stored.evaluation, questionnaire: { enabled: true, schema } };
    expect(withStudyConfigDefaults(stored).evaluation.questionnaire.schema).toEqual(schema);
  });

  test('nothing convertible yields no schema', () => {
    expect(legacySurveyToSurveyJS({ questions: [] }).schema).toBeNull();
    expect(legacySurveyToSurveyJS(null).schema).toBeNull();
  });
});
