// Phase C step 4 — authoring helpers + bundled templates (SC-7 / SC-8 / D1).

import {
  QUESTION_TYPES,
  questionTypeOf,
  blankQuestionnaire,
  makeQuestion,
  addPage,
  removePage,
  addQuestion,
  updateQuestion,
  removeQuestion,
  moveQuestion,
  duplicateQuestion,
  setTitle,
  setDescription,
  setPageTitle,
  setPageDescription,
  choiceText,
  choiceValue,
  updateChoice,
  addChoice,
  removeChoice,
  duplicateChoiceValues,
} from '../audit/authoring';
import { validateSurveyJSON } from '../audit/questionnaire';
import { QUESTIONNAIRE_TEMPLATES, getTemplate } from '../templates';

describe('authoring tier', () => {
  test('covers the D1 question types, plus dropdown, yes/no and number ([20])', () => {
    expect(QUESTION_TYPES.map((t) => t.key)).toEqual([
      'single', 'multiple', 'dropdown', 'yesNo', 'rating', 'matrix', 'shortText', 'longText', 'number',
    ]);
  });

  test('questionTypeOf tells a number box from short text, and returns null for other SurveyJS types', () => {
    expect(questionTypeOf(makeQuestion('number')).key).toBe('number');
    expect(questionTypeOf(makeQuestion('shortText')).key).toBe('shortText');
    expect(questionTypeOf(makeQuestion('yesNo')).key).toBe('yesNo');
    expect(questionTypeOf({ type: 'html', name: 'x' })).toBeNull();
    expect(questionTypeOf(null)).toBeNull();
  });

  test('every tier type produces a valid SurveyJS question', () => {
    for (const t of QUESTION_TYPES) {
      const schema = addQuestion(blankQuestionnaire(), 0, t.key);
      const r = validateSurveyJSON(schema);
      expect(r.valid).toBe(true);
    }
  });

  test('makeQuestion gives choice/matrix/rating sensible defaults', () => {
    expect(makeQuestion('single').choices).toEqual(['Option 1', 'Option 2']);
    expect(makeQuestion('matrix')).toMatchObject({ type: 'matrix', rows: ['Statement 1'] });
    expect(makeQuestion('rating')).toMatchObject({ rateMin: 1, rateMax: 5 });
    expect(makeQuestion('shortText').type).toBe('text');
    expect(makeQuestion('longText').type).toBe('comment');
    expect(makeQuestion('dropdown')).toMatchObject({ type: 'dropdown', choices: ['Option 1', 'Option 2'] });
    expect(makeQuestion('yesNo')).toMatchObject({ type: 'boolean', renderAs: 'radio', swapOrder: true, labelTrue: 'Yes', labelFalse: 'No' });
    expect(makeQuestion('number')).toMatchObject({ type: 'text', inputType: 'number' });
  });
});

describe('immutable schema operations', () => {
  test('add / update / remove a question without mutating the input', () => {
    const s0 = blankQuestionnaire();
    const s1 = addQuestion(s0, 0, 'single');
    expect(s0.pages[0].elements).toHaveLength(0); // s0 untouched
    expect(s1.pages[0].elements).toHaveLength(1);

    const s2 = updateQuestion(s1, 0, 0, { title: 'Was it fair?', isRequired: true });
    expect(s2.pages[0].elements[0].title).toBe('Was it fair?');
    expect(s2.pages[0].elements[0].isRequired).toBe(true);
    expect(s1.pages[0].elements[0].title).toBe('Untitled question'); // s1 untouched

    const s3 = removeQuestion(s2, 0, 0);
    expect(s3.pages[0].elements).toHaveLength(0);
  });

  test('add / remove pages; removing the last page leaves one empty page', () => {
    const s1 = addPage(blankQuestionnaire());
    expect(s1.pages).toHaveLength(2);
    const s2 = removePage(s1, 1);
    expect(s2.pages).toHaveLength(1);
    const s3 = removePage(s2, 0);
    expect(s3.pages).toHaveLength(1); // never zero
  });

  test('setTitle sets the questionnaire title', () => {
    expect(setTitle(blankQuestionnaire(), 'My audit').title).toBe('My audit');
  });

  test('setDescription, setPageTitle and setPageDescription', () => {
    const s0 = addPage(blankQuestionnaire());
    const s1 = setDescription(s0, 'About this questionnaire');
    expect(s1.description).toBe('About this questionnaire');
    const s2 = setPageDescription(setPageTitle(s1, 1, 'Overall'), 1, 'A few last questions');
    expect(s2.pages[1]).toMatchObject({ title: 'Overall', description: 'A few last questions' });
    expect(s2.pages[0].title).toBeUndefined();
    expect(s0.description).toBe(''); // s0 untouched
    expect(s1.pages[1].title).toBeUndefined();
  });

  test('addPage keeps page names unique after a page is removed', () => {
    const s = addPage(removePage(addPage(addPage(blankQuestionnaire())), 0)); // page2, page3 + new
    const names = s.pages.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
  });

  test('updateQuestion clears a property patched to undefined', () => {
    const s1 = updateQuestion(addQuestion(blankQuestionnaire(), 0, 'single'), 0, 0, { visibleIf: "{x} = 'Yes'" });
    expect(s1.pages[0].elements[0].visibleIf).toBe("{x} = 'Yes'");
    const s2 = updateQuestion(s1, 0, 0, { visibleIf: undefined });
    expect('visibleIf' in s2.pages[0].elements[0]).toBe(false);
  });
});

describe('moving and duplicating questions', () => {
  const titled = () => {
    let s = addPage(blankQuestionnaire());
    for (const t of ['A', 'B', 'C']) {
      s = addQuestion(s, 0, 'shortText');
      s = updateQuestion(s, 0, s.pages[0].elements.length - 1, { title: t });
    }
    return s;
  };
  const titles = (s, p) => s.pages[p].elements.map((e) => e.title);

  test('moveQuestion reorders within a page and leaves the input alone', () => {
    const s0 = titled();
    expect(titles(moveQuestion(s0, 0, 0, 0, 1), 0)).toEqual(['B', 'A', 'C']);
    expect(titles(moveQuestion(s0, 0, 2, 0, 1), 0)).toEqual(['A', 'C', 'B']);
    expect(titles(s0, 0)).toEqual(['A', 'B', 'C']);
  });

  test('moving the first question up or the last one down changes nothing', () => {
    const s0 = titled();
    expect(titles(moveQuestion(s0, 0, 0, 0, -1), 0)).toEqual(['A', 'B', 'C']);
    expect(titles(moveQuestion(s0, 0, 2, 0, 3), 0)).toEqual(['A', 'B', 'C']);
  });

  test('moveQuestion moves a question to the end of another page, or to a given place', () => {
    const s1 = moveQuestion(titled(), 0, 1, 1);
    expect(titles(s1, 0)).toEqual(['A', 'C']);
    expect(titles(s1, 1)).toEqual(['B']);
    const s2 = moveQuestion(s1, 0, 0, 1, 0);
    expect(titles(s2, 1)).toEqual(['A', 'B']);
    expect(validateSurveyJSON(s2).valid).toBe(true);
  });

  test('moveQuestion ignores a question or page that does not exist', () => {
    const s0 = titled();
    expect(moveQuestion(s0, 0, 9, 1)).toBe(s0);
    expect(moveQuestion(s0, 0, 0, 7)).toBe(s0);
  });

  test('duplicateQuestion places an independent copy with its own name right after the original', () => {
    let s0 = addQuestion(blankQuestionnaire(), 0, 'single');
    s0 = addQuestion(s0, 0, 'longText');
    const s1 = duplicateQuestion(s0, 0, 0);
    const [orig, copy, last] = s1.pages[0].elements;
    expect(copy.type).toBe('radiogroup');
    expect(copy.title).toBe('Untitled question (copy)');
    expect(copy.name).not.toBe(orig.name);
    expect(copy.choices).toEqual(orig.choices);
    expect(copy.choices).not.toBe(orig.choices);
    expect(last.type).toBe('comment');
    expect(s0.pages[0].elements).toHaveLength(2);
  });
});

describe('choices keep their values', () => {
  const fairnessScale = () => getTemplate('fairness').pages[0].elements[0];

  test('editing the text of a {value, text} choice keeps its value (the fairness 1–6 scale)', () => {
    const matrix = fairnessScale();
    const columns = updateChoice(matrix.columns, 0, { text: 'Totally disagree' });
    expect(columns[0]).toEqual({ value: 1, text: 'Totally disagree' });
    expect(columns.map(choiceValue)).toEqual([1, 2, 3, 4, 5, 6]);
    const rows = updateChoice(matrix.rows, 2, { text: 'The responses were wrong' });
    expect(rows[2]).toEqual({ value: 'inaccurate', text: 'The responses were wrong' });

    const schema = updateQuestion(getTemplate('fairness'), 0, 0, { columns });
    expect(schema.pages[0].elements[0].columns.map(choiceValue)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(validateSurveyJSON(schema).valid).toBe(true);
  });

  test('a plain-string choice stays a string; setting a different value makes it a pair', () => {
    expect(updateChoice(['Yes', 'No'], 0, { text: 'Yes, always' })).toEqual(['Yes, always', 'No']);
    expect(updateChoice(['Yes', 'No'], 1, { value: 'n' })).toEqual(['Yes', { value: 'n', text: 'No' }]);
    expect(updateChoice(['Yes', 'No'], 1, { value: 'No' })).toEqual(['Yes', 'No']);
    expect(updateChoice([{ value: 1, text: 'Low' }], 0, { value: 0 })).toEqual([{ value: 0, text: 'Low' }]);
  });

  test('choiceText and choiceValue read both forms', () => {
    expect(choiceText('A')).toBe('A');
    expect(choiceText({ value: 3, text: 'Three' })).toBe('Three');
    expect(choiceText({ value: 3 })).toBe('3');
    expect(choiceValue({ value: 3, text: 'Three' })).toBe(3);
    expect(choiceValue('A')).toBe('A');
  });

  test('a new choice on a numeric scale gets the next number; otherwise a unique text', () => {
    expect(addChoice(fairnessScale().columns, 'Completely agree').at(-1)).toEqual({ value: 7, text: 'Completely agree' });
    expect(addChoice(['Option 1', 'Option 2'])).toEqual(['Option 1', 'Option 2', 'Option 3']);
    expect(addChoice(['Option 3', 'x'], 'Option 3')).toEqual(['Option 3', 'x', 'Option 3 (2)']);
    expect(addChoice([])).toEqual(['Option 1']);
  });

  test('removeChoice and duplicateChoiceValues', () => {
    expect(removeChoice(['a', 'b', 'c'], 1)).toEqual(['a', 'c']);
    expect(duplicateChoiceValues(['a', { value: 'a', text: 'A' }, 'b'])).toEqual(['a']);
    expect(duplicateChoiceValues(fairnessScale().columns)).toEqual([]);
  });
});

describe('bundled templates (SC-8)', () => {
  test('a fairness and a bias template ship', () => {
    expect(QUESTIONNAIRE_TEMPLATES.map((t) => t.id).sort()).toEqual(['bias', 'fairness']);
  });

  test('both templates are valid SurveyJS schemas', () => {
    for (const t of QUESTIONNAIRE_TEMPLATES) {
      expect(validateSurveyJSON(t.schema).valid).toBe(true);
    }
  });

  test('getTemplate returns an editable deep copy', () => {
    const a = getTemplate('fairness');
    a.title = 'changed';
    const b = getTemplate('fairness');
    expect(b.title).toBe('Fairness audit'); // original unaffected
  });

  test('getTemplate returns null for an unknown id', () => {
    expect(getTemplate('nope')).toBeNull();
  });
});
