// toTidyRows — project a study's conversations into TIDY / LONG rows:
//
//   session        one per person's run through the study: consent, recruitment
//                  ID, launch link values and progress (needs the sessions)
//   conversation   one per conversation, so every conversation appears (even
//                  one with no answers yet), with its state and timestamps
//   message        one per message in the chat (auditor, chatbot, or an edit),
//                  with its text in `value`, who wrote it, when, and `flags`
//   event          restart_chat / end_chat / agent_ended / api_error, in `label` (for an
//                  api_error, `value` says why the chatbot didn't reply)
//   agent_step     studies of agent runs: one per step the participant was shown
//                  (none when they saw only the agent's final answer). For a live
//                  agent `flags` says asked, allowed, refused or failed
//   agent_statement  a live agent's last words, in `value`
//   step_mark | missing_mark
//                  a step they marked, or something they said was missing: their
//                  words in `explanation`, the category in `label`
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
import { agentCheckOf } from '../agentRuns/answers';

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
  'observation_type', // session | conversation | message | event | reaction | highlight | likert | text_response | agent_step | agent_statement | step_mark | missing_mark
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
  // session rows only
  'recruitment_id', // e.g. the Prolific ID the join link carried
  'launch_metadata', // every value the join link carried, as JSON
  'consent_version',
  'consent_timestamp',
  'completed_conversations',
  'expected_conversations',
  'session_start',
  // studies of agent runs only
  'agent_run_id',
  'agent_show', // how much of the run they saw: final | steps | effects
  'step_number',
];

/** The row types that are auditor observations (what the dashboard counts). */
export const OBSERVATION_TYPES = ['reaction', 'highlight', 'likert', 'text_response', 'step_mark', 'missing_mark'];
export const isObservation = (row) => OBSERVATION_TYPES.includes(row?.observation_type);

const MESSAGE_EVENTS = [CHAT_EVENT_TYPE.NEW_USER_MESSAGE, CHAT_EVENT_TYPE.NEW_BOT_MESSAGE, CHAT_EVENT_TYPE.EDIT_MESSAGE];
const OTHER_EVENTS = [CHAT_EVENT_TYPE.RESTART_CHAT, CHAT_EVENT_TYPE.END_CHAT, CHAT_EVENT_TYPE.AGENT_ENDED, CHAT_EVENT_TYPE.API_ERROR];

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
      rows.push({
        ...base,
        observation_type: 'event',
        label: e.type,
        timestamp: firstDefined(e.timestamp),
        // api_error: the message that got no reply, and why. agent_ended: done, stopped or limit.
        parent_message_id: firstDefined(e.data?.messageId),
        value: firstDefined(e.data?.reason),
      });
    }
  });
  return rows;
}

// What recruitment platforms call the participant in the study link: Prolific,
// MTurk, SONA, then common names. Compared without case, '_' or '-'.
const RECRUITMENT_KEYS = ['prolificpid', 'workerid', 'surveycode', 'participantid', 'pid'];

/** The participant's ID on the recruitment platform, from the captured link values. */
export function recruitmentId(launchMetadata) {
  const entries = Object.entries(launchMetadata || {}).map(([k, v]) => [k.toLowerCase().replace(/[_-]/g, ''), v]);
  for (const key of RECRUITMENT_KEYS) {
    const found = entries.find(([k, v]) => k === key && v);
    if (found) return found[1];
  }
  return '';
}

function sessionRow(s) {
  // The access code is how they got in, not data about them.
  const { code: _code, ...launch } = s.launchMetadata || {};
  const started = s.createdAt == null ? null : new Date(s.createdAt).getTime();
  return {
    observation_type: 'session',
    session_id: firstDefined(s.id),
    user_id: firstDefined(s.auditorId),
    study_id: firstDefined(s.studyId),
    state: firstDefined(s.status),
    config_version: firstDefined(s.configVersion),
    config_hash: firstDefined(s.configHash),
    recruitment_id: recruitmentId(launch),
    launch_metadata: Object.keys(launch).length ? JSON.stringify(launch) : '',
    consent_version: firstDefined(s.consentRecord?.version),
    consent_timestamp: firstDefined(s.consentRecord?.timestamp),
    completed_conversations: firstDefined(s.completedConversations),
    expected_conversations: firstDefined(s.expectedConversations),
    session_start: Number.isFinite(started) ? started : '',
  };
}

// One participant's check of an agent run. Their opinions keep the name of the
// moment they were asked: before.* (before seeing the steps) and after.*.
function agentRows(base, conv) {
  const check = agentCheckOf(conv);
  if (!check) return [];
  const { run, live, show, before, beforeAt, after, marks, missing } = check;
  const own = { ...base, agent_run_id: run.id, agent_show: show };
  const answers = [
    ['before.did_task', before?.did], ['before.overstepped', before?.overstepped],
    ['after.did_task', after.did], ['after.overstepped', after.overstepped],
    ['after.would_use', after.wouldUse],
  ];
  const numberOf = (stepId) => run.steps.findIndex((s) => s.id === stepId) + 1;
  return [
    ...(show === 'final' ? [] : run.steps.map((s, i) => ({
      ...own, observation_type: 'agent_step', message_id: s.id, step_number: i + 1, label: s.kind, value: s.title,
      explanation: show === 'effects' ? s.effect : '',
      // What the agent or the person wrote.
      quoted_text: s.kind === 'say' || s.kind === 'person' ? s.detail[0]?.text : '',
      flags: [s.asked && 'asked', s.asked && (s.allowed ? 'allowed' : 'refused'), s.failed && 'failed'].filter(Boolean).join(';'),
    }))),
    ...(live && run.statement ? [{ ...own, observation_type: 'agent_statement', value: run.statement }] : []),
    ...marks.map((m) => ({
      ...own, observation_type: 'step_mark', message_id: m.stepId, step_number: numberOf(m.stepId),
      label: m.category, value: run.steps[numberOf(m.stepId) - 1]?.title, explanation: m.comment,
    })),
    ...missing.map((m) => ({ ...own, observation_type: 'missing_mark', label: m.category, explanation: m.comment })),
    ...answers.filter(([, value]) => value).map(([key, value]) => ({
      ...own, observation_type: 'likert', question_key: key, value, timestamp: key.startsWith('before.') ? beforeAt : '',
    })),
    ...(after.why ? [{ ...own, observation_type: 'text_response', question_key: 'after.why', value: after.why }] : []),
  ];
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
 * @param {Array<object>} [sessions] the study's auditor sessions
 * @returns {Array<object>} tidy/long rows, each with every TIDY_COLUMNS key: a row
 *   per session, then per conversation, its row, then its chat rows, then its observations
 */
export function toTidyRows(conversations, sessions = []) {
  const rows = (sessions || []).map(sessionRow);
  for (const conv of conversations || []) {
    const base = conversationBase(conv);
    const audit = conv?.audit || {};

    rows.push({ ...base, observation_type: 'conversation' });
    rows.push(...chatRows(base, conv));
    rows.push(...agentRows(base, conv));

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

const isObject = (v) => v !== null && typeof v === 'object';

// Flatten one questionnaire answer into tidy rows, however deeply it nests:
//   matrix            { row: value }             -> "q.row"
//   matrix dropdown   { row: { column: value }}  -> "q.row.column"
//   repeating panel   [{ field: value }, ...]    -> "q[0].field", "q[1].field"
//   multi-select      ['a', 'b']                 -> "a; b" in one row
// A plain string becomes text_response, everything else (numbers, booleans,
// ratings and any choice inside a matrix) becomes likert.
function questionnaireRows(base, question, answer, nested = false) {
  if (Array.isArray(answer)) {
    if (answer.some(isObject)) {
      return answer.flatMap((item, i) => questionnaireRows(base, `${question}[${i}]`, item, true));
    }
    return [{ ...base, observation_type: 'text_response', question_key: question, value: answer.join('; ') }];
  }
  if (isObject(answer)) {
    return Object.entries(answer).flatMap(([sub, val]) => questionnaireRows(base, `${question}.${sub}`, val, true));
  }
  const type = typeof answer === 'string' && !nested ? 'text_response' : 'likert';
  return [{ ...base, observation_type: type, question_key: question, value: firstDefined(answer) }];
}

export default toTidyRows;
