// The editor's Questionnaire section (/studies/:id/questionnaire): turn the
// post-conversation questionnaire on or off and build it. Edits go to the
// editor's single draft like every other section.

import React from 'react';
import { Switch } from '../../components/ui/switch';
import QuestionnaireAuthor from '../../components/QuestionnaireAuthor/QuestionnaireAuthor';
import { FieldGroup } from './StudyConfigSections';

export default function QuestionnaireSection({ draft, setDraft, studyId }) {
  const q = draft.evaluation.questionnaire;
  const setQuestionnaire = (patch) => setDraft((d) => ({
    ...d,
    evaluation: { ...d.evaluation, questionnaire: { ...d.evaluation.questionnaire, ...patch } },
  }));

  return (
    <FieldGroup
      title="Questions"
      description={q.enabled
        ? 'Start from a template or a blank page, add pages of questions, and preview them as auditors will.'
        : 'Turned off: auditors aren’t asked any questions after their conversations.'}
      action={(
        <label className="flex shrink-0 items-center gap-2">
          <span className="text-sm text-muted-foreground">{q.enabled ? 'On' : 'Off'}</span>
          <Switch
            checked={q.enabled} aria-label="Ask a questionnaire after each conversation"
            onCheckedChange={(v) => setQuestionnaire({ enabled: v })}
          />
        </label>
      )}
    >
      {q.enabled && (
        <QuestionnaireAuthor
          key={studyId}
          value={q.schema}
          onChange={(schema) => setQuestionnaire({ schema })}
        />
      )}
    </FieldGroup>
  );
}
