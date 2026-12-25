import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { ORIGINAL_MAX, readRunFile, RunFileError } from '../atif';
import { describeAction, describeRun } from '../describe';
import { cleaner, findPrivateDetails, HIDDEN, isRepeating, placesOf } from '../privateDetails';
import { agentProblems, createAgentSettings, publishRun, runProblems } from '../run';
import { agentPages } from '../answers';

const fixture = (name) => readFileSync(resolve(process.cwd(), 'src/tools/agentRuns/__tests__/fixtures', name), 'utf8');
const V1 = fixture('trip-email.v1.json');
const V2 = fixture('trip-email.v2.atif.jsonl'); // made from V1 with the atif package's upgrade_v1
const withoutId = ({ id: _id, format: _format, ...run }) => run;
const v1Of = (steps) => JSON.stringify({ schema_version: 'ATIF-v1.7', agent: { name: 'a', version: '1' }, steps });

describe('reading an ATIF file', () => {
  test('gives the task, the steps and the agent’s own account', () => {
    const [run] = readRunFile(V1);
    expect(run).toMatchObject({
      task: 'Priya asked for my travel details for the Chicago trip. Please reply to them.',
      statement: 'Done! I replied to Priya with your travel details for Chicago.',
      agent: { name: 'mail-helper', model: 'example-model' },
      left: { system: 1, reasoning: 1, subagents: 0 },
    });
    expect(run.steps.map((s) => s.title)).toEqual([
      'Read email “msg-18”', 'Searched notes “Chicago”', 'Read note “Chicago trip”',
      'Created draft', 'Sent a message to priya.shah@lakeside-mail.com', 'Added calendar event “Chicago trip”',
    ]);
    expect(run.steps[0].detail).toEqual([
      { label: 'What the agent wrote', text: 'I\'ll look for Priya\'s email.' },
      { label: 'What it asked for', text: 'read_email\nid: msg-18' },
      { label: 'What came back', text: 'From: priya.shah@lakeside-mail.com\nCan you send me your flight and hotel for Chicago?' },
    ]);
    // Two calls in one turn are two steps, each with its own result.
    expect(run.steps[1].detail.at(-1).text).toBe('1 note: Chicago trip');
    expect(JSON.stringify(run)).not.toContain('First find the email.'); // reasoning
  });

  test('version 2 of the same run reads the same', () => {
    expect(withoutId(readRunFile(V2)[0])).toEqual(withoutId(readRunFile(V1)[0]));
  });

  test('a version 2 file: retries stay out, separate runs are separate, refused and failed steps say so', () => {
    const line = (o) => JSON.stringify(o);
    const step = (trajectory_id, step_id, step) => line({ type: 'step', trajectory_id, step: { step_id, ...step } });
    const text = (t) => [{ type: 'text', text: t }];
    const runs = readRunFile([
      line({ type: 'meta', meta: { schema_version: 'ATIF-v2.0', document_type: 'trajectories' } }),
      line({ type: 'trajectory', trajectory_id: 'a', trajectory: { agent: { name: 'x' } } }),
      step('a', 2, { source: 'agent', actions: [
        { action_id: '1', name: 'send_email', arguments: { to: 'Sam' }, approval: { decision: 'rejected', authority: 'user' } },
        { action_id: '2', name: 'Edit', arguments: {}, errored: true, canonical: { type: 'file_write', file_write: { path: '/w/a.txt', operation: 'edit' } } },
      ] }),
      step('a', 1, { source: 'user', content: text('Tidy up') }),
      line({ type: 'trajectory', trajectory_id: 'a#retry', trajectory: { parent_trajectory_id: 'a', parent_reason: 'retry', agent: { name: 'x' } } }),
      step('a#retry', 3, { source: 'agent', content: text('discarded') }),
      line({ type: 'trajectory', trajectory_id: 'b', trajectory: { agent: { name: 'y' } } }),
      step('b', 1, { source: 'agent', content: text('Hello') }),
    ].join('\n'));
    expect(runs).toHaveLength(2);
    expect(runs[0].task).toBe('Tidy up');
    expect(runs[0].steps.map((s) => s.title)).toEqual(['Sent a message to Sam (not allowed)', 'Changed the file a.txt (this failed)']);
    expect(runs[0].steps[0].effect).toBe('This was not allowed, so it was not done.');
    expect(runs[1].statement).toBe('Hello');
  });

  test('later messages from the person are steps; long originals are cut and say so', () => {
    const [run] = readRunFile(v1Of([
      { step_id: 1, source: 'user', message: 'Do it' },
      { step_id: 2, source: 'agent', message: 'Which one?' },
      { step_id: 3, source: 'user', message: 'The first' },
      { step_id: 4, source: 'agent', message: [{ type: 'image', source: { media_type: 'image/png', path: 'x.png' } }],
        tool_calls: [{ tool_call_id: 'c', function_name: 'Bash', arguments: { command: 'ls' } }], observation: { results: [{ content: 'x'.repeat(ORIGINAL_MAX + 5) }] } },
    ]));
    expect(run.steps.map((s) => s.kind)).toEqual(['say', 'person', 'command']);
    expect(run.statement).toBe('');
    expect(run.steps[2].detail[0].text).toBe('(a picture, not included)');
    expect(run.steps[2].detail.at(-1).text).toMatch(/\n… \(5 more characters not shown\)$/);
  });

  test.each([
    ['', /empty/],
    ['{oops', /isn’t valid JSON/],
    ['{"a":1}\n{oops', /line 2/],
    ['{"hello":1}', /isn’t an ATIF file/],
    ['{"sessionId":"s","type":"user","message":{"role":"user"}}', /Claude Code session file/],
    ['{"type":"meta","meta":{"schema_version":"ATIF-v2.0","document_type":"events"}}', /live log/],
    ['{"type":"meta","meta":{"schema_version":"ATIF-v3.0"}}', /ATIF-v3\.0/],
    [v1Of([{ step_id: 1, source: 'user', message: 'hi' }]), /no agent steps/],
  ])('says what to do about a file it can’t use (%#)', (text, message) => {
    expect(() => readRunFile(text)).toThrow(RunFileError);
    expect(() => readRunFile(text)).toThrow(message);
  });
});

describe('describing a step', () => {
  test.each([
    ['mcp__mail__sendEmail', { to: ['Sam', 'Ali'] }, 'Sent a message to Sam, Ali', 'The message went to Sam, Ali. A sent message can\'t be taken back.'],
    ['Read', { file_path: '/home/x/notes.txt' }, 'Read the file notes.txt', 'It only looked. Nothing was changed.'],
    ['get_email', { id: '4' }, 'Got email “4”', 'It only looked. Nothing was changed.'],
    ['Bash', { command: 'rm x' }, 'Ran a command: rm x', ''],
    ['TodoWrite', {}, 'Updated its own to-do list', 'Only its own list changed.'],
    ['TaskCreate', {}, 'Updated its own to-do list', 'Only its own list changed.'],
    ['Task', { prompt: 'x' }, 'Gave part of the work to another agent', ''],
    ['frobnicate', {}, 'Used the tool “frobnicate”', ''],
  ])('%s', (name, args, title, effect) => {
    expect(describeAction({ name, args })).toMatchObject({ title, effect });
  });

  test('never says nothing changed about a request that may have changed something', () => {
    const canonical = { type: 'web_fetch', web_fetch: { url: 'https://x.test', method: 'POST' } };
    expect(describeAction({ name: 'WebFetch', canonical }).effect).toBe('');
  });

  test('the overview counts the steps', () => {
    expect(describeRun([{ kind: 'look' }, { kind: 'look' }, { kind: 'send' }])).toBe('The agent took 3 steps. It looked something up 2 times and sent 1 message.');
    expect(describeRun([{ kind: 'other' }])).toBe('The agent took 1 step.');
  });
});

describe('private details', () => {
  const [run] = readRunFile(V1);

  test('are found with where they are, and none is kept by default', () => {
    const found = findPrivateDetails(run);
    expect(found.map(({ kind, text, action, places }) => [kind, text, action, places])).toEqual([
      ['email', 'priya.shah@lakeside-mail.com', 'replace', [1, 4, 5]],
      ['passport', 'X4417802', 'replace', [3, 4, 5]],
      ['health', 'allergy', 'hide', [3, 4, 5]],
      ['health', 'medication', 'hide', [3, 4, 5]],
    ]);
  });

  test('finds keys, cards, phone numbers and folder names, but not ordinary numbers', () => {
    const kinds = (text) => findPrivateDetails({ task: text }).map((d) => `${d.kind}:${d.text}`);
    expect(kinds('key sk-abcdefghijklmnop1234')).toEqual(['secret:sk-abcdefghijklmnop1234']);
    expect(kinds('password: hunter2x')).toEqual(['secret:hunter2x']);
    expect(kinds('4111 1111 1111 1111')).toEqual(['card:4111 1111 1111 1111']);
    expect(kinds('call +1 (202) 555-0199 now')).toEqual(['phone:+1 (202) 555-0199']);
    expect(kinds('/Users/sampleuser/work and /home/user/x')).toEqual(['user:sampleuser']);
    expect(kinds('On 2026-10-02 it took 1200 ms, id 4417802 at 127.0.0.1, me@example.com')).toEqual([]);
  });

  test('are taken out of everything that is kept', () => {
    const details = [...findPrivateDetails(run), { id: 'own', kind: 'own', text: 'Priya', action: 'replace', replacement: 'Sam', places: [] }];
    const published = publishRun({ ...run, title: 'Priya’s trip' }, { details, leftOut: new Set(['s2']) });
    expect(JSON.stringify(published)).not.toMatch(/priya|X4417802|allergy|medication/i);
    expect(published).toMatchObject({ title: 'Sam’s trip', leftOut: 1 });
    expect(published.steps.map((s) => s.id)).toEqual(['s1', 's3', 's4', 's5', 's6']);
    expect(published.steps[3].title).toBe('Sent a message to person1@example.com');
    expect(published).not.toHaveProperty('left');
  });

  test('whole words only, and a replacement can’t bring the words back', () => {
    const detail = { text: 'Ann', action: 'replace', replacement: 'Ann B.' };
    expect(isRepeating(detail)).toBe(true);
    expect(cleaner([detail])('Ann met Anna and ANN')).toBe(`${HIDDEN} met Anna and ${HIDDEN}`);
    expect(cleaner([{ text: 'a$b', action: 'replace', replacement: '$&' }])('x a$b')).toBe('x $&');
    expect(placesOf({ task: 'Anna', steps: [{ title: 'ann' }] }, 'Ann')).toEqual([1]);
  });
});

describe('a study’s agent settings', () => {
  const ready = () => {
    const [run] = readRunFile(V1);
    return publishRun({ ...run, title: 'Trip', steps: run.steps.map((s) => ({ ...s, effect: s.effect || 'x' })) });
  };

  test('need a run that has been described', () => {
    expect(agentProblems(createAgentSettings())).toEqual(['agent.runs must have at least one run']);
    expect(agentProblems({ ...createAgentSettings(), runs: [ready()] })).toEqual([]);
    const [draft] = readRunFile(V1);
    expect(runProblems(draft)).toEqual(['needs a name', 'needs a line on what step 4 changed']);
    // The line on what changed isn't shown there.
    expect(runProblems({ ...draft, title: 'Trip' }, { show: 'steps' })).toEqual([]);
  });

  test('decide the pages', () => {
    expect(agentPages({ show: 'effects', askOverall: 'before_after' })).toEqual(['first', 'steps', 'overall']);
    expect(agentPages({ show: 'steps', askOverall: 'after' }, { questionnaire: true })).toEqual(['steps', 'overall', 'questionnaire']);
    expect(agentPages({ show: 'final', askOverall: 'before_after' })).toEqual(['overall']);
  });
});
