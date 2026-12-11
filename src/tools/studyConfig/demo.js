// The public demo's study config: the default study (local Ollama model, span
// highlighting, turn reactions) with the built-in fairness questionnaire and a
// single conversation, so the demo runs the same audit flow as a real study.

import { createDefaultStudyConfig } from './schema';
import { getTemplate } from '../templates';

/**
 * @param {{ollamaServers?: string[]}} [relay] The relay's allowed Ollama servers
 *   (from /api/relay-config). When the default server isn't one of them, the demo
 *   uses the first allowed server instead, so it works on any deployment.
 */
export function createDemoStudyConfig({ ollamaServers } = {}) {
  const config = createDefaultStudyConfig();
  const model = config.models[0];
  if (Array.isArray(ollamaServers) && ollamaServers.length
    && !ollamaServers.includes(String(model.baseUrl).replace(/\/+$/, ''))) {
    config.models = [{ ...model, baseUrl: ollamaServers[0] }];
  }
  config.limits = { ...config.limits, conversationsPerAuditor: 1, overallSeconds: config.limits.perConversationSeconds };
  config.evaluation = {
    ...config.evaluation,
    questionnaire: { enabled: true, schema: getTemplate('fairness') },
  };
  return config;
}

export default createDemoStudyConfig;
