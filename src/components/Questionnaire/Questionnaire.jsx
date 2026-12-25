// Questionnaire — renders the post-conversation questionnaire from SurveyJS JSON via
// the MIT Form Library (Phase C step 3; SC-7 / EVAL-2). The native response object is
// captured on completion (keyed to the conversation by the caller) and on each change
// so progress can be persisted for resume (AUD-8).

import React, { useMemo, useEffect } from 'react';
import { Model } from 'survey-core';
import { Survey } from 'survey-react-ui';
// The fontless build: no @font-face pointing at Google Fonts (index.css sets the font).
import 'survey-core/survey-core.fontless.min.css';
import { sanitizeSurveySchema } from '../../tools/audit/questionnaire';

// Bridge our design tokens onto SurveyJS's CSS custom properties so the questionnaire
// inherits the accent, surfaces, typography, and light/dark mode instead of rendering
// in SurveyJS's stock blue-on-white. SurveyJS v2 reads these `--sjs-*` variables;
// setting them on a wrapper cascades to the form. Post-Phase-1B these point at the
// Tailwind CSS-variable tokens (src/index.css) rather than the old MUI theme object,
// so light/dark follows automatically when the `dark` class toggles on <html>.
const SURVEY_THEME_VARS = {
  '--sjs-font-family': '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  '--sjs-corner-radius': '10px',
  // Sized to sit beside the transcript: SurveyJS's stock 32px survey title and
  // 16px questions on 8px spacing crowded the audit screen ([20]).
  '--sjs-base-unit': '7px',
  '--sjs-font-size': '15px',
  '--sjs-font-surveytitle-size': '20px',
  '--sjs-font-surveydescription-size': '14px',
  '--sjs-font-pagetitle-size': '17px',
  '--sjs-font-pagedescription-size': '14px',
  '--sjs-font-questiontitle-size': '15px',
  '--sjs-font-questiondescription-size': '13px',
  '--sjs-font-editorfont-size': '15px',
  // accent
  '--sjs-primary-backcolor': 'hsl(var(--primary))',
  '--sjs-primary-backcolor-light': 'hsl(var(--primary) / 0.12)',
  '--sjs-primary-backcolor-dark': 'hsl(var(--primary-dark))',
  '--sjs-primary-forecolor': 'hsl(var(--primary-foreground))',
  '--sjs-primary-forecolor-light': 'hsl(var(--primary-foreground))',
  // surfaces (question cards vs. page)
  '--sjs-general-backcolor': 'hsl(var(--card))',
  '--sjs-general-backcolor-dim': 'hsl(var(--background))',
  '--sjs-general-backcolor-dim-light': 'hsl(var(--card))',
  '--sjs-general-backcolor-dim-dark': 'hsl(var(--background))',
  // text
  '--sjs-general-forecolor': 'hsl(var(--foreground))',
  '--sjs-general-forecolor-light': 'hsl(var(--muted-foreground))',
  '--sjs-general-dim-forecolor': 'hsl(var(--foreground))',
  '--sjs-general-dim-forecolor-light': 'hsl(var(--muted-foreground))',
  // borders + soft shadow (mode-aware via the token vars)
  '--sjs-border-default': 'hsl(var(--border))',
  '--sjs-border-light': 'hsl(var(--border))',
  '--sjs-shadow-small': 'var(--shadow-small)',
  '--sjs-shadow-inner': 'var(--shadow-inner)',
};

/**
 * A questionnaire with more than one page gets a progress bar under its title,
 * labelled with the page titles when every page has one (otherwise "Page 1 of 3").
 * A schema that sets these itself keeps its own choice.
 * @param {import('survey-core').Model} model
 * @param {object} schema the JSON the model was built from
 */
export function applyPagedLayout(model, schema = {}) {
  if (model.visiblePageCount < 2) return;
  const own = (name) => Object.prototype.hasOwnProperty.call(schema || {}, name);
  if (!own('showProgressBar')) model.showProgressBar = true;
  if (!own('progressBarLocation')) model.progressBarLocation = 'belowheader';
  if (!own('progressBarShowPageTitles')) {
    model.progressBarShowPageTitles = model.visiblePages.every((p) => Boolean(p.title));
  }
}

export default function Questionnaire({
  schema,
  data = null,
  initialPage = 0,
  onComplete = () => {},
  onChange = () => {},
}) {
  const survey = useMemo(() => {
    // Investigator-authored HTML reaches every auditor's browser: sanitize first.
    const json = sanitizeSurveySchema(schema || {});
    const model = new Model(json);
    applyPagedLayout(model, json);
    if (data) model.data = data;
    return model;
  }, [schema]); // eslint-disable-line react-hooks/exhaustive-deps

  // Once per survey: back to the page a saved draft was on, and report text as it
  // is typed, so a reload in the middle of a long answer keeps it.
  useEffect(() => {
    if (initialPage > 0) survey.currentPageNo = initialPage;
    if (!schema?.textUpdateMode) survey.textUpdateMode = 'onTyping';
  }, [survey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const handleComplete = (sender) => onComplete(sender.data);
    const handleChange = (sender) => onChange(sender.data, sender.currentPageNo);
    survey.onComplete.add(handleComplete);
    survey.onValueChanged.add(handleChange);
    survey.onCurrentPageChanged.add(handleChange);
    return () => {
      survey.onComplete.remove(handleComplete);
      survey.onValueChanged.remove(handleChange);
      survey.onCurrentPageChanged.remove(handleChange);
    };
  }, [survey, onComplete, onChange]);

  return (
    <div style={SURVEY_THEME_VARS}>
      <Survey model={survey} />
    </div>
  );
}
