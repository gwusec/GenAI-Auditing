// Tests for the relay contract: the API client sends the study's `relay` object
// (config.llmRelay) to /chat through the session's relay client, matching
// server/app.js, and carries the sign-in header the relay client provides.

import { createApiClient, parseSSEEvents } from '../APIClient';
import { createRelayClient } from '../relayClient';

const RELAY = { backend: 'ollama', ollamaUrl: 'http://localhost:11434', ollamaModel: 'llama3.1' };

const jsonResponse = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: () => 'application/json' },
  body: null,
  json: async () => body,
});

let fetchMock;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const client = (getAccessToken) => createApiClient({
  relayClient: createRelayClient({ baseUrl: 'http://relay.test', getAccessToken }),
});

describe('APIClient — relay contract', () => {
  test('posts { messages, pid, relay } to the relay /chat', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { statusCode: 200, body: { message: { role: 'assistant', content: 'hi' } } }));

    const res = await client().sendChatMessage([{ author: 'user', content: 'hello' }], { llmRelay: RELAY, pid: 'pid-123' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://relay.test/chat');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ messages: [{ role: 'user', content: 'hello' }], pid: 'pid-123', relay: RELAY });
    expect(init.headers.Authorization).toBeUndefined(); // local mode: no sign-in header
    expect(res.status).toBe('success');
  });

  test('adds the sign-in header when the backend has a session token', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { body: { message: { content: 'ok' } } }));
    await client(async () => 'tok-123').sendChatMessage([{ author: 'user', content: 'q' }], { llmRelay: RELAY });
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer tok-123');
  });

  test('maps bot author to the assistant role', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { body: { message: { content: 'ok' } } }));
    await client().sendChatMessage([
      { author: 'user', content: 'q' },
      { author: 'bot', content: 'a' },
    ], { llmRelay: RELAY });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).messages).toEqual([
      { role: 'user', content: 'q' },
      { role: 'assistant', content: 'a' },
    ]);
  });

  test("a 400 response is surfaced as status \"error400\" with the relay's reason", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(400, { error: 'Not on the allowed list.' }));
    const res = await client().sendChatMessage([{ author: 'user', content: 'x' }], { llmRelay: RELAY });
    expect(res).toEqual({ status: 'error400', data: null, error: 'Not on the allowed list.' });
  });

  test('the streaming call falls back to a JSON reply and requests stream:true', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { body: { message: { content: 'whole' } } }));
    const res = await client().sendChatMessageStream([{ author: 'user', content: 'q' }], { llmRelay: RELAY });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).stream).toBe(true);
    expect(res).toEqual({ status: 'success', data: { body: { message: { content: 'whole' } } } });
  });

  test('refuses to call without a model configuration', async () => {
    await expect(client().sendChatMessage([{ author: 'user', content: 'x' }], {})).rejects.toThrow(/llmRelay/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('APIClient — stopping a reply', () => {
  const abortError = () => Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });

  test('aborting mid-stream cancels the request and returns the text received so far', async () => {
    fetchMock.mockImplementationOnce(async (_url, init) => {
      let stream;
      const body = new ReadableStream({
        start(controller) {
          stream = controller;
          controller.enqueue(new TextEncoder().encode('data: {"delta":"The partial"}\n\n'));
        },
      });
      init.signal.addEventListener('abort', () => stream.error(abortError()));
      return { ok: true, status: 200, headers: { get: () => 'text/event-stream' }, body };
    });
    const controller = new AbortController();
    const result = await client().sendChatMessageStream([{ author: 'user', content: 'q' }], {
      llmRelay: RELAY,
      signal: controller.signal,
      onToken: () => controller.abort(), // the chat ends after the first token
    });
    expect(result).toEqual({ status: 'aborted', partial: 'The partial' });
    expect(fetchMock.mock.calls[0][1].signal).toBe(controller.signal);
  });

  test('aborting before the relay answers returns no text', async () => {
    fetchMock.mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
      if (init.signal.aborted) reject(abortError()); // like fetch: an already-stopped signal rejects at once
      init.signal.addEventListener('abort', () => reject(abortError()));
    }));
    const controller = new AbortController();
    const pending = client().sendChatMessageStream([{ author: 'user', content: 'q' }], { llmRelay: RELAY, signal: controller.signal });
    controller.abort();
    await expect(pending).resolves.toEqual({ status: 'aborted', partial: '' });
  });
});

describe('parseSSEEvents (streaming)', () => {
  test('decodes consecutive data: delta events', () => {
    const { events, rest } = parseSSEEvents('data: {"delta":"Hel"}\n\ndata: {"delta":"lo"}\n\n');
    expect(events).toEqual([{ delta: 'Hel' }, { delta: 'lo' }]);
    expect(rest).toBe('');
  });

  test('keeps a partial trailing event in rest until the terminator arrives', () => {
    const first = parseSSEEvents('data: {"delta":"a"}\n\ndata: {"del');
    expect(first.events).toEqual([{ delta: 'a' }]);
    expect(first.rest).toBe('data: {"del');
    // next chunk completes it
    const second = parseSSEEvents(first.rest + 'ta":"b"}\n\n');
    expect(second.events).toEqual([{ delta: 'b' }]);
    expect(second.rest).toBe('');
  });

  test('handles done markers and skips malformed / non-data lines', () => {
    const { events } = parseSSEEvents(
      ': keep-alive\n\ndata: [DONE]\n\ndata: {bad json}\n\ndata: {"done":true}\n\n'
    );
    expect(events).toEqual([{ done: true }, { done: true }]);
  });

  test('surfaces error events', () => {
    const { events } = parseSSEEvents('data: {"error":"upstream 500"}\n\n');
    expect(events).toEqual([{ error: 'upstream 500' }]);
  });
});

test("the demo's own endpoint gets the messages and nothing else", async () => {
  const relayClient = { fetch: vi.fn(async () => new Response('{"body":{}}', { headers: { 'content-type': 'application/json' } })) };
  await createApiClient({ relayClient }).sendChatMessageStream(
    [{ author: 'user', content: 'hi' }], { llmRelay: { backend: 'demo' }, pid: 'p', studyId: 'demo' },
  );
  expect(relayClient.fetch.mock.calls[0]).toEqual(['/api/demo/chat', {
    method: 'POST', body: { messages: [{ role: 'user', content: 'hi' }], stream: true }, signal: undefined,
  }]);
});
