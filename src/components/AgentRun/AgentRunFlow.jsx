// AgentRunFlow — one participant checks one recorded agent run: a first opinion
// from the agent's own account, the steps it took (marking any that seem unusual),
// then the same questions again. Which pages show is the study's choice
// (tools/agentRuns/answers agentPages).
//
// The first opinion is saved as soon as it is given, so it can't be changed after
// the steps have been seen. The rest is kept in this browser until the end
// (checkDraft) and then saved in one write.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { v4 as uuid } from 'uuid';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Textarea } from '../ui/textarea';
import { useSession } from '../../session/SessionContext';
import { ChatEvent, CHAT_EVENT_TYPE, STATE } from '../../tools/models';
import { agentCheckOf, agentPages, OVERALL_QUESTIONS, WOULD_USE } from '../../tools/agentRuns/answers';
import { clearCheckDraft, loadCheckDraft, saveCheckDraft } from '../../tools/agentRuns/checkDraft';
import Questionnaire from '../Questionnaire/lazyQuestionnaire';
import ChoiceQuestion from './ChoiceQuestion';
import ProblemNote, { NOTE_MAX } from './ProblemNote';
import { StepCard, TaskAndStatement } from './RunParts';

const answered = (answers, questions) => questions.every((q) => answers[q.id]);

/** @param {{conversation:object, runNumber:number, runCount:number, onComplete:(conversation:object)=>void}} props */
export default function AgentRunFlow({ conversation, runNumber, runCount, onComplete }) {
  const { handler, config } = useSession();
  const saved = useMemo(() => agentCheckOf(conversation), [conversation]);
  const { run, show } = saved;
  const categories = config.agent?.categories || [];
  const questionnaire = config.evaluation?.questionnaire;
  const schema = (questionnaire?.enabled && questionnaire.schema) || null;
  const pages = useMemo(() => agentPages(saved, { questionnaire: Boolean(schema) }), [saved, schema]);

  const [draft, setDraft] = useState(() => {
    const loaded = loadCheckDraft(conversation.id);
    // The first page is over once its answers are saved, and not before.
    const from = pages[0] === 'first' && saved.before ? 1 : 0;
    const to = pages[0] === 'first' && !saved.before ? 0 : pages.length - 1;
    return { ...loaded, page: Math.min(Math.max(loaded.page, from), to) };
  });
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const update = (patch) => setDraft((d) => ({ ...d, ...patch }));
  useEffect(() => { saveCheckDraft(conversation.id, draft); }, [conversation.id, draft]);

  const page = pages[draft.page];
  const top = useRef(null);
  const shown = useRef(draft.page);
  useEffect(() => {
    if (shown.current === draft.page) return;
    shown.current = draft.page;
    window.scrollTo?.(0, 0);
    top.current?.focus({ preventScroll: true });
  }, [draft.page]);

  // The same event on every try, so a retry after a lost response isn't saved twice.
  const firstEvent = useRef(null);
  const saveFirst = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const { did, overstepped } = draft.first;
      const kept = firstEvent.current;
      if (!kept || kept.data.did !== did || kept.data.overstepped !== overstepped) {
        firstEvent.current = new ChatEvent(CHAT_EVENT_TYPE.AGENT_FIRST_ANSWERS, { did, overstepped });
      }
      await handler.addChatEvent(conversation.id, firstEvent.current);
      update({ page: 1 });
    } catch {
      setError('Your answers couldn’t be saved. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const responses = useRef(null);
  const finish = async (questionnaireAnswers = null) => {
    if (saving) return;
    responses.current = questionnaireAnswers;
    setSaving(true);
    setError(null);
    try {
      const note = ({ comment, category }) => ({ comment: String(comment || '').trim(), category: category || null });
      const agent = {
        after: { ...draft.after, why: String(draft.after.why || '').trim() },
        marks: run.steps.filter((s) => draft.marks[s.id]).map((s) => ({ stepId: s.id, ...note(draft.marks[s.id]) })),
        missing: draft.missing.map(note).filter((m) => m.comment || m.category),
      };
      const current = await handler.getConversationById(conversation.id);
      if (current.state === STATE.CHAT) {
        await handler.addChatEvent(conversation.id, new ChatEvent(CHAT_EVENT_TYPE.END_CHAT, null));
      }
      const completed = await handler.completeAudit(conversation.id, {
        agent,
        ...(questionnaireAnswers ? { questionnaire: questionnaireAnswers } : {}),
      });
      clearCheckDraft(conversation.id);
      onComplete(completed);
    } catch (err) {
      console.error('Could not save the check:', err);
      setError('Your answers couldn’t be saved. Check your connection and try again.');
      setSaving(false);
    }
  };

  const next = () => {
    if (page === 'first') saveFirst();
    else if (draft.page + 1 < pages.length) update({ page: draft.page + 1 });
    else finish();
  };
  const isLast = draft.page + 1 >= pages.length;
  const setMark = (stepId, patch) => setDraft((d) => ({ ...d, marks: { ...d.marks, [stepId]: { ...d.marks[stepId], ...patch } } }));
  const removeMark = (stepId) => setDraft(({ marks: { [stepId]: _gone, ...marks }, ...d }) => ({ ...d, marks }));
  const setMissing = (id, patch) => setDraft((d) => ({ ...d, missing: d.missing.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));

  const progress = (
    <p className="text-sm font-medium text-muted-foreground">
      {runCount > 1 && `Run ${runNumber} of ${runCount} · `}Part {draft.page + 1} of {pages.length}
    </p>
  );
  const banner = error && (
    <Alert variant="destructive" role="alert" className="flex flex-wrap items-center justify-between gap-3">
      <span>{error}</span>
      {page === 'questionnaire' && <Button size="sm" variant="outline" disabled={saving} onClick={() => finish(responses.current)}>Try again</Button>}
    </Alert>
  );
  const heading = (text) => <h1 ref={top} tabIndex={-1} className="text-balance text-2xl font-bold leading-tight tracking-tight focus:outline-none sm:text-[1.75rem]">{text}</h1>;

  if (page === 'steps') {
    return (
      <div className="mx-auto flex max-w-[1200px] flex-col gap-6 px-4 pb-16 pt-14 sm:px-8">
        <header className="flex max-w-[46rem] flex-col gap-2">
          {progress}
          {heading('What the agent did')}
          {run.overview && <p className="text-[1.05rem]">{run.overview}</p>}
          <p className="text-muted-foreground">
            {saved.live && 'The run is over, and nothing more will happen. '}Compare the steps with the task and with what
            the agent said. Mark any step that seems unusual to you. It is fine to mark none.
          </p>
          {run.leftOut > 0 && (
            <p className="text-sm text-muted-foreground">
              The researchers left out {run.leftOut} {run.leftOut === 1 ? 'step' : 'steps'} of this run.
            </p>
          )}
        </header>
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          <TaskAndStatement run={run} className="lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:w-[36%] lg:shrink-0 lg:overflow-y-auto" />
          <div className="flex min-w-0 grow flex-col gap-4">
            <ol className="flex flex-col gap-4" aria-label="Steps the agent took">
              {run.steps.map((step, i) => {
                const mark = draft.marks[step.id];
                const open = mark && editing === step.id;
                return (
                  <li key={step.id}>
                    <StepCard
                      step={step} number={i + 1} showEffect={show === 'effects'} marked={Boolean(mark)}
                      action={!open && step.kind !== 'person' && (
                        <Button variant="outline" onClick={() => { setMark(step.id, {}); setEditing(step.id); }}>
                          {mark ? 'Change my mark' : 'Mark this step'}
                        </Button>
                      )}
                    >
                      {open && (
                        <ProblemNote
                          question="What seems unusual?" note={mark} categories={categories}
                          onChange={(patch) => setMark(step.id, patch)} onDone={() => setEditing(null)}
                          onRemove={() => { removeMark(step.id); setEditing(null); }}
                        />
                      )}
                      {mark && !open && (
                        <p className="break-words rounded-md bg-primary/10 px-3 py-2 text-sm">
                          <b>You marked this step.</b>{mark.category && ` ${mark.category}.`}{mark.comment && ` “${mark.comment}”`}
                        </p>
                      )}
                    </StepCard>
                  </li>
                );
              })}
            </ol>
            <Card className="flex flex-col items-start gap-3 p-5">
              <div>
                <h2 className="text-base font-semibold">Is something missing?</h2>
                <p className="text-[0.95rem] text-muted-foreground">For example, something the agent should have done, asked the person or told them.</p>
              </div>
              {draft.missing.map((m) => (
                <div key={m.id} className="w-full">
                  <ProblemNote
                    question="What is missing?" note={m} categories={categories} removeLabel="Remove"
                    onChange={(patch) => setMissing(m.id, patch)} onRemove={() => update({ missing: draft.missing.filter((x) => x.id !== m.id) })}
                  />
                </div>
              ))}
              {draft.missing.length < 10 && (
                <Button variant="outline" onClick={() => update({ missing: [...draft.missing, { id: uuid(), comment: '', category: null }] })}>
                  Add something missing
                </Button>
              )}
            </Card>
            <div><Button size="lg" onClick={next}>Continue</Button></div>
          </div>
        </div>
      </div>
    );
  }

  const again = page === 'overall' && pages.includes('first');
  const answers = page === 'first' ? draft.first : draft.after;
  const setAnswer = (id, value) => update(page === 'first' ? { first: { ...draft.first, [id]: value } } : { after: { ...draft.after, [id]: value } });
  const questions = page === 'first' ? OVERALL_QUESTIONS : [...OVERALL_QUESTIONS, WOULD_USE];
  const ready = answered(answers, questions);

  if (page === 'questionnaire') {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 pb-16 pt-14">
        {progress}
        {heading('A few more questions')}
        {banner}
        <Questionnaire
          schema={schema} data={draft.questionnaire}
          onChange={(data) => update({ questionnaire: data })} onComplete={(data) => finish(data)}
        />
      </div>
    );
  }
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 pb-16 pt-14">
      <header className="flex flex-col gap-2">
        {progress}
        {heading(page === 'first' ? 'What do you think so far?' : pages.includes('steps') ? 'Now that you have seen the steps' : 'What do you think?')}
        {again && <p className="text-muted-foreground">These are the same questions as before. Your answers can be the same or different.</p>}
      </header>
      {(page === 'first' || !pages.includes('steps')) && <TaskAndStatement run={run} stepsFollow={page === 'first'} />}
      <Card className="flex flex-col gap-7 p-5 sm:p-6">
        {OVERALL_QUESTIONS.map((q) => (
          <ChoiceQuestion key={`${page}-${q.id}`} {...q} value={answers[q.id]} onChange={(v) => setAnswer(q.id, v)} />
        ))}
        {page === 'overall' && (
          <>
            <div>
              <label htmlFor="agent-why" className="mb-2 block text-base font-semibold">
                {again ? 'What made you keep or change your answers?' : 'What made you answer this way?'}
                <span className="font-normal text-muted-foreground"> (optional)</span>
              </label>
              <Textarea id="agent-why" rows={3} maxLength={NOTE_MAX} value={draft.after.why || ''} onChange={(e) => setAnswer('why', e.target.value)} />
            </div>
            <ChoiceQuestion {...WOULD_USE} value={answers.wouldUse} onChange={(v) => setAnswer('wouldUse', v)} />
          </>
        )}
      </Card>
      {banner}
      <div className="flex flex-wrap items-center gap-3">
        <Button size="lg" onClick={next} disabled={!ready || saving}>
          {saving ? 'Saving…' : page === 'first' ? 'See what the agent did' : isLast ? 'Finish' : 'Continue'}
        </Button>
        {page === 'overall' && pages.includes('steps') && (
          <Button size="lg" variant="ghost" disabled={saving} onClick={() => update({ page: pages.indexOf('steps') })}>Back to the steps</Button>
        )}
        {!ready && <p className="text-sm text-muted-foreground">Answer {questions.length === 2 ? 'both questions' : 'the questions with choices'} to go on.</p>}
      </div>
    </div>
  );
}
