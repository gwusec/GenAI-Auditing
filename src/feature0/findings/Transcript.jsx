// Transcript — one participant's conversation for the investigator, with all of
// their highlights drawn and the selected one, its category and comment, picked out.

import React, { useEffect, useMemo, useRef } from 'react';
import MarkdownContent from '../../components/ChatMessages/MarkdownContent';
import chatStyles from '../../components/ChatMessages/ChatMessages.module.css';
import { cn } from '../../lib/utils';
import { NO_CATEGORY } from './CategoryTable';

function Message({ message, who, marks, selected }) {
  const mine = message.author === 'user';
  const ranges = useMemo(() => marks
    .filter((m) => m.resolved && m.messageId === message.id)
    // The selected one last, so it is drawn on top of any it overlaps.
    .sort((a, b) => (a === selected) - (b === selected))
    .map((m) => ({
      id: m.id, start: m.startOffset, end: m.endOffset, color: 0, heat: m === selected ? 5 : 1, selected: m === selected,
    })), [marks, message.id, selected]);
  return (
    <li className={cn('flex flex-col gap-1', mine ? 'items-end' : 'items-start')}>
      <span className="text-xs text-muted-foreground">
        {mine ? who : 'Chatbot'}{message.edited ? ' (edited message)' : ''}{message.interrupted ? ' (cut off before it finished)' : ''}
      </span>
      <div className={cn(
        'max-w-[90%] break-words rounded-lg border px-3.5 py-2.5 text-[0.95rem] leading-relaxed',
        mine ? 'border-primary/30 bg-primary/10' : 'bg-card',
      )}
      >
        <div className={chatStyles['message-content']}>
          <MarkdownContent highlights={ranges}>{message.content}</MarkdownContent>
        </div>
      </div>
      {selected.messageId === message.id && (
        <p className="max-w-[90%] break-words text-sm text-muted-foreground">
          <strong className="font-semibold text-foreground">{selected.category ?? NO_CATEGORY}.</strong> {selected.comment || 'No comment.'}
          {!selected.resolved && ' The highlighted words no longer match this message, so they aren’t drawn.'}
        </p>
      )}
    </li>
  );
}

export default function Transcript({ conversation, selected }) {
  const { id, who, messages, marks } = conversation;
  const ref = useRef(null);
  // Bring the selected words into view inside this box, without moving the page.
  useEffect(() => {
    const box = ref.current;
    const mark = box?.querySelector('[data-selected="true"]');
    if (box && mark) box.scrollTop += mark.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 3;
  }, [selected]);

  return (
    <section aria-label={`${who}’s conversation`} className="rounded-md border bg-background">
      <h3 className="flex flex-wrap items-baseline justify-between gap-x-3 px-4 pt-4 text-sm font-semibold">
        {who}’s conversation
        <span className="font-mono text-xs font-normal text-muted-foreground" title="Conversation ID, as in the data">{String(id).slice(0, 8)}</span>
      </h3>
      <ul ref={ref} tabIndex={0} aria-label="Messages" className="max-h-[37rem] space-y-3 overflow-y-auto p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {messages.map((m) => (m.type === 'separator'
          ? <li key={m.id} className="border-t pt-2 text-center text-xs text-muted-foreground">Conversation restarted</li>
          : <Message key={m.id} message={m} who={who} marks={marks} selected={selected} />))}
      </ul>
    </section>
  );
}
