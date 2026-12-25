// APIClient — sends a conversation to the model and returns its reply: through
// the LayAudit relay (POST /chat, streamed when the provider supports it), or
// entirely in the browser for WebLLM. One client per audit session; it gets the
// relay connection (with the sign-in header) from the Backend.

// Parse Server-Sent Events out of an accumulating buffer. Pure + synchronous so
// it can be unit-tested: returns the decoded events found and the unconsumed
// remainder (a partial event straddling a chunk boundary stays in `rest`).
// Event shapes from the relay: {delta}, {done:true}, {error}.
export function parseSSEEvents(buffer) {
  const events = [];
  let rest = buffer;
  let idx;
  while ((idx = rest.indexOf('\n\n')) >= 0) {
    const raw = rest.slice(0, idx);
    rest = rest.slice(idx + 2);
    const line = raw.trim();
    if (!line.startsWith('data:')) continue;
    const payload = line.slice(5).trim();
    if (payload === '' ) continue;
    if (payload === '[DONE]') { events.push({ done: true }); continue; }
    try { events.push(JSON.parse(payload)); } catch (_) { /* skip malformed */ }
  }
  return { events, rest };
}

// Stopping a reply (the chat ended while it was still coming): the request is
// cancelled and the caller gets {status: 'aborted', partial} with the text that
// had arrived so far.
const abortError = () => Object.assign(new Error('The reply was stopped'), { name: 'AbortError' });
const wasAborted = (err, signal) => Boolean(signal && signal.aborted) || (err && err.name === 'AbortError');

// Settle with `promise`, or reject as soon as `signal` aborts (the work itself
// carries on in the background; used for the WebLLM model load).
function untilAborted(promise, signal) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortError());
    if (signal.aborted) { onAbort(); return; }
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

// Run a completion entirely in the browser via WebLLM (WebGPU) — no relay call.
// Loads the model on first use (progress surfaced through onStatus), then streams
// tokens through onToken. Returns the same {status, data} shape as the relay paths.
// Throws a descriptive Error when WebGPU is unavailable or the model can't load,
// matching how the relay path throws on non-400 upstream failures.
async function runWebLLM(llmMessages, relay, { onToken, onStatus, signal } = {}) {
  const { checkWebGPU, ensureModel, streamChat } = await import('./webllm/webllmEngine');
  const gpu = await checkWebGPU();
  if (!gpu.ok) throw new Error(gpu.reason);

  const modelId = relay.webllmModel;
  if (!modelId) throw new Error('No WebLLM model configured for this study.');

  const messages = [];
  if (relay.systemPrompt) messages.push({ role: 'system', content: relay.systemPrompt });
  for (const m of llmMessages) messages.push(m);

  if (onStatus) onStatus('⏳ Preparing the model in your browser… the first load can take a minute.');
  const engine = await untilAborted(ensureModel(modelId, {
    onProgress: ({ progress }) => {
      if (!onStatus || (signal && signal.aborted)) return;
      const pct = progress != null ? ` ${Math.round(progress * 100)}%` : '';
      onStatus(`⏳ Preparing the model in your browser…${pct}`);
    },
  }), signal);
  if (onStatus) onStatus(null); // clear the status so streamed tokens start clean

  const full = await streamChat(engine, messages, relay.decoding || {}, { onToken, signal });
  if (signal && signal.aborted) return { status: 'aborted', partial: full };
  return {
    status: 'success',
    data: { statusCode: 200, body: { message: { role: 'assistant', content: full }, finish_reason: 'stop' } },
  };
}

const toLlmMessages = (contextMessages) => contextMessages.map((message) => ({
  role: message.author === 'user' ? 'user' : 'assistant',
  content: message.content,
}));

function checkRelayConfig(llmRelay) {
  if (!llmRelay || !llmRelay.backend) {
    throw new Error('LLM relay configuration is missing (expected config.llmRelay with a `backend`)');
  }
}

// The demo's own endpoint takes only the messages; the relay decides the rest.
function chatRequest(llmRelay, body) {
  if (llmRelay.backend === 'demo') return ['/api/demo/chat', { method: 'POST', body: { messages: body.messages, stream: body.stream } }];
  return ['/chat', { method: 'POST', body: { ...body, relay: llmRelay } }];
}

/**
 * @param {{relayClient: import('./relayClient').RelayClient}} options
 */
export function createApiClient({ relayClient }) {
  if (!relayClient) throw new Error('createApiClient needs a relayClient');

  return {
    /**
     * One-shot request. Returns {status:'success', data} or, for a 400 from the
     * relay, {status:'error400', data:null, error} with the relay's reason.
     * @param {object[]} contextMessages Message objects ({author, content})
     * @param {{llmRelay: object, pid?: string, studyId?: string|null}} options
     */
    async sendChatMessage(contextMessages, { llmRelay, pid, studyId } = {}) {
      checkRelayConfig(llmRelay);
      const messages = toLlmMessages(contextMessages);
      if (llmRelay.backend === 'webllm') return runWebLLM(messages, llmRelay, {});
      const res = await relayClient.fetch(...chatRequest(llmRelay, { messages, pid, studyId }));
      let data = null;
      try { data = await res.json(); } catch (_) { /* ignore */ }
      if (res.ok) return { status: 'success', data };
      console.error('[ERROR] Error sending chat message:', res.status);
      if (res.status === 400) return { status: 'error400', data: null, error: data && data.error };
      throw new Error((data && data.error) || `Relay error ${res.status}`);
    },

    /**
     * Streaming request: calls onToken(delta) as tokens arrive and returns the same
     * shape as sendChatMessage. Falls back to a JSON reply transparently (providers
     * that don't stream, or an error), so callers get one result shape either way.
     * When `signal` aborts, the request is cancelled and the result is
     * {status: 'aborted', partial} with the text received so far.
     * @param {object[]} contextMessages
     * @param {{llmRelay: object, pid?: string, studyId?: string|null, onToken?: Function, onStatus?: Function, signal?: AbortSignal}} options
     */
    async sendChatMessageStream(contextMessages, { llmRelay, pid, studyId, onToken, onStatus, signal } = {}) {
      checkRelayConfig(llmRelay);
      const messages = toLlmMessages(contextMessages);
      // WebLLM runs in-browser — intercept before any network call to the relay.
      if (llmRelay.backend === 'webllm') {
        try {
          return await runWebLLM(messages, llmRelay, { onToken, onStatus, signal });
        } catch (err) {
          if (wasAborted(err, signal)) return { status: 'aborted', partial: '' };
          throw err;
        }
      }

      let res;
      try {
        const [path, request] = chatRequest(llmRelay, { messages, pid, studyId, stream: true });
        res = await relayClient.fetch(path, { ...request, signal });
      } catch (err) {
        if (wasAborted(err, signal)) return { status: 'aborted', partial: '' };
        console.error('[ERROR] Error sending chat message:', err.message);
        throw err;
      }

      const contentType = res.headers.get('content-type') || '';
      // Non-streaming (JSON) response — e.g. a provider that doesn't stream, or an error.
      if (!res.body || !contentType.includes('text/event-stream')) {
        let data = null;
        try { data = await res.json(); } catch (_) { /* ignore */ }
        if (signal && signal.aborted) return { status: 'aborted', partial: '' };
        if (!res.ok) {
          console.error('[ERROR] Error sending chat message:', res.status);
          if (res.status === 400) return { status: 'error400', data: null, error: data && data.error };
          throw new Error((data && data.error) || `Relay error ${res.status}`);
        }
        return { status: 'success', data };
      }

      // Stream: decode SSE, emit tokens, accumulate the full reply.
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let full = '';
      let finished = false;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const { events, rest } = parseSSEEvents(buffer);
          buffer = rest;
          for (const evt of events) {
            if (evt.error) throw new Error(evt.error);
            if (evt.done) finished = true;
            if (evt.delta) { full += evt.delta; if (onToken) onToken(evt.delta); }
          }
        }
        // The relay always says when the reply is complete.
        if (!finished) throw new Error('The connection was lost before the chatbot finished its reply.');
      } catch (err) {
        if (wasAborted(err, signal)) return { status: 'aborted', partial: full };
        console.error('[ERROR] Streaming error:', err.message);
        throw err;
      }

      return {
        status: 'success',
        data: { statusCode: 200, body: { message: { role: 'assistant', content: full }, finish_reason: 'stop' } },
      };
    },
  };
}

export default createApiClient;
