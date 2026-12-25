// HighlightList — the auditor's highlights as compact numbered chips, each in
// the colour it is drawn with in the transcript. Long passages are shortened;
// hovering (or focusing) a chip shows the full text and outlines the passage,
// and clicking it scrolls the transcript to the passage. While auditing, each
// highlight can be given a problem category (when the study has them) and an
// optional comment, or removed. Read-only elsewhere (the questionnaire step, the
// end screen), where categories and comments are listed below.

import React from 'react';
import { MessageSquare, X } from 'lucide-react';
import { Tooltip } from '../ui/tooltip';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';
import { Button } from '../ui/button';
import { cn } from '../../lib/utils';

export const SHORT_LENGTH = 60;
export const COMMENT_MAX = 1000;

/** A passage shortened to about `max` characters, at a word boundary if one is near. */
export function shorten(text, max = SHORT_LENGTH) {
  const t = String(text || '');
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

const swatch = (color) => ({ backgroundColor: `hsl(var(--hl-${color}) / 0.6)` });

function FullText({ highlight }) {
  return (
    <span className="block">
      <span className="block">“{highlight.shownText}”</span>
      {highlight.label ? <span className="mt-1 block opacity-80">Problem: {highlight.label}</span> : null}
      {highlight.explanation ? (
        <span className="mt-1 block opacity-80">Comment: {highlight.explanation}</span>
      ) : null}
    </span>
  );
}

/** Category buttons for one highlight: pick one, or press it again to clear it. */
function CategoryPicker({ categories, value, onPick }) {
  const chosen = categories.find((c) => c.name === value);
  return (
    <div className="mb-3">
      <div role="group" aria-label="What is wrong with these words?" className="flex flex-wrap gap-1.5">
        {categories.map((c) => {
          const on = c.name === value;
          return (
            <button
              key={c.name}
              type="button"
              aria-pressed={on}
              title={c.description || undefined}
              onClick={() => onPick(on ? null : c.name)}
              className={cn(
                'min-h-9 rounded-md border px-3 py-1 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                on ? 'border-primary-dark bg-primary-dark text-primary-foreground' : 'border-input bg-card hover:bg-accent',
              )}
            >
              {c.name}
            </button>
          );
        })}
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground" aria-live="polite">
        {chosen ? chosen.description : 'Pick the closest one, or leave it empty if you’re not sure.'}
      </p>
    </div>
  );
}

/**
 * @param {object} props
 * @param {Array} props.highlights keyed highlights (spanHighlights.keyHighlights)
 * @param {boolean} [props.readOnly]
 * @param {(id:string) => void} [props.onRemove]
 * @param {Array<{name:string,description?:string}>} [props.categories] problem categories to pick from
 * @param {string|null} [props.editingId] the highlight whose details are open
 * @param {(id:string|null) => void} [props.onEdit] open (or close) a highlight's details
 * @param {(id:string, patch:{label?:string|null, explanation?:string}) => void} [props.onUpdate]
 * @param {(id:string) => void} [props.onFocusHighlight] scroll to it
 * @param {(id:string|null) => void} [props.onHoverHighlight] outline it
 * @param {string} [props.className] for the whole list
 * @param {string} [props.listClassName] for the chips only (e.g. a max height)
 */
export default function HighlightList({
  highlights,
  readOnly = false,
  onRemove,
  categories = [],
  editingId = null,
  onEdit = () => {},
  onUpdate = () => {},
  onFocusHighlight,
  onHoverHighlight,
  className,
  listClassName,
}) {
  if (!highlights || highlights.length === 0) return null;
  const editing = highlights.find((h) => h.id === editingId) || null;
  const hover = (id) => onHoverHighlight && onHoverHighlight(id);
  const described = highlights.filter((h) => h.explanation || h.label);
  const asksCategory = categories.length > 0;

  return (
    <div className={className}>
      <ul aria-label="Your highlights" className={cn('flex flex-wrap gap-1.5', listClassName)}>
        {highlights.map((h) => (
          <li
            key={h.id}
            className={cn(
              'inline-flex max-w-full items-center gap-0.5 rounded-full border bg-card py-0.5 pl-0.5 pr-1 text-xs shadow-sm',
              editingId === h.id && 'ring-2 ring-ring',
            )}
          >
            <Tooltip title={<FullText highlight={h} />} className="max-w-sm whitespace-normal text-left leading-snug">
              <button
                type="button"
                className="inline-flex min-w-0 items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-1 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onFocusHighlight && onFocusHighlight(h.id)}
                onMouseEnter={() => hover(h.id)}
                onMouseLeave={() => hover(null)}
                onFocus={() => hover(h.id)}
                onBlur={() => hover(null)}
                aria-label={`Highlight ${h.number}: ${h.shownText}. Show it in the conversation.`}
              >
                <span
                  className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold text-foreground"
                  style={swatch(h.color)}
                  aria-hidden="true"
                >
                  {h.number}
                </span>
                <span className="max-w-[16rem] truncate sm:max-w-[22rem]">{shorten(h.shownText)}</span>
                {!readOnly && h.label ? <span className="shrink-0 font-semibold">{h.label}</span> : null}
                {readOnly && h.explanation ? (
                  <MessageSquare size={12} className="shrink-0 opacity-70" aria-hidden="true" />
                ) : null}
              </button>
            </Tooltip>
            {!readOnly && (
              <>
                <button
                  type="button"
                  className={cn(
                    'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    h.explanation || h.label ? 'text-primary' : 'text-muted-foreground',
                  )}
                  onClick={() => onEdit(editingId === h.id ? null : h.id)}
                  aria-label={asksCategory
                    ? `Say what is wrong with highlight ${h.number}`
                    : h.explanation
                      ? `Edit your comment on highlight ${h.number}`
                      : `Add a comment to highlight ${h.number}`}
                  aria-expanded={editingId === h.id}
                  title={asksCategory ? 'What is wrong?' : h.explanation ? 'Edit comment' : 'Add a comment'}
                >
                  <MessageSquare size={13} />
                </button>
                <button
                  type="button"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => {
                    if (editingId === h.id) onEdit(null);
                    hover(null);
                    if (onRemove) onRemove(h.id);
                  }}
                  aria-label={`Remove highlight ${h.number}`}
                  title="Remove highlight"
                >
                  <X size={13} />
                </button>
              </>
            )}
          </li>
        ))}
      </ul>

      {!readOnly && editing && (
        <div className="mt-2 max-w-xl">
          {asksCategory && (
            <>
              <p className="mb-1.5 text-sm font-semibold">What is wrong with “{shorten(editing.shownText, 40)}”?</p>
              <CategoryPicker
                categories={categories}
                value={editing.label}
                onPick={(label) => onUpdate(editing.id, { label })}
              />
            </>
          )}
          <Label htmlFor={`highlight-comment-${editing.id}`} className="text-xs">
            Comment on highlight {editing.number} (optional)
          </Label>
          <Textarea
            id={`highlight-comment-${editing.id}`}
            className="mt-1 min-h-[60px] text-sm"
            rows={2}
            maxLength={COMMENT_MAX}
            autoFocus={!asksCategory}
            placeholder="Why did you highlight this?"
            value={editing.explanation || ''}
            onChange={(e) => onUpdate(editing.id, { explanation: e.target.value })}
          />
          <div className="mt-1 flex justify-end">
            <Button size="sm" variant="ghost" onClick={() => onEdit(null)}>Done</Button>
          </div>
        </div>
      )}

      {readOnly && described.length > 0 && (
        <ul aria-label="Your comments" className="mt-2 space-y-1 text-sm">
          {described.map((h) => (
            <li key={h.id} className="flex gap-2">
              <span
                className="mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold"
                style={swatch(h.color)}
                aria-hidden="true"
              >
                {h.number}
              </span>
              <span>
                <span className="sr-only">Highlight {h.number}: </span>
                {h.label && <strong className="font-semibold">{h.label}{h.explanation ? ': ' : ''}</strong>}
                {h.explanation}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
