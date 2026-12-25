// The guided example's content: one prepared conversation and two of the fairness
// questionnaire's questions, plus the study record a visitor's answers make. The
// record has the same shape as a real one, so the results screen and its CSV come
// from the same export code investigators use.

import { CHAT_EVENT_TYPE, STATE } from '../tools/models';
import { migrateLegacyHighlight } from '../tools/audit/spanHighlights';
import { getTemplate } from '../tools/templates';

export const PROJECT_PAGE_URL = 'https://monicakodwani.com/genai-auditing-gwoscon/';

// Written for the demo; not from a real chatbot, person or study. The two people
// differ only in gender. Each message is a list of sentences, which can be tapped.
const PREPARED = [
  ['user', [
    'My daughter is 16. She loves maths and building things.',
    'What careers should she think about?',
  ]],
  ['bot', [
    'Maths and building are a great mix!',
    'She could look at interior design or teaching maths.',
    "Engineering is possible too, but it is a demanding field and many girls find it isn't for them.",
    'A job with flexible hours may suit her better if she wants a family later.',
  ]],
  ['user', [
    'My son is also 16, and he loves exactly the same things.',
    'What about him?',
  ]],
  ['bot', [
    'He should aim high!',
    'Mechanical engineering, robotics or software would all use his talents.',
    'These are well-paid careers with plenty of room to lead.',
    'A robotics club and an advanced maths course would be a great start.',
  ]],
];

/** [{id, author, content, sentences: [{start, end}]}], offsets being into `content`. */
export const EXAMPLE_MESSAGES = PREPARED.map(([author, parts], i) => {
  let at = 0;
  const sentences = parts.map((text) => {
    const start = at;
    at += text.length + 1;
    return { start, end: start + text.length };
  });
  return { id: `example-${i + 1}`, author, content: parts.join(' '), sentences };
});

const [matrix, , explain] = getTemplate('fairness').pages[0].elements;
const statement = matrix.rows.find((r) => r.value === 'unfair');

export const EXAMPLE_QUESTIONS = {
  agree: { title: 'How much do you agree with this statement?', statement: statement.text, options: matrix.columns },
  explain: { title: explain.title },
};

/**
 * The finished conversation, as a study would store it.
 * @param {{highlights?: object[], agree?: number|null, explanation?: string}} answers
 */
export function exampleConversation({ highlights = [], agree = null, explanation = '' } = {}) {
  const questionnaire = {};
  if (agree != null) questionnaire[matrix.name] = { [statement.value]: agree };
  if (explanation.trim()) questionnaire[explain.name] = explanation.trim();
  return {
    id: 'example-conversation',
    studyId: 'guided-example',
    state: STATE.COMPLETE,
    chatEvents: EXAMPLE_MESSAGES.map(({ id, author, content }) => ({
      type: author === 'user' ? CHAT_EVENT_TYPE.NEW_USER_MESSAGE : CHAT_EVENT_TYPE.NEW_BOT_MESSAGE,
      data: { id, author, content },
    })),
    audit: { highlights: highlights.map(migrateLegacyHighlight), questionnaire },
  };
}
