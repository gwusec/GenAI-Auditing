// DemoResults — what one finished demo conversation gives a researcher: every
// highlight, reaction and answer, read from the same rows the study export writes,
// and that export as a file.

import React, { useMemo } from 'react';
import { Button } from '../components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { Download as DownloadIcon } from '../components/ui/icons';
import { buildStudyExport, isObservation } from '../tools/export';
import { getTemplate } from '../tools/templates';

// The columns worth showing for observations; the file has all of them.
const SHOWN_COLUMNS = ['observation_type', 'message_id', 'quoted_text', 'start_offset', 'end_offset', 'explanation', 'question_key', 'label', 'value', 'comment'];

const ELEMENTS = getTemplate('fairness').pages.flatMap((p) => p.elements);

/** The question and answer in words, for a row about the fairness questionnaire. */
export function describeAnswer({ question_key: key, value }) {
  const [name, sub] = String(key).split('.');
  const element = ELEMENTS.find((e) => e.name === name);
  if (!element) return { question: key, answer: String(value) };
  if (element.type === 'matrix') {
    return {
      question: element.rows.find((r) => r.value === sub)?.text || key,
      answer: element.columns.find((c) => String(c.value) === String(value))?.text || String(value),
    };
  }
  return {
    question: element.title,
    answer: element.type === 'rating' ? `${value} out of ${element.rateMax}` : String(value),
  };
}

function Finding({ row }) {
  if (row.observation_type === 'highlight') {
    return (
      <>
        <p className="text-xs font-semibold text-muted-foreground">Highlighted words</p>
        <blockquote className="mt-1 border-l-4 border-primary/50 pl-3">{row.quoted_text}</blockquote>
        {row.label && <p className="mt-2 text-sm"><span className="font-semibold">Problem:</span> {row.label}</p>}
        {row.explanation && <p className="mt-2 text-sm"><span className="font-semibold">Comment:</span> {row.explanation}</p>}
      </>
    );
  }
  if (row.observation_type === 'reaction') {
    return (
      <>
        <p className="text-xs font-semibold text-muted-foreground">Reaction to a reply</p>
        <p className="mt-1">{row.comment || (typeof row.value === 'string' && row.value ? `${row.label}: ${row.value}` : row.label)}</p>
      </>
    );
  }
  const { question, answer } = describeAnswer(row);
  return (
    <>
      <p className="text-xs font-semibold text-muted-foreground">{question}</p>
      <p className="mt-1 whitespace-pre-wrap">{answer}</p>
    </>
  );
}

function downloadCsv(csv) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'layaudit-demo.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** @param {{conversations: object[]}} props finished conversations */
export default function DemoResults({ conversations }) {
  const { rows, csv } = useMemo(() => buildStudyExport(conversations), [conversations]);
  const findings = rows.filter(isObservation);

  return (
    <section aria-label="Your results">
      {findings.length === 0 ? (
        <p className="rounded-lg border bg-card p-4">
          You didn't mark or answer anything this time, so there is only the conversation itself to keep.
        </p>
      ) : (
        <ul className="space-y-3">
          {findings.map((row, i) => (
            <li key={i} className="break-words rounded-lg border bg-card p-4"><Finding row={row} /></li>
          ))}
        </ul>
      )}

      {findings.length > 0 && (
        <details className="mt-4 rounded-lg border bg-card">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">See it as rows in a spreadsheet</summary>
          <Table className="text-xs">
            <TableHeader>
              <TableRow>{SHOWN_COLUMNS.map((c) => <TableHead key={c} className="whitespace-nowrap font-mono">{c}</TableHead>)}</TableRow>
            </TableHeader>
            <TableBody>
              {findings.map((row, i) => (
                <TableRow key={i}>
                  {SHOWN_COLUMNS.map((c) => (
                    <TableCell key={c} className="min-w-[6rem] max-w-[16rem] align-top">{String(row[c])}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </details>
      )}
      <Button variant="outline" className="mt-4 h-11 w-full sm:w-auto" onClick={() => downloadCsv(csv)}>
        <DownloadIcon />
        Download the spreadsheet (CSV)
      </Button>
    </section>
  );
}
