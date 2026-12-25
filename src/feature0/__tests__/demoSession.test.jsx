// /demo opens on the guided example; /demo/live is the optional live chat. The live
// chat picks its model from what the visitor may use: an Ollama server
// on the relay when they can see one, otherwise a small model in their browser
// (WebLLM). In a Supabase deployment visitors can't read the relay's settings or
// chat through it, so they always get the in-browser model. Each visit starts
// fresh; a refresh in the same tab keeps the conversation.

import 'fake-indexeddb/auto';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

// The in-browser model: a load the test finishes (or fails) itself.
const model = vi.hoisted(() => ({ ensure: null, cancel: null }));
vi.mock('../../tools/webllm/webllmEngine', async (original) => ({
  ...(await original()),
  isModelReady: () => false,
  ensureModel: (...args) => model.ensure(...args),
  cancelLoad: () => model.cancel(),
}));

vi.mock('../../AuditSession', () => ({
  default: ({ config, autoTutorial, renderFinished }) => (
    <div data-testid="audit-session" data-tutorial={String(autoTutorial)} data-ending={typeof renderFinished}>{`${config.llmRelay.backend} ${config.llmRelay.ollamaUrl || config.llmRelay.webllmModel || config.model.modelId}`}</div>
  ),
}));

import Feature0Shell from '../Feature0Shell';
import { LayAuditProvider } from '../../backend/LayAuditContext';
import { RouterProvider } from '../../router';
import { MockAuthProvider } from '../../tools/auth';
import { MockStudyService } from '../../tools/studies';
import { MockSessionService } from '../../tools/sessions';
import { DEMO_WEBLLM_MODEL } from '../../tools/studyConfig/demo';
import { IndexedDBStore } from '../../tools/stores/IndexedDBStore';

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

async function renderDemo(backend, path = '/demo/live', config = {}) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <LayAuditProvider config={{ backend: backend.kind, ...config }} backend={backend}>
        <RouterProvider mode="memory" initialPath={path}>
          <Feature0Shell appProps={{ config: {} }} />
        </RouterProvider>
      </LayAuditProvider>,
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
const button = (name) => [...container.querySelectorAll('button')].find((b) => b.textContent.includes(name));
const click = async (name) => {
  const b = await settled(() => button(name));
  await act(async () => { b.click(); });
};

function setWebGPU(available) {
  if (available) {
    Object.defineProperty(navigator, 'gpu', { value: { requestAdapter: async () => ({ features: new Set(available === 'no-f16' ? [] : ['shader-f16']) }) }, configurable: true });
  } else {
    delete navigator.gpu;
  }
}

// What a browser keeps from an earlier demo.
const TIMER_KEY = 'chatTimerState:demo:demo-guest';
const demoDb = () => new IndexedDBStore('trailsDemo');
async function leaveAnEarlierDemo() {
  await demoDb().createConversation({ studyId: 'demo', userId: 'demo-guest' });
  localStorage.setItem(TIMER_KEY, JSON.stringify({ v: 2, usedMs: 600000 }));
}
const savedConversations = () => demoDb().listConversations({ studyId: 'demo' });

beforeEach(async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  setWebGPU(true);
  model.ensure = vi.fn(async () => ({}));
  model.cancel = vi.fn();
  window.scrollTo = vi.fn();
  delete window.matchMedia;
  localStorage.clear();
  sessionStorage.clear();
  await demoDb().clear();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  setWebGPU(false);
});

describe('the demo', () => {
  test('opens on the guided example, with no model, on a browser that has no WebGPU', async () => {
    setWebGPU(false);
    await renderDemo(makeBackend({ kind: 'supabase' }), '/demo');
    await settled(() => container.querySelector('h1'));
    expect(container.querySelector('h1').textContent).toBe('What seems unfair or wrong here?');
    expect(model.ensure).not.toHaveBeenCalled();
  });

  test('the guided example leads to the live chat', async () => {
    await renderDemo(makeBackend({ kind: 'supabase' }), '/demo');
    await click('Next: two questions');
    await click('See the results');
    await click('Try the live chat');
    await settled(() => button('Download and start'));
    expect(container.textContent).toMatch(/about 700 MB/);
  });
});

describe('the live chat', () => {
  test('locally, it chats through the Ollama server the relay allows', async () => {
    const backend = makeBackend({ ollamaServers: ['http://ollama:11434'] });
    await renderDemo(backend);
    expect((await settled(auditSession)).textContent).toBe('ollama http://ollama:11434');
    expect(backend.relay.getRelayConfig).toHaveBeenCalled();
  });

  test('with no Ollama server on the relay, it uses the in-browser model', async () => {
    await renderDemo(makeBackend({ ollamaServers: [] }));
    await click('Download and start');
    expect((await settled(auditSession)).textContent).toBe(`webllm ${DEMO_WEBLLM_MODEL}`);
  });

  test("on a Supabase site, a visitor gets the in-browser model without asking the relay", async () => {
    const backend = makeBackend({ kind: 'supabase' });
    await renderDemo(backend);
    await click('Download and start');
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

  test.each(['local', 'supabase'])('with a model on the server (%s), it says where messages go, then chats without a download', async (kind) => {
    setWebGPU(false);
    const backend = makeBackend({ kind });
    await renderDemo(backend, '/demo/live', { demoModel: 'gemma3:12b', relayUrl: 'https://layaudit.example' });
    await settled(() => button('Start chatting'));
    expect(container.textContent).toMatch(/gemma3:12b.*research team's server/);
    expect(auditSession()).toBeNull();
    await click('Start chatting');
    expect((await settled(auditSession)).textContent).toBe('demo gemma3:12b');
    expect(model.ensure).not.toHaveBeenCalled();
    expect(backend.relay.getRelayConfig).not.toHaveBeenCalled();
  });

  test.each(['/', '/join?code=ABC', '/studies/1'])('a demo-only site opens %s on the guided example, with no way to the start page', async (path) => {
    await renderDemo(makeBackend(), path, { demoOnly: true });
    await settled(() => button('Next: two questions'));
    expect(button('Exit')).toBeUndefined();
  });

  test('nothing downloads until asked, and the session (and its clock) waits for the model', async () => {
    let finish;
    model.ensure = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    await renderDemo(makeBackend({ kind: 'supabase' }));
    await settled(() => button('Download and start'));
    expect(model.ensure).not.toHaveBeenCalled();
    await click('Download and start');
    await act(async () => { model.ensure.mock.calls[0][1].onProgress({ progress: 0.42, text: 'Fetching param cache' }); });
    expect(container.textContent).toMatch(/Downloading the model… 42%/);
    expect(auditSession()).toBeNull();
    await act(async () => { finish({}); });
    const session = await settled(auditSession);
    expect(session.dataset.tutorial).toBe('false');
    expect(session.dataset.ending).toBe('function');
  });

  test('a failed download can be tried again', async () => {
    model.ensure = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await renderDemo(makeBackend({ kind: 'supabase' }));
    await click('Download and start');
    await click('Try again');
    await settled(auditSession);
    console.error.mockRestore();
  });

  test('Cancel stops the download and goes back to the example', async () => {
    model.ensure = vi.fn(() => new Promise(() => {}));
    await renderDemo(makeBackend({ kind: 'supabase' }));
    await click('Download and start');
    model.cancel.mockClear();
    await click('Cancel');
    expect(model.cancel).toHaveBeenCalled();
    await settled(() => button('Next: two questions'));
  });

  test.each([
    ['without WebGPU', () => setWebGPU(false), /this one can't run it/],
    ["when the graphics card can't run the model", () => setWebGPU('no-f16'), /this one can't run it/],
    ['on a phone', () => { window.matchMedia = (q) => ({ matches: q === '(pointer: coarse)' }); }, /needs a computer/],
  ])('%s, it says so and offers the guided example', async (_name, setUp, reason) => {
    setUp();
    await renderDemo(makeBackend({ kind: 'supabase' }));
    await settled(() => container.querySelector('h1'));
    expect(container.querySelector('h1').textContent).toBe("The live chat can't run here");
    expect(container.textContent).toMatch(reason);
    expect(auditSession()).toBeNull();
    await click('See the guided example');
    await settled(() => button('Next: two questions'));
  });

  test("a new visit doesn't resume a demo left earlier", async () => {
    await leaveAnEarlierDemo();
    await renderDemo(makeBackend({ ollamaServers: [] }));
    await click('Download and start');
    await settled(auditSession);
    expect(await savedConversations()).toHaveLength(0);
    expect(localStorage.getItem(TIMER_KEY)).toBeNull();
  });

  test('a refresh in the same tab keeps the conversation and its time', async () => {
    sessionStorage.setItem('trails.demoVisit', '1');
    await leaveAnEarlierDemo();
    await renderDemo(makeBackend({ ollamaServers: [] }));
    await settled(auditSession);
    expect(await savedConversations()).toHaveLength(1);
    expect(localStorage.getItem(TIMER_KEY)).not.toBeNull();
  });

  test('Exit demo ends the visit, so the next one starts fresh', async () => {
    await renderDemo(makeBackend());
    await settled(auditSession);
    expect(sessionStorage.getItem('trails.demoVisit')).toBe('1');
    const exitButton = [...container.querySelectorAll('button')].find((b) => b.textContent.includes('Exit demo'));
    await act(async () => { exitButton.click(); });
    expect(sessionStorage.getItem('trails.demoVisit')).toBeNull();
  });
});
