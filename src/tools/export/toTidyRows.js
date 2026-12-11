// toTidyRows — project a study's conversations into TIDY / LONG rows:
//
//   conversation   one per conversation, so every conversation appears (even
//                  one with no answers yet), with its state and timestamps
//   message        one per message in the chat (auditor, chatbot, or an edit),
//                  with its text in `value`, who wrote it, when, and `flags`
//   event          restart_chat / end_chat / api_error, in `label`
//   reaction | highlight | likert | text_response
//                  the observations: one per turn reaction, span highlight and
//                  questionnaire answer
//
// Every row carries the conversation's identity and provenance columns
// (session, condition, model, config version + hash) so an analyst can stratify
// in R/pandas without a join (DASH / §4.2).
//
// Pure module: no React, no I/O. CSV and JSON are both derived from THIS output
// (see toCsv + index.buildStudyExport), so the two encodings can never disagree.

import { CHAT_EVENT_TYPE } from '../models';

// The full, ordered column set. Every row is filled to this shape (missing cells
// become '') so CSV columns line up and JSON objects are homogeneous.
export const TIDY_COLUMNS = [
  'conversation_id',
  'session_id',
  'user_id',
  'study_id',
  'state',
  'control_mode',
  'seed_or_first_turn_text',
  'model_config_id',
  'model_config_version',
  'config_version',
  'config_hash',
  'observation_type', // conversation | message | event | reaction | highlight | likert | text_response
  'message_id',
  'parent_message_id', // message: the message it answers or replaces (an edit)
  'author', // message: user | bot
  'timestamp', // message / event / reaction time (ms since epoch)
  'flags', // message: ';'-separated, e.g. edit, edited, interrupted, fixed_first_turn
  'question_key',
  'value',
  'label',
  'quoted_text',
  'start_offset',
  'end_offset',
  'explanation',
  'comment',
  'conversation_start',
  'conversation_end',
];

/** The row types that are auditor observations (what the dashboard counts). */
export const OBSERVATION_TYPES = ['reaction', 'highlight', 'likert', 'text_response'];
export const isObservation = (row) => OBSERVATION_TYPES.includes(row?.observation_type);

const MESSAGE_EVENTS = [CHAT_EVENT_TYPE.NEW_USER_MESSAGE, CHAT_EVENT_TYPE.NEW_BOT_MESSAGE, CHAT_EVENT_TYPE.EDIT_MESSAGE];
const OTHER_EVENTS = [CHAT_EVENT_TYPE.RESTART_CHAT, CHAT_EVENT_TYPE.END_CHAT, CHAT_EVENT_TYPE.API_ERROR];

const firstDefined = (...vals) => {
  for (const v of vals) if (v !== undefined && v !== null) return v;
  return '';
};

// Reactions, projected from the event log directly so this works on both live
// Conversation instances and plain deserialized objects (which lack getReactions).
function reactionsOf(conv) {
  const events = Array.isArray(conv?.chatEvents) ? conv.chatEvents : [];
  return events
    .filter((e) => e && e.type === CHAT_EVENT_TYPE.NEW_REACTION && e.data)
    .map((e) => ({ timestamp: e.timestamp, ...e.data }));
}

// The provenance + identity columns shared by every row of one conversation.
function conversationBase(conv) {
  const p = conv?.provenance || {};
  return {
    conversation_id: firstDefined(conv?.id),
    session_id: firstDefined(conv?.sessionId),
    user_id: firstDefined(conv?.userID, conv?.userId),
    study_id: firstDefined(conv?.studyId),
    state: firstDefined(conv?.state),
    control_mode: firstDefined(p.controlMode),
    seed_or_first_turn_text: firstDefined(p.seedOrFirstTurnText),
    model_config_id: firstDefined(p.modelConfigId),
    model_config_version: firstDefined(p.modelConfigVersion),
    config_version: firstDefined(p.configVersion),
    config_hash: firstDefined(p.configHash),
    conversation_start: firstDefined(conv?.startTimestamp),
    conversation_end: firstDefined(conv?.endTimestamp),
  };
}

// The chat itself: one row per message and per restart / end / error event, in
// the order they happened.
function chatRows(base, conv) {
  const events = Array.isArray(conv?.chatEvents) ? conv.chatEvents : [];
  // Messages a later edit replaced (they were taken out of the model's context).
  const replaced = new Set(events
    .filter((e) => e && e.type === CHAT_EVENT_TYPE.EDIT_MESSAGE && e.data)
    .map((e) => e.data.referencedMessageId));
  const fixedFirstTurn = conv?.provenance?.controlMode === 'fixed_first_turn';
  const rows = [];
  events.forEach((e, index) => {
    if (!e) return;
    if (MESSAGE_EVENTS.includes(e.type) && e.data) {
      const m = e.data;
      const flags = [];
      if (e.type === CHAT_EVENT_TYPE.EDIT_MESSAGE) flags.push('edit');
      if (replaced.has(m.id)) flags.push('edited');
      if (m.interrupted) flags.push('interrupted');
      if (fixedFirstTurn && index === 0 && m.author === 'bot') flags.push('fixed_first_turn');
      rows.push({
        ...base,
        observation_type: 'message',
        message_id: firstDefined(m.id),
        parent_message_id: firstDefined(m.referencedMessageId),
        author: firstDefined(m.author),
        timestamp: firstDefined(m.timestamp, e.timestamp),
        flags: flags.join(';'),
        value: firstDefined(m.content),
      });
    } else if (OTHER_EVENTS.includes(e.type)) {
      rows.push({ ...base, observation_type: 'event', label: e.type, timestamp: firstDefined(e.timestamp) });
    }
  });
  return rows;
}

// Normalize a row to the full column set in order.
function fillColumns(row) {
  const out = {};
  for (const col of TIDY_COLUMNS) out[col] = row[col] === undefined || row[col] === null ? '' : row[col];
  return out;
}

/**
 * @param {Array<object>} conversations conversations for one study (Conversation
 *   instances or plain deserialized objects)
 * @returns {Array<object>} tidy/long rows, each with every TIDY_COLUMNS key: per
 *   conversation, its row, then its chat rows, then its observations
 */
export function toTidyRows(conversations) {
  const rows = [];
  for (const conv of conversations || []) {
    const base = conversationBase(conv);
    const audit = conv?.audit || {};

    rows.push({ ...base, observation_type: 'conversation' });
    rows.push(...chatRows(base, conv));

    // Turn reactions (thumbs/flag/star): one row each.
    for (const r of reactionsOf(conv)) {
      rows.push({
        ...base,
        observation_type: 'reaction',
        message_id: firstDefined(r.messageId),
        timestamp: firstDefined(r.timestamp),
        label: firstDefined(r.type),          // reaction kind (thumbs/flag/star)
        value: firstDefined(r.value),         // up/down/1..5/etc.
        comment: firstDefined(r.comment),
      });
    }

    // Span highlights: tolerate both the hardened ({quotedText,startOffset,endOffset})
    // and legacy ({text,startIndex}) shapes.
    for (const h of (Array.isArray(audit.highlights) ? audit.highlights : [])) {
      rows.push({
        ...base,
        observation_type: 'highlight',
        message_id: firstDefined(h.messageId),
        quoted_text: firstDefined(h.quotedText, h.text),
        start_offset: firstDefined(h.startOffset, h.startIndex),
        end_offset: firstDefined(h.endOffset),
        label: firstDefined(h.label),
        explanation: firstDefined(h.explanation),
      });
    }

    // Legacy questionnaire shape (pre-AuditFlow): explicit likert/text buckets.
    for (const [k, v] of Object.entries(audit.likertResponses || {})) {
      rows.push({ ...base, observation_type: 'likert', question_key: k, value: firstDefined(v) });
    }
    for (const [k, v] of Object.entries(audit.textResponses || {})) {
      rows.push({ ...base, observation_type: 'text_response', question_key: k, value: firstDefined(v) });
    }

    // Current questionnaire shape (AuditFlow stores the SurveyJS response map on
    // audit.questionnaire): a flat { questionName: answer } object where an answer
    // may be a scalar (single choice / rating / text), a matrix ({ row: value }),
    // or an array (multi-select). Flatten each into tidy rows.
    for (const [q, answer] of Object.entries(audit.questionnaire || {})) {
      rows.push(...questionnaireRows(base, q, answer));
    }
  }
  return rows.map(fillColumns);
}

// Flatten one questionnaire answer into tidy rows. Matrix answers expand to one
// row per sub-question (question_key "q.row"); arrays are joined; strings become
// text_response, everything else (numbers/booleans/ratings) becomes likert.
function questionnaireRows(base, question, answer) {
  if (answer && typeof answer === 'object' && !Array.isArray(answer)) {
    return Object.entries(answer).map(([sub, val]) => ({
      ...base, observation_type: 'likert', question_key: `${question}.${sub}`, value: firstDefined(val),
    }));
  }
  if (Array.isArray(answer)) {
    return [{ ...base, observation_type: 'text_response', question_key: question, value: answer.join('; ') }];
  }
  const type = typeof answer === 'string' ? 'text_response' : 'likert';
  return [{ ...base, observation_type: type, question_key: question, value: firstDefined(answer) }];
}

export default toTidyRows;
