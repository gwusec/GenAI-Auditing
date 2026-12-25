// liveChatSupport — can this device run the demo's live chat? Used by the app and by
// the standalone guided example, which links to the app's live chat.

import { checkWebGPU } from '../tools/webllm/webllmEngine';

// A finger is the main way to point: a phone or tablet, whatever its screen size.
export function isTouchDevice() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(pointer: coarse)').matches;
}

/**
 * @param {string|null} modelId the in-browser model, or null when a server runs the model
 * @returns {Promise<{ok: boolean, reason: string}>}
 */
export async function checkLiveChat(modelId) {
  if (isTouchDevice()) return { ok: false, reason: 'The live chat needs a computer. Open this page on one to try it.' };
  if (!modelId) return { ok: true, reason: '' };
  const gpu = await checkWebGPU(modelId);
  if (gpu.ok) return gpu;
  console.info(`The demo's live chat can't run here: ${gpu.reason}`);
  return {
    ok: false,
    reason: "The live chat runs a small AI model inside your browser, and this one can't run it. A recent Chrome or Edge on a newer computer usually can.",
  };
}
