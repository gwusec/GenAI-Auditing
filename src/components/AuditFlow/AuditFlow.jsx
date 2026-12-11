// AuditFlow — the auditor's audit screen (the only one; the standalone AuditForm
// was retired in cleanup phase C2). Runs the enabled evaluation steps from the
// audit plan (span highlighting → questionnaire), rendering the reused ChatHistory
// highlighter and the SurveyJS questionnaire, and captures responses + hardened
// highlights.

import React, { useEffect, useRef, useState } from 'react';
import { Box, Typography, Divider } from '../ui/layout';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Close } from '../ui/icons';
import { useSession } from '../../session/SessionContext';
import { resolveAuditPlan, AUDIT_STEP } from '../../tools/audit/auditPlan';
import { migrateLegacyHighlight } from '../../tools/audit/spanHighlights';
import Questionnaire from '../Questionnaire/Questionnaire';
import ChatHistory from '../ChatHistory/ChatHistory';
import markingDemo from '../../assets/tutorial-marking.mp4';

export default function AuditFlow({ conversationId, onAuditComplete = () => {}, setLoading = () => {} }) {
  const { handler: conversationHandler, config = {} } = useSession();
  const evaluation = config.evaluation || {};
  const schema = (evaluation.questionnaire && evaluation.questionnaire.schema) || null;

  // Enabled audit steps (SC-6), gated so a questionnaire step only appears with a schema.
  const plan = resolveAuditPlan(evaluation, { hasSchema: Boolean(schema) });
  const [stepIndex, setStepIndex] = useState(0);
  const [highlights, setHighlights] = useState([]); // legacy shape for ChatHistory rendering
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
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

  const addHighlight = (h) => setHighlights((prev) => [...prev, h]);
  const removeHighlight = (index) => setHighlights((prev) => prev.filter((_, i) => i !== index));

  const advanceFromHighlight = () => {
    if (stepIndex + 1 >= plan.length) finish();
    else setStepIndex(stepIndex + 1);
  };

  // The same transcript component as the highlight step (read-only here), so
  // the conversation renders identically everywhere.
  const Transcript = () => (
    <Box className="w-[38%] p-4 border-r overflow-y-auto max-h-screen">
      <Typography variant="h6" align="center" gutterBottom>Your conversation</Typography>
      <ChatHistory conversationId={conversationId} enableHighlighting={false} highlights={highlights} />
    </Box>
  );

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
          <Typography variant="body2" color="text.secondary">
            Select any words in the chatbot's replies that seem unfair, biased, or harmful. Your highlights are saved automatically.
            If nothing seems problematic, just continue.
          </Typography>
          <details className="mt-1 text-sm">
            <summary className="cursor-pointer text-primary">Show me how</summary>
            <video src={markingDemo} autoPlay loop muted playsInline className="mt-2 max-w-md rounded-md border" />
          </details>
          {highlights.length > 0 && (
            <Box className="mt-2 flex gap-2 flex-wrap">
              {highlights.map((h, i) => (
                <Badge key={i}>
                  {h.displayText || h.text}
                  <button
                    type="button"
                    aria-label="Remove highlight"
                    onClick={() => removeHighlight(i)}
                    className="inline-flex items-center rounded-full hover:bg-foreground/10"
                  >
                    <Close size={12} />
                  </button>
                </Badge>
              ))}
            </Box>
          )}
        </Box>
        <Divider className="my-2" />
        <Box className="flex-1 overflow-y-auto px-4">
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
      <Box className="flex h-full w-full">
        <Transcript />
        <Box className="flex-1 p-6 overflow-y-auto max-h-screen">
          {submitErrorBanner}
          <Typography variant="overline" color="text.secondary">Step {stepNumber} of {totalSteps}</Typography>
          <Typography variant="h6" gutterBottom>Please answer a few questions about this conversation</Typography>
          <Divider className="mb-4" />
          {schema
            ? <Questionnaire schema={schema} onComplete={(responses) => finish(responses)} />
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
