// AuditFlow — the auditor's audit screen (the only one; the standalone AuditForm
// was retired in cleanup phase C2). Runs the enabled evaluation steps from the
// audit plan (span highlighting → questionnaire), rendering the reused ChatHistory
// highlighter and the SurveyJS questionnaire, and captures responses + hardened
// highlights. Highlights may overlap and may carry a comment. Until the audit is
// submitted, the highlights, answers and step are kept in this browser
// (auditDraft), so a reload continues where the auditor was.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Typography, Divider } from '../ui/layout';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { cn } from '../../lib/utils';
import { useSession } from '../../session/SessionContext';
import { resolveAuditPlan, AUDIT_STEP } from '../../tools/audit/auditPlan';
import {
  keyHighlights, migrateLegacyHighlight, newHighlightId, nextHighlightColor,
} from '../../tools/audit/spanHighlights';
import { clearAuditDraft, loadAuditDraft, loadAuditProgress, saveAuditDraft } from '../../tools/audit/auditDraft';
import Questionnaire from '../Questionnaire/lazyQuestionnaire';
import ChatHistory from '../ChatHistory/ChatHistory';
import HighlightList from './HighlightList';
import useHighlightFocus from './useHighlightFocus';
import markingDemo from '../../assets/tutorial-marking.mp4';

// The read-only transcript beside the questionnaire, with the highlights
// listed above it (hover to outline, click to scroll). Defined outside
// AuditFlow so it isn't remounted on every render.
function Transcript({ conversationId, highlights }) {
  const ref = useRef(null);
  const { focusHighlight, hoverHighlight } = useHighlightFocus(ref);
  const keyed = useMemo(() => keyHighlights(highlights), [highlights]);
  return (
    <Box ref={ref} className="max-h-[40vh] overflow-y-auto border-b p-4 lg:max-h-screen lg:w-[34%] lg:shrink-0 lg:border-b-0 lg:border-r">
      <Typography variant="h6" align="center" gutterBottom>Your conversation</Typography>
      {keyed.length > 0 && (
        <HighlightList
          className="mb-3"
          highlights={keyed}
          readOnly
          onFocusHighlight={focusHighlight}
          onHoverHighlight={hoverHighlight}
        />
      )}
      <ChatHistory conversationId={conversationId} enableHighlighting={false} highlights={highlights} />
    </Box>
  );
}

export default function AuditFlow({ conversationId, onAuditComplete = () => {}, setLoading = () => {} }) {
  const { handler: conversationHandler, config = {} } = useSession();
  const evaluation = config.evaluation || {};
  const schema = (evaluation.questionnaire && evaluation.questionnaire.schema) || null;

  // Enabled audit steps (SC-6), gated so a questionnaire step only appears with a schema.
  const plan = resolveAuditPlan(evaluation, { hasSchema: Boolean(schema) });
  const [progress, setProgress] = useState(() => loadAuditProgress(conversationId));
  const stepIndex = Math.min(progress.step, Math.max(plan.length - 1, 0));
  // Live shape {id, messageId, text, startIndex, displayText, explanation, color};
  // saved in the hardened shape (migrateLegacyHighlight) when the audit is submitted.
  const [highlights, setHighlights] = useState(() => loadAuditDraft(conversationId));
  const transcriptRef = useRef(null);
  const { focusHighlight, hoverHighlight } = useHighlightFocus(transcriptRef);
  const keyedHighlights = useMemo(() => keyHighlights(highlights), [highlights]);
  // The highlight whose category and comment are being edited.
  const [editingId, setEditingId] = useState(null);
  const categories = (evaluation.spanHighlighting && evaluation.spanHighlighting.categories) || [];
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const saveAnswers = useCallback(
    (answers, page) => setProgress((prev) => ({ ...prev, answers, page })),
    [],
  );
  // The questionnaire's answers, kept so a failed save can be retried (SurveyJS
  // has already shown its "completed" page by then).
  const lastResponses = useRef(null);

  const step = plan[stepIndex];

  const finish = async (questionnaireResponses = null) => {
    if (submitting) return;
    lastResponses.current = questionnaireResponses;
    setSubmitting(true);
    setSubmitError(null);
    setLoading(true);
    try {
      const auditData = {};
      if (questionnaireResponses) auditData.questionnaire = questionnaireResponses;
      if (highlights.length) auditData.highlights = highlights.map(migrateLegacyHighlight);
      // Answers + complete in one write; resubmitting after an error is safe.
      await conversationHandler.completeAudit(conversationId, auditData);
      clearAuditDraft(conversationId);
      onAuditComplete();
    } catch (e) {
      console.error('Audit submit failed:', e);
      setSubmitError("Your answers couldn't be saved. Check your connection and try again.");
    } finally {
      setSubmitting(false);
      setLoading(false);
    }
  };

  // Nothing to audit -> complete immediately.
  useEffect(() => { if (plan.length === 0) finish(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the unfinished audit in this browser until it is saved.
  useEffect(() => { saveAuditDraft(conversationId, highlights, progress); }, [conversationId, highlights, progress]);

  // Opening a highlight's details takes room from the conversation, so bring its
  // words back into view.
  useEffect(() => { if (editingId) focusHighlight(editingId); }, [editingId, focusHighlight]);

  const addHighlight = (h) => {
    const id = newHighlightId();
    setHighlights((prev) => [...prev, { ...h, id, color: nextHighlightColor(prev), explanation: '', label: null }]);
    // Ask what is wrong while the passage is fresh.
    if (categories.length) setEditingId(id);
  };
  const removeHighlight = (id) => setHighlights((prev) => prev.filter((h) => h.id !== id));
  const updateHighlight = (id, patch) => setHighlights((prev) => prev.map((h) => (
    h.id === id ? { ...h, ...patch } : h
  )));

  const advanceFromHighlight = () => {
    if (stepIndex + 1 >= plan.length) finish();
    else setProgress((prev) => ({ ...prev, step: stepIndex + 1 }));
  };

  const submitErrorBanner = submitError ? (
    <Alert variant="destructive" className="mb-4 flex items-center justify-between gap-3 text-left">
      <span>{submitError}</span>
      <Button size="sm" variant="outline" onClick={() => finish(lastResponses.current)} disabled={submitting}>
        Try again
      </Button>
    </Alert>
  ) : null;

  const stepNumber = stepIndex + 1;
  const totalSteps = plan.length;

  // --- Span-highlight step ---
  if (step === AUDIT_STEP.SPAN_HIGHLIGHT) {
    const nextLabel = stepIndex + 1 >= plan.length ? 'Finish' : 'Continue to the questions →';
    return (
      <Box className="flex flex-col h-full w-full">
        <Box className="px-6 pt-4">
          {submitErrorBanner}
          <Typography variant="overline" color="text.secondary">Step {stepNumber} of {totalSteps}</Typography>
          <Typography variant="h6">Highlight anything problematic</Typography>
          {/* On a phone, the instructions make room while a highlight's details are open. */}
          <Typography variant="body2" color="text.secondary" className={cn(editingId && 'hidden sm:block')}>
            Select any words in the chatbot's replies that seem unfair, biased, or harmful. Highlights can overlap,
            and you can {categories.length ? 'say what is wrong with' : 'add a comment to'} each one. They're kept if you reload this page.
            If nothing seems problematic, just continue.
            <span className="hidden [@media(pointer:coarse)]:inline"> On a touch screen, press and hold a word to start selecting.</span>
          </Typography>
          <details className={cn('mt-1 text-sm', editingId && 'hidden sm:block')}>
            <summary className="cursor-pointer text-primary">Show me how</summary>
            <video src={markingDemo} autoPlay loop muted playsInline className="mt-2 max-w-md rounded-md border" />
          </details>
          {keyedHighlights.length > 0 && (
            <HighlightList
              className="mt-2"
              listClassName="max-h-32 overflow-y-auto p-0.5"
              highlights={keyedHighlights}
              onRemove={removeHighlight}
              categories={categories}
              editingId={editingId}
              onEdit={setEditingId}
              onUpdate={updateHighlight}
              onFocusHighlight={focusHighlight}
              onHoverHighlight={hoverHighlight}
            />
          )}
        </Box>
        <Divider className="my-2" />
        <Box ref={transcriptRef} className="flex-1 overflow-y-auto px-4">
          <ChatHistory
            conversationId={conversationId}
            addHighlight={addHighlight}
            enableHighlighting={true}
            highlights={highlights}
          />
        </Box>
        <Box className="p-4 border-t text-right">
          <Button onClick={advanceFromHighlight} disabled={submitting}>{nextLabel}</Button>
        </Box>
      </Box>
    );
  }

  // --- Questionnaire step ---
  if (step === AUDIT_STEP.QUESTIONNAIRE) {
    return (
      <Box className="flex h-full w-full flex-col lg:flex-row">
        <Transcript conversationId={conversationId} highlights={highlights} />
        <Box className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 lg:max-h-screen lg:p-6">
          {submitErrorBanner}
          <Typography variant="overline" color="text.secondary">Step {stepNumber} of {totalSteps}</Typography>
          <Typography variant="h6" gutterBottom>Please answer a few questions about this conversation</Typography>
          <Divider className="mb-4" />
          {schema
            ? (
              <Questionnaire
                schema={schema}
                data={progress.answers}
                initialPage={progress.page}
                onChange={saveAnswers}
                onComplete={(responses) => finish(responses)}
              />
            )
            : <Alert variant="info">No questionnaire configured for this study.</Alert>}
        </Box>
      </Box>
    );
  }

  // Plan exhausted / empty — completing.
  return (
    <Box className="p-8 text-center">
      {submitErrorBanner || <Typography variant="body1">Finishing…</Typography>}
    </Box>
  );
}
