// legacySurvey — convert questionnaires from the retired in-app survey builder
// (SurveyMaker; stored as `config.surveyQuestions = { questions: [...] }`) into a
// SurveyJS schema, so studies authored that way keep their questions now that the
// audit always runs through AuditFlow.
//
// Legacy question types:
//   matrix        { settings: { rows, columns, required } }  -> SurveyJS "matrix"
//   freeResponse  { settings: { maxLength, minLength, required } } -> "comment"
//   textHighlight (select passages)  -> the span-highlighting audit step instead
// Pure: no imports, safe to use from the config schema.

/**
 * @param {{questions?: Array<object>}} legacy
 * @returns {{schema: object|null, wantsHighlighting: boolean}}
 *   schema is null when nothing convertible was found.
 */
export function legacySurveyToSurveyJS(legacy) {
  const questions = legacy && Array.isArray(legacy.questions) ? legacy.questions : [];
  const elements = [];
  let wantsHighlighting = false;

  questions.forEach((q, i) => {
    if (!q || typeof q !== 'object') return;
    const name = String(q.id || `q${i + 1}`);
    const title = typeof q.content === 'string' && q.content.trim() ? q.content : name;
    const s = (q.settings && typeof q.settings === 'object') ? q.settings : {};

    if (q.type === 'matrix') {
      const rows = (Array.isArray(s.rows) ? s.rows : []).filter((r) => typeof r === 'string' && r.trim());
      const columns = (Array.isArray(s.columns) ? s.columns : []).filter((c) => typeof c === 'string' && c.trim());
      if (rows.length && columns.length) {
        elements.push({ type: 'matrix', name, title, rows, columns, ...(s.required ? { isAllRowRequired: true } : {}) });
      }
    } else if (q.type === 'freeResponse') {
      elements.push({
        type: 'comment',
        name,
        title,
        ...(Number.isFinite(s.maxLength) && s.maxLength > 0 ? { maxLength: s.maxLength } : {}),
        ...(s.required ? { isRequired: true } : {}),
      });
    } else if (q.type === 'textHighlight') {
      wantsHighlighting = true;
    }
  });

  return {
    schema: elements.length ? { pages: [{ name: 'page1', elements }] } : null,
    wantsHighlighting,
  };
}

export default legacySurveyToSurveyJS;
