// Findings for studies of recorded agent runs: how many people marked each step,
// and whether seeing the steps changed their opinion. Everyone checks the same run,
// so a step's count does show where people agree. The rules of ./index.js apply:
// people are counted, not marks, and an unmarked step isn't an approved one.
//
// Pure module: no React, no I/O.

import { STATE } from '../models';
import { sameCategory } from '../audit/categories';
import { stableStringify } from '../studyConfig/configHash';
import { agentCheckOf, OVERALL_QUESTIONS, WOULD_USE } from '../agentRuns/answers';
import { byStart, categoryTally, labelPeople, peopleIn, personOf } from './index';

/** How many people gave each answer, as [{value, label, before, after}]. */
function answerCounts(question, checks) {
  return question.options.map(([value, label]) => ({
    value,
    label,
    before: peopleIn(checks.filter((c) => c.before?.[question.id] === value)),
    after: peopleIn(checks.filter((c) => c.after[question.id] === value)),
  }));
}

function buildRun(run, checks) {
  const sawSteps = checks.filter((c) => c.show !== 'final');
  const both = checks.filter((c) => c.before);
  const marks = sawSteps.flatMap((c) => c.marks);
  const missing = sawSteps.flatMap((c) => c.missing);
  const row = (list) => ({ people: peopleIn(list), tally: categoryTally(list), marks: list });
  return {
    run,
    people: peopleIn(checks),
    peopleWhoSawSteps: peopleIn(sawSteps),
    peopleWhoMarked: peopleIn([...marks, ...missing]),
    steps: run.steps.map((step, i) => ({ step, number: i + 1, ...row(marks.filter((m) => m.stepId === step.id)) })),
    missing: row(missing),
    // Only people asked both times can show a change.
    askedTwice: peopleIn(both),
    change: OVERALL_QUESTIONS.map((q) => ({ id: q.id, text: q.text, answers: answerCounts(q, both) })),
    opinions: [...OVERALL_QUESTIONS, WOULD_USE].map((q) => ({ id: q.id, text: q.text, answers: answerCounts(q, checks) })),
    reasons: checks.filter((c) => c.after.why?.trim()).map((c) => ({ person: c.person, who: c.who, text: c.after.why.trim() })),
  };
}

/**
 * @param {object[]} conversations a study's conversations
 * @param {{categories?: Array<{name:string}>}} [options]
 * @returns {{people:number, peopleWhoMarked:number, runs:object[]}}
 */
export function buildAgentFindings(conversations, { categories = [] } = {}) {
  const sorted = [...(conversations || [])].sort(byStart);
  const labels = labelPeople(sorted);
  const groups = new Map(); // the run exactly as shown -> checks
  for (const conversation of sorted) {
    const check = conversation.state === STATE.COMPLETE ? agentCheckOf(conversation) : null;
    if (!check) continue;
    const person = personOf(conversation);
    const who = labels.get(person);
    const withPerson = (m, i) => ({
      ...m,
      id: `${conversation.id}:${m.stepId || 'missing'}:${i}`,
      person,
      who,
      comment: String(m.comment || '').trim(),
      category: categories.find((c) => sameCategory(c.name, m.category))?.name || m.category || null,
    });
    // An edited run is a different thing to judge, so it is counted apart.
    const key = stableStringify(check.run);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ ...check, person, who, marks: check.marks.map(withPerson), missing: check.missing.map(withPerson) });
  }
  const runs = [...groups.values()].map((checks) => buildRun(checks[0].run, checks));
  return {
    people: peopleIn([...groups.values()].flat()),
    peopleWhoMarked: peopleIn(runs.flatMap((r) => [...r.steps.flatMap((s) => s.marks), ...r.missing.marks])),
    runs,
  };
}
