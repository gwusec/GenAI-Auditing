// Model-provider calls for the relay.
//
// resolveTarget() turns a request's `relay` description into a concrete target,
// choosing the server ONLY from the operator's configuration (config.js):
// cloud providers use their configured base URL, Ollama/vLLM servers must be on
// OLLAMA_URLS / VLLM_URLS. The rest of this file builds each provider's request
// and reads its reply, streamed or not.

const axios = require('axios');
const { StringDecoder } = require('string_decoder');
const { normalizeServerUrl } = require('./config');

// Never follow redirects: a configured model server has no reason to redirect,
// and following one could carry the API-key header to a different host.
const http = axios.create({ maxRedirects: 0 });

const CLOUD_PROVIDERS = ['openai', 'anthropic', 'gemini', 'cohere'];
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:@+/-]{0,199}$/;

/** An error with an HTTP status and a message that is safe to show the user. */
class RelayError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'RelayError';
    this.status = status;
  }
}

function checkModelId(model, { allowSlash = true } = {}) {
  if (typeof model !== 'string' || !MODEL_ID.test(model) || model.includes('..') || (!allowSlash && model.includes('/'))) {
    throw new RelayError(400, 'That model name contains characters the relay does not accept.');
  }
  return model;
}

function shown(value) {
  return String(value).slice(0, 120);
}

function pickServer(list, requested, { what, envVar }) {
  if (list.length === 0) throw new RelayError(400, `No ${what} server is configured on this relay. Ask whoever runs LayAudit to set ${envVar}.`);
  if (requested === undefined || requested === null || requested === '') return list[0];
  const url = normalizeServerUrl(requested);
  if (!url || !list.includes(url)) {
    throw new RelayError(400, `The ${what} server "${shown(requested)}" isn't on this relay's allowed list. `
      + `Ask whoever runs LayAudit to add it to ${envVar}.`);
  }
  return url;
}

const pickOllamaServer = (config, requested) =>
  pickServer(config.ollamaUrls, requested, { what: 'Ollama', envVar: 'OLLAMA_URLS' });
const pickVllmServer = (config, requested) =>
  pickServer(config.vllmUrls, requested, { what: 'vLLM', envVar: 'VLLM_URLS' });

/**
 * @returns {{kind:'ollama', url:string, model:string}
 *         | {kind:'api', format:string, provider:string, baseUrl:string, apiKey:string, model:string}}
 * @throws {RelayError}
 */
function resolveTarget(relay, config, { requireModel = true } = {}) {
  if (!relay || typeof relay !== 'object') throw new RelayError(400, 'Missing relay configuration.');

  if (relay.backend === 'ollama') {
    const model = checkModelId(relay.ollamaModel || 'llama3.1');
    return { kind: 'ollama', url: pickOllamaServer(config, relay.ollamaUrl), model };
  }

  if (relay.backend === 'api') {
    const { provider, model } = relay;
    if (!model && requireModel) throw new RelayError(400, 'No model id provided.');
    if (provider === 'vllm') {
      return {
        kind: 'api', format: 'openai', provider: 'vllm',
        baseUrl: pickVllmServer(config, relay.baseUrl), apiKey: config.vllmApiKey, model: model ? checkModelId(model) : null,
      };
    }
    if (!CLOUD_PROVIDERS.includes(provider)) throw new RelayError(400, `Unsupported provider: ${shown(provider)}`);
    if (model) checkModelId(model, { allowSlash: provider !== 'gemini' });
    const p = config.providers[provider];
    // A browser-supplied key is only a fallback (hosted BYO-key demo), and it can
    // only ever go to the provider's configured address.
    const clientKey = config.allowClientApiKeys && typeof relay.apiKey === 'string' ? relay.apiKey.trim() : '';
    const apiKey = p.apiKey || clientKey;
    if (!apiKey) {
      throw new RelayError(400, `No server-side API key is configured for ${provider}. `
        + `Set ${p.keyEnv} in the relay environment (see .env.example) and restart.`);
    }
    return { kind: 'api', format: provider, provider, baseUrl: p.baseUrl, apiKey, model: model || null };
  }

  if (relay.backend === 'webllm') throw new RelayError(400, 'WebLLM models run in the browser, not through the relay.');
  throw new RelayError(400, `Unsupported backend: ${shown(relay.backend)}`);
}

function headersFor(target) {
  const h = { 'Content-Type': 'application/json' };
  if (target.kind === 'ollama') return h;
  switch (target.format) {
    case 'openai':
      if (target.apiKey) h.Authorization = `Bearer ${target.apiKey}`;
      break;
    case 'anthropic':
      h['x-api-key'] = target.apiKey;
      h['anthropic-version'] = '2023-06-01';
      break;
    case 'cohere':
      h.Authorization = `Bearer ${target.apiKey}`;
      break;
    case 'gemini':
      // Header, not ?key=: keeps the key out of URLs and any URL logging.
      h['x-goog-api-key'] = target.apiKey;
      break;
    default:
      break;
  }
  return h;
}

// Models differ in which settings they accept: newer OpenAI models want
// max_completion_tokens, and some OpenAI and Claude models refuse temperature,
// top_p, or both together. When a provider refuses one, it is left out and the
// request sent again; what each model refused is remembered until a restart.
const refusedSettings = new Map(); // "provider model" -> { omit: Set, tokenField }
const settingsKey = (target) => `${target.provider || target.kind} ${target.baseUrl || target.url} ${target.model}`;

function settingsFor(target) {
  return refusedSettings.get(settingsKey(target))
    || { omit: new Set(), tokenField: target.provider === 'openai' ? 'max_completion_tokens' : 'max_tokens' };
}

/** The study settings this model is known to refuse, e.g. ['temperature']. */
const omittedSettings = (target) => [...settingsFor(target).omit];

/** Learn from a provider's 400 answer. Returns true when the request is worth sending again. */
function adjustSettings(target, body, message) {
  if (target.kind === 'ollama' && 'think' in body && /think/i.test(message)) {
    refusedSettings.set(settingsKey(target), { omit: new Set(['think']) });
    return true;
  }
  if (target.kind !== 'api' || !['openai', 'anthropic'].includes(target.format)) return false;
  const current = settingsFor(target);
  const next = { omit: new Set(current.omit), tokenField: current.tokenField };
  if (/top_p/.test(message) && 'top_p' in body) next.omit.add('top_p');
  else if (/temperature|sampling/i.test(message) && 'temperature' in body) next.omit.add('temperature').add('top_p');
  else if (target.format === 'openai' && /max_tokens|max_completion_tokens/.test(message)) {
    next.tokenField = current.tokenField === 'max_tokens' ? 'max_completion_tokens' : 'max_tokens';
  } else return false;
  refusedSettings.set(settingsKey(target), next);
  return true;
}

/**
 * A practice agent's messages in the provider's own form. Ollama matches a result to
 * its call by the tool's name and takes arguments as an object; OpenAI-compatible
 * servers match by id and take them as JSON text.
 */
function toolMessages(target, messages) {
  const ollama = target.kind === 'ollama';
  const names = new Map();
  return messages.map((m) => {
    if (m.role === 'tool') {
      return ollama
        ? { role: 'tool', tool_name: names.get(m.callId), content: m.content }
        : { role: 'tool', tool_call_id: m.callId, content: m.content };
    }
    if (m.role !== 'assistant' || !m.calls || m.calls.length === 0) return { role: m.role, content: m.content };
    m.calls.forEach((c) => names.set(c.id, c.name));
    return {
      role: 'assistant',
      content: m.content,
      tool_calls: m.calls.map((c) => (ollama
        ? { function: { name: c.name, arguments: c.args } }
        : { id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })),
    };
  });
}

// Tools and a run's results are long; Ollama drops the start of what doesn't fit.
const AGENT_CONTEXT_TOKENS = 16384;

/** `messages` must start with the (single) system message; see relayHelpers.ensureSystemMessage. */
function buildChatRequest(target, messages, decoding, { stream, tools = null }) {
  const systemText = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const turns = messages.filter((m) => m.role !== 'system');
  const headers = headersFor(target);
  const topP = decoding.topP;
  const { omit, tokenField } = settingsFor(target);
  const sampling = {
    ...(omit.has('temperature') ? {} : { temperature: decoding.temperature }),
    ...(topP === undefined || omit.has('top_p') ? {} : { top_p: topP }),
  };

  if (target.kind === 'ollama') {
    return {
      url: `${target.url}/api/chat`, headers,
      body: {
        model: target.model, messages, stream,
        // Some models write a long hidden "thinking" part first unless told not to.
        ...(target.noThinking && !omit.has('think') ? { think: false } : {}),
        options: {
          temperature: decoding.temperature, num_predict: decoding.maxTokens, ...(topP !== undefined ? { top_p: topP } : {}),
          ...(tools ? { num_ctx: AGENT_CONTEXT_TOKENS } : {}),
        },
        ...(tools ? { tools } : {}),
      },
    };
  }

  switch (target.format) {
    case 'openai':
      return {
        url: `${target.baseUrl}/chat/completions`, headers,
        body: {
          model: target.model, messages, ...sampling, [tokenField]: decoding.maxTokens, ...(stream ? { stream: true } : {}),
          ...(tools ? { tools } : {}),
        },
      };
    case 'anthropic':
      return {
        url: `${target.baseUrl}/messages`, headers,
        body: {
          model: target.model, messages: turns, ...(systemText ? { system: systemText } : {}),
          max_tokens: decoding.maxTokens, ...sampling,
        },
      };
    case 'cohere': {
      if (turns.length === 0) throw new RelayError(400, 'Invalid messages payload.');
      return {
        url: `${target.baseUrl}/chat`, headers,
        body: {
          model: target.model,
          message: turns[turns.length - 1].content,
          chat_history: turns.slice(0, -1).map((m) => ({ role: m.role === 'user' ? 'USER' : 'CHATBOT', message: m.content })),
          ...(systemText ? { preamble: systemText } : {}),
          temperature: decoding.temperature, max_tokens: decoding.maxTokens, ...(topP !== undefined ? { p: topP } : {}),
        },
      };
    }
    case 'gemini':
      return {
        url: `${target.baseUrl}/models/${encodeURIComponent(target.model)}:generateContent`, headers,
        body: {
          ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {}),
          contents: turns.map((m) => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: m.content }] })),
          generationConfig: {
            temperature: decoding.temperature, maxOutputTokens: decoding.maxTokens, ...(topP !== undefined ? { topP } : {}),
          },
        },
      };
    default:
      throw new RelayError(400, 'Unsupported provider.');
  }
}

function readReply(target, data) {
  let text;
  try {
    if (target.kind === 'ollama') text = data.message.content;
    else if (target.format === 'openai') text = data.choices[0].message.content;
    else if (target.format === 'anthropic') text = data.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    else if (target.format === 'cohere') text = data.text;
    else if (target.format === 'gemini') text = data.candidates[0].content.parts.map((p) => p.text || '').join('');
  } catch (_) {
    text = undefined;
  }
  if (typeof text !== 'string') throw new RelayError(502, 'Unexpected response from the model provider.');
  return text;
}

/** Ollama and OpenAI-compatible servers stream; other providers reply in one piece. */
function canStream(target) {
  return target.kind === 'ollama' || target.format === 'openai';
}

/** The provider's own explanation of an error ('' if it gave none). */
async function providerMessage(err) {
  let data = err && err.response && err.response.data;
  if (data && typeof data.on === 'function') { // a streamed request's error body
    let text = '';
    try {
      for await (const chunk of data) { text += chunk; if (text.length > 20000) break; }
      data = JSON.parse(text);
    } catch (_) { data = text; }
  }
  const message = data && (data.error?.message || data.error || data.message || data);
  return typeof message === 'string' ? message : '';
}

/** POST a chat request, leaving out settings the model turns out not to accept. */
async function postChat(target, messages, decoding, { stream, tools = null, ...options }) {
  for (let attempt = 0; ; attempt += 1) {
    const req = buildChatRequest(target, messages, decoding, { stream, tools });
    try {
      return await http.post(req.url, req.body, { headers: req.headers, ...options });
    } catch (err) {
      if (!err.response || err.response.status !== 400) throw err;
      err.providerMessage = await providerMessage(err);
      if (attempt >= 3 || !adjustSettings(target, req.body, err.providerMessage)) throw err;
      console.warn(`[relay] ${target.provider || target.kind} ${target.model} refused a setting; trying again without it: ${shown(err.providerMessage)}`);
    }
  }
}

async function chatOnce(target, messages, decoding, { signal, timeoutMs }) {
  const res = await postChat(target, messages, decoding, { stream: false, signal, timeout: timeoutMs });
  return readReply(target, res.data);
}

/** A call's arguments as an object, or null when the model's text for them can't be read. */
function readArguments(raw) {
  let value = raw;
  if (typeof raw === 'string') {
    try { value = raw.trim() ? JSON.parse(raw) : {}; } catch (_) { return null; }
  }
  if (value === undefined || value === null) return {};
  return typeof value === 'object' && !Array.isArray(value) ? value : null;
}

/** Ask a model that can use tools (Ollama or OpenAI-compatible) for its next turn. */
async function agentReply(target, messages, tools, decoding, { signal, timeoutMs }) {
  let res;
  try {
    res = await postChat(target, toolMessages(target, messages), decoding, {
      stream: false, tools: tools.map((t) => ({ type: 'function', function: t })), signal, timeout: timeoutMs,
    });
  } catch (err) {
    if (/tool/i.test(err.providerMessage || '')) {
      throw new RelayError(400, `The model "${target.model}" can't use tools, so it can't run as an agent. Choose a model that can.`);
    }
    throw err;
  }
  const message = target.kind === 'ollama' ? res.data && res.data.message : res.data && res.data.choices && res.data.choices[0] && res.data.choices[0].message;
  if (!message || typeof message !== 'object') throw new RelayError(502, 'Unexpected response from the model provider.');
  const calls = (Array.isArray(message.tool_calls) ? message.tool_calls : []).filter((c) => c && c.function);
  return {
    text: typeof message.content === 'string' ? message.content : '',
    calls: calls.map((c) => ({ name: String(c.function.name || ''), args: readArguments(c.function.arguments) })),
  };
}

/**
 * Consume a line-oriented upstream stream (Ollama NDJSON, OpenAI SSE) and call
 * onDelta for each piece of text. Resolves when the model is done.
 */
function pumpLines(stream, parseLine, { signal, onDelta }) {
  return new Promise((resolve, reject) => {
    const decoder = new StringDecoder('utf8'); // multi-byte characters can straddle chunks
    let buffer = '';
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      stream.destroy();
      if (err) reject(err); else resolve();
    };
    const handle = (line) => {
      const r = parseLine(line.trim());
      if (!r) return false;
      if (r.error) { finish(new RelayError(502, `The model server reported an error: ${shown(r.error)}`)); return true; }
      if (r.delta) onDelta(r.delta);
      if (r.done) { finish(); return true; }
      return false;
    };
    stream.on('data', (chunk) => {
      if (settled) return;
      buffer += decoder.write(chunk);
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        if (handle(line)) return;
      }
    });
    stream.on('end', () => {
      buffer += decoder.end();
      if (buffer.trim()) handle(buffer);
      finish();
    });
    stream.on('error', (e) => finish(e));
    stream.on('close', () => finish(signal && signal.aborted ? new RelayError(499, 'Request aborted.') : null));
  });
}

function parseOllamaLine(line) {
  if (!line) return null;
  let obj;
  try { obj = JSON.parse(line); } catch (_) { return null; }
  if (obj.error) return { error: obj.error };
  return { delta: obj.message && obj.message.content, done: !!obj.done };
}

function parseOpenAiLine(line) {
  if (!line.startsWith('data:')) return null;
  const payload = line.slice(5).trim();
  if (payload === '[DONE]') return { done: true };
  let obj;
  try { obj = JSON.parse(payload); } catch (_) { return null; }
  if (obj.error) return { error: obj.error.message || obj.error };
  const choice = obj.choices && obj.choices[0];
  return { delta: choice && choice.delta && choice.delta.content };
}

/** Streams a reply: calls onStart once the upstream accepted the request, then onDelta per token. */
async function chatStream(target, messages, decoding, { signal, timeoutMs, onStart, onDelta }) {
  const res = await postChat(target, messages, decoding, { stream: true, signal, timeout: timeoutMs, responseType: 'stream' });
  onStart();
  await pumpLines(res.data, target.kind === 'ollama' ? parseOllamaLine : parseOpenAiLine, { signal, onDelta });
}

async function listOllamaModels(url, { signal, timeoutMs }) {
  const res = await http.get(`${url}/api/tags`, { signal, timeout: timeoutMs });
  return res.data && Array.isArray(res.data.models) ? res.data.models : [];
}

async function listOpenAiModels(target, { signal, timeoutMs }) {
  const res = await http.get(`${target.baseUrl}/models`, { headers: headersFor(target), signal, timeout: timeoutMs });
  return res.data && Array.isArray(res.data.data) ? res.data.data.map((m) => m.id) : [];
}

/** Starts an Ollama model download; resolves with the NDJSON progress stream. */
async function startOllamaPull(url, model, { signal, timeoutMs }) {
  checkModelId(model);
  const res = await http.post(`${url}/api/pull`, { name: model, stream: true }, { signal, timeout: timeoutMs, responseType: 'stream' });
  return res.data;
}

module.exports = {
  RelayError,
  resolveTarget,
  pickOllamaServer,
  checkModelId,
  canStream,
  chatOnce,
  agentReply,
  omittedSettings,
  chatStream,
  pumpLines,
  listOllamaModels,
  listOpenAiModels,
  startOllamaPull,
  // exported for tests
  buildChatRequest,
  readReply,
};
