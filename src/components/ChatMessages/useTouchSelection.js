// useTouchSelection — words selected by touch, for screens where people highlight
// a chatbot's replies. A phone's selection changes as its handles are dragged and
// has no "mouse released" moment, so it can't be added by itself: the screen
// offers a button for it instead (spread `keepSelection` on that button).

import { useCallback, useEffect, useRef, useState } from 'react';

/** For the button that adds the selection: pressing it must not lose the selection. */
export const keepSelection = { 'data-keep-selection': '' };

// Longer than the wait between lifting a finger and its click.
const CLICK_WAIT_MS = 400;

/**
 * @param {boolean} enabled
 * @param {() => object|null} read the current selection as the caller stores it, or null
 * @returns {{ selection: object|null, isTouch: () => boolean, clear: () => void }}
 *   `isTouch`: the last press was a finger, so its mouse events aren't a selection
 */
export default function useTouchSelection(enabled, read) {
  const [selection, setSelection] = useState(null);
  const touching = useRef(false);
  const latestRead = useRef(read);
  latestRead.current = read;

  useEffect(() => {
    if (!enabled) { setSelection(null); return undefined; }
    // iOS drops the selection when a button is pressed, before the click arrives,
    // so changes are ignored during that press.
    let kept = false;
    let timer = null;
    const update = () => { if (!kept) setSelection(touching.current ? latestRead.current() : null); };
    const onPointerDown = (e) => {
      touching.current = e.pointerType === 'touch';
      clearTimeout(timer);
      kept = Boolean(e.target.closest?.('[data-keep-selection]'));
    };
    const onPointerEnd = () => {
      if (!kept) return;
      clearTimeout(timer);
      timer = setTimeout(() => { kept = false; update(); }, CLICK_WAIT_MS);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointerup', onPointerEnd, true);
    document.addEventListener('pointercancel', onPointerEnd, true);
    document.addEventListener('selectionchange', update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointerup', onPointerEnd, true);
      document.removeEventListener('pointercancel', onPointerEnd, true);
      document.removeEventListener('selectionchange', update);
    };
  }, [enabled]);

  const isTouch = useCallback(() => touching.current, []);
  const clear = useCallback(() => {
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  }, []);
  return { selection, isTouch, clear };
}
