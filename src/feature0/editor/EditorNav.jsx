// The study editor's menu: sections grouped as Set up / Collect / Launch, each
// with a ✓ when it has no problems or the number of problems to fix.

import React, { useEffect, useRef } from 'react';
import { Check } from 'lucide-react';
import { Badge } from '../../components/ui/badge';
import { cn } from '../../lib/utils';
import { EDITOR_GROUPS, sectionsFor } from './sections';

/**
 * What the menu shows beside a section: its problem count, "Off" for a turned-off
 * questionnaire, or ✓. Review & share gets a ✓ only once the whole study is clear.
 */
export function sectionMark(sectionId, issues, draft) {
  const n = issues[sectionId].length;
  if (n > 0) return { kind: 'issues', count: n };
  if (sectionId === 'questionnaire' && !draft.config.evaluation.questionnaire.enabled) return { kind: 'off' };
  if (sectionId === 'share') {
    return Object.values(issues).every((list) => list.length === 0) ? { kind: 'ok' } : { kind: 'none' };
  }
  return { kind: 'ok' };
}

function Mark({ mark }) {
  if (mark.kind === 'issues') {
    return <Badge variant="warning" aria-label={`${mark.count} issue${mark.count === 1 ? '' : 's'}`}>{mark.count}</Badge>;
  }
  if (mark.kind === 'off') return <span className="text-xs text-muted-foreground">Off</span>;
  if (mark.kind === 'ok') return <Check size={15} className="text-success" aria-label="No issues" />;
  return null;
}

export default function EditorNav({ current, issues, draft, onSelect }) {
  // On a narrow screen the menu is one sideways-scrolling row: keep the current
  // section in view. (Only the row scrolls, never the page.)
  const rowRef = useRef(null);
  useEffect(() => {
    const row = rowRef.current;
    const item = row && row.querySelector('[aria-current="page"]');
    if (!row || !item || row.scrollWidth <= row.clientWidth) return;
    const left = item.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft;
    row.scrollLeft = Math.max(0, left - (row.clientWidth - item.offsetWidth) / 2);
  }, [current]);

  return (
    <nav aria-label="Study setup sections" className="md:w-56 md:shrink-0">
      <div ref={rowRef} className="flex gap-4 overflow-x-auto pb-1 md:sticky md:top-24 md:flex-col md:gap-5 md:overflow-visible">
        {EDITOR_GROUPS.map((g) => (
          <div key={g.id} role="group" aria-labelledby={`editor-nav-${g.id}`} className="shrink-0">
            <p id={`editor-nav-${g.id}`} className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {g.label}
            </p>
            <ul className="flex gap-1 md:flex-col">
              {sectionsFor(draft.config).filter((s) => s.group === g.id).map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(s.id)}
                    aria-current={current === s.id ? 'page' : undefined}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 whitespace-nowrap rounded-md px-3 py-1.5 text-left text-sm transition-colors',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      current === s.id ? 'bg-primary/12 font-semibold text-primary' : 'text-foreground/80 hover:bg-foreground/5',
                    )}
                  >
                    {s.label}
                    <Mark mark={sectionMark(s.id, issues, draft)} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
