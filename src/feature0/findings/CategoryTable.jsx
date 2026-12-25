// CategoryTable — how many participants marked each kind of problem. Studies with
// a shared opening message count it apart from people's own conversations.

import React from 'react';
import { Card } from '../../components/ui/card';
import { cn } from '../../lib/utils';

export const NO_CATEGORY = 'No category';

function Bar({ value, total }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="h-2.5 min-w-6 flex-1 rounded bg-muted" aria-hidden="true">
        <div className="h-2.5 rounded-r bg-primary" style={{ width: `${total ? (value / total) * 100 : 0}%` }} />
      </div>
      <span className="w-7 text-right font-semibold tabular-nums">{value}</span>
    </div>
  );
}

export default function CategoryTable({ findings, editLink, className }) {
  const { categories, people, openings } = findings;
  const columns = openings.length
    ? [['opening', 'Opening message'], ['own', 'Own conversations']]
    : [['people', 'People']];
  return (
    <Card className={cn('p-4 sm:p-6', className)}>
      <h2 className="text-lg font-semibold">Which problems people marked</h2>
      <p className="mt-1 text-sm text-muted-foreground">Number of people out of {people}. Someone who marks a lot still counts once.</p>
      <table className="mt-4 w-full table-fixed text-sm">
        <thead>
          <tr className="border-b text-left align-bottom text-muted-foreground">
            <th scope="col" className="w-[34%] pb-2 pr-3 font-medium">Category</th>
            {columns.map(([key, label]) => <th key={key} scope="col" className="pb-2 pr-3 font-medium">{label}</th>)}
          </tr>
        </thead>
        <tbody>
          {categories.map((c) => (
            <tr key={c.name ?? ''} className="border-b">
              <th scope="row" className="break-words py-3.5 pr-3 text-left font-medium">{c.name ?? NO_CATEGORY}</th>
              {columns.map(([key]) => <td key={key} className="py-3.5 pr-3"><Bar value={c[key]} total={people} /></td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-4 text-sm text-muted-foreground">Participants choose the category when they highlight. {editLink}</p>
    </Card>
  );
}
