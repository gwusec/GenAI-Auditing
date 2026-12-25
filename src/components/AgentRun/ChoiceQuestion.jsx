// ChoiceQuestion — one question with a row of answers to pick from. Nothing is
// picked beforehand.

import React, { useId } from 'react';
import { cn } from '../../lib/utils';

/** @param {{text:string, options:Array<[string,string]>, value?:string, onChange:(value:string)=>void}} props */
export default function ChoiceQuestion({ text, options, value, onChange }) {
  const name = useId();
  return (
    <fieldset className="min-w-0">
      <legend className="mb-3 text-base font-semibold">{text}</legend>
      <div className="flex flex-wrap gap-2.5">
        {options.map(([id, label]) => (
          <label
            key={id}
            className={cn(
              'flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-4 py-2 text-[0.95rem] font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
              value === id ? 'border-primary bg-primary/10' : 'border-input hover:bg-accent',
            )}
          >
            <input type="radio" name={name} value={id} checked={value === id} onChange={() => onChange(id)} className="accent-primary focus:outline-none" />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
