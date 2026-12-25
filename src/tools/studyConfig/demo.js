// The public demo's study config: the default study (span highlighting, turn
// reactions) with the built-in fairness questionnaire and a single conversation,
// so the demo runs the same audit flow as a real study.
//
// Its model depends on the deployment. When the relay offers the demo a model of its
// own (DEMO_OLLAMA_MODEL), everyone chats with that one. Otherwise, when the visitor can see an Ollama server
// on the relay, the demo chats through it. Otherwise (a hosted site with no model
// server, or a Supabase site where only investigators can read the relay's
// settings) it runs a small model in the visitor's browser with WebLLM, which
// never calls the relay and so needs no sign-in.

import { createDefaultStudyConfig } from './schema';
import { getTemplate } from '../templates';

// Small enough to download quickly on a first visit (about 0.9 GB of GPU memory).
export const DEMO_WEBLLM_MODEL = 'Llama-3.2-1B-Instruct-q4f16_1-MLC';
// What a first visit downloads (the files in the model's Hugging Face repository).
export const DEMO_WEBLLM_DOWNLOAD = 'about 700 MB';

/**
 * @param {{serverModel?: string|null, relayUrl?: string, ollamaServers?: string[]}} [relay]
 *   `serverModel` is the model the relay offers the demo. `ollamaServers` are the
 *   relay's allowed Ollama servers (from /api/relay-config), or nothing when they
 *   can't be read. With servers, the demo uses the default server if it's allowed,
 *   else the first allowed one; with none, it uses WebLLM.
 */
export function createDemoStudyConfig({ serverModel = null, relayUrl = '', ollamaServers } = {}) {
  const config = createDefaultStudyConfig();
  const model = config.models[0];
  const servers = Array.isArray(ollamaServers) ? ollamaServers : [];
  if (serverModel) {
    // The relay picks the server and the reply length; this is what gets recorded.
    config.models = [{
      ...model,
      provider: 'ollama',
      modelId: serverModel,
      baseUrl: relayUrl || model.baseUrl,
      decoding: { ...model.decoding, maxTokens: 512 },
    }];
  } else if (servers.length === 0) {
    // The 1B model's context window is 4,096 tokens; shorter replies leave room
    // for a longer conversation.
    config.models = [{
      ...model,
      provider: 'webllm',
      modelId: DEMO_WEBLLM_MODEL,
      baseUrl: '',
      decoding: { ...model.decoding, maxTokens: 512 },
    }];
  } else if (!servers.includes(String(model.baseUrl).replace(/\/+$/, ''))) {
    config.models = [{ ...model, baseUrl: servers[0] }];
  }
  config.limits = { ...config.limits, conversationsPerAuditor: 1, overallSeconds: config.limits.perConversationSeconds };
  config.evaluation = {
    ...config.evaluation,
    questionnaire: { enabled: true, schema: getTemplate('fairness') },
  };
  return config;
}

export default createDemoStudyConfig;
