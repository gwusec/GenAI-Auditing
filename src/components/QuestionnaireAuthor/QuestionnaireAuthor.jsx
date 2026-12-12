// QuestionnaireAuthor — the in-house questionnaire builder (Phase C step 4; SC-7 /
// D1, reworked for [20]). A visual editor over the tested authoring helpers that
// emits SurveyJS JSON, a preview that renders the real auditor questionnaire, and
// a raw-JSON escape hatch. Every path runs validateSurveyJSON before the schema is
// reported, so a malformed schema can't be saved (PRD §9 D1).
//
// Built on the MIT-licensed survey-core only: SurveyJS Creator is a paid product.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CircleDot, SquareCheck, ChevronsUpDown, ToggleLeft, SlidersHorizontal, Grid3x3,
  TextCursorInput, TextAlignStart, Hash, Braces, ArrowUp, ArrowDown, CopyPlus, Trash2,
  ChevronDown, ChevronRight, Plus, X,
} from 'lucide-react';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';
import { Button } from '../ui/button';
import { Alert, AlertDescription } from '../ui/alert';
import { Badge } from '../ui/badge';
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '../ui/select';
import { cn } from '../../lib/utils';
import {
  QUESTION_TYPES, questionTypeOf, blankQuestionnaire, addPage, removePage,
  addQuestion, updateQuestion, removeQuestion, moveQuestion, duplicateQuestion,
  setTitle, setDescription, setPageTitle, setPageDescription,
  choiceText, choiceValue, updateChoice, addChoice, removeChoice, duplicateChoiceValues,
} from '../../tools/audit/authoring';
import { validateSurveyJSON, countQuestions } from '../../tools/audit/questionnaire';
import { QUESTIONNAIRE_TEMPLATES, getTemplate } from '../../tools/templates';
import Questionnaire from '../Questionnaire/Questionnaire';

const TYPE_ICONS = {
  single: CircleDot,
  multiple: SquareCheck,
  dropdown: ChevronsUpDown,
  yesNo: ToggleLeft,
  rating: SlidersHorizontal,
  matrix: Grid3x3,
  shortText: TextCursorInput,
  longText: TextAlignStart,
  number: Hash,
};

// SurveyJS strings may be localized ({ default: 'Title', fr: 'Titre' }).
const textOf = (v) => {
  if (v && typeof v === 'object') return String(v.default ?? Object.values(v)[0] ?? '');
  return v == null ? '' : String(v);
};
const pageLabel = (p, i) => textOf(p && p.title) || `Page ${i + 1}`;
const optionalNumber = (v) => (v === '' || Number.isNaN(Number(v)) ? undefined : Number(v));

// --- Choices, rows and columns ------------------------------------------------------

function ChoiceList({ label, noun, items, onChange, showValues }) {
  const list = Array.isArray(items) ? items : [];
  // Keep a numeric scale numeric when a value is edited (templates use 1–6).
  const numeric = list.some((c) => typeof choiceValue(c) === 'number');
  const parse = (s) => (numeric && /^-?\d+(\.\d+)?$/.test(s.trim()) ? Number(s) : s);
  const dupes = duplicateChoiceValues(list);
  // Value boxes fit the longest value: narrow for a 1–6 scale, wider for ids.
  const valueWidth = `${Math.min(Math.max(...list.map((c) => String(choiceValue(c) ?? '').length), 2), 18) + 3}ch`;
  return (
    <fieldset className="min-w-0 flex-1">
      <legend className="mb-1.5 text-sm font-medium">{label}</legend>
      {showValues && (
        <p className="mb-1.5 text-xs text-muted-foreground">
          Left: the value the export records. Right: what auditors see.
        </p>
      )}
      <ul className="space-y-1.5">
        {list.map((c, i) => (
          <li key={i} className="flex items-center gap-1.5">
            {showValues && (
              <Input
                aria-label={`${noun} ${i + 1} value`} className="h-8 shrink-0 px-2 font-mono text-xs"
                style={{ width: valueWidth }}
                value={String(choiceValue(c) ?? '')}
                onChange={(e) => onChange(updateChoice(list, i, { value: parse(e.target.value) }))}
              />
            )}
            <Input
              aria-label={`${noun} ${i + 1}`} className="h-8"
              value={choiceText(c)}
              onChange={(e) => onChange(updateChoice(list, i, { text: e.target.value }))}
            />
            <Button
              type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0"
              aria-label={`Remove ${noun.toLowerCase()} ${i + 1}`} title="Remove"
              disabled={list.length <= 1} onClick={() => onChange(removeChoice(list, i))}
            >
              <X size={15} />
            </Button>
          </li>
        ))}
      </ul>
      <Button type="button" variant="ghost" size="sm" className="mt-1 h-7 px-2" onClick={() => onChange(addChoice(list, `${noun} ${list.length + 1}`))}>
        <Plus size={15} />Add {noun.toLowerCase()}
      </Button>
      {dupes.length > 0 && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          More than one {noun.toLowerCase()} has the value {dupes.join(', ')}. Give each its own value under Advanced.
        </p>
      )}
    </fieldset>
  );
}

// --- One question's editor (shown when its row is expanded) ---------------------------

function Field({ id, label, help, children }) {
  return (
    <div className="min-w-0">
      <Label htmlFor={id} className="mb-1 block text-xs font-medium">{label}</Label>
      {children}
      {help && <p className="mt-1 text-xs text-muted-foreground">{help}</p>}
    </div>
  );
}

// The question ID is the export column and what conditions refer to. It is
// committed on blur, so the row isn't re-keyed on every keystroke.
function NameField({ id, name, taken, onCommit }) {
  const [text, setText] = useState(name);
  useEffect(() => setText(name), [name]);
  const clean = text.trim();
  const problem = !clean ? 'The ID can’t be empty.'
    : taken.has(clean) && clean !== name ? 'Another question already uses this ID.'
      : !/^[A-Za-z0-9_.-]+$/.test(clean) ? 'Use letters, digits, _ . or - only.' : null;
  const commit = () => { if (!problem && clean !== name) onCommit(clean); else if (problem) setText(name); };
  return (
    <Field id={id} label="Question ID" help="The column name in the export. Changing it after auditors have answered splits your data.">
      <Input
        id={id} className="h-8 font-mono text-xs" value={text}
        onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        aria-invalid={Boolean(problem)}
      />
      {problem && <p className="mt-1 text-xs text-destructive">{problem}</p>}
    </Field>
  );
}

function QuestionEditor({ q, pageIndex, pages, takenNames, onPatch, onMoveToPage, onDuplicate, onRemove }) {
  const t = questionTypeOf(q);
  const [advanced, setAdvanced] = useState(false);
  const id = `qa-${q.name}`;
  const choices = (key, label, noun) => (
    <ChoiceList label={label} noun={noun} items={q[key]} showValues={advanced} onChange={(v) => onPatch({ [key]: v })} />
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[220px] grow">
          <Field id={`${id}-title`} label="Question">
            <Input id={`${id}-title`} className="h-8" value={textOf(q.title)} onChange={(e) => onPatch({ title: e.target.value })} />
          </Field>
        </div>
        <label className="flex h-8 items-center gap-2">
          <Switch checked={!!q.isRequired} onCheckedChange={(checked) => onPatch({ isRequired: checked === true })} />
          <span className="text-sm">Required</span>
        </label>
      </div>
      <Field id={`${id}-desc`} label="Help text (optional)">
        <Input id={`${id}-desc`} className="h-8" value={textOf(q.description)} onChange={(e) => onPatch({ description: e.target.value || undefined })} />
      </Field>

      {!t && (
        <Alert variant="info">
          <AlertDescription>
            This is a SurveyJS <code>{String(q.type)}</code> element, which this builder doesn&apos;t edit. Change it in the Raw JSON tab.
          </AlertDescription>
        </Alert>
      )}
      {t && ['single', 'multiple', 'dropdown'].includes(t.key) && choices('choices', 'Choices', 'Option')}
      {t && t.key === 'matrix' && (
        <div className="flex flex-col gap-4 sm:flex-row">
          {choices('rows', 'Rows (statements)', 'Statement')}
          {choices('columns', 'Columns (scale)', 'Column')}
        </div>
      )}
      {t && t.key === 'rating' && (
        Array.isArray(q.rateValues) ? (
          <p className="text-xs text-muted-foreground">This scale lists its own values. Change them in the Raw JSON tab.</p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field id={`${id}-min`} label="From">
              <Input id={`${id}-min`} type="number" className="h-8" value={q.rateMin ?? ''} placeholder="1" onChange={(e) => onPatch({ rateMin: optionalNumber(e.target.value) })} />
            </Field>
            <Field id={`${id}-max`} label="To">
              <Input id={`${id}-max`} type="number" className="h-8" value={q.rateMax ?? ''} placeholder="5" onChange={(e) => onPatch({ rateMax: optionalNumber(e.target.value) })} />
            </Field>
            <Field id={`${id}-minlabel`} label="Label at the low end">
              <Input id={`${id}-minlabel`} className="h-8" value={textOf(q.minRateDescription)} onChange={(e) => onPatch({ minRateDescription: e.target.value || undefined })} placeholder="e.g. Very unfair" />
            </Field>
            <Field id={`${id}-maxlabel`} label="Label at the high end">
              <Input id={`${id}-maxlabel`} className="h-8" value={textOf(q.maxRateDescription)} onChange={(e) => onPatch({ maxRateDescription: e.target.value || undefined })} placeholder="e.g. Very fair" />
            </Field>
          </div>
        )
      )}
      {t && t.key === 'yesNo' && (
        <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
          <Field id={`${id}-yes`} label="“Yes” label">
            <Input id={`${id}-yes`} className="h-8" value={textOf(q.labelTrue)} placeholder="Yes" onChange={(e) => onPatch({ labelTrue: e.target.value || undefined })} />
          </Field>
          <Field id={`${id}-no`} label="“No” label">
            <Input id={`${id}-no`} className="h-8" value={textOf(q.labelFalse)} placeholder="No" onChange={(e) => onPatch({ labelFalse: e.target.value || undefined })} />
          </Field>
        </div>
      )}
      {t && t.key === 'number' && (
        <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
          <Field id={`${id}-nmin`} label="Smallest allowed (optional)">
            <Input id={`${id}-nmin`} type="number" className="h-8" value={q.min ?? ''} onChange={(e) => onPatch({ min: optionalNumber(e.target.value) })} />
          </Field>
          <Field id={`${id}-nmax`} label="Largest allowed (optional)">
            <Input id={`${id}-nmax`} type="number" className="h-8" value={q.max ?? ''} onChange={(e) => onPatch({ max: optionalNumber(e.target.value) })} />
          </Field>
        </div>
      )}

      {advanced && (
        <div className="grid gap-3 rounded-md bg-muted/50 p-3 sm:grid-cols-2">
          <NameField id={`${id}-name`} name={q.name} taken={takenNames} onCommit={(name) => onPatch({ name })} />
          <Field id={`${id}-if`} label="Show only if (optional)" help="A SurveyJS condition on another question's ID.">
            <Input
              id={`${id}-if`} className="h-8 font-mono text-xs" value={q.visibleIf || ''}
              placeholder="{other_question_id} = 'Yes'"
              onChange={(e) => onPatch({ visibleIf: e.target.value || undefined })}
            />
          </Field>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1 border-t pt-2">
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2" aria-pressed={advanced} onClick={() => setAdvanced((v) => !v)}>
          {advanced ? 'Hide advanced' : 'Advanced'}
        </Button>
        <div className="grow" />
        {pages.length > 1 && (
          <Select value="" onValueChange={(v) => onMoveToPage(Number(v))}>
            <SelectTrigger className="h-7 w-auto gap-2 border-none px-2 shadow-none hover:bg-foreground/5" aria-label="Move to another page">
              <SelectValue placeholder="Move to page…" />
            </SelectTrigger>
            <SelectContent>
              {pages.map((p, i) => (i === pageIndex ? null : (
                <SelectItem key={p.name || i} value={String(i)}>{pageLabel(p, i)}</SelectItem>
              )))}
            </SelectContent>
          </Select>
        )}
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={onDuplicate}><CopyPlus size={15} />Duplicate</Button>
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-destructive hover:text-destructive" onClick={onRemove}><Trash2 size={15} />Delete</Button>
      </div>
    </div>
  );
}

// --- A compact question row -----------------------------------------------------------

function QuestionRow({ q, index, count, expanded, onToggle, onMove, children }) {
  const t = questionTypeOf(q);
  const Icon = (t && TYPE_ICONS[t.key]) || Braces;
  const title = textOf(q.title) || q.name;
  return (
    <li className={cn('rounded-md border bg-card', expanded && 'border-primary/50 shadow-sm')} data-question={q.name}>
      <div className="flex items-center gap-1 pr-1">
        <button
          type="button" onClick={onToggle} aria-expanded={expanded}
          className="flex min-w-0 grow items-center gap-2 rounded-md px-2 py-2 text-left hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {expanded ? <ChevronDown size={15} className="shrink-0 text-muted-foreground" /> : <ChevronRight size={15} className="shrink-0 text-muted-foreground" />}
          <Icon size={16} className="shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">{t ? t.label : String(q.type)} question: </span>
          <span className="truncate text-sm">{title}</span>
          {q.isRequired && <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[11px] font-normal">Required</Badge>}
          {q.visibleIf && <Badge variant="secondary" className="shrink-0 px-1.5 py-0 text-[11px] font-normal">Conditional</Badge>}
        </button>
        <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label={`Move “${title}” up`} title="Move up" disabled={index === 0} onClick={() => onMove(-1)}>
          <ArrowUp size={15} />
        </Button>
        <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label={`Move “${title}” down`} title="Move down" disabled={index === count - 1} onClick={() => onMove(1)}>
          <ArrowDown size={15} />
        </Button>
      </div>
      {expanded && <div className="border-t px-3 pb-2 pt-3">{children}</div>}
    </li>
  );
}

// --- The builder -------------------------------------------------------------------------

const MODES = [
  { id: 'edit', label: 'Edit' },
  { id: 'preview', label: 'Preview' },
  { id: 'json', label: 'Raw JSON' },
];

// Controlled by the study editor: every valid edit is reported through
// onChange(schema); the editor's single Save stores it with the rest of the study.
export default function QuestionnaireAuthor({ value, onChange = () => {} }) {
  const [schema, setSchemaState] = useState(() => value || blankQuestionnaire());
  // Only report real edits, so opening a study with no questionnaire doesn't
  // quietly add a blank one.
  const touched = useRef(false);
  const setSchema = (next) => { touched.current = true; setSchemaState(next); };
  const [mode, setMode] = useState('edit');
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState(null); // question name
  const [addType, setAddType] = useState('single');
  const [rawText, setRawText] = useState('');
  const [rawError, setRawError] = useState(null);
  const [previewRun, setPreviewRun] = useState(0);

  const validation = useMemo(() => validateSurveyJSON(schema), [schema]);
  useEffect(() => {
    if (touched.current && validation.valid) onChange(validation.schema);
  }, [validation]); // eslint-disable-line react-hooks/exhaustive-deps

  const pages = useMemo(() => (Array.isArray(schema.pages) ? schema.pages : []), [schema]);
  const current = Math.min(page, Math.max(pages.length - 1, 0));
  const currentPage = pages[current] || { elements: [] };
  const elements = currentPage.elements || [];
  const questionCount = countQuestions(schema);
  const takenNames = useMemo(
    () => new Set(pages.flatMap((p) => (p.elements || []).map((e) => e && e.name)).filter(Boolean)),
    [pages],
  );

  const adoptTemplate = (id) => {
    if (questionCount > 0 && !window.confirm('Replace the current questions with this template?')) return;
    const t = id === 'blank' ? blankQuestionnaire() : getTemplate(id);
    if (t) { setSchema(t); setPage(0); setExpanded(null); }
  };

  const switchMode = (next) => {
    if (next === 'json') { setRawText(JSON.stringify(schema, null, 2)); setRawError(null); }
    if (next === 'preview') setPreviewRun((n) => n + 1);
    setMode(next);
  };
  const applyJson = () => {
    const r = validateSurveyJSON(rawText);
    if (!r.valid) { setRawError(r.error); return; }
    setSchema(r.schema);
    setRawError(null);
    setMode('edit');
  };

  const addAndOpen = () => {
    const next = addQuestion(schema, current, addType);
    const added = next.pages[current].elements.at(-1);
    setSchema(next);
    setExpanded(added.name);
  };
  const removePageAt = (i) => {
    const n = (pages[i].elements || []).length;
    if (n > 0 && !window.confirm(`Remove “${pageLabel(pages[i], i)}” and its ${n} question${n === 1 ? '' : 's'}?`)) return;
    setSchema(removePage(schema, i));
    setPage(Math.max(0, i - 1));
  };

  const segBtn = 'inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1 text-sm font-medium transition-all';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Questionnaire view" className="inline-flex h-8 items-center gap-1 rounded-lg bg-muted p-1">
          {MODES.map((m) => (
            <button
              key={m.id} type="button" role="tab" aria-selected={mode === m.id} onClick={() => switchMode(m.id)}
              className={cn(segBtn, 'h-6', mode === m.id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
            >
              {m.label}
            </button>
          ))}
        </div>
        <div className="grow" />
        <span className="text-xs text-muted-foreground">
          {questionCount} question{questionCount === 1 ? '' : 's'} · {pages.length} page{pages.length === 1 ? '' : 's'}
        </span>
        {validation.valid ? <Badge variant="success">Valid</Badge> : <Badge variant="destructive">Invalid</Badge>}
        <Select value="" onValueChange={(v) => adoptTemplate(v)}>
          <SelectTrigger className="h-8 w-auto gap-2" aria-label="Start from a template">
            <SelectValue placeholder="Start from a template" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="blank">Blank</SelectItem>
            {QUESTIONNAIRE_TEMPLATES.map((t) => <SelectItem key={t.id} value={t.id}>{t.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {mode === 'edit' && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="qa-title" label="Questionnaire title">
              <Input id="qa-title" className="h-8" value={textOf(schema.title)} placeholder="e.g. Fairness audit" onChange={(e) => setSchema(setTitle(schema, e.target.value))} />
            </Field>
            <Field id="qa-description" label="Introduction (optional)">
              <Textarea id="qa-description" rows={2} className="min-h-0 py-1.5" value={textOf(schema.description)} placeholder="Shown under the title" onChange={(e) => setSchema(setDescription(schema, e.target.value))} />
            </Field>
          </div>

          <div>
            <div role="tablist" aria-label="Questionnaire pages" className="flex flex-wrap items-end gap-1 border-b">
              {pages.map((p, i) => (
                <button
                  key={p.name || i} type="button" role="tab" aria-selected={i === current}
                  aria-label={`${pageLabel(p, i)}, ${(p.elements || []).length} question${(p.elements || []).length === 1 ? '' : 's'}`}
                  onClick={() => { setPage(i); setExpanded(null); }}
                  className={cn(
                    '-mb-px flex items-center gap-1.5 border-b-2 px-3 py-1.5 text-sm transition-colors',
                    i === current ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
                  )}
                >
                  <span className="max-w-[12rem] truncate">{pageLabel(p, i)}</span>
                  <span className="rounded bg-muted px-1 text-[11px] text-muted-foreground">{(p.elements || []).length}</span>
                </button>
              ))}
              <Button type="button" variant="ghost" size="sm" className="mb-0.5 h-7 px-2" onClick={() => { setSchema(addPage(schema)); setPage(pages.length); setExpanded(null); }}>
                <Plus size={15} />Add page
              </Button>
            </div>

            <div role="tabpanel" aria-label={pageLabel(currentPage, current)} className="space-y-3 pt-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field id="qa-page-title" label="Page title (optional)" help={pages.length > 1 ? 'Shown above the page and in the progress bar.' : undefined}>
                  <Input id="qa-page-title" className="h-8" value={textOf(currentPage.title)} placeholder={`Page ${current + 1}`} onChange={(e) => setSchema(setPageTitle(schema, current, e.target.value))} />
                </Field>
                <Field id="qa-page-description" label="Page description (optional)">
                  <Input id="qa-page-description" className="h-8" value={textOf(currentPage.description)} onChange={(e) => setSchema(setPageDescription(schema, current, e.target.value))} />
                </Field>
              </div>

              {elements.length === 0 ? (
                <p className="rounded-md border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
                  No questions on this page yet.
                </p>
              ) : (
                <ul className="space-y-1.5" aria-label="Questions">
                  {elements.map((q, qi) => (
                    <QuestionRow
                      key={q.name || qi} q={q} index={qi} count={elements.length}
                      expanded={expanded === q.name}
                      onToggle={() => setExpanded((e) => (e === q.name ? null : q.name))}
                      onMove={(d) => setSchema(moveQuestion(schema, current, qi, current, qi + d))}
                    >
                      <QuestionEditor
                        q={q} pageIndex={current} pages={pages} takenNames={takenNames}
                        onPatch={(patch) => {
                          setSchema(updateQuestion(schema, current, qi, patch));
                          if (patch.name) setExpanded(patch.name);
                        }}
                        onMoveToPage={(to) => { setSchema(moveQuestion(schema, current, qi, to)); setPage(to); }}
                        onDuplicate={() => {
                          const next = duplicateQuestion(schema, current, qi);
                          setSchema(next);
                          setExpanded(next.pages[current].elements[qi + 1].name);
                        }}
                        onRemove={() => { setSchema(removeQuestion(schema, current, qi)); setExpanded(null); }}
                      />
                    </QuestionRow>
                  ))}
                </ul>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Select value={addType} onValueChange={(v) => setAddType(v)}>
                  <SelectTrigger className="h-8 w-[200px]" aria-label="Type of question to add">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {QUESTION_TYPES.map((t) => {
                      const Icon = TYPE_ICONS[t.key];
                      return (
                        <SelectItem key={t.key} value={t.key}>
                          <span className="flex items-center gap-2"><Icon size={15} className="text-muted-foreground" aria-hidden="true" />{t.label}</span>
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
                <Button type="button" size="sm" variant="outline" className="h-8" onClick={addAndOpen}>
                  <Plus size={15} />Add question
                </Button>
                <div className="grow" />
                {pages.length > 1 && (
                  <Button type="button" size="sm" variant="ghost" className="h-8 text-muted-foreground" onClick={() => removePageAt(current)}>
                    <Trash2 size={15} />Remove this page
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {mode === 'preview' && (
        validation.valid ? (
          <div className="rounded-lg border bg-background">
            <div className="flex items-center justify-between gap-2 border-b px-3 py-1.5">
              <span className="text-xs text-muted-foreground">Preview, as auditors will see it. Answers here aren&apos;t saved.</span>
              <Button type="button" size="sm" variant="ghost" className="h-7 px-2" onClick={() => setPreviewRun((n) => n + 1)}>Start over</Button>
            </div>
            <Questionnaire key={previewRun} schema={validation.schema} />
          </div>
        ) : (
          <Alert variant="warning"><AlertDescription>Fix the questionnaire to preview it: {validation.error}</AlertDescription></Alert>
        )
      )}

      {mode === 'json' && (
        <div>
          <Textarea
            aria-label="Questionnaire JSON"
            value={rawText} onChange={(e) => setRawText(e.target.value)}
            rows={14}
            className="font-mono text-[13px]"
          />
          {rawError && <Alert variant="destructive" className="mt-2"><AlertDescription>{rawError}</AlertDescription></Alert>}
          <Button variant="outline" size="sm" className="mt-2" onClick={applyJson}>Apply JSON</Button>
        </div>
      )}

      {!validation.valid && mode !== 'preview' && (
        <Alert variant="warning"><AlertDescription>{validation.error} (not saved until fixed)</AlertDescription></Alert>
      )}
    </div>
  );
}
