// LayAuditApp: the whole platform as one component, as the app entry and the npm
// package render it.
import 'fake-indexeddb/auto';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import LayAuditApp from './LayAuditApp';
import * as lib from './lib';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root;
let container;
beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(() => act(() => root.unmount()));

async function show(element) {
  await act(async () => { root.render(element); });
  // Let the backend's first reads (who is signed in) settle.
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  return container.textContent;
}

test('the package exports the component and the config helper', () => {
  expect(lib.LayAuditApp).toBe(LayAuditApp);
  expect(typeof lib.createLayAuditConfig).toBe('function');
});

test('with settings as props (local backend, memory routing) it opens on the start page', async () => {
  const text = await show(<LayAuditApp config={{ backend: 'local', relayUrl: 'http://relay.test' }} routing="memory" />);
  expect(text).toMatch(/I have an access code/);
  expect(text).toMatch(/I'm an investigator/);
});

test('memory routing can start on another screen', async () => {
  const text = await show(<LayAuditApp config={{ backend: 'local' }} routing="memory" initialPath="/join?code=ABC" />);
  expect(text).toMatch(/Join a study/);
});

test('settings that cannot work show the problem and where to fix it, instead of the app', async () => {
  const text = await show(<LayAuditApp config={{ backend: 'supabase' }} routing="memory" />);
  expect(text).toMatch(/isn.t configured correctly/);
  expect(text).toMatch(/Supabase URL and anon key/);
  expect(text).toMatch(/config passed to <LayAuditApp>/);
});
