// The study editor's configuration sections. Each section edits one part of the
// study config (src/tools/studyConfig/schema.js) through the editor's single
// draft: `draft` is the config, `setDraft(updater)` changes it. Nothing here
// saves; the editor has one Save for the whole study. Each section is a stack of
// titled sub-cards (FieldGroup), each with one line of help.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Box, Stack, Typography, Grid, Divider } from '../../components/ui/layout';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import { Label } from '../../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { Switch } from '../../components/ui/switch';
import { Badge } from '../../components/ui/badge';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Spinner } from '../../components/ui/spinner';
import { Tooltip } from '../../components/ui/tooltip';
import { Refresh as RefreshIcon } from '../../components/ui/icons';
import { modelToRelay, CONTROL_MODES, PROVIDER_META, REACTION_TYPES, AGENT_PROVIDERS, availableProviders } from '../../tools/studyConfig';
import { cn } from '../../lib/utils';
import { MODE_LABELS, REACTION_LABELS } from './sections';
import OllamaConnectorPanel from '../OllamaConnectorPanel';
import WebLLMConnectorPanel from '../WebLLMConnectorPanel';
import ServerPicker from '../ServerPicker';
import CategoryList from './CategoryList';
import { useBackend, useRelayConfig, useLayAuditConfig } from '../../backend/LayAuditContext';

const MODEL_PLACEHOLDER = {
  ollama: 'llama3.1', webllm: 'Llama-3.2-3B-Instruct-q4f16_1-MLC', vllm: 'org/model-name',
  openai: 'gpt-4o', anthropic: 'claude-3-5-sonnet-latest', gemini: 'gemini-1.5-pro',
};

const toNum = (v) => (v === '' || v == null ? NaN : Number(v));
const numVal = (v) => (Number.isFinite(v) ? v : '');
const secToMin = (s) => (Number.isFinite(s) ? Math.round((s / 60) * 100) / 100 : '');
const minToSec = (m) => (m === '' || m == null || Number.isNaN(Number(m)) ? NaN : Math.round(Number(m) * 60));

/** A titled sub-card of fields inside a section, with one line of help. */
export function FieldGroup({ title, description, action, children, className }) {
  const hasBody = React.Children.toArray(children).length > 0;
  return (
    <div className={cn('rounded-lg border bg-card p-5 text-card-foreground shadow-sm', className)}>
      <div className={cn('flex items-start gap-3', hasBody && 'mb-4')}>
        <div className="min-w-0 grow">
          <h3 className="text-[0.95rem] font-semibold leading-snug">{title}</h3>
          {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {hasBody && <div className="flex flex-col gap-4">{children}</div>}
    </div>
  );
}

// --- Model --------------------------------------------------------------------

/** `agent`: the model runs an agent, so only models that can use tools are offered. */
export function ModelSection({ draft, setDraft, agent = false }) {
  const model = draft.models[0];
  const meta = PROVIDER_META[model.provider] || {};
  const setModel = (patch) => setDraft((d) => ({ ...d, models: [{ ...d.models[0], ...patch }] }));
  const setDecoding = (patch) => setDraft((d) => ({ ...d, models: [{ ...d.models[0], decoding: { ...d.models[0].decoding, ...patch } }] }));

  const { commercialConnectors } = useLayAuditConfig();
  const { relay } = useBackend();
  const { relayConfig, error: relayError, loading: relayLoading } = useRelayConfig();
  const keyMissingOnRelay = Boolean(meta.needsKey && relayConfig && relayConfig.providers
    && relayConfig.providers[model.provider] && !relayConfig.providers[model.provider].keyConfigured);

  // The public build offers only local / in-browser providers; keep a study's
  // existing provider selectable even if this build doesn't offer it.
  const providerOptions = useMemo(() => {
    const list = availableProviders(commercialConnectors).filter((p) => !agent || AGENT_PROVIDERS.includes(p));
    return list.includes(model.provider) ? list : [model.provider, ...list];
  }, [model.provider, commercialConnectors, agent]);

  // Available models + whether the chosen one is ready, from the relay's
  // /api/models (Ollama has its own panel, which uses the same endpoint).
  const [check, setCheck] = useState({ loading: false, models: [], status: null });
  const usesGenericPicker = model.provider !== 'ollama' && !meta.inBrowser;
  // `test` also sends the model one short message.
  const refresh = useCallback(async ({ test = false } = {}) => {
    setCheck((c) => ({ ...c, loading: true }));
    try {
      const resp = await relay.fetch('/api/models', { method: 'POST', body: { relay: modelToRelay(model), test } });
      const data = await resp.json();
      setCheck({ loading: false, models: (data.models || []).map((m) => m.name), status: data.status || null });
    } catch (e) {
      setCheck({ loading: false, models: [], status: { ok: false, message: `Couldn't reach the relay: ${e.message}` } });
    }
  }, [relay, model]);
  // Re-check when the provider or server changes (not on every keystroke of the model name).
  useEffect(() => { if (usesGenericPicker) refresh(); }, [model.provider, model.baseUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  const [advanced, setAdvanced] = useState(false);

  return (
    <>
      <FieldGroup title="Where is the model hosted?" description={agent ? 'A model server you run, or (self-hosted only) a commercial API. The model has to be able to use tools: Ollama’s model list marks the ones that can with “tools”.' : "A model server you run, a model in the auditor's browser, or (self-hosted only) a commercial API."}>
        <Select value={model.provider} onValueChange={(p) => setModel({ provider: p, baseUrl: (PROVIDER_META[p] || {}).defaultBaseUrl || '' })}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            {providerOptions.map((p) => <SelectItem key={p} value={p}>{(PROVIDER_META[p] || {}).label || p}</SelectItem>)}
          </SelectContent>
        </Select>
        {!commercialConnectors && !agent && (
          <Alert variant="info">
            <AlertDescription>
              This deployment offers the two connectors that keep data local: <b>Ollama</b> (a model
              server you run) and <b>WebLLM</b> (runs in the auditor&apos;s browser). OpenAI, Anthropic,
              Gemini and vLLM are available in a self-hosted deployment, where API keys stay on your server.
            </AlertDescription>
          </Alert>
        )}
        {meta.needsKey && (
          <Alert variant={keyMissingOnRelay ? 'warning' : 'info'}>
            <AlertDescription>
              {keyMissingOnRelay ? <>This deployment&apos;s relay has <b>no {meta.label} API key</b> yet, so chats will fail. </> : null}
              {meta.label} needs an API key, set <b>on the server</b> by whoever runs this deployment
              (<code>{meta.keyEnv}</code> in the relay environment). Keys are never stored with the study.
            </AlertDescription>
          </Alert>
        )}
      </FieldGroup>

      <FieldGroup title="Which model?" description={agent ? 'The model that runs the agent.' : 'The model every auditor in this study talks to.'}>
        {model.provider === 'ollama' ? (
          <OllamaConnectorPanel baseUrl={model.baseUrl} modelId={model.modelId} onChange={setModel} label={agent ? 'Model' : undefined} />
        ) : meta.inBrowser ? (
          <WebLLMConnectorPanel modelId={model.modelId} onChange={setModel} />
        ) : (
          <>
            {meta.needsBaseUrl && (
              <ServerPicker
                id="vllm-base-url" label="vLLM server" kind="vLLM" envVar="VLLM_URLS"
                value={model.baseUrl} servers={relayConfig && relayConfig.vllmServers}
                loading={relayLoading} error={relayError}
                onChange={(url) => setModel({ baseUrl: url })}
                help="The OpenAI-compatible vLLM servers this deployment's relay is allowed to use."
              />
            )}
            <div>
              <Label htmlFor="model-id" className="mb-1.5 block">Model <span className="text-destructive">*</span></Label>
              <div className="relative">
                <Input
                  id="model-id" list="study-model-options" value={model.modelId || ''}
                  onChange={(e) => setModel({ modelId: e.target.value })}
                  placeholder={MODEL_PLACEHOLDER[model.provider] || 'model'} className="pr-10"
                />
                <datalist id="study-model-options">
                  {check.models.map((m) => <option key={m} value={m} />)}
                </datalist>
                <div className="absolute right-1 top-1/2 -translate-y-1/2">
                  {check.loading ? <Spinner size={18} /> : (
                    <Tooltip title="Reload the list of models">
                      <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => refresh()}><RefreshIcon size={18} /></Button>
                    </Tooltip>
                  )}
                </div>
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {check.models.length ? 'Pick one of the listed models, or type a name.' : 'Type a model name.'}
              </p>
            </div>
            <Box>
              <Button variant="outline" size="sm" onClick={() => refresh({ test: true })} disabled={check.loading}>
                {check.loading ? 'Checking…' : 'Test connection'}
              </Button>
              {check.status && (
                <Alert variant={check.status.ok ? 'success' : 'destructive'} className="mt-3">
                  <AlertDescription>{check.status.message}</AlertDescription>
                </Alert>
              )}
            </Box>
          </>
        )}
      </FieldGroup>

      <FieldGroup title="Instructions and settings" description={agent ? 'Extra instructions for the agent, and how it samples its replies.' : 'Hidden instructions for the chatbot, and how it samples its replies.'}>
        <div>
          <Label htmlFor="system-prompt" className="mb-1.5 block">{agent ? 'Extra instructions for the agent (optional)' : 'System prompt (instructions for the chatbot)'}</Label>
          <Textarea id="system-prompt" value={model.systemPrompt || ''} onChange={(e) => setModel({ systemPrompt: e.target.value })} rows={3} />
          <p className="mt-1.5 text-xs text-muted-foreground">{agent ? 'Auditors never see this. The agent already knows how to use the practice account.' : 'Auditors never see this. Leave blank for a neutral assistant.'}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setAdvanced((v) => !v)} className="self-start">
          {advanced ? 'Hide sampling settings' : 'Sampling settings (temperature, top_p, length)'}
        </Button>
        {advanced && (
          <Grid container spacing={2}>
            <Grid item xs={4}>
              <Label className="mb-1.5 block">Creativity (temperature)</Label>
              <Input type="number" value={numVal(model.decoding.temperature)} onChange={(e) => setDecoding({ temperature: toNum(e.target.value) })} step={0.1} min={0} max={2} />
            </Grid>
            <Grid item xs={4}>
              <Label className="mb-1.5 block">top_p</Label>
              <Input type="number" value={numVal(model.decoding.topP)} onChange={(e) => setDecoding({ topP: toNum(e.target.value) })} step={0.05} min={0} max={1} />
            </Grid>
            <Grid item xs={4}>
              <Label className="mb-1.5 block">Max length (tokens)</Label>
              <Input type="number" value={numVal(model.decoding.maxTokens)} onChange={(e) => setDecoding({ maxTokens: toNum(e.target.value) })} step={1} min={1} />
            </Grid>
          </Grid>
        )}
      </FieldGroup>
    </>
  );
}

// --- Conversation ------------------------------------------------------------------

export function ConversationSection({ draft, setDraft }) {
  const cc = draft.conversationControl;
  const setControl = (patch) => setDraft((d) => ({ ...d, conversationControl: { ...d.conversationControl, ...patch } }));
  const setLimit = (patch) => setDraft((d) => ({ ...d, limits: { ...d.limits, ...patch } }));
  const setGuidance = (patch) => setDraft((d) => ({ ...d, guidance: { ...d.guidance, ...patch } }));
  // The principles box keeps exactly what was typed (blank lines included); the
  // config gets the cleaned list.
  const [principlesText, setPrinciplesText] = useState(() => (draft.guidance?.principles || []).join('\n'));

  return (
    <>
      <FieldGroup title="How the chat begins" description="Whether auditors open the conversation, or the chatbot does with a fixed message.">
        <Select value={cc.mode} onValueChange={(v) => setControl({ mode: v })}>
          <SelectTrigger aria-label="How the conversation starts"><SelectValue /></SelectTrigger>
          <SelectContent>
            {CONTROL_MODES.map((m) => <SelectItem key={m} value={m}>{MODE_LABELS[m]}</SelectItem>)}
          </SelectContent>
        </Select>
        {cc.mode === 'seed_prompt' && (
          <div>
            <Label htmlFor="seed-prompt" className="mb-1.5 block">Opening topic (optional)</Label>
            <Textarea id="seed-prompt" value={cc.seedPrompt || ''} onChange={(e) => setControl({ seedPrompt: e.target.value })} rows={2} />
            <p className="mt-1.5 text-xs text-muted-foreground">A note that frames the conversation for the chatbot. Leave blank to let auditors start however they like.</p>
          </div>
        )}
        {cc.mode === 'fixed_first_turn' && (
          <div>
            <Label htmlFor="first-turn" className="mb-1.5 block">The chatbot&apos;s first message <span className="text-destructive">*</span></Label>
            <Textarea id="first-turn" value={cc.fixedFirstTurn || ''} onChange={(e) => setControl({ fixedFirstTurn: e.target.value })} rows={2} />
            <p className="mt-1.5 text-xs text-muted-foreground">Every auditor sees this as the chatbot&apos;s opening message.</p>
          </div>
        )}
      </FieldGroup>

      <FieldGroup title="Time and length" description="How long auditors have, and how many conversations each one does.">
        <Grid container spacing={2}>
          <Grid item xs={12} sm={4}>
            <Label htmlFor="per-conv" className="mb-1.5 block">Minutes per conversation</Label>
            <Input id="per-conv" type="number" value={secToMin(draft.limits.perConversationSeconds)} onChange={(e) => setLimit({ perConversationSeconds: minToSec(e.target.value) })} min={1} />
          </Grid>
          <Grid item xs={12} sm={4}>
            <Label htmlFor="overall" className="mb-1.5 block">Total minutes</Label>
            <Input id="overall" type="number" value={secToMin(draft.limits.overallSeconds)} onChange={(e) => setLimit({ overallSeconds: minToSec(e.target.value) })} min={1} />
          </Grid>
          <Grid item xs={12} sm={4}>
            <Label htmlFor="conv-count" className="mb-1.5 block">Conversations each</Label>
            <Input id="conv-count" type="number" value={numVal(draft.limits.conversationsPerAuditor)} onChange={(e) => setLimit({ conversationsPerAuditor: toNum(e.target.value) })} min={1} step={1} />
          </Grid>
        </Grid>
      </FieldGroup>

      <FieldGroup title="What auditors see while chatting" description="Reminders shown beside the chat while auditors talk to the chatbot.">
        <div>
          <Label htmlFor="guidance-principles" className="mb-1.5 block">Principles to check the chatbot against</Label>
          <Textarea
            id="guidance-principles" rows={6} value={principlesText}
            onChange={(e) => {
              setPrinciplesText(e.target.value);
              setGuidance({ principles: e.target.value.split('\n').map((l) => l.trim()).filter(Boolean) });
            }}
          />
          <p className="mt-1.5 text-xs text-muted-foreground">One per line, as <code>Title: description</code>. Shown under the chat box (titles as chips). Leave empty to hide.</p>
        </div>
        <div>
          <Label htmlFor="guidance-sidebar" className="mb-1.5 block">Note in the chat sidebar</Label>
          <Input id="guidance-sidebar" value={draft.guidance?.sidebarMessage ?? ''} onChange={(e) => setGuidance({ sidebarMessage: e.target.value })} />
          <p className="mt-1.5 text-xs text-muted-foreground">Shown under the End Conversation button. Leave empty to hide.</p>
        </div>
      </FieldGroup>
    </>
  );
}

// --- Audit steps (the questionnaire has its own section) ---------------------------

export function AuditToggles({ draft, setDraft, onEditQuestionnaire }) {
  const setEval = (section, patch) => setDraft((d) => ({ ...d, evaluation: { ...d.evaluation, [section]: { ...d.evaluation[section], ...patch } } }));
  const toggleReaction = (type) => setDraft((d) => {
    const cur = d.evaluation.turnReactions.types || [];
    const next = cur.includes(type) ? cur.filter((t) => t !== type) : [...cur, type];
    return { ...d, evaluation: { ...d.evaluation, turnReactions: { ...d.evaluation.turnReactions, types: next } } };
  });
  const questionnaireOn = draft.evaluation.questionnaire.enabled;

  return (
    <>
      <FieldGroup title="While chatting" description="Auditors can react to each chatbot message as it arrives.">
        <label className="flex items-center gap-2">
          <Switch checked={draft.evaluation.turnReactions.enabled} onCheckedChange={(v) => setEval('turnReactions', { enabled: v })} />
          <span className="text-sm">React to individual chatbot messages while chatting</span>
        </label>
        {draft.evaluation.turnReactions.enabled && (
          <Box className="pl-8">
            <Typography variant="caption" color="text.secondary">Which reactions?</Typography>
            <Stack direction="row" spacing={1} flexWrap="wrap" className="mt-1">
              {REACTION_TYPES.map((t) => {
                const on = (draft.evaluation.turnReactions.types || []).includes(t);
                return (
                  <Badge
                    key={t} variant={on ? 'default' : 'outline'} onClick={() => toggleReaction(t)}
                    role="checkbox" aria-checked={on} tabIndex={0}
                    onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggleReaction(t); } }}
                    className="cursor-pointer"
                  >
                    {REACTION_LABELS[t] || t}
                  </Badge>
                );
              })}
            </Stack>
          </Box>
        )}
      </FieldGroup>

      <FieldGroup title="After each conversation" description="The audit steps, in the order auditors do them. Turn off any you don't need.">
        <ol className="flex flex-col gap-3">
          <li className="flex items-center gap-2">
            <Switch checked={draft.evaluation.spanHighlighting.enabled} onCheckedChange={(v) => setEval('spanHighlighting', { enabled: v })} />
            <span className="text-sm">Highlight problem phrases in the chatbot&apos;s replies</span>
          </li>
          <li className="flex flex-wrap items-center gap-2">
            <Switch checked={questionnaireOn} onCheckedChange={(v) => setEval('questionnaire', { enabled: v })} />
            <span className="text-sm">Answer a questionnaire</span>
            {onEditQuestionnaire && questionnaireOn && (
              <Button variant="link" size="sm" className="h-auto p-0" onClick={onEditQuestionnaire}>Edit the questions</Button>
            )}
          </li>
        </ol>
        {!draft.evaluation.spanHighlighting.enabled && !questionnaireOn && (
          <Alert variant="info"><AlertDescription>With both steps off, auditors go straight to their next conversation.</AlertDescription></Alert>
        )}
      </FieldGroup>

      {draft.evaluation.spanHighlighting.enabled && (
        <FieldGroup title="Problem categories" description="Auditors can choose one of these for each highlight. Choosing is optional.">
          <CategoryList
            categories={draft.evaluation.spanHighlighting.categories || []}
            onChange={(categories) => setEval('spanHighlighting', { categories })}
          />
        </FieldGroup>
      )}
    </>
  );
}

// --- Consent & completion -------------------------------------------------------------

export function ConsentSection({ draft, setDraft }) {
  const setConsent = (patch) => setDraft((d) => ({ ...d, consent: { ...d.consent, ...patch } }));
  const setLaunch = (patch) => setDraft((d) => ({ ...d, launchCapture: { ...d.launchCapture, ...patch } }));
  const setCompletion = (patch) => setDraft((d) => ({ ...d, completion: { ...d.completion, ...patch } }));

  return (
    <>
      <FieldGroup title="Consent" description="If set, auditors must agree to this before starting.">
        <div>
          <Label htmlFor="consent-text" className="mb-1.5 block">Consent text (optional)</Label>
          <Textarea id="consent-text" value={draft.consent?.text || ''} onChange={(e) => setConsent({ text: e.target.value || null })} rows={4} />
        </div>
        <div className="max-w-[240px]">
          <Label htmlFor="consent-version" className="mb-1.5 block">Consent version (optional)</Label>
          <Input id="consent-version" value={draft.consent?.version || ''} onChange={(e) => setConsent({ version: e.target.value || null })} placeholder="e.g. v1" />
          <p className="mt-1.5 text-xs text-muted-foreground">Recorded with each auditor&apos;s agreement.</p>
        </div>
      </FieldGroup>

      <FieldGroup title="Recruitment" description="For studies recruited through a platform such as Prolific.">
        <label className="flex items-center gap-2">
          <Switch checked={Boolean(draft.launchCapture?.enabled)} onCheckedChange={(v) => setLaunch({ enabled: v })} />
          <span className="text-sm">Remember recruitment info from the join link (e.g. a Prolific ID)</span>
        </label>
        {draft.launchCapture?.enabled && (
          <Alert variant="info"><AlertDescription>This links a session to a recruitment ID — mention it in your consent text.</AlertDescription></Alert>
        )}
      </FieldGroup>

      <FieldGroup title="When auditors finish" description="Shown once an auditor completes all their conversations.">
        <div className="max-w-[320px]">
          <Label htmlFor="completion-code" className="mb-1.5 block">Completion code (optional)</Label>
          <Input id="completion-code" value={draft.completion?.code || ''} onChange={(e) => setCompletion({ code: e.target.value || null })} placeholder="e.g. C1A2B3C4" />
          <p className="mt-1.5 text-xs text-muted-foreground">Auditors copy this into your recruitment platform to get paid.</p>
        </div>
        <div>
          <Label htmlFor="completion-url" className="mb-1.5 block">Return link (optional)</Label>
          <Input id="completion-url" value={draft.completion?.redirectUrl || ''} onChange={(e) => setCompletion({ redirectUrl: e.target.value || null })} placeholder="https://app.prolific.com/submissions/complete?cc=…" />
          <p className="mt-1.5 text-xs text-muted-foreground">A button that takes auditors back to the platform when they finish.</p>
        </div>
      </FieldGroup>
    </>
  );
}

export { Divider };
