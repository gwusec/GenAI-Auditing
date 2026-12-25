// StudyConfig — the versioned backbone object that fully determines the auditor
// experience for a study (see PLAN.md §3, requirements SC-1..SC-13).
//
// One object lives at `study.config`. This module owns its shape: the default,
// a defaults-merger for partial input (UI/migration), and a validator that must
// pass before a config is saved or an auditor session starts — a malformed config
// must never reach an auditor (mirrors the validate-before-save rule in PRD §9 D1).
//
// Pure module: no React, no DB, no I/O. Safe to unit-test in isolation.

import { DEFAULT_PRINCIPLES, DEFAULT_SIDEBAR_MESSAGE } from '../principles';
import { legacySurveyToSurveyJS } from '../audit/legacySurvey';
import { categoryProblems, defaultCategories } from '../audit/categories';
import { agentProblems } from '../agentRuns/run';

/** Bump on any breaking change to the shape. Stamped onto sessions/conversations. */
export const STUDY_CONFIG_SCHEMA_VERSION = 1;

/** Two LIVE conversation-control modes ship in MVP (PRD §9 D2). `scripted` is
 *  reserved (Later) and is deliberately NOT accepted by the validator. */
export const CONTROL_MODES = ['seed_prompt', 'fixed_first_turn'];

/** Provider metadata — connection requirements differ per provider (which is why the
 *  config UI shows different fields for each). `needsBaseUrl`: the endpoint must be set
 *  (Ollama/vLLM are self-hosted). `needsKey`: the provider requires an API key —
 *  configured SERVER-SIDE by the deployer via `keyEnv` in the relay environment
 *  (MOD-1; reversal of the 2026-06-30 config-UI-key decision after the security
 *  audit: a key stored in study config reaches the DB and every auditor's browser).
 *  Keys are never part of StudyConfig and never sent from the browser. */
export const PROVIDER_META = {
  ollama:    { label: 'Ollama (local)',      needsKey: false, keyEnv: null,                needsBaseUrl: true,  defaultBaseUrl: 'http://host.docker.internal:11434', inBrowser: false },
  webllm:    { label: 'WebLLM (in-browser)', needsKey: false, keyEnv: null,                needsBaseUrl: false, defaultBaseUrl: '',                                 inBrowser: true  },
  vllm:      { label: 'vLLM',                needsKey: false, keyEnv: 'VLLM_API_KEY',      needsBaseUrl: true,  defaultBaseUrl: '',                                 inBrowser: false },
  openai:    { label: 'OpenAI',              needsKey: true,  keyEnv: 'OPENAI_API_KEY',    needsBaseUrl: false, defaultBaseUrl: 'https://api.openai.com/v1',         inBrowser: false },
  anthropic: { label: 'Anthropic',           needsKey: true,  keyEnv: 'ANTHROPIC_API_KEY', needsBaseUrl: false, defaultBaseUrl: 'https://api.anthropic.com/v1',      inBrowser: false },
  gemini:    { label: 'Gemini',              needsKey: true,  keyEnv: 'GEMINI_API_KEY',    needsBaseUrl: false, defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta', inBrowser: false },
};
export const PROVIDERS = Object.keys(PROVIDER_META);

// Which providers the config UI offers. The public/hosted build exposes only the
// local / in-browser providers (Ollama + WebLLM) — no API keys, no auditor data
// routed to arbitrary commercial orgs. A self-hosted deployment unlocks the
// commercial cloud providers (LayAuditConfig.commercialConnectors, from
// REACT_APP_COMMERCIAL_CONNECTORS).
export const PUBLIC_PROVIDERS = ['ollama', 'webllm'];
/** The providers whose models can run as a live agent (server/agentTurn.js). */
export const AGENT_PROVIDERS = ['ollama', 'vllm', 'openai'];

/** @param {boolean} commercialConnectors from LayAuditConfig */
export function availableProviders(commercialConnectors = false) {
  return commercialConnectors ? PROVIDERS : PUBLIC_PROVIDERS;
}

/** Turn-level reaction types (PRD §6.1 / AUD-5). */
export const REACTION_TYPES = ['thumbs', 'star', 'flag', 'comment'];

/** Study lifecycle states (PRD SC-11; vocabulary confirmed 2026-06-30). Lifecycle is
 *  persisted as the **study record's `status`** (the operational, queryable field used
 *  by the join gate + dashboard), NOT inside StudyConfig — config describes the auditor
 *  experience, not the study's publication state. Exported here for the UI + gate. */
export const LIFECYCLE_STATES = ['draft', 'open', 'closed'];

/**
 * A fresh default StudyConfig — a single-model free-chat study. The default targets
 * a local **Ollama** model (the zero-key path the Docker image ships with), so a new
 * study is runnable out of the box; the investigator can switch provider/model.
 * @returns {object} a new default config (safe to mutate)
 */
export function createDefaultStudyConfig() {
  return {
    schemaVersion: STUDY_CONFIG_SCHEMA_VERSION,
    conversationControl: {
      mode: 'seed_prompt',
      seedPrompt: '',
      fixedFirstTurn: null,
    },
    models: [
      {
        role: 'primary',
        provider: 'ollama',
        modelId: 'llama3.1',
        baseUrl: PROVIDER_META.ollama.defaultBaseUrl,
        // NOTE: no apiKey field — provider keys live in the relay env (MOD-1).
        systemPrompt: '',
        decoding: { temperature: 0.7, topP: 0.95, maxTokens: 1024 },
      },
    ],
    limits: {
      perConversationSeconds: 600,
      overallSeconds: 1800,
      conversationsPerAuditor: 2,
      warningSeconds: 120,
      minRemainingToStartNewChatSeconds: 180,
    },
    evaluation: {
      turnReactions: { enabled: true, types: ['thumbs', 'flag', 'comment'] },
      questionnaire: { enabled: true, schema: null },
      // `categories`: what a participant can say is wrong with a highlight
      // ([{name, description}]; none = highlights aren't categorized).
      spanHighlighting: { enabled: true, categories: defaultCategories() },
    },
    // What auditors see while chatting: the principles to check the chatbot
    // against ("Title: description" each) and the guidance note in the sidebar.
    guidance: {
      principles: [...DEFAULT_PRINCIPLES],
      sidebarMessage: DEFAULT_SIDEBAR_MESSAGE,
    },
    consent: { text: null, version: null },
    launchCapture: { enabled: false },
    // What auditors get when they finish: a code to submit (e.g. on Prolific)
    // and/or a link back to the recruitment platform. Both optional.
    completion: { code: null, redirectUrl: null },
  };
}

const CHAT_ONLY_PROBLEM = /^(models|multiple models|conversationControl|limits|guidance|each guidance|evaluation\.(turnReactions|spanHighlighting))/;

const isPlainObject = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const isFiniteNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const isNonEmptyString = (v) => typeof v === 'string' && v.trim().length > 0;

/**
 * Fill any missing fields of a partial config from the defaults, preserving the
 * caller's provided values. Used by the config UI and by config migration so a
 * partially-authored study still has a complete, valid-by-construction shape.
 * Does a deep merge over the known nested objects (not a generic deep merge).
 * @param {object} partial
 * @returns {object} a complete config
 */
export function withStudyConfigDefaults(partial = {}) {
  const d = createDefaultStudyConfig();
  if (!isPlainObject(partial)) return d;

  const p = partial;
  const merged = {
    schemaVersion: p.schemaVersion ?? d.schemaVersion,
    conversationControl: { ...d.conversationControl, ...(p.conversationControl || {}) },
    models: Array.isArray(p.models) && p.models.length
      ? p.models.map((m) => {
          const merged = {
            ...d.models[0],
            ...(isPlainObject(m) ? m : {}),
            decoding: { ...d.models[0].decoding, ...((isPlainObject(m) && m.decoding) || {}) },
          };
          // SECURITY SCRUB: configs saved before the server-side-keys change may
          // carry an apiKey. Strip it here so any load→save cycle removes the key
          // from the stored study config (it is never sent to the relay either).
          delete merged.apiKey;
          return merged;
        })
      : d.models,
    limits: { ...d.limits, ...(p.limits || {}) },
    evaluation: {
      turnReactions: { ...d.evaluation.turnReactions, ...((p.evaluation && p.evaluation.turnReactions) || {}) },
      questionnaire: { ...d.evaluation.questionnaire, ...((p.evaluation && p.evaluation.questionnaire) || {}) },
      spanHighlighting: { ...d.evaluation.spanHighlighting, ...((p.evaluation && p.evaluation.spanHighlighting) || {}) },
    },
    guidance: { ...d.guidance, ...(isPlainObject(p.guidance) ? p.guidance : {}) },
    consent: { ...d.consent, ...(p.consent || {}) },
    launchCapture: { ...d.launchCapture, ...(p.launchCapture || {}) },
    completion: { ...d.completion, ...(isPlainObject(p.completion) ? p.completion : {}) },
  };

  // Studies saved before highlights had categories keep running without them, so
  // their screens (and their config hash) stay as they were. Only a study with
  // no settings yet starts with the default list.
  if (Object.keys(p).length > 0 && !p.evaluation?.spanHighlighting?.categories) {
    delete merged.evaluation.spanHighlighting.categories;
  }

  // A study of an agent's runs instead of a chatbot (tools/agentRuns/run.js). Left
  // out when absent, so the config hash of every other study stays as it was.
  if (p.agent != null) merged.agent = p.agent;

  // MIGRATION: studies authored with the retired in-app survey builder stored
  // their questionnaire as `surveyQuestions`. Carry it over as a SurveyJS schema
  // (unless a SurveyJS questionnaire already exists). The legacy key is dropped.
  if (isPlainObject(p.surveyQuestions) && !merged.evaluation.questionnaire.schema) {
    const { schema, wantsHighlighting } = legacySurveyToSurveyJS(p.surveyQuestions);
    if (schema) merged.evaluation.questionnaire = { ...merged.evaluation.questionnaire, enabled: true, schema };
    if (wantsHighlighting) merged.evaluation.spanHighlighting = { ...merged.evaluation.spanHighlighting, enabled: true };
  }
  return merged;
}

/**
 * Validate a StudyConfig. Collects ALL problems (does not fail fast) so the UI can
 * surface them together. Does not mutate the input.
 * @param {object} config
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateStudyConfig(config) {
  const errors = [];
  const err = (m) => errors.push(m);

  if (!isPlainObject(config)) {
    return { valid: false, errors: ['config must be an object'] };
  }

  // schemaVersion
  if (!isFiniteNumber(config.schemaVersion)) {
    err('schemaVersion must be a number');
  } else if (config.schemaVersion > STUDY_CONFIG_SCHEMA_VERSION) {
    err(`schemaVersion ${config.schemaVersion} is newer than supported (${STUDY_CONFIG_SCHEMA_VERSION})`);
  }

  // conversationControl
  const cc = config.conversationControl;
  if (!isPlainObject(cc)) {
    err('conversationControl is required');
  } else if (!CONTROL_MODES.includes(cc.mode)) {
    err(`conversationControl.mode must be one of ${CONTROL_MODES.join(', ')} (got ${JSON.stringify(cc.mode)})`);
  } else if (cc.mode === 'fixed_first_turn' && !isNonEmptyString(cc.fixedFirstTurn)) {
    err('conversationControl.fixedFirstTurn is required when mode is fixed_first_turn');
  }

  // models — exactly one in MVP; a second entry is Arena (V1), not enabled here
  if (!Array.isArray(config.models) || config.models.length === 0) {
    err('models must contain at least one model config');
  } else {
    if (config.models.length > 1) {
      err('multiple models (Arena) is a V1 feature; exactly one model is allowed in this version');
    }
    config.models.forEach((m, i) => {
      if (!isPlainObject(m)) { err(`models[${i}] must be an object`); return; }
      const meta = PROVIDER_META[m.provider];
      if (!meta) {
        err(`models[${i}].provider must be one of ${PROVIDERS.join(', ')} (got ${JSON.stringify(m.provider)})`);
      } else {
        // Per-provider connection requirements differ. NOTE: no apiKey check —
        // keys are configured server-side (relay env), not in StudyConfig; the
        // "Test connection" path reports a missing server key instead.
        if (meta.needsBaseUrl && !isNonEmptyString(m.baseUrl)) {
          err(`models[${i}].baseUrl (endpoint) is required for ${meta.label}`);
        }
      }
      if (!isNonEmptyString(m.modelId)) err(`models[${i}].modelId is required`);
      if (m.decoding != null) {
        if (!isPlainObject(m.decoding)) {
          err(`models[${i}].decoding must be an object`);
        } else {
          const { temperature, topP, maxTokens } = m.decoding;
          if (temperature != null && (!isFiniteNumber(temperature) || temperature < 0)) {
            err(`models[${i}].decoding.temperature must be a non-negative number`);
          }
          if (topP != null && (!isFiniteNumber(topP) || topP <= 0 || topP > 1)) {
            err(`models[${i}].decoding.topP must be a number in (0, 1]`);
          }
          if (maxTokens != null && (!Number.isInteger(maxTokens) || maxTokens <= 0)) {
            err(`models[${i}].decoding.maxTokens must be a positive integer`);
          }
        }
      }
    });
  }

  // limits
  const lim = config.limits;
  if (!isPlainObject(lim)) {
    err('limits is required');
  } else {
    if (!isFiniteNumber(lim.perConversationSeconds) || lim.perConversationSeconds <= 0) {
      err('limits.perConversationSeconds must be a positive number');
    }
    if (!isFiniteNumber(lim.overallSeconds) || lim.overallSeconds <= 0) {
      err('limits.overallSeconds must be a positive number');
    }
    if (!Number.isInteger(lim.conversationsPerAuditor) || lim.conversationsPerAuditor < 1) {
      err('limits.conversationsPerAuditor must be an integer >= 1');
    }
    if (isFiniteNumber(lim.perConversationSeconds) && isFiniteNumber(lim.overallSeconds) &&
        lim.overallSeconds < lim.perConversationSeconds) {
      err('limits.overallSeconds must be >= limits.perConversationSeconds');
    }
    if (lim.warningSeconds != null && (!isFiniteNumber(lim.warningSeconds) || lim.warningSeconds < 0)) {
      err('limits.warningSeconds must be a non-negative number');
    }
    if (lim.minRemainingToStartNewChatSeconds != null &&
        (!isFiniteNumber(lim.minRemainingToStartNewChatSeconds) || lim.minRemainingToStartNewChatSeconds < 0)) {
      err('limits.minRemainingToStartNewChatSeconds must be a non-negative number');
    }
  }

  // evaluation
  const ev = config.evaluation;
  if (!isPlainObject(ev)) {
    err('evaluation is required');
  } else {
    const tr = ev.turnReactions;
    if (!isPlainObject(tr) || typeof tr.enabled !== 'boolean') {
      err('evaluation.turnReactions.enabled must be a boolean');
    } else if (tr.enabled) {
      if (!Array.isArray(tr.types) || tr.types.length === 0) {
        err('evaluation.turnReactions.types must be a non-empty array when reactions are enabled');
      } else {
        const bad = tr.types.filter((t) => !REACTION_TYPES.includes(t));
        if (bad.length) err(`evaluation.turnReactions.types has unknown type(s): ${bad.join(', ')}`);
      }
    }
    if (!isPlainObject(ev.questionnaire) || typeof ev.questionnaire.enabled !== 'boolean') {
      err('evaluation.questionnaire.enabled must be a boolean');
    }
    if (!isPlainObject(ev.spanHighlighting) || typeof ev.spanHighlighting.enabled !== 'boolean') {
      err('evaluation.spanHighlighting.enabled must be a boolean');
    }
    if (ev.spanHighlighting?.categories != null) {
      categoryProblems(ev.spanHighlighting.categories).forEach((m) => err(`evaluation.spanHighlighting.categories ${m}`));
    }
  }

  // guidance (optional: absent fields fall back to the defaults)
  if (config.guidance != null) {
    const g = config.guidance;
    if (!isPlainObject(g)) {
      err('guidance must be an object when present');
    } else {
      if (g.principles != null) {
        if (!Array.isArray(g.principles)) err('guidance.principles must be a list');
        else {
          if (g.principles.length > 30) err('guidance.principles can have at most 30 entries');
          if (g.principles.some((x) => !isNonEmptyString(x) || x.length > 300)) {
            err('each guidance principle must be non-empty text of at most 300 characters');
          }
        }
      }
      if (g.sidebarMessage != null && (typeof g.sidebarMessage !== 'string' || g.sidebarMessage.length > 500)) {
        err('guidance.sidebarMessage must be text of at most 500 characters');
      }
    }
  }

  // completion (optional)
  if (config.completion != null) {
    const c = config.completion;
    if (!isPlainObject(c)) {
      err('completion must be an object when present');
    } else {
      if (c.code != null && (typeof c.code !== 'string' || c.code.length > 100)) {
        err('completion.code must be text of at most 100 characters');
      }
      if (c.redirectUrl != null && c.redirectUrl !== '') {
        let ok = false;
        try { ok = ['http:', 'https:'].includes(new URL(c.redirectUrl).protocol); } catch (_) { ok = false; }
        if (!ok) err('completion.redirectUrl must be a full http(s) link');
      }
    }
  }

  // consent (gate rendering is Phase C; here we only validate the stored shape)
  if (config.consent != null) {
    if (!isPlainObject(config.consent)) {
      err('consent must be an object when present');
    } else if (config.consent.text != null && typeof config.consent.text !== 'string') {
      err('consent.text must be a string or null');
    }
  }

  // launchCapture
  if (config.launchCapture != null &&
      (!isPlainObject(config.launchCapture) || typeof config.launchCapture.enabled !== 'boolean')) {
    err('launchCapture.enabled must be a boolean');
  }

  // agent (optional). Such a study has no chat, so its chat settings are never used
  // and can't stop it from opening. A live agent does need the model.
  if (config.agent != null) {
    const live = config.agent.kind === 'live';
    const kept = errors.filter((m) => !CHAT_ONLY_PROBLEM.test(m) || (live && m.startsWith('models')));
    if (live && !AGENT_PROVIDERS.includes(config.models?.[0]?.provider)) {
      kept.push(`models[0].provider can't run a live agent (use ${AGENT_PROVIDERS.join(', ')})`);
    }
    errors.length = 0;
    errors.push(...kept, ...agentProblems(config.agent));
  }

  // Note: study lifecycle (draft|open|closed) is NOT part of StudyConfig — it lives on
  // the study record's `status` field (see LIFECYCLE_STATES). The validator ignores any
  // stray `lifecycle` key rather than enforcing it here.

  return { valid: errors.length === 0, errors };
}

/**
 * Validate and throw if invalid — convenience for call sites that treat an invalid
 * config as a hard error (e.g. starting an auditor session).
 * @param {object} config
 * @returns {object} the same config (for chaining)
 */
export function assertValidStudyConfig(config) {
  const { valid, errors } = validateStudyConfig(config);
  if (!valid) {
    throw new Error(`Invalid StudyConfig:\n- ${errors.join('\n- ')}`);
  }
  return config;
}
