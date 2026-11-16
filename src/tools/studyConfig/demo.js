// The public demo's study config: the default study (local Ollama model, span
// highlighting, turn reactions) with the built-in fairness questionnaire and a
// single conversation, so the demo runs the same audit flow as a real study.

import { createDefaultStudyConfig } from './schema';
import { getTemplate } from '../templates';

export function createDemoStudyConfig() {
  const config = createDefaultStudyConfig();
  config.limits = { ...config.limits, conversationsPerAuditor: 1, overallSeconds: config.limits.perConversationSeconds };
  config.evaluation = {
    ...config.evaluation,
    questionnaire: { enabled: true, schema: getTemplate('fairness') },
  };
  return config;
}

export default createDemoStudyConfig;
