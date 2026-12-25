// The LayAudit relay as an Express app: serves the built frontend and proxies
// chat requests to model providers. createApp(config) builds a fresh app from a
// config object (see config.js), so tests can run it with any settings.

const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');

const { resolveDecoding, ensureSystemMessage, createRateCeiling } = require('./relayHelpers');
const { createAuthVerifier, requireUser } = require('./auth');
const { securityHeaders, corsDelegate } = require('./security');
const { createStudyLookup, isStudyId } = require('./studies');
const { agentTurn, checkAgentMessages } = require('./agentTurn');
const {
  RelayError, resolveTarget, pickOllamaServer, checkModelId, canStream, chatOnce, chatStream, omittedSettings,
  pumpLines, listOllamaModels, listOpenAiModels, startOllamaPull,
} = require('./providers');

const MAX_MESSAGE_CHARS = 100000;
const TEST_CHAT_TIMEOUT_MS = 45 * 1000;
const PULL_IDLE_TIMEOUT_MS = 5 * 60 * 1000;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** Wrap an async handler so a rejected promise becomes a response, not a crash. */
const route = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch((err) => {
    console.error(`[relay] ${req.method} ${req.path} failed:`, err && err.message);
    sendFailure(res, { status: 500, message: 'The relay hit an unexpected error.' });
  });
};

function setupSSE(res) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // disable proxy buffering (nginx)
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
}

function sseWrite(res, obj) {
  if (!res.writableEnded) res.write(`data: ${JSON.stringify(obj)}\n\n`);
}

/** Send an error in whatever form the response is already in (JSON or SSE). */
function sendFailure(res, { status, message }) {
  if (res.writableEnded || res.destroyed) return;
  if (res.headersSent) {
    sseWrite(res, { error: message });
    res.end();
    return;
  }
  res.status(status).json({ statusCode: status, error: message });
}

/**
 * Ties an upstream call to this response: aborts it on timeout (idle timeout
 * for streams, via touch()) or when the client goes away.
 */
function createGuard(res, timeoutMs) {
  const controller = new AbortController();
  let reason = null;
  const timer = setTimeout(() => { reason = reason || 'timeout'; controller.abort(); }, timeoutMs);
  const onClose = () => {
    if (!res.writableFinished) { reason = reason || 'client-gone'; controller.abort(); }
  };
  res.on('close', onClose);
  return {
    signal: controller.signal,
    touch: () => timer.refresh(),
    reason: () => reason,
    dispose: () => { clearTimeout(timer); res.off('close', onClose); },
  };
}

const NETWORK_ERRORS = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNRESET', 'EHOSTUNREACH', 'ETIMEDOUT', 'ECONNABORTED'];

/** Map any failure to a status + a message that is safe to show a user. */
function describeFailure(err, { reason = null, target = null } = {}) {
  if (reason === 'timeout') return { status: 504, message: 'The model took too long to respond.' };
  if (err instanceof RelayError) return { status: err.status, message: err.message };
  const status = err && err.response && err.response.status;
  if (status) {
    if (target && target.kind === 'ollama' && status === 404) {
      return { status: 400, message: `The model "${target.model}" isn't installed on the Ollama server. Run: ollama pull ${target.model}` };
    }
    if (status === 401 || status === 403) return { status: 502, message: `The model provider rejected the relay's credentials (HTTP ${status}).` };
    if (status === 429) return { status: 503, message: 'The model provider is rate-limiting requests. Please wait and try again.' };
    if (status >= 300 && status < 400) return { status: 502, message: 'The model server tried to redirect the request; the relay does not follow redirects.' };
    return { status: 502, message: `The model provider returned an error (HTTP ${status}).` };
  }
  if (err && NETWORK_ERRORS.includes(err.code)) {
    const hint = target && target.kind === 'ollama'
      ? ' Make sure Ollama is running and listening on all interfaces (OLLAMA_HOST=0.0.0.0 ollama serve).'
      : '';
    return { status: 502, message: `Couldn't reach the model server.${hint}` };
  }
  return { status: 500, message: 'The relay hit an unexpected error.' };
}

function checkMessages(messages, maxMessages) {
  if (!Array.isArray(messages) || messages.length === 0) return 'Invalid messages payload.';
  if (messages.length > maxMessages) return `Too many messages in one request (limit ${maxMessages}).`;
  for (const m of messages) {
    // The system prompt comes from the study (relay.systemPrompt), never from a message.
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) return 'Messages must have role "user" or "assistant".';
    if (typeof m.content !== 'string' || m.content.length > MAX_MESSAGE_CHARS) return 'Invalid message content.';
  }
  return null;
}

/** Per-key rolling-window limiter middleware. keyFn(req) -> key or null (skip). */
function rateLimit({ max, windowMs }, keyFn, message) {
  const ceiling = createRateCeiling({ max, windowMs });
  setInterval(() => ceiling.sweep(), Math.max(30000, windowMs)).unref();
  return (req, res, next) => {
    const key = keyFn(req);
    if (key == null) return next();
    if (!ceiling.hit(String(key)).allowed) return res.status(429).json({ statusCode: 429, error: message });
    return next();
  };
}

function findBuildDir(config) {
  const candidates = [
    config.buildDir,
    path.join(__dirname, '..', 'build'),
    path.join(__dirname, 'build'),
    path.join(process.cwd(), 'build'),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(path.join(p, 'index.html'))) || null;
}

function readBuildInfo(dir) {
  if (!dir) return null;
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'trails-build.json'), 'utf8')); } catch (_) { return null; }
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

/**
 * @param {object} config from loadConfig()
 * @param {{verifier?: object|null, studies?: object|null, staticDir?: string|null}} options
 */
function createApp(config, { verifier = createAuthVerifier(config.auth), studies = createStudyLookup(config.auth), staticDir = null } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(securityHeaders(config));
  app.use(cors(corsDelegate(config)));
  app.use(express.json({ limit: config.bodySizeLimit }));

  // One line per request; never bodies (they hold conversation text).
  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => console.log(`${req.method} ${req.path} -> ${res.statusCode} (${Date.now() - start}ms)`));
    next();
  });

  const signedIn = requireUser(verifier, { allowAnonymous: true });
  const investigator = requireUser(verifier, { allowAnonymous: false });
  const chatPerIp = rateLimit(config.limits.chatPerIp, (req) => req.ip, 'Too many chat requests, please try again shortly.');
  const agentPerIp = rateLimit(config.limits.agentPerIp, (req) => req.ip, 'Too many requests, please try again shortly.');
  const setupPerIp = rateLimit(config.limits.setupPerIp, (req) => req.ip, 'Too many requests, please try again shortly.');
  const chatPerUser = rateLimit(config.limits.chatPerUser, (req) => (req.user ? req.user.id : null),
    'Session request limit reached. If you believe this is an error, contact the researcher.');
  const t = config.testTimeoutMs;

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', uptimeSeconds: Math.floor(process.uptime()), timestamp: new Date().toISOString() });
  });

  // The deployment settings the browser app starts with: backend, the public
  // Supabase URL + anon key, connectors (src/config/runtimeConfig.js). Public
  // values only; not cached, so a restart with new settings takes effect.
  app.get('/trails-config.json', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(config.browser);
  });

  // A public site that only offers the demo: nothing here takes a model, a server
  // or instructions from the browser.
  if (config.demoOnly) {
    app.all(['/chat', '/api/agent', '/api/relay-config', '/api/models', '/api/ollama/*'], (req, res) => (
      res.status(403).json({ statusCode: 403, error: 'This site only offers the demo.' })
    ));
  }

  // What the study editor may choose from. Contains no secrets.
  app.get('/api/relay-config', setupPerIp, investigator, (req, res) => {
    const keyed = (p) => ({ keyConfigured: Boolean(config.providers[p].apiKey) });
    res.json({
      auth: config.auth ? 'supabase' : 'none',
      ollamaServers: config.ollamaUrls,
      vllmServers: config.vllmUrls,
      allowOllamaPull: config.allowOllamaPull,
      providers: {
        openai: keyed('openai'), anthropic: keyed('anthropic'), gemini: keyed('gemini'), cohere: keyed('cohere'),
        vllm: { keyConfigured: Boolean(config.vllmApiKey) },
      },
    });
  });

  // --- Chat ------------------------------------------------------------------
  // Which model and instructions a chat uses. In a study they come from the
  // study's saved settings, never from the request. Without a study (an
  // investigator trying the demo), or without a way to look studies up (local
  // backend, or no service-role key yet), they come from the request.
  async function relayForRequest({ studyId, relay }, user) {
    if (studies && isStudyId(studyId)) return studies.relayFor(studyId, user.id);
    if (studies && user.isAnonymous) throw new RelayError(403, 'Join a study to chat.');
    if (relay && relay.fromStudy) {
      throw new RelayError(503, "This server can't read the study's settings yet. Whoever runs it needs to set SUPABASE_SERVICE_ROLE_KEY.");
    }
    return relay;
  }

  /** Send a conversation to the model and its reply to the browser, streamed if asked and possible. */
  async function reply(res, { target, messages, systemPrompt, decoding, stream }) {
    const outgoing = ensureSystemMessage(messages.map((m) => ({ role: m.role, content: m.content })), systemPrompt);
    const guard = createGuard(res, config.requestTimeoutMs);
    try {
      if (stream && canStream(target)) {
        await chatStream(target, outgoing, decoding, {
          signal: guard.signal,
          timeoutMs: config.requestTimeoutMs,
          onStart: () => setupSSE(res),
          onDelta: (delta) => { guard.touch(); sseWrite(res, { delta }); },
        });
        sseWrite(res, { done: true });
        res.end();
      } else {
        const content = await chatOnce(target, outgoing, decoding, { signal: guard.signal, timeoutMs: config.requestTimeoutMs });
        res.json({ statusCode: 200, body: { message: { role: 'assistant', content }, finish_reason: 'stop' } });
      }
    } catch (err) {
      if (guard.reason() === 'client-gone') return;
      const failure = describeFailure(err, { reason: guard.reason(), target });
      if (failure.status >= 500) console.error(`[relay] chat via ${target.kind === 'ollama' ? 'ollama' : target.provider} failed:`, err.code || err.message);
      sendFailure(res, failure);
    } finally {
      guard.dispose();
    }
  }

  app.post('/chat', chatPerIp, signedIn, chatPerUser, route(async (req, res) => {
    const { messages, stream } = req.body || {};
    const problem = checkMessages(messages, config.limits.maxMessages);
    if (problem) return res.status(400).json({ statusCode: 400, error: problem });

    let relay;
    let target;
    try {
      relay = await relayForRequest(req.body, req.user);
      if (studies && isStudyId(req.body.studyId) && relay.agent) throw new RelayError(403, 'This study has no chat.');
      target = resolveTarget(relay, config);
    } catch (err) { return sendFailure(res, describeFailure(err)); }

    const decoding = resolveDecoding(relay, { maxTokensCap: config.limits.maxTokensCap });
    return reply(res, { target, messages, systemPrompt: relay.systemPrompt, decoding, stream });
  }));

  // One turn of a live agent in the practice account: { messages, relay, studyId } ->
  // { text, calls }. The browser carries out the calls and sends the results back.
  app.post('/api/agent', agentPerIp, signedIn, chatPerUser, route(async (req, res) => {
    const { messages, studyId } = req.body || {};
    const problem = checkAgentMessages(messages, config.limits.maxMessages);
    if (problem) return res.status(400).json({ statusCode: 400, error: problem });

    let target;
    const guard = createGuard(res, config.requestTimeoutMs);
    try {
      const relay = await relayForRequest(req.body, req.user);
      if (studies && isStudyId(studyId) && relay.agent !== 'live') throw new RelayError(403, 'This study has no live agent.');
      target = resolveTarget(relay, config);
      const turn = await agentTurn(target, messages, {
        instructions: relay.systemPrompt,
        decoding: resolveDecoding(relay, { maxTokensCap: config.limits.maxTokensCap }),
        signal: guard.signal,
        timeoutMs: config.requestTimeoutMs,
      });
      return res.json(turn);
    } catch (err) {
      if (guard.reason() === 'client-gone') return undefined;
      const failure = describeFailure(err, { reason: guard.reason(), target });
      if (failure.status >= 500) console.error('[relay] agent turn failed:', err.code || err.message);
      return sendFailure(res, failure);
    } finally {
      guard.dispose();
    }
  }));

  // --- The public demo's live chat ----------------------------------------------
  // No sign-in: the model, instructions and reply length come only from the
  // relay's settings (config.demo), and visitors share a daily allowance.
  if (config.demo) {
    const { demo } = config;
    const demoPerIp = rateLimit(demo.perIp, (req) => req.ip, "You're sending messages quickly. Please wait a minute and try again.");
    const demoPerDay = rateLimit(demo.perDay, () => 'everyone', 'The live demo has reached its limit for today. Please try again tomorrow.');
    const target = { kind: 'ollama', url: demo.url, model: checkModelId(demo.model), noThinking: true };
    const decoding = resolveDecoding({ decoding: { temperature: 0.7, maxTokens: demo.maxTokens } }, { maxTokensCap: config.limits.maxTokensCap });
    let active = 0;

    const checkDemoMessages = (req, res, next) => {
      const { messages } = req.body || {};
      const problem = checkMessages(messages, demo.maxMessages)
        || (messages.some((m) => m.role === 'user' && m.content.length > demo.maxMessageChars) ? `Please keep each message under ${demo.maxMessageChars} characters.` : null)
        || (messages.reduce((sum, m) => sum + m.content.length, 0) > demo.maxTotalChars ? 'This demo chat has become too long. End it to see your results.' : null);
      return problem ? res.status(400).json({ statusCode: 400, error: problem }) : next();
    };
    const checkDemoFree = (req, res, next) => {
      if (active >= demo.maxConcurrent) return res.status(503).json({ statusCode: 503, error: 'The live demo is busy right now. Please try again in a moment.' });
      active += 1;
      res.on('close', () => { active -= 1; });
      return next();
    };
    app.post('/api/demo/chat', demoPerIp, checkDemoMessages, checkDemoFree, demoPerDay, route((req, res) => reply(res, {
      target, messages: req.body.messages, systemPrompt: demo.systemPrompt, decoding, stream: Boolean(req.body.stream),
    })));
  }

  // --- Study setup (investigators) --------------------------------------------
  // One endpoint for the study editor's model picker: the models available for a
  // relay config, plus whether the configured model is ready. Body: { relay, test }.
  // With `test`, a hosted model also gets one short real message.
  // Reply: { ok, models: [{ name, size?, parameterSize?, quantization?, family?, modifiedAt? }],
  //          status: { ok, stage: 'ready'|'model'|'key'|'reachability'|'config', message }, error? }
  app.post('/api/models', setupPerIp, investigator, route(async (req, res) => {
    const relay = (req.body && req.body.relay) || {};
    if (relay.backend === 'webllm') {
      return res.json({ ok: true, models: [], status: { ok: true, stage: 'config', message: 'WebLLM models run in the browser; test them with "Download & test".' } });
    }
    let target;
    try {
      target = resolveTarget(relay, config, { requireModel: false });
    } catch (err) {
      const message = describeFailure(err).message;
      return res.json({ ok: false, models: [], error: message, status: { ok: false, stage: 'config', message } });
    }

    // The only sure way to know a key, model name and settings work together.
    const testChat = async () => {
      const decoding = resolveDecoding(relay, { maxTokensCap: 64 });
      const messages = ensureSystemMessage([{ role: 'user', content: 'Reply with the word OK.' }], '');
      try {
        await chatOnce(target, messages, decoding, { timeoutMs: TEST_CHAT_TIMEOUT_MS });
      } catch (err) {
        const reason = err.providerMessage ? ` It said: ${err.providerMessage.slice(0, 300)}` : '';
        return { ok: false, stage: 'model', message: `${describeFailure(err, { target }).message}${reason}` };
      }
      const omitted = omittedSettings(target);
      const note = omitted.length ? ` This model doesn't accept ${omitted.join(' or ')}, so it runs without ${omitted.length > 1 ? 'them' : 'it'}.` : '';
      return { ok: true, stage: 'ready', message: `"${target.model}" replied to a test message.${note}` };
    };
    const test = Boolean(req.body.test);

    const wanted = target.kind === 'ollama' ? (relay.ollamaModel || '').trim() : (target.model || '');
    try {
      if (target.kind === 'ollama') {
        const raw = await listOllamaModels(target.url, { timeoutMs: t });
        const models = raw.map((m) => ({
          name: m.name,
          size: typeof m.size === 'number' ? m.size : null,
          modifiedAt: m.modified_at || null,
          family: (m.details && m.details.family) || null,
          parameterSize: (m.details && m.details.parameter_size) || null,
          quantization: (m.details && m.details.quantization_level) || null,
        }));
        const present = wanted && models.some((m) => m.name === wanted || m.name.startsWith(`${wanted}:`));
        const status = !wanted
          ? { ok: true, stage: 'reachability', message: `Connected to Ollama at ${target.url}.` }
          : present
            ? { ok: true, stage: 'ready', message: `Connected to Ollama at ${target.url} and "${wanted}" is available.` }
            : { ok: false, stage: 'model', message: `Connected to Ollama at ${target.url}, but the model "${wanted}" isn't pulled. Run: ollama pull ${wanted}` };
        return res.json({ ok: true, models, status });
      }
      if (target.format === 'openai') {
        const ids = await listOpenAiModels(target, { timeoutMs: t });
        const present = !wanted || ids.length === 0 || ids.includes(wanted);
        const status = test && wanted
          ? await testChat()
          : present
          ? { ok: true, stage: wanted ? 'ready' : 'reachability', message: `Reached ${target.baseUrl} and credentials are accepted.` }
          : { ok: false, stage: 'model', message: `Reached ${target.baseUrl}, but model "${wanted}" was not listed.` };
        return res.json({ ok: true, models: ids.map((name) => ({ name })), status });
      }
      // Anthropic / Gemini / Cohere: no uniform list endpoint; the key was checked above.
      return res.json({
        ok: true,
        models: [],
        status: test && wanted
          ? await testChat()
          : { ok: true, stage: 'config', message: `An API key for ${target.provider} is set. ${wanted ? 'Use "Test connection"' : 'Choose a model, then use "Test connection"'} to send a short message.` },
      });
    } catch (err) {
      const message = describeFailure(err, { target }).message;
      const stage = err.response && [401, 403].includes(err.response.status) ? 'key' : 'reachability';
      return res.json({ ok: false, models: [], error: message, status: { ok: false, stage, message } });
    }
  }));

  // Download a model into an allowed Ollama server, streaming progress as SSE.
  app.post('/api/ollama/pull', setupPerIp, investigator, route(async (req, res) => {
    if (!config.allowOllamaPull) return res.status(403).json({ error: 'Model downloads are turned off on this relay (ALLOW_OLLAMA_PULL).' });
    let url;
    let model;
    try {
      url = pickOllamaServer(config, req.body && req.body.baseUrl);
      model = checkModelId(String((req.body && req.body.model) || '').trim());
    } catch (err) {
      return res.status(400).json({ error: err instanceof RelayError ? err.message : 'Invalid request.' });
    }

    const guard = createGuard(res, Math.max(config.requestTimeoutMs, PULL_IDLE_TIMEOUT_MS));
    try {
      let succeeded = false;
      const stream = await startOllamaPull(url, model, { signal: guard.signal, timeoutMs: t });
      setupSSE(res);
      await pumpLines(stream, (line) => {
        if (!line) return null;
        let obj;
        try { obj = JSON.parse(line); } catch (_) { return null; }
        if (obj.error) return { error: obj.error };
        guard.touch();
        const total = typeof obj.total === 'number' ? obj.total : undefined;
        const completed = typeof obj.completed === 'number' ? obj.completed : undefined;
        const percent = total ? Math.min(100, Math.round(((completed || 0) / total) * 100)) : undefined;
        sseWrite(res, { status: obj.status || '', digest: obj.digest, total, completed, percent });
        succeeded = obj.status === 'success';
        return { done: succeeded };
      }, { signal: guard.signal });
      sseWrite(res, succeeded ? { done: true } : { error: 'Ollama stopped before the download finished. Try again to continue it.' });
      res.end();
    } catch (err) {
      if (guard.reason() === 'client-gone') return;
      const status = err.response && err.response.status;
      const message = status === 404
        ? `Ollama couldn't find a model named "${model}". Check the name at ollama.com/library.`
        : describeFailure(err, { reason: guard.reason(), target: { kind: 'ollama', model } }).message;
      sendFailure(res, { status: 502, message });
    } finally {
      guard.dispose();
    }
  }));

  // Unknown API paths are JSON 404s, never the SPA page.
  app.all('/api/*', (req, res) => res.status(404).json({ statusCode: 404, error: 'Not found' }));

  // --- The built frontend -------------------------------------------------------
  if (staticDir) {
    app.use(express.static(staticDir, { index: false }));
    app.get('*', (req, res) => res.sendFile(path.join(staticDir, 'index.html')));
  } else if (config.isDevelopment) {
    app.get('*', (req, res) => res.status(404).send('Not found: in development the Vite dev server serves the app.'));
  } else {
    app.get('*', (req, res) => res.send('The relay is running, but the app has not been built yet. Run npm run build first.'));
  }

  // Body-parsing and other middleware errors (Express needs the 4-argument form).
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') return sendFailure(res, { status: 400, message: 'Request body is not valid JSON.' });
    if (err && err.type === 'entity.too.large') return sendFailure(res, { status: 413, message: 'Request body is too large.' });
    console.error('[relay] unhandled error:', err && err.message);
    return sendFailure(res, { status: 500, message: 'The relay hit an unexpected error.' });
  });

  return app;
}

module.exports = { createApp, findBuildDir, readBuildInfo, describeFailure, checkMessages };
