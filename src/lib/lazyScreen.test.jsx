import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { lazyScreen } from './lazyScreen';

async function show(Screen) {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(<Screen name="Ada" />));
  const text = container.textContent;
  await act(async () => root.unmount());
  return text;
}

test('shows the screen once its code has arrived', async () => {
  expect(await show(lazyScreen(async () => ({ default: ({ name }) => <p>Hello {name}</p> })))).toBe('Hello Ada');
});

test('offers to reload when the code cannot be downloaded', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const text = await show(lazyScreen(async () => { throw new TypeError('Failed to fetch dynamically imported module'); }));
  expect(text).toContain('Reload the page');
  log.mockRestore();
});
