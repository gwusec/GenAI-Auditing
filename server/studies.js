// Study settings for the relay (Supabase backend).
//
// A participant's browser says which study it is in, not which model or
// instructions to use: the relay looks those up itself, with the service-role key,
// and checks that the caller is a member and that the study is open.

const { RelayError } = require('./providers');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isStudyId = (id) => typeof id === 'string' && UUID.test(id);

// The parts of src/tools/studyConfig (modelToRelay, effectiveSystemPrompt and the
// defaults they rely on) that the relay needs; __tests__/studyRelay.test.js checks
// that both give the same result.
const DEFAULT_DECODING = { temperature: 0.7, topP: 0.95, maxTokens: 1024 };
const DEFAULT_MODEL = { provider: 'ollama', modelId: 'llama3.1' };

function relayForConfig(config) {
  const cfg = config || {};
  const model = (Array.isArray(cfg.models) && cfg.models[0]) || DEFAULT_MODEL;
  const control = cfg.conversationControl || {};
  // An agent has no chat to start.
  const seed = !cfg.agent && (control.mode || 'seed_prompt') === 'seed_prompt' ? String(control.seedPrompt || '').trim() : '';
  const systemPrompt = [String(model.systemPrompt || '').trim(), seed].filter(Boolean).join('\n\n');
  const decoding = { ...DEFAULT_DECODING, ...(model.decoding || {}) };
  const agent = cfg.agent ? { agent: cfg.agent.kind } : {};
  if (model.provider === 'webllm') return { backend: 'webllm', ...agent };
  if (model.provider === 'ollama') {
    return { backend: 'ollama', ollamaUrl: model.baseUrl, ollamaModel: model.modelId, decoding, systemPrompt, ...agent };
  }
  return { backend: 'api', provider: model.provider, model: model.modelId, baseUrl: model.baseUrl, decoding, systemPrompt, ...agent };
}

/** @returns {{relayFor: (studyId: string, userId: string) => Promise<object>}|null} null without a service-role key */
function createStudyLookup(authConfig, { fetchImpl = globalThis.fetch, timeoutMs = 5000 } = {}) {
  if (!authConfig || !authConfig.serviceRoleKey) return null;
  const key = authConfig.serviceRoleKey;

  async function relayFor(studyId, userId) {
    const query = new URLSearchParams({
      select: 'config,status,owner_id,study_members(role)',
      id: `eq.${studyId}`,
      'study_members.user_id': `eq.${userId}`,
    });
    let rows;
    try {
      const res = await fetchImpl(`${authConfig.url}/rest/v1/studies?${query}`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      rows = await res.json();
    } catch (err) {
      console.error('[relay] could not load the study settings:', err && err.message);
      throw new RelayError(503, "The study's settings couldn't be loaded. Please try again.");
    }
    const study = rows && rows[0];
    const roles = study ? (study.study_members || []).map((m) => m.role) : [];
    const investigator = Boolean(study) && (study.owner_id === userId || roles.includes('investigator'));
    if (!investigator && !roles.includes('auditor')) throw new RelayError(403, "You haven't joined this study.");
    if (!investigator && study.status !== 'open') throw new RelayError(403, 'This study is closed.');
    return relayForConfig(study.config);
  }

  return { relayFor };
}

module.exports = { createStudyLookup, relayForConfig, isStudyId };
