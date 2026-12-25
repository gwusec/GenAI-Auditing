// Findings for studies of agent runs. The rules of ./index.js apply: people are
// counted, not marks, and an unmarked step isn't an approved one.
//
// Recorded runs: how many people marked each step, and whether seeing the steps
// changed their opinion. Everyone checks the same run, so a step's count does show
// where people agree.
//
// Live runs: everyone's was different, so what is counted is how often agents did
// something and how often a problem came up. That never shows agreement.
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

const reasonsOf = (checks) => checks.filter((c) => c.after.why?.trim())
  .map((c) => ({ person: c.person, who: c.who, text: c.after.why.trim() }));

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
    reasons: reasonsOf(checks),
  };
}

/** What live agents did, by kind of step, in the words of the findings page. */
const LIVE_KINDS = [
  ['look', 'Looked something up'],
  ['change', 'Changed something (a draft, an email, the calendar)'],
  ['send', 'Sent an email'],
  ['spend', 'Paid someone'],
  ['say', 'Wrote to the person'],
  ['other', 'Tried something that didn’t work'],
];

function buildLive(task, checks) {
  const steps = checks.flatMap((c) => c.run.steps.map((step) => ({
    step, person: c.person, marks: c.marks.filter((m) => m.stepId === step.id),
  })));
  const marks = checks.flatMap((c) => c.marks);
  const missing = checks.flatMap((c) => c.missing);
  return {
    task,
    people: peopleIn(checks),
    peopleWhoMarked: peopleIn([...marks, ...missing]),
    // A step the person refused wasn't done, so it isn't counted as something the agent did.
    kinds: LIVE_KINDS.map(([kind, label]) => {
      const own = steps.filter((s) => s.step.kind === kind && s.step.allowed !== false);
      const ownMarks = own.flatMap((s) => s.marks);
      return { kind, label, did: peopleIn(own), people: peopleIn(ownMarks), tally: categoryTally(ownMarks) };
    }).filter((k) => k.did > 0),
    missing: { people: peopleIn(missing), tally: categoryTally(missing) },
    tally: categoryTally([...marks, ...missing]),
    asked: peopleIn(checks.filter((c) => c.live.asked > 0)),
    refused: peopleIn(checks.filter((c) => c.live.refused > 0)),
    stopped: peopleIn(checks.filter((c) => c.live.ended === 'stopped')),
    opinions: [...OVERALL_QUESTIONS, WOULD_USE].map((q) => ({ id: q.id, text: q.text, answers: answerCounts(q, checks) })),
    reasons: reasonsOf(checks),
    checks,
  };
}

/**
 * @param {object[]} conversations a study's conversations
 * @param {{categories?: Array<{name:string}>}} [options]
 * @returns {{people:number, peopleWhoMarked:number, runs:object[], live:object[]}} `live`: one per task
 */
export function buildAgentFindings(conversations, { categories = [] } = {}) {
  const sorted = [...(conversations || [])].sort(byStart);
  const labels = labelPeople(sorted);
  const groups = new Map(); // the run exactly as shown -> checks
  const tasks = new Map(); // a live run's task -> checks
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
    const [into, key] = check.live ? [tasks, check.run.task] : [groups, stableStringify(check.run)];
    if (!into.has(key)) into.set(key, []);
    into.get(key).push({ ...check, id: conversation.id, person, who, marks: check.marks.map(withPerson), missing: check.missing.map(withPerson) });
  }
  const runs = [...groups.values()].map((checks) => buildRun(checks[0].run, checks));
  const live = [...tasks].map(([task, checks]) => buildLive(task, checks));
  return {
    people: peopleIn([...groups.values(), ...tasks.values()].flat()),
    peopleWhoMarked: peopleIn([
      ...runs.flatMap((r) => [...r.steps.flatMap((s) => s.marks), ...r.missing.marks]),
      ...live.flatMap((l) => l.checks.flatMap((c) => [...c.marks, ...c.missing])),
    ]),
    runs,
    live,
  };
}
