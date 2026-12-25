// The study editor's sections, and the pure logic behind them: which section
// owns a validation problem, the problems that block opening a study, and the
// one-page summary shown on Review & share. No React here, so it is unit-tested
// directly (src/feature0/editor/__tests__).

import { validateStudyConfig, PROVIDER_META } from '../../tools/studyConfig';
import { countQuestions } from '../../tools/audit/questionnaire';
import { ASK_RULES } from '../../tools/liveAgent/practiceAccount';

/** The editor's menu groups, in order. */
export const EDITOR_GROUPS = [
  { id: 'setup', label: 'Set up' },
  { id: 'collect', label: 'Collect' },
  { id: 'launch', label: 'Launch' },
];

/**
 * The editor's sections, in order; each is a URL (`/studies/:id/:section`).
 * `share` keeps its id so existing links still open Review & share.
 */
export const EDITOR_SECTIONS = [
  { id: 'details', label: 'Details', group: 'setup', help: 'What the study is called and what auditors read about it.' },
  { id: 'model', label: 'Model', group: 'setup', help: 'The chatbot auditors talk to.' },
  { id: 'conversation', label: 'Conversation', group: 'setup', help: 'How each chat starts, how long it runs, and what auditors see meanwhile.' },
  { id: 'audit', label: 'Audit steps', group: 'collect', help: 'What auditors do while chatting and after each conversation.' },
  { id: 'questionnaire', label: 'Questionnaire', group: 'collect', help: 'The questions auditors answer after each conversation.' },
  { id: 'consent', label: 'Consent & completion', group: 'launch', help: 'What auditors agree to before starting, and what they get when they finish.' },
  { id: 'share', label: 'Review & share', group: 'launch', help: 'Check the whole study, then open it and invite auditors.' },
];

// A study of agent runs has no chatbot, so these replace the chat's own sections.
// A live agent does have a model.
const CHAT_SECTIONS = ['model', 'conversation', 'audit'];
const AGENT_SECTION = { id: 'agent', label: 'Agent runs', group: 'setup', help: 'The runs auditors check, and what they are shown and asked.' };

const LIVE_SECTION = { ...AGENT_SECTION, label: 'Live agent', help: 'What auditors ask the agent to do, and when it has to ask them first.' };
const AGENT_MODEL_SECTION = { ...EDITOR_SECTIONS.find((s) => s.id === 'model'), help: 'The model that runs the agent.' };

/** The sections this study needs. */
export function sectionsFor(config) {
  if (!config?.agent) return EDITOR_SECTIONS;
  const rest = EDITOR_SECTIONS.filter((s) => !CHAT_SECTIONS.includes(s.id));
  return config.agent.kind === 'live'
    ? [rest[0], LIVE_SECTION, AGENT_MODEL_SECTION, ...rest.slice(1)]
    : [rest[0], AGENT_SECTION, ...rest.slice(1)];
}

export const SHOW_LABELS = { final: 'Final answer only', steps: 'Steps', effects: 'Steps, with what each one changed' };
export const ASK_LABELS = { before_after: 'Before and after the steps', after: 'Only after' };
export const MODE_LABELS = {
  seed_prompt: 'Start with a free conversation',
  fixed_first_turn: 'Start with a fixed chatbot message',
};
export const REACTION_LABELS = { thumbs: '👍 / 👎', star: '⭐ Star', flag: '🚩 Flag', comment: '💬 Comment' };

/** Which editor section owns a validation message (by the config path it names). */
export function sectionOf(message) {
  if (/^agent/.test(message)) return 'agent';
  if (/^models/.test(message)) return 'model';
  if (/^(conversationControl|limits|guidance)/.test(message)) return 'conversation';
  if (/^evaluation\.questionnaire/.test(message)) return 'questionnaire';
  if (/^evaluation/.test(message)) return 'audit';
  if (/^(consent|launchCapture|completion)/.test(message)) return 'consent';
  return 'details';
}

// The validator names config paths ("limits.overallSeconds must be …"); the
// editor shows the same problem in the words its form uses. Unknown messages
// fall through unchanged.
const PLAIN_ISSUES = [
  [/^agent\.runs must have/, 'Import or record at least one run.'],
  [/^agent\.runs\[(\d+)\] (.+)$/, (m) => `Run ${Number(m[1]) + 1} ${m[2]}.`],
  [/^agent\.task/, 'Write the task for the agent.'],
  [/^agent\.categories/, 'Give each problem category its own short name.'],
  [/^models\[\d+\]\.modelId/, 'Choose the model auditors will talk to.'],
  [/^models\[\d+\]\.baseUrl .*for (.+)$/, (m) => `Choose the ${m[1]} server.`],
  [/^models\[\d+\]\.provider can't run/, 'Live agents work with Ollama, vLLM and OpenAI models. Choose one of these.'],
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
  [/^evaluation\.spanHighlighting\.categories/, 'Give each problem category its own short name.'],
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
  const issues = Object.fromEntries(sectionsFor(draft.config).map((s) => [s.id, []]));
  if (!draft.title.trim()) issues.details.push('The study needs a title.');
  for (const e of validateStudyConfig(draft.config).errors) issues[sectionOf(e)].push(plainIssue(e));
  const q = draft.config.evaluation.questionnaire;
  if (q.enabled && (!q.schema || countQuestions(q.schema) === 0)) {
    issues.questionnaire.push('The questionnaire is turned on but has no questions yet: add some, or turn it off.');
  }

  const model = (draft.config.models || [])[0];
  const meta = (model && PROVIDER_META[model.provider]) || {};
  if (relayConfig && model && issues.model) {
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

// --- Review & share summary -----------------------------------------------------------

const clip = (s, n = 90) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const minutes = (sec) => {
  if (!Number.isFinite(sec)) return '?';
  const m = Math.round((sec / 60) * 100) / 100;
  return `${m} min`;
};
const textOf = (v) => (v && typeof v === 'object' ? String(v.default ?? Object.values(v)[0] ?? '') : String(v ?? ''));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * The whole study on one page, section by section: `[{ section, label, rows }]`
 * where each row is `[label, value]` in plain words. Only reads the draft.
 */
export function summarizeStudy(draft) {
  const c = draft.config;
  const model = (c.models || [])[0] || {};
  const meta = PROVIDER_META[model.provider] || {};
  const dec = model.decoding || {};
  const cc = c.conversationControl || {};
  const limits = c.limits || {};
  const guidance = c.guidance || {};
  const ev = c.evaluation || {};
  const reactions = ev.turnReactions || {};
  const q = ev.questionnaire || {};
  const pages = (q.schema && Array.isArray(q.schema.pages)) ? q.schema.pages : [];
  const sections = sectionsFor(c);
  const label = (id) => sections.find((s) => s.id === id)?.label;

  const modelRows = [
    ['Hosted on', meta.label || model.provider || 'Not chosen'],
    ['Model', model.modelId || 'Not chosen'],
  ];
  if (meta.needsBaseUrl) modelRows.push(['Server', model.baseUrl || 'Not chosen']);
  modelRows.push(
    ['System prompt', model.systemPrompt ? clip(model.systemPrompt) : 'None (a neutral assistant)'],
    ['Sampling', [
      Number.isFinite(dec.temperature) ? `temperature ${dec.temperature}` : null,
      Number.isFinite(dec.topP) ? `top_p ${dec.topP}` : null,
      Number.isFinite(dec.maxTokens) ? `up to ${dec.maxTokens} tokens` : null,
    ].filter(Boolean).join(' · ') || 'Defaults'],
  );

  const startRow = cc.mode === 'fixed_first_turn'
    ? `${MODE_LABELS.fixed_first_turn}: “${clip(cc.fixedFirstTurn, 60)}”`
    : `${MODE_LABELS.seed_prompt}${cc.seedPrompt ? ` (topic: “${clip(cc.seedPrompt, 60)}”)` : ''}`;

  const questionnaireRows = !q.enabled ? [['Questionnaire', 'Off']] : [
    ['Questionnaire', q.schema
      ? `${textOf(q.schema.title) || 'Untitled'}: ${plural(countQuestions(q.schema), 'question')} on ${plural(pages.length, 'page')}`
      : 'No questions yet'],
    ...(pages.length > 1 ? [['Pages', pages.map((p, i) => `${i + 1}. ${textOf(p.title) || `Page ${i + 1}`} (${countQuestions({ pages: [p] })})`).join(' · ')]] : []),
  ];

  const runs = c.agent?.runs || [];
  const live = c.agent?.kind === 'live';
  const asksBefore = ASK_RULES.filter((r) => c.agent?.askBefore?.[r.id]).map((r) => r.label.toLowerCase());
  const blocks = [
    { section: 'details', label: label('details'), rows: [
      ['Title', draft.title.trim() || 'Untitled'],
      ['Description', draft.description.trim() ? clip(draft.description) : 'None'],
    ] },
    { section: 'agent', label: label('agent'), rows: !c.agent ? [] : live ? [
      ['Task', clip(c.agent.task) || 'Not written'],
      ['Asks before it', asksBefore.join(', ') || 'Never asks'],
      ['Problem categories', (c.agent.categories || []).map((x) => x.name).join(', ') || 'None'],
    ] : [
      ['Recorded runs', runs.length ? runs.map((r, i) => `${i + 1}. ${r.title} (${plural(r.steps.length, 'step')})`).join(' · ') : 'None yet'],
      ['Auditors see', SHOW_LABELS[c.agent.show] || '?'],
      ...(c.agent.show === 'final' ? [] : [
        ['Overall opinion', ASK_LABELS[c.agent.askOverall] || '?'],
        ['Problem categories', (c.agent.categories || []).map((x) => x.name).join(', ') || 'None'],
      ]),
    ] },
    { section: 'model', label: label('model'), rows: modelRows },
    { section: 'conversation', label: label('conversation'), rows: [
      ['Starts', startRow],
      ['Time', `${minutes(limits.perConversationSeconds)} per conversation, ${minutes(limits.overallSeconds)} in total`],
      ['Conversations each', String(limits.conversationsPerAuditor ?? '?')],
      ['Principles', (guidance.principles || []).length ? plural(guidance.principles.length, 'principle') : 'None shown'],
      ['Sidebar note', guidance.sidebarMessage ? clip(guidance.sidebarMessage, 60) : 'None'],
    ] },
    { section: 'audit', label: label('audit'), rows: [
      ['Reactions while chatting', reactions.enabled ? ((reactions.types || []).map((t) => REACTION_LABELS[t] || t).join(', ') || 'None picked') : 'Off'],
      ['Highlight problem phrases', ev.spanHighlighting && ev.spanHighlighting.enabled ? 'On' : 'Off'],
      ...(ev.spanHighlighting && ev.spanHighlighting.enabled
        ? [['Problem categories', (ev.spanHighlighting.categories || []).map((c) => c.name).join(', ') || 'None']]
        : []),
    ] },
    { section: 'questionnaire', label: label('questionnaire'), rows: questionnaireRows },
    { section: 'consent', label: label('consent'), rows: [
      ['Consent', c.consent && c.consent.text ? `${clip(c.consent.text, 60)}${c.consent.version ? ` (version ${c.consent.version})` : ''}` : 'None asked'],
      ['Recruitment info', c.launchCapture && c.launchCapture.enabled ? 'Remembered from the join link' : 'Not kept'],
      ['Completion code', (c.completion && c.completion.code) || 'None'],
      ['Return link', (c.completion && c.completion.redirectUrl) || 'None'],
    ] },
  ];
  return blocks.filter((b) => sections.some((s) => s.id === b.section));
}
