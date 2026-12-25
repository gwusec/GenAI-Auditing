// CategoryList — the problem categories auditors can choose from for a highlight
// (config.evaluation.spanHighlighting.categories): add, remove, or none at all.

import React, { useState } from 'react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import {
  CATEGORY_DESCRIPTION_MAX, CATEGORY_NAME_MAX, MAX_CATEGORIES, defaultCategories, sameCategory,
} from '../../tools/audit/categories';

/** @param {{categories: Array<{name:string,description?:string}>, onChange: (list: object[]) => void, marks?: string}} props */
export default function CategoryList({ categories, onChange, marks = 'highlights' }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const taken = categories.some((c) => sameCategory(c.name, name));
  const full = categories.length >= MAX_CATEGORIES;

  const add = (e) => {
    e.preventDefault();
    if (!name.trim() || taken || full) return;
    onChange([...categories, { name: name.trim(), description: description.trim() }]);
    setName('');
    setDescription('');
  };

  return (
    <>
      {categories.length > 0 ? (
        <ul aria-label="Problem categories" className="divide-y rounded-md border">
          {categories.map((c) => (
            <li key={c.name} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 grow text-sm">
                <p className="break-words font-semibold">{c.name}</p>
                {c.description && <p className="break-words text-muted-foreground">{c.description}</p>}
              </div>
              <Button
                variant="ghost" size="sm" aria-label={`Remove ${c.name}`}
                onClick={() => onChange(categories.filter((x) => x !== c))}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <span>No categories: auditors only highlight and comment.</span>
          <Button variant="outline" size="sm" onClick={() => onChange(defaultCategories())}>Use the suggested list</Button>
        </div>
      )}

      {full ? (
        <p className="text-sm text-muted-foreground">That is the most a study can have ({MAX_CATEGORIES}).</p>
      ) : (
        <form onSubmit={add} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="sm:w-48">
            <Label htmlFor="category-name" className="mb-1.5 block">New category</Label>
            <Input id="category-name" value={name} maxLength={CATEGORY_NAME_MAX} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grow">
            <Label htmlFor="category-description" className="mb-1.5 block">What it means (optional)</Label>
            <Input id="category-description" value={description} maxLength={CATEGORY_DESCRIPTION_MAX} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <Button type="submit" variant="outline" disabled={!name.trim() || taken}>Add</Button>
        </form>
      )}
      {taken && name.trim() && <p role="status" className="text-sm text-destructive">“{name.trim()}” is already in the list.</p>}
      <p className="text-sm text-muted-foreground">
        If you change this list during a study, {marks} already made keep the category they were given.
      </p>
    </>
  );
}
