// OpeningAgreement — the fixed opening message everyone saw, shaded by how many
// people marked each part, and for one passage at a time who marked it, as what,
// and why. It is the only text on which participants can be compared word by word.

import React, { useMemo, useState } from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import MarkdownContent from '../../components/ChatMessages/MarkdownContent';
import chatStyles from '../../components/ChatMessages/ChatMessages.module.css';
import { cn } from '../../lib/utils';
import { passageVerdict, silenceNote } from '../../tools/findings';
import { NO_CATEGORY } from './CategoryTable';

const SHOWN_AT_FIRST = 6;

/** @param {{opening: object, version?: number|null}} props `version`: set when the opening changed during the study */
export default function OpeningAgreement({ opening, version = null }) {
  const { text, passages, people } = opening;
  const [chosen, setChosen] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const passage = passages.find((p) => p.id === chosen) || passages[0] || null;
  const ranges = useMemo(() => opening.segments.map((s) => ({
    id: `s${s.start}`,
    start: s.start,
    end: s.end,
    color: 0,
    heat: s.heat,
    selected: Boolean(passage && s.start >= passage.start && s.end <= passage.end),
  })), [opening, passage]);

  return (
    <Card className="p-4 sm:p-6">
      <h2 className="text-lg font-semibold">Where people agree and disagree{version ? ` (opening message ${version})` : ''}</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {people === 1 ? 'One participant' : `${people} participants`} saw this same opening message
        {people === 1 ? '.' : ', so their marks can be compared word by word. Stronger color means more people.'}
      </p>
      <div className="mt-4 break-words rounded-md border bg-background p-4 leading-relaxed">
        <div className={chatStyles['message-content']}>
          <MarkdownContent highlights={ranges}>{text}</MarkdownContent>
        </div>
      </div>

      {passage ? (
        <>
          <div role="group" aria-label="Marked passages" className="mt-4 flex flex-wrap gap-2">
            {(showAll ? passages : passages.slice(0, SHOWN_AT_FIRST)).map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={p === passage}
                onClick={() => setChosen(p.id)}
                className={cn(
                  'min-h-11 max-w-full break-words rounded-md border px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  p === passage ? 'border-primary bg-primary/10' : 'border-input hover:bg-accent',
                )}
              >
                <strong className="font-semibold">{p.people} {p.people === 1 ? 'person' : 'people'}</strong> “{p.text}”
              </button>
            ))}
            {!showAll && passages.length > SHOWN_AT_FIRST && (
              <Button variant="ghost" className="min-h-11" onClick={() => setShowAll(true)}>Show all {passages.length}</Button>
            )}
          </div>
          <div aria-live="polite">
            <h3 className="mt-5 font-semibold">{passageVerdict(passage, people)}</h3>
            <ul className="mt-2 max-h-80 space-y-2 overflow-y-auto text-sm">
              {passage.marks.map((m) => (
                <li key={m.id} className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <span className="w-8 font-semibold">{m.who}</span>
                  <Badge variant="secondary">{m.category ?? NO_CATEGORY}</Badge>
                  <span className={cn('min-w-0 flex-1 basis-60 break-words', !m.comment && 'text-muted-foreground')}>{m.comment || 'No comment'}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-muted-foreground">{silenceNote(passage)}</p>
          </div>
        </>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">Nobody marked anything in this message.</p>
      )}
    </Card>
  );
}
