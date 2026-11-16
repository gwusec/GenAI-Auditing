// APIClient — sends a conversation to the model and returns its reply: through
// the TRAILS relay (POST /chat, streamed when the provider supports it), or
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

// Run a completion entirely in the browser via WebLLM (WebGPU) — no relay call.
// Loads the model on first use (progress surfaced through onStatus), then streams
// tokens through onToken. Returns the same {status, data} shape as the relay paths.
// Throws a descriptive Error when WebGPU is unavailable or the model can't load,
// matching how the relay path throws on non-400 upstream failures.
async function runWebLLM(llmMessages, relay, { onToken, onStatus } = {}) {
  const { checkWebGPU, ensureModel, streamChat } = await import('./webllm/webllmEngine');
  const gpu = await checkWebGPU();
  if (!gpu.ok) throw new Error(gpu.reason);

  const modelId = relay.webllmModel;
  if (!modelId) throw new Error('No WebLLM model configured for this study.');

  const messages = [];
  if (relay.systemPrompt) messages.push({ role: 'system', content: relay.systemPrompt });
  for (const m of llmMessages) messages.push(m);

  if (onStatus) onStatus('⏳ Preparing the model in your browser… the first load can take a minute.');
  const engine = await ensureModel(modelId, {
    onProgress: ({ progress }) => {
      if (!onStatus) return;
      const pct = progress != null ? ` ${Math.round(progress * 100)}%` : '';
      onStatus(`⏳ Preparing the model in your browser…${pct}`);
    },
  });
  if (onStatus) onStatus(null); // clear the status so streamed tokens start clean

  const full = await streamChat(engine, messages, relay.decoding || {}, { onToken });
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
     * @param {{llmRelay: object, pid?: string}} options
     */
    async sendChatMessage(contextMessages, { llmRelay, pid } = {}) {
      checkRelayConfig(llmRelay);
      const messages = toLlmMessages(contextMessages);
      if (llmRelay.backend === 'webllm') return runWebLLM(messages, llmRelay, {});
      const res = await relayClient.fetch('/chat', { method: 'POST', body: { messages, pid, relay: llmRelay } });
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
     * @param {object[]} contextMessages
     * @param {{llmRelay: object, pid?: string, onToken?: Function, onStatus?: Function}} options
     */
    async sendChatMessageStream(contextMessages, { llmRelay, pid, onToken, onStatus } = {}) {
      checkRelayConfig(llmRelay);
      const messages = toLlmMessages(contextMessages);
      // WebLLM runs in-browser — intercept before any network call to the relay.
      if (llmRelay.backend === 'webllm') return runWebLLM(messages, llmRelay, { onToken, onStatus });

      let res;
      try {
        res = await relayClient.fetch('/chat', { method: 'POST', body: { messages, pid, relay: llmRelay, stream: true } });
      } catch (err) {
        console.error('[ERROR] Error sending chat message:', err.message);
        throw err;
      }

      const contentType = res.headers.get('content-type') || '';
      // Non-streaming (JSON) response — e.g. a provider that doesn't stream, or an error.
      if (!res.body || !contentType.includes('text/event-stream')) {
        let data = null;
        try { data = await res.json(); } catch (_) { /* ignore */ }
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
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const { events, rest } = parseSSEEvents(buffer);
          buffer = rest;
          for (const evt of events) {
            if (evt.error) throw new Error(evt.error);
            if (evt.delta) { full += evt.delta; if (onToken) onToken(evt.delta); }
          }
        }
      } catch (err) {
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
