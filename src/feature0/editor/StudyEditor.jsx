// StudyEditor — the one place an investigator sets up a study: details, model,
// conversation, audit (incl. the questionnaire), consent & completion, and
// sharing. Every section edits a single draft; one Save stores it all, and the
// editor warns before unsaved changes are lost. Replaces the old 4-step wizard,
// whose separate per-step saves silently dropped edits when you moved on.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Box, Typography, Stack } from '../../components/ui/layout';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import { Label } from '../../components/ui/label';
import { Card } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Spinner } from '../../components/ui/spinner';
import { ArrowBack as ArrowBackIcon, ContentCopy as ContentCopyIcon, PlayArrow as PlayArrowIcon, Close } from '../../components/ui/icons';
import { cn } from '../../lib/utils';
import QuestionnaireAuthor from '../../components/QuestionnaireAuthor/QuestionnaireAuthor';
import { useFeature0 } from '../Feature0Context';
import { useHref, useNavigate } from '../../router';
import { withStudyConfigDefaults, validateStudyConfig, PROVIDER_META } from '../../tools/studyConfig';
import { recordConfigVersion } from '../../tools/studies/recordConfigVersion';
import { useRelayConfig } from '../../backend/TrailsContext';
import { ModelSection, ConversationSection, AuditToggles, ConsentSection, FieldGroup } from './StudyConfigSections';

export const EDITOR_SECTIONS = [
  { id: 'details', label: 'Details' },
  { id: 'model', label: 'Model' },
  { id: 'conversation', label: 'Conversation' },
  { id: 'audit', label: 'Audit' },
  { id: 'consent', label: 'Consent & completion' },
  { id: 'share', label: 'Share' },
];

// Which editor section owns a validation message (by the config path it names).
function sectionOf(message) {
  if (/^models/.test(message)) return 'model';
  if (/^(conversationControl|limits|guidance)/.test(message)) return 'conversation';
  if (/^evaluation/.test(message)) return 'audit';
  if (/^(consent|launchCapture|completion)/.test(message)) return 'consent';
  return 'details';
}

// The validator names config paths ("limits.overallSeconds must be …"); the
// editor shows the same problem in the words its form uses. Unknown messages
// fall through unchanged.
const PLAIN_ISSUES = [
  [/^models\[\d+\]\.modelId/, 'Choose the model auditors will talk to.'],
  [/^models\[\d+\]\.baseUrl .*for (.+)$/, (m) => `Choose the ${m[1]} server.`],
  [/^models\[\d+\]\.provider/, 'Choose where the model is hosted.'],
  [/^models\[\d+\]\.decoding\.temperature/, 'Creativity (temperature) must be 0 or more.'],
  [/^models\[\d+\]\.decoding\.topP/, 'top_p must be more than 0 and at most 1.'],
  [/^models\[\d+\]\.decoding\.maxTokens/, 'Max length must be a whole number above 0.'],
  [/^conversationControl\.fixedFirstTurn/, 'Write the opening message, or choose a different way to start.'],
  [/^limits\.perConversationSeconds/, 'Minutes per conversation must be more than 0.'],
  [/^limits\.overallSeconds must be >=/, 'Total minutes can\'t be less than the minutes per conversation.'],
  [/^limits\.overallSeconds/, 'Total minutes must be more than 0.'],
  [/^limits\.conversationsPerAuditor/, 'Conversations each must be a whole number, 1 or more.'],
  [/^guidance\.sidebarMessage/, 'The sidebar note can be at most 500 characters.'],
  [/^each guidance principle/, 'Each principle must be one line of at most 300 characters.'],
  [/^evaluation\.turnReactions\.types/, 'Pick at least one reaction, or turn reactions off.'],
  [/^completion\.code/, 'The completion code can be at most 100 characters.'],
  [/^completion\.redirectUrl/, 'The return link must be a full web address starting with https:// (or http://).'],
];

export function plainIssue(message) {
  for (const [pattern, text] of PLAIN_ISSUES) {
    const m = pattern.exec(message);
    if (m) return typeof text === 'function' ? text(m) : text;
  }
  return message;
}

const normUrl = (u) => String(u || '').trim().replace(/\/+$/, '');

/**
 * Problems that block opening the study, grouped by editor section. With the
 * relay's settings (`relayConfig`, from /api/relay-config) it also catches a
 * model the relay would refuse: a server it doesn't allow, or a provider it has
 * no API key for. Every auditor's chat would fail in those cases.
 */
export function studyIssues(draft, relayConfig = null) {
  const issues = Object.fromEntries(EDITOR_SECTIONS.map((s) => [s.id, []]));
  if (!draft.title.trim()) issues.details.push('The study needs a title.');
  for (const e of validateStudyConfig(draft.config).errors) issues[sectionOf(e)].push(plainIssue(e));
  const q = draft.config.evaluation.questionnaire;
  if (q.enabled && !q.schema) issues.audit.push('The questionnaire is turned on but has no questions yet: add some, or turn it off.');

  const model = (draft.config.models || [])[0];
  const meta = (model && PROVIDER_META[model.provider]) || {};
  if (relayConfig && model) {
    const allowed = { ollama: relayConfig.ollamaServers, vllm: relayConfig.vllmServers }[model.provider];
    if (Array.isArray(allowed) && normUrl(model.baseUrl) && !allowed.includes(normUrl(model.baseUrl))) {
      const name = String(meta.label || model.provider).replace(/\s*\(.*\)$/, '');
      issues.model.push(`This deployment's relay doesn't allow the ${name} server ${normUrl(model.baseUrl)}. Pick one from the list.`);
    }
    const provider = relayConfig.providers && relayConfig.providers[model.provider];
    if (meta.needsKey && provider && provider.keyConfigured === false) {
      issues.model.push(`This deployment's relay has no ${meta.label} API key, so chats would fail.`);
    }
  }
  return issues;
}

const snapshot = (study) => ({
  title: study.title || '',
  description: study.description || '',
  // Also converts a questionnaire from the retired survey builder.
  config: withStudyConfigDefaults(study.config || {}),
});

export default function StudyEditor({ studyId, section = 'details' }) {
  const { studies, user } = useFeature0();
  const navigate = useNavigate();
  const href = useHref();
  const [study, setStudy] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);
  const [code, setCode] = useState(null);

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
  useEffect(() => {
    if (!dirty) return undefined;
    const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const leave = useCallback((to) => {
    if (dirty && !window.confirm('You have unsaved changes. Leave without saving?')) return;
    navigate(to);
  }, [dirty, navigate]);

  const { relayConfig } = useRelayConfig();
  const issues = useMemo(() => (draft ? studyIssues(draft, relayConfig) : null), [draft, relayConfig]);
  const issueCount = issues ? Object.values(issues).reduce((n, list) => n + list.length, 0) : 0;

  const setConfig = useCallback((updater) => setDraft((d) => ({ ...d, config: updater(d.config) })), []);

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

  const generateCode = async () => {
    setError(null);
    try { setCode((await studies.createAccessCode(study.id, user.id, {})).code); } catch (err) { setError(err.message); }
  };

  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); setToast('Copied'); } catch (_) { /* clipboard blocked */ }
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
  const current = EDITOR_SECTIONS.some((s) => s.id === section) ? section : 'details';
  const readyToOpen = issueCount === 0 && !dirty;
  const joinLink = code ? `${window.location.origin}${href(`/join?code=${encodeURIComponent(code)}`)}` : null;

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
        {/* Section menu */}
        <nav aria-label="Study setup sections" className="md:w-56 md:shrink-0">
          <ul className="flex gap-1 overflow-x-auto md:flex-col">
            {EDITOR_SECTIONS.map((s) => {
              const n = issues[s.id].length;
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/studies/${study.id}/${s.id}`)}
                    aria-current={current === s.id ? 'page' : undefined}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 whitespace-nowrap rounded-md px-3 py-2 text-left text-sm transition-colors',
                      current === s.id ? 'bg-primary/12 font-semibold text-primary' : 'text-muted-foreground hover:bg-foreground/5',
                    )}
                  >
                    {s.label}
                    {n > 0 && <Badge variant="warning" aria-label={`${n} issue${n === 1 ? '' : 's'}`}>{n}</Badge>}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <Box className="min-w-0 grow">
          {error && (
            <Alert variant="destructive" className="mb-4">
              <div className="flex items-start justify-between gap-2">
                <AlertDescription>{error}</AlertDescription>
                <Button variant="ghost" size="icon" className="-mr-1 -mt-1 h-6 w-6 shrink-0" onClick={() => setError(null)} aria-label="Dismiss"><Close /></Button>
              </div>
            </Alert>
          )}
          {status === 'open' && dirty && (
            <Alert variant="warning" className="mb-4">
              <AlertDescription>This study is open. Saved changes apply to auditors who start after you save.</AlertDescription>
            </Alert>
          )}
          {issues[current].length > 0 && (
            <Alert variant="warning" className="mb-4">
              <AlertDescription>
                <ul className="list-disc pl-5">{issues[current].map((m) => <li key={m}>{m}</li>)}</ul>
              </AlertDescription>
            </Alert>
          )}

          <Card className="p-6">
            {current === 'details' && (
              <FieldGroup title="Details">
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
            {current === 'model' && <ModelSection draft={draft.config} setDraft={setConfig} />}
            {current === 'conversation' && <ConversationSection draft={draft.config} setDraft={setConfig} />}
            {current === 'audit' && (
              <>
                <AuditToggles draft={draft.config} setDraft={setConfig} />
                {draft.config.evaluation.questionnaire.enabled && (
                  <FieldGroup title="Questionnaire" description="Asked after each conversation. Start from a template, edit visually, or paste SurveyJS JSON.">
                    <QuestionnaireAuthor
                      key={study.id}
                      value={draft.config.evaluation.questionnaire.schema}
                      onChange={(schema) => setConfig((c) => ({ ...c, evaluation: { ...c.evaluation, questionnaire: { ...c.evaluation.questionnaire, schema } } }))}
                    />
                  </FieldGroup>
                )}
              </>
            )}
            {current === 'consent' && <ConsentSection draft={draft.config} setDraft={setConfig} />}
            {current === 'share' && (
              <>
                <FieldGroup title="Status" description="Auditors can join only while the study is open.">
                  <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap">
                    {status !== 'open' ? (
                      <Button size="sm" disabled={!readyToOpen} onClick={() => setStatus('open')}>Open study</Button>
                    ) : (
                      <Button variant="outline" size="sm" className="border-warning text-warning hover:bg-warning/10" onClick={() => setStatus('closed')}>Close study</Button>
                    )}
                    {status !== 'open' && !readyToOpen && (
                      <Typography variant="body2" color="text.secondary">
                        {dirty ? 'Save your changes first.' : `Fix the ${issueCount} issue${issueCount === 1 ? '' : 's'} marked in the menu first.`}
                      </Typography>
                    )}
                  </Stack>
                </FieldGroup>
                <FieldGroup title="Invite auditors" description="Each auditor enters the code on the home page, or opens the join link.">
                  <Box><Button variant="outline" onClick={generateCode}>Generate access code</Button></Box>
                  {code && (
                    <Stack spacing={1}>
                      <Stack direction="row" spacing={1} alignItems="center">
                        <Typography variant="h6" className="font-mono tracking-[2px]">{code}</Typography>
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => copy(code)} aria-label="Copy code"><ContentCopyIcon size={18} /></Button>
                      </Stack>
                      <Stack direction="row" spacing={1} alignItems="center">
                        <code className="truncate rounded bg-muted px-2 py-1 text-xs">{joinLink}</code>
                        <Button variant="ghost" size="sm" onClick={() => copy(joinLink)}>Copy link</Button>
                      </Stack>
                    </Stack>
                  )}
                </FieldGroup>
                <FieldGroup title="Try it yourself" description="Run the study as an auditor would. Preview conversations are kept with your account, not with auditors' data.">
                  <Box>
                    <Button onClick={() => navigate(`/studies/${study.id}/preview`)} disabled={dirty}><PlayArrowIcon />Preview as auditor</Button>
                    {dirty && <Typography variant="caption" color="text.secondary" className="ml-3">Save your changes first.</Typography>}
                  </Box>
                </FieldGroup>
              </>
            )}
          </Card>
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
