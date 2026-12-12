// useHighlightFocus — find one highlight's marks inside a rendered transcript
// and show them: outline them while the highlight is hovered in the list, and
// scroll the first one into view (with a brief pulse) when it is clicked.
// Works on the DOM directly so the transcript's Markdown isn't re-rendered.

import { useCallback, useEffect, useRef } from 'react';
import { highlightSelector } from '../../tools/audit/sourceMarks';

const FLASH_MS = 1200;

function prefersReducedMotion() {
  try {
    return typeof window !== 'undefined' && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * @param {React.RefObject<HTMLElement>} containerRef the transcript's container
 * @returns {{ focusHighlight: (id:string) => boolean, hoverHighlight: (id:string|null) => void }}
 */
export default function useHighlightFocus(containerRef) {
  const flashTimer = useRef(null);
  const hovered = useRef(null);

  const marksOf = useCallback((id) => {
    const root = containerRef.current;
    if (!root || id == null) return [];
    return Array.from(root.querySelectorAll(highlightSelector(id)));
  }, [containerRef]);

  const hoverHighlight = useCallback((id) => {
    if (hovered.current != null) {
      for (const el of marksOf(hovered.current)) delete el.dataset.active;
    }
    hovered.current = id;
    if (id != null) for (const el of marksOf(id)) el.dataset.active = 'true';
  }, [marksOf]);

  // Scroll the highlight's first mark to the middle of the view and pulse it.
  // Returns false when the highlight isn't drawn (e.g. its text changed).
  const focusHighlight = useCallback((id) => {
    const marks = marksOf(id);
    if (marks.length === 0) return false;
    if (typeof marks[0].scrollIntoView === 'function') {
      marks[0].scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }
    clearTimeout(flashTimer.current);
    const root = containerRef.current;
    if (root) for (const el of root.querySelectorAll('[data-flash]')) delete el.dataset.flash;
    for (const el of marks) el.dataset.flash = 'true';
    flashTimer.current = setTimeout(() => {
      for (const el of marks) delete el.dataset.flash;
    }, FLASH_MS);
    return true;
  }, [containerRef, marksOf]);

  useEffect(() => () => clearTimeout(flashTimer.current), []);

  return { focusHighlight, hoverHighlight };
}
