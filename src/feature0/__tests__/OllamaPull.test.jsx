// @vitest-environment jsdom
//
// Downloading an Ollama model in the study editor: only a finished download may
// say so and change the study's model.

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const streamPost = vi.hoisted(() => vi.fn());
const relay = vi.hoisted(() => ({ fetch: async () => ({ json: async () => ({ ok: true, models: [] }) }) }));
const relayConfig = vi.hoisted(() => ({ relayConfig: { ollamaServers: ['http://localhost:11434'] }, loading: false, error: '' }));
vi.mock('../../tools/streamSSE', () => ({ streamPost }));
vi.mock('../../backend/LayAuditContext', () => ({
  useBackend: () => ({ relay }),
  useRelayConfig: () => relayConfig,
}));

import OllamaConnectorPanel from '../OllamaConnectorPanel';
import { TooltipProvider } from '../../components/ui/tooltip';

let root;
let container;
const onChange = vi.fn();

beforeEach(async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  onChange.mockClear();
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  await act(async () => root.render(
    <TooltipProvider><OllamaConnectorPanel baseUrl="http://localhost:11434" modelId="" onChange={onChange} /></TooltipProvider>,
  ));
  await act(() => new Promise((resolve) => { setTimeout(resolve, 600); })); // the panel checks the server after 500 ms
  expect(container.textContent).toContain('Connected');
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

async function pull(events) {
  streamPost.mockImplementation(async (_relay, _path, _body, { onEvent }) => events.forEach(onEvent));
  const suggestion = [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === 'llama3.1');
  await act(async () => suggestion.click());
}

test('a failed download shows the reason and leaves the model unchanged', async () => {
  await pull([{ status: 'pulling manifest' }, { error: 'pull model manifest: file does not exist' }]);
  expect(container.textContent).toContain('file does not exist');
  expect(onChange).not.toHaveBeenCalled();
});

test('a download that stops half way is not reported as finished', async () => {
  await pull([{ status: 'downloading', percent: 40 }]);
  expect(container.textContent).toContain('before the download finished');
  expect(onChange).not.toHaveBeenCalled();
});

test('a finished download selects the model', async () => {
  await pull([{ status: 'downloading', percent: 100 }, { done: true }]);
  expect(onChange).toHaveBeenCalledWith({ modelId: 'llama3.1' });
});
