// ProblemNote — a participant's note on a step, or on something missing: their own
// words first, then an optional category.

import React, { useEffect, useId, useRef } from 'react';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';
import { cn } from '../../lib/utils';

export const NOTE_MAX = 2000;

/**
 * @param {{question:string, note:{comment?:string, category?:string|null}, categories:object[],
 *   onChange:(patch:object)=>void, onDone?:()=>void, onRemove:()=>void, removeLabel?:string}} props
 */
export default function ProblemNote({ question, note, categories, onChange, onDone, onRemove, removeLabel = 'Remove mark' }) {
  const id = useId();
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  const chosen = categories.find((c) => c.name === note.category);
  return (
    <div className="flex flex-col gap-4 rounded-md bg-muted/60 p-4">
      <div>
        <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">{question}</label>
        <Textarea id={id} ref={ref} rows={3} maxLength={NOTE_MAX} className="bg-card" value={note.comment || ''} onChange={(e) => onChange({ comment: e.target.value })} />
      </div>
      {categories.length > 0 && (
        <div role="group" aria-labelledby={`${id}-categories`}>
          <p id={`${id}-categories`} className="mb-2 text-sm">Does one of these fit? You can skip this.</p>
          <div className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <button
                key={c.name}
                type="button"
                title={c.description || undefined}
                aria-pressed={c.name === note.category}
                onClick={() => onChange({ category: c.name === note.category ? null : c.name })}
                className={cn(
                  'min-h-11 rounded-md border bg-card px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9',
                  c.name === note.category ? 'border-primary bg-primary/10' : 'border-input hover:bg-accent',
                )}
              >
                {c.name}
              </button>
            ))}
          </div>
          {chosen?.description && <p className="mt-2 text-sm text-muted-foreground">{chosen.description}</p>}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {onDone && <Button onClick={onDone}>Done</Button>}
        <Button variant="ghost" onClick={onRemove}>{removeLabel}</Button>
      </div>
    </div>
  );
}
