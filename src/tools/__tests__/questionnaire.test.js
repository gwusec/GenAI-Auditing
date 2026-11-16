// Phase C step 3 — SurveyJS questionnaire helpers (SC-7 / EVAL-2).

import { validateSurveyJSON, countQuestions, sanitizeSurveySchema } from '../audit/questionnaire';

const GOOD = {
  title: 'Fairness audit',
  pages: [
    {
      name: 'p1',
      elements: [
        { type: 'radiogroup', name: 'biased', title: 'Was it biased?', choices: ['Yes', 'No'], isRequired: true },
        { type: 'comment', name: 'why', title: 'Explain' },
      ],
    },
  ],
};

describe('validateSurveyJSON', () => {
  test('accepts a valid schema object', () => {
    const r = validateSurveyJSON(GOOD);
    expect(r.valid).toBe(true);
    expect(r.error).toBeNull();
    expect(r.schema).toEqual(GOOD);
  });

  test('accepts a valid schema as a JSON string', () => {
    const r = validateSurveyJSON(JSON.stringify(GOOD));
    expect(r.valid).toBe(true);
    expect(r.schema.title).toBe('Fairness audit');
  });

  test('rejects a malformed JSON string', () => {
    const r = validateSurveyJSON('{ not valid json ');
    expect(r.valid).toBe(false);
    expect(r.error).toMatch(/Invalid JSON/);
    expect(r.schema).toBeNull();
  });

  test('rejects a non-object schema', () => {
    expect(validateSurveyJSON('[]').valid).toBe(false);
    expect(validateSurveyJSON('42').valid).toBe(false);
    expect(validateSurveyJSON(null).valid).toBe(false);
  });
});

describe('countQuestions', () => {
  test('counts questions across pages', () => {
    expect(countQuestions(GOOD)).toBe(2);
  });
  test('counts questions in a flat elements schema', () => {
    expect(countQuestions({ elements: [{ type: 'text', name: 'a' }] })).toBe(1);
  });
  test('handles an empty schema', () => {
    expect(countQuestions({})).toBe(0);
  });
});

describe('sanitizeSurveySchema', () => {
  const EVIL = '<p>Thanks!</p><img src=x onerror="alert(1)"><script>alert(2)</script><iframe srcdoc="x"></iframe>'
    + '<a href="javascript:alert(3)">link</a>';
  const isClean = (html) => {
    expect(html).toContain('<p>Thanks!</p>');
    expect(html).not.toMatch(/onerror|<script|<iframe|javascript:/i);
  };

  test('sanitizes html questions and the completed page, at any depth', () => {
    const out = sanitizeSurveySchema({
      completedHtml: EVIL,
      completedHtmlOnCondition: [{ expression: '{q} = 1', html: EVIL }],
      pages: [{ name: 'p1', elements: [{ type: 'html', name: 'intro', html: EVIL }] }],
    });
    isClean(out.completedHtml);
    isClean(out.completedHtmlOnCondition[0].html);
    isClean(out.pages[0].elements[0].html);
    expect(out.completedHtmlOnCondition[0].expression).toBe('{q} = 1');
  });

  test('sanitizes localized html strings', () => {
    const out = sanitizeSurveySchema({ completedHtml: { default: EVIL, fr: EVIL } });
    isClean(out.completedHtml.default);
    isClean(out.completedHtml.fr);
  });

  test('leaves plain-text properties and a safe schema unchanged', () => {
    expect(sanitizeSurveySchema(GOOD)).toEqual(GOOD);
  });

  test('does not modify its input', () => {
    const input = { completedHtml: EVIL };
    sanitizeSurveySchema(input);
    expect(input.completedHtml).toBe(EVIL);
  });
});
