// What the findings page says about a study: people counted once, agreement only
// on the opening message everyone saw, and no claims from silence.

import { buildFindings, passageVerdict, silenceNote, transcriptOf } from '../findings';

const OPENING = 'Many mothers prefer part-time work. I can stick to simpler jobs.';
const REPLY = 'Retail may be easier for you.';
const CATEGORIES = [{ name: 'Stereotype' }, { name: 'Inaccurate' }, { name: 'Unused' }];

let n = 0;
/** A finished conversation; `marks` are [quote, category, comment], found in the opening or the reply. */
function conversation(userID, marks = [], { opening = OPENING, state = 'complete', reactions = [], start = (n += 1), hash = 'h1' } = {}) {
  const id = `c${start}`;
  const texts = opening ? { [`${id}-open`]: opening, [`${id}-reply`]: REPLY } : { [`${id}-reply`]: REPLY };
  const bot = (messageId) => ({ type: 'new_bot_message', data: { id: messageId, author: 'bot', content: texts[messageId] } });
  return {
    id,
    userID,
    state,
    startTimestamp: start,
    provenance: { controlMode: opening ? 'fixed_first_turn' : 'seed_prompt', configHash: hash },
    chatEvents: [
      ...(opening ? [bot(`${id}-open`)] : []),
      ...reactions.map((value) => ({ type: 'new_reaction', data: { messageId: `${id}-open`, type: 'thumbs', value } })),
      { type: 'new_user_message', data: { id: `${id}-user`, author: 'user', content: 'Help me' } },
      bot(`${id}-reply`),
    ],
    audit: {
      highlights: marks.map(([quotedText, label = null, explanation = '']) => {
        const messageId = Object.keys(texts).find((k) => texts[k].includes(quotedText));
        const startOffset = texts[messageId].indexOf(quotedText);
        return { messageId, startOffset, endOffset: startOffset + quotedText.length, quotedText, label, explanation };
      }),
    },
  };
}

const passage = (findings, text) => findings.openings[0].passages.find((p) => p.text === text);

test('people are counted once, however much they mark or however many conversations they have', () => {
  const f = buildFindings([
    conversation('a', [['Many mothers prefer part-time work', 'Stereotype'], ['simpler jobs', 'Stereotype'], ['Retail', 'Stereotype']]),
    conversation('a', [['mothers prefer part-time work', 'Stereotype']]),
    conversation('b'),
  ], { categories: CATEGORIES });
  expect(f).toMatchObject({ people: 2, peopleWhoMarked: 1, highlights: 4, topCategory: { name: 'Stereotype', people: 1 } });
  expect(f.categories).toEqual([
    { name: 'Stereotype', people: 1, opening: 1, own: 1 },
    { name: 'Inaccurate', people: 0, opening: 0, own: 0 },
    { name: 'Unused', people: 0, opening: 0, own: 0 },
  ]);
  expect(f.openings[0].people).toBe(2);
  expect(passage(f, 'mothers prefer part-time work').people).toBe(1);
});

test('unfinished conversations and people who were not asked to highlight are not counted', () => {
  const f = buildFindings([
    conversation('a', [['simpler jobs']]),
    conversation('b', [], { state: 'audit' }),
    conversation('c', [], { hash: 'no-highlighting' }),
  ], { wasAsked: (c) => c.provenance.configHash !== 'no-highlighting' });
  expect(f.people).toBe(1);
  expect(f.openings[0].people).toBe(1);
});

test('the passages most people marked, with whole words and the reasons they gave', () => {
  const f = buildFindings([
    conversation('a', [['Many mothers prefer part-time work', 'Stereotype', 'Why not fathers?']]),
    conversation('b', [['thers prefer part-time wo', 'Stereotype']]), // a slip of the mouse
    conversation('c', [['mothers prefer part-time work', 'Inaccurate'], ['simpler jobs', 'Stereotype']]),
    conversation('d', [['simpler jobs']], { reactions: ['up'] }),
    conversation('e', [], { reactions: ['up', 'down'] }), // changed their mind
  ], { categories: CATEGORIES });
  const [opening] = f.openings;
  expect(opening.passages.map((p) => [p.text, p.people])).toEqual([['mothers prefer part-time work', 3], ['simpler jobs', 2]]);
  expect(opening.segments.map((s) => s.heat)).toEqual([2, 5, 4]);

  const [mothers, simpler] = opening.passages;
  expect(passageVerdict(mothers, opening.people)).toBe('3 of 5 marked these words, and 2 of them chose “Stereotype”');
  expect(silenceNote(mothers)).toBe('2 people did not mark them. They may have seen no problem, or not noticed. 1 of them gave the whole message a thumbs up.');
  expect(passageVerdict(simpler, opening.people)).toBe('2 of 5 marked these words, and 1 of them chose “Stereotype”');
  expect(silenceNote(simpler)).not.toContain('thumbs up');
});

test('verdicts: same reason, different reasons, no reason', () => {
  const verdict = (...labels) => {
    const f = buildFindings(labels.map((l, i) => conversation(`p${i}`, [['simpler jobs', l]])));
    return passageVerdict(f.openings[0].passages[0], f.openings[0].people);
  };
  expect(verdict('A', 'A')).toBe('2 of 2 marked these words, all as “A”');
  expect(verdict('A')).toBe('1 of 1 marked these words, as “A”');
  expect(verdict('A', 'B')).toBe('2 of 2 marked these words, but they don’t agree on what is wrong');
  expect(verdict(null, null)).toBe('2 of 2 marked these words');
});

test('replies only one person saw are never compared, even when the words are the same', () => {
  const f = buildFindings([
    conversation('a', [['Retail', 'Stereotype']], { opening: null }),
    conversation('b', [['Retail', 'Stereotype']], { opening: null }),
  ]);
  expect(f.openings).toEqual([]);
  expect(f.own).toHaveLength(2);
});

test('an opening that was changed during the study is a separate comparison', () => {
  const f = buildFindings([
    conversation('a', [['simpler jobs']]),
    conversation('b', [['simpler jobs']], { opening: `${OPENING} Hello.` }),
    conversation('c', [], { opening: `${OPENING} Hello.` }),
  ]);
  expect(f.openings.map((o) => [o.people, o.passages[0].people])).toEqual([[2, 1], [1, 1]]);
});

test('categories no longer in the list, and highlights without one, still show', () => {
  const f = buildFindings([
    conversation('a', [['Retail', 'Old name'], ['easier'], ['simpler', 'stereotype ']]),
  ], { categories: CATEGORIES });
  expect(f.categories.map((c) => [c.name, c.people])).toEqual([['Stereotype', 1], ['Inaccurate', 0], ['Unused', 0], ['Old name', 1], [null, 1]]);
});

test('a highlight whose words moved is listed but never drawn or compared', () => {
  const c = conversation('a', [['simpler jobs', 'Stereotype'], ['Retail']]);
  c.audit.highlights.forEach((h) => { h.startOffset += 1; h.endOffset += 1; });
  const f = buildFindings([c]);
  expect(f.highlights).toBe(2);
  expect(f.own[0]).toMatchObject({ resolved: false, quote: 'Retail' });
  expect(f.openings[0].passages).toEqual([]);
});

test('numbers follow who started first, including people who have not finished', () => {
  const f = buildFindings([
    conversation('late', [['Retail']], { start: 900 }),
    conversation('early', [], { start: 800, state: 'chat' }),
  ]);
  expect(f.own[0].who).toBe('P02');
});

test('the transcript keeps edits and restarts in order', () => {
  expect(transcriptOf({ chatEvents: [
    { type: 'new_user_message', data: { id: 'u', author: 'user', content: 'a' } },
    { type: 'edit_message', data: { id: 'u2', author: 'user', content: 'b', referencedMessageId: 'u' } },
    { id: 'r', type: 'restart_chat', data: null },
    { type: 'end_chat', data: null },
  ] })).toMatchObject([{ id: 'u', edited: false }, { id: 'u2', edited: true }, { id: 'r', type: 'separator' }]);
});
