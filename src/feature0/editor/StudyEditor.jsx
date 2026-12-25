// StudyEditor — the one place an investigator sets up a study. Its sections are
// grouped Set up (details, model, conversation), Collect (audit steps,
// questionnaire) and Launch (consent & completion, review & share); each is a
// URL, /studies/:id/:section. Every section edits a single draft; one Save stores
// it all, and the editor warns before unsaved changes are lost. Replaces the old
// 4-step wizard, whose separate per-step saves silently dropped edits.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Box, Typography, Stack } from '../../components/ui/layout';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import { Label } from '../../components/ui/label';
import { Badge } from '../../components/ui/badge';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Spinner } from '../../components/ui/spinner';
import { ArrowBack as ArrowBackIcon, Close } from '../../components/ui/icons';
import { useFeature0 } from '../Feature0Context';
import { useNavigate } from '../../router';
import { withStudyConfigDefaults } from '../../tools/studyConfig';
import { createAgentSettings } from '../../tools/agentRuns/run';
import { recordConfigVersion } from '../../tools/studies/recordConfigVersion';
import { useRelayConfig } from '../../backend/LayAuditContext';
import { ModelSection, ConversationSection, AuditToggles, ConsentSection, FieldGroup } from './StudyConfigSections';
import { EDITOR_GROUPS, sectionsFor, studyIssues } from './sections';
import AgentSection, { OptionCards } from './AgentSection';
import EditorNav from './EditorNav';
import QuestionnaireSection from './QuestionnaireSection';
import ReviewShareSection from './ReviewShareSection';

// The section list and the issue logic live in ./sections (pure, unit-tested).
export { EDITOR_GROUPS, EDITOR_SECTIONS, sectionsFor, sectionOf, plainIssue, studyIssues, summarizeStudy } from './sections';

const snapshot = (study) => ({
  title: study.title || '',
  description: study.description || '',
  // Also converts a questionnaire from the retired survey builder.
  config: withStudyConfigDefaults(study.config || {}),
});

const STUDY_KINDS = [
  { id: 'chat', label: 'A chatbot', help: 'Auditors chat with a model, then report what was wrong.' },
  { id: 'agent', label: 'An AI agent', help: 'Auditors go through what an agent did, step by step, in a run you recorded or as it happens.' },
];

function SectionFooter({ sections, index, onGo }) {
  const prev = sections[index - 1];
  const next = sections[index + 1];
  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-4">
      {prev ? (
        <Button variant="outline" onClick={() => onGo(prev.id)}><ArrowLeft />Back: {prev.label}</Button>
      ) : <span />}
      {next && <Button onClick={() => onGo(next.id)}>Next: {next.label}<ArrowRight /></Button>}
    </div>
  );
}

export default function StudyEditor({ studyId, section = 'details' }) {
  const { studies, user } = useFeature0();
  const navigate = useNavigate();
  const [study, setStudy] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);
  // An imported agent run being checked. It isn't part of the draft until it is used.
  const [check, setCheck] = useState(null);

  useEffect(() => {
    let cancelled = false;
    studies.getStudy(studyId, user.id)
      .then((s) => {
        if (cancelled) return;
        if (!s) { setLoadError('This study was not found, or you do not have access to it.'); return; }
        setStudy(s); setSaved(snapshot(s)); setDraft(snapshot(s));
      })
      .catch((err) => { if (!cancelled) setLoadError(err.message); });
    return () => { cancelled = true; };
  }, [studies, studyId, user.id]);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const dirty = useMemo(() => Boolean(draft && saved && JSON.stringify(draft) !== JSON.stringify(saved)), [draft, saved]);

  // Warn before closing the tab / reloading with unsaved changes.
  const unsaved = dirty || Boolean(check);
  useEffect(() => {
    if (!unsaved) return undefined;
    const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [unsaved]);

  const leave = useCallback((to) => {
    if (unsaved && !window.confirm('You have unsaved changes. Leave without saving?')) return;
    navigate(to);
  }, [unsaved, navigate]);

  const sections = sectionsFor(draft?.config);
  const current = sections.some((s) => s.id === section) ? section : 'details';
  // A new section starts at the top of the page.
  useEffect(() => { if (typeof window.scrollTo === 'function') window.scrollTo(0, 0); }, [current]);

  const { relayConfig } = useRelayConfig();
  const issues = useMemo(() => (draft ? studyIssues(draft, relayConfig) : null), [draft, relayConfig]);
  const issueCount = issues ? Object.values(issues).reduce((n, list) => n + list.length, 0) : 0;

  const setConfig = useCallback((updater) => setDraft((d) => ({ ...d, config: updater(d.config) })), []);
  // Moving between sections keeps the draft: the editor stays mounted.
  const go = useCallback((id) => navigate(`/studies/${studyId}/${id}`), [navigate, studyId]);

  const setKind = (kind) => {
    const { agent, ...chat } = draft.config;
    if (kind === (agent ? 'agent' : 'chat')) return;
    if (kind === 'chat') {
      if ((agent.runs?.length > 0 || check) && !window.confirm('This takes the imported runs out of the study. Continue?')) return;
      setCheck(null);
      setConfig(() => chat);
      return;
    }
    setConfig(() => {
      const { questionnaire } = chat.evaluation;
      return {
        ...chat,
        agent: createAgentSettings(),
        // The questions about the run are built in, so an empty questionnaire isn't needed.
        evaluation: { ...chat.evaluation, questionnaire: { ...questionnaire, enabled: questionnaire.enabled && Boolean(questionnaire.schema) } },
      };
    });
  };

  const save = async () => {
    setSaving(true); setError(null);
    try {
      // Keep the settings about to be replaced: data may have been collected with them.
      await recordConfigVersion(studies, study, user.id);
      const updated = await studies.updateStudy(study.id, user.id, {
        title: draft.title.trim(), description: draft.description.trim(), config: draft.config,
      });
      await recordConfigVersion(studies, updated, user.id);
      setStudy(updated);
      const snap = snapshot(updated);
      setSaved(snap); setDraft(snap);
      setToast('Saved');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const setStatus = async (next) => {
    setError(null);
    try {
      const updated = next === 'open' ? await studies.openStudy(study.id, user.id) : await studies.closeStudy(study.id, user.id);
      setStudy(updated);
      setToast(next === 'open' ? 'Study opened' : 'Study closed');
    } catch (err) { setError(err.message); }
  };

  if (loadError) {
    return (
      <Box className="mx-auto max-w-lg p-8">
        <Alert variant="destructive" className="mb-4"><AlertDescription>{loadError}</AlertDescription></Alert>
        <Button variant="ghost" onClick={() => navigate('/')}><ArrowBackIcon />Back to studies</Button>
      </Box>
    );
  }
  if (!draft) return <Box className="flex justify-center py-24"><Spinner size={40} /></Box>;

  const status = study.status || 'draft';
  const index = sections.findIndex((s) => s.id === current);
  const meta = sections[index];
  const group = EDITOR_GROUPS.find((g) => g.id === meta.group);

  return (
    <Box className="min-h-screen bg-background pb-16">
      {/* Header: title, status, save */}
      <Box className="sticky top-0 z-10 border-b bg-card px-4 py-3 sm:px-6">
        <Stack direction="row" alignItems="center" spacing={2} className="flex-wrap gap-y-2">
          <Button variant="ghost" size="icon" onClick={() => leave('/')} aria-label="Back to studies"><ArrowBackIcon /></Button>
          <Box className="min-w-0 grow">
            <Typography variant="overline" color="text.secondary">Study setup</Typography>
            <Stack direction="row" alignItems="center" spacing={1}>
              <Typography variant="h6" className="truncate font-bold">{draft.title || 'Untitled study'}</Typography>
              <Badge variant={status === 'open' ? 'success' : status === 'closed' ? 'secondary' : 'warning'}>{status}</Badge>
            </Stack>
          </Box>
          {dirty && <Typography variant="body2" color="text.secondary">Unsaved changes</Typography>}
          <Button variant="outline" size="sm" onClick={() => leave(`/studies/${study.id}/data`)}>Data</Button>
          <Button onClick={save} disabled={!dirty || saving || !draft.title.trim()}>{saving ? 'Saving…' : 'Save'}</Button>
        </Stack>
      </Box>

      <Box className="mx-auto mt-6 flex max-w-[1080px] flex-col gap-6 px-4 md:flex-row">
        <EditorNav current={current} issues={issues} draft={draft} onSelect={go} />

        <Box className="flex min-w-0 grow flex-col gap-4">
          <div>
            <Typography variant="overline" color="text.secondary">{group.label}</Typography>
            <h2 className="text-xl font-semibold leading-tight">{meta.label}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{meta.help}</p>
          </div>

          {error && (
            <Alert variant="destructive">
              <div className="flex items-start justify-between gap-2">
                <AlertDescription>{error}</AlertDescription>
                <Button variant="ghost" size="icon" className="-mr-1 -mt-1 h-6 w-6 shrink-0" onClick={() => setError(null)} aria-label="Dismiss"><Close /></Button>
              </div>
            </Alert>
          )}
          {status === 'open' && dirty && (
            <Alert variant="warning">
              <AlertDescription>This study is open. Saved changes apply to auditors who start after you save.</AlertDescription>
            </Alert>
          )}
          {current !== 'share' && !(current === 'agent' && check) && issues[current].length > 0 && (
            <Alert variant="warning">
              <AlertDescription>
                <ul className="list-disc pl-5">{issues[current].map((m) => <li key={m}>{m}</li>)}</ul>
              </AlertDescription>
            </Alert>
          )}

          {current === 'details' && (
            <FieldGroup title="What will auditors check?">
              <OptionCards name="What will auditors check?" options={STUDY_KINDS} value={draft.config.agent ? 'agent' : 'chat'} onChange={setKind} />
            </FieldGroup>
          )}
          {current === 'details' && (
            <FieldGroup title="About the study" description="Auditors see the title and description when they join.">
              <div>
                <Label htmlFor="study-title" className="mb-1.5 block">Title</Label>
                <Input id="study-title" value={draft.title} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} />
              </div>
              <div>
                <Label htmlFor="study-description" className="mb-1.5 block">Description (what auditors will see)</Label>
                <Textarea id="study-description" rows={3} value={draft.description} onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))} />
              </div>
            </FieldGroup>
          )}
          {current === 'agent' && <AgentSection draft={draft.config} setDraft={setConfig} check={check} setCheck={setCheck} />}
          {current === 'model' && <ModelSection draft={draft.config} setDraft={setConfig} agent={Boolean(draft.config.agent)} />}
          {current === 'conversation' && <ConversationSection draft={draft.config} setDraft={setConfig} />}
          {current === 'audit' && <AuditToggles draft={draft.config} setDraft={setConfig} onEditQuestionnaire={() => go('questionnaire')} />}
          {current === 'questionnaire' && <QuestionnaireSection draft={draft.config} setDraft={setConfig} studyId={study.id} />}
          {current === 'consent' && <ConsentSection draft={draft.config} setDraft={setConfig} />}
          {current === 'share' && (
            <ReviewShareSection
              study={study} draft={draft} issues={issues} issueCount={issueCount} dirty={dirty}
              onGo={go} onSetStatus={setStatus} onPreview={() => navigate(`/studies/${study.id}/preview`)}
              onError={setError} notify={setToast}
            />
          )}

          <SectionFooter sections={sections} index={index} onGo={go} />
        </Box>
      </Box>

      {toast && (
        <div role="status" className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-md bg-foreground px-4 py-2 text-sm text-background shadow-lg">
          {toast}
        </div>
      )}
    </Box>
  );
}
