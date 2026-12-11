// The /demo page picks its model from what the visitor may use: an Ollama server
// on the relay when they can see one, otherwise a small model in their browser
// (WebLLM). In a Supabase deployment visitors can't read the relay's settings or
// chat through it, so they always get the in-browser model.

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../AuditSession', () => ({
  default: ({ config }) => (
    <div data-testid="audit-session">{`${config.llmRelay.backend} ${config.llmRelay.ollamaUrl || config.llmRelay.webllmModel}`}</div>
  ),
}));

import Feature0Shell from '../Feature0Shell';
import { TrailsProvider } from '../../backend/TrailsContext';
import { RouterProvider } from '../../router';
import { MockAuthProvider } from '../../tools/auth';
import { MockStudyService } from '../../tools/studies';
import { MockSessionService } from '../../tools/sessions';
import { DEMO_WEBLLM_MODEL } from '../../tools/studyConfig/demo';

function makeBackend({ kind = 'local', ollamaServers = ['http://localhost:11434'] } = {}) {
  return {
    kind,
    auth: new MockAuthProvider(),
    studies: new MockStudyService(),
    sessions: new MockSessionService(),
    conversations: null,
    relay: {
      baseUrl: '',
      authHeaders: async () => ({}),
      fetch: vi.fn(),
      getRelayConfig: vi.fn(async () => ({ ollamaServers })),
    },
  };
}

let container = null;
let root = null;

async function renderDemo(backend) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <TrailsProvider config={{ backend: backend.kind }} backend={backend}>
        <RouterProvider mode="memory" initialPath="/demo">
          <Feature0Shell appProps={{ config: {} }} />
        </RouterProvider>
      </TrailsProvider>,
    );
  });
}

// Let the page's effects (relay settings, WebGPU check) settle, then read it.
async function settled(find) {
  for (let i = 0; i < 50; i++) {
    const found = find();
    if (found) return found;
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  }
  throw new Error(`Not found. The page shows: ${container.textContent}`);
}
const auditSession = () => container.querySelector('[data-testid="audit-session"]');

function setWebGPU(available) {
  if (available) {
    Object.defineProperty(navigator, 'gpu', { value: { requestAdapter: async () => ({}) }, configurable: true });
  } else {
    delete navigator.gpu;
  }
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  setWebGPU(true);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  setWebGPU(false);
});

describe('the demo page', () => {
  test('locally, it chats through the Ollama server the relay allows', async () => {
    const backend = makeBackend({ ollamaServers: ['http://ollama:11434'] });
    await renderDemo(backend);
    expect((await settled(auditSession)).textContent).toBe('ollama http://ollama:11434');
    expect(backend.relay.getRelayConfig).toHaveBeenCalled();
  });

  test('with no Ollama server on the relay, it uses the in-browser model', async () => {
    await renderDemo(makeBackend({ ollamaServers: [] }));
    expect((await settled(auditSession)).textContent).toBe(`webllm ${DEMO_WEBLLM_MODEL}`);
  });

  test("on a Supabase site, a visitor gets the in-browser model without asking the relay", async () => {
    const backend = makeBackend({ kind: 'supabase' });
    await renderDemo(backend);
    expect((await settled(auditSession)).textContent).toBe(`webllm ${DEMO_WEBLLM_MODEL}`);
    expect(backend.relay.getRelayConfig).not.toHaveBeenCalled();
  });

  test('on a Supabase site, a signed-in investigator can use the Ollama server', async () => {
    const backend = makeBackend({ kind: 'supabase' });
    await backend.auth.signUp({ email: 'inv@example.test', password: 'test-password-1' });
    await renderDemo(backend);
    expect((await settled(auditSession)).textContent).toBe('ollama http://localhost:11434');
    expect(backend.relay.getRelayConfig).toHaveBeenCalled();
  });

  test("without WebGPU it says the browser can't run the demo, instead of failing on the first message", async () => {
    setWebGPU(false);
    await renderDemo(makeBackend({ kind: 'supabase' }));
    await settled(() => container.querySelector('h1'));
    expect(container.querySelector('h1').textContent).toBe("This browser can't run the demo");
    expect(container.textContent).toMatch(/needs WebGPU/);
    expect(auditSession()).toBeNull();
  });
});
