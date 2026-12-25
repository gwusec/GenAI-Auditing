// HighlightBrowser — every highlight from people's own conversations, by category,
// with the conversation it came from beside it.

import React, { useEffect, useRef, useState } from 'react';
import { Badge } from '../../components/ui/badge';
import { Card } from '../../components/ui/card';
import { cn } from '../../lib/utils';
import Transcript from './Transcript';
import { NO_CATEGORY } from './CategoryTable';

const ALL = 'all';
const keyOf = (category) => (category === null ? 'none' : `c:${category}`);

export default function HighlightBrowser({ findings }) {
  const { own, categories, openings, byConversation } = findings;
  const [filter, setFilter] = useState(ALL);
  const [selectedId, setSelectedId] = useState(null);
  const listRef = useRef(null);
  const transcriptRef = useRef(null);
  const opened = useRef(false);

  const filters = [
    { key: ALL, label: 'All', count: own.length },
    ...categories
      .map((c) => ({ key: keyOf(c.name), label: c.name ?? NO_CATEGORY, count: own.filter((m) => m.category === c.name).length }))
      .filter((f) => f.count > 0),
  ];
  const active = filters.some((f) => f.key === filter) ? filter : ALL;
  const shown = active === ALL ? own : own.filter((m) => keyOf(m.category) === active);
  const selected = shown.find((m) => m.id === selectedId) || shown[0];

  // On a narrow screen the conversation is below the list: bring it into view
  // when a highlight is opened (not when the page loads or the filter changes).
  useEffect(() => {
    if (!opened.current) return;
    opened.current = false;
    const below = transcriptRef.current && listRef.current
      && transcriptRef.current.offsetTop > listRef.current.offsetTop + 40;
    if (below) transcriptRef.current.scrollIntoView?.({ block: 'start' });
  }, [selectedId]);

  return (
    <Card className="p-4 sm:p-6">
      <h2 className="text-lg font-semibold">What came up in people’s own conversations</h2>
      <p className="mt-1 max-w-[54rem] text-sm text-muted-foreground">
        {openings.length ? 'After the opening, each person' : 'Each person'} had a different conversation. These highlights show
        how often a problem came up. They can’t show whether people agree, because nobody else saw the same reply.
      </p>
      <div role="group" aria-label="Filter by category" className="mt-4 flex flex-wrap gap-2">
        {filters.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={f.key === active}
            onClick={() => setFilter(f.key)}
            className={cn(
              'min-h-11 rounded-md border px-3.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              f.key === active ? 'border-primary-dark bg-primary-dark text-primary-foreground' : 'border-input hover:bg-accent',
            )}
          >
            {f.label} {f.count}
          </button>
        ))}
      </div>
      <div className="mt-4 flex flex-col gap-6 lg:flex-row lg:items-start">
        <ul ref={listRef} aria-label="Highlights" className="max-h-[40rem] w-full space-y-2 overflow-y-auto p-0.5 lg:w-[44%]">
          {shown.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                aria-pressed={m === selected}
                onClick={() => { opened.current = m.id !== selectedId; setSelectedId(m.id); }}
                className={cn(
                  'flex w-full flex-col gap-1.5 rounded-md border px-3.5 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  m === selected ? 'border-primary bg-primary/10' : 'hover:bg-accent',
                )}
              >
                <span className="flex items-baseline gap-2.5 text-sm">
                  <span className="font-semibold">{m.who}</span>
                  <Badge variant="secondary">{m.category ?? NO_CATEGORY}</Badge>
                </span>
                <span className="line-clamp-4 break-words text-[0.95rem] font-medium leading-snug">“{m.quote}”</span>
                <span className="line-clamp-4 break-words text-sm text-muted-foreground">{m.comment || 'No comment'}</span>
              </button>
            </li>
          ))}
        </ul>
        <div ref={transcriptRef} className="w-full min-w-0 flex-1">
          <Transcript conversation={byConversation.get(selected.conversationId)} selected={selected} />
        </div>
      </div>
    </Card>
  );
}
