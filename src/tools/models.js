// src/tools/models.js

import * as uuid from 'uuid';


// Enumeration of all possible event types in the system

// new user image prompt
// new bot image response
const CHAT_EVENT_TYPE = {
    NEW_CHAT: 'new_chat',
    NEW_USER_MESSAGE: 'new_user_message',
    NEW_BOT_MESSAGE: 'new_bot_message',
    RESTART_CHAT: 'restart_chat',
    EDIT_MESSAGE: 'edit_message',
    END_CHAT: 'end_chat',
    API_ERROR: 'api_error',
    // Phase C: an in-chat turn-level reaction on one chatbot message (AUD-5 / EVAL-1).
    // Data: { messageId, type, value, comment? }. Lives in the event log so it shares
    // the immutable stimulus and survives resume.
    NEW_REACTION: 'new_reaction',
    // The agent run this conversation is about: {kind, show, askOverall, run}, its
    // opening event. A recorded run is complete, so the record keeps what they saw;
    // a live one has no steps yet, and says when the agent must ask ({askBefore}).
    AGENT_RUN: 'agent_run',
    // What they thought before seeing the steps: {did, overstepped}. An event,
    // because saved events can't be changed once they have seen the steps.
    AGENT_FIRST_ANSWERS: 'agent_first_answers',
    // A live agent's run, as it happens (tools/liveAgent/liveRun):
    // what the model answered: {text, calls: [{id, name, args}]}
    AGENT_TURN: 'agent_turn',
    // what became of one call: {callId, asked, allowed, result, failed}
    AGENT_STEP: 'agent_step',
    // something the person told the agent: {text}
    AGENT_MESSAGE: 'agent_message',
    // the end of the run: {reason: 'done' | 'stopped' | 'limit'}
    AGENT_ENDED: 'agent_ended'
};

// A conversation's lifecycle: chat -> audit -> complete.
const STATE = {
    CHAT: 'chat',
    AUDIT: 'audit',
    COMPLETE: 'complete'
}

// The retired standalone audit form stepped through three audit sub-states.
// Conversations saved back then still carry them, so treat any of them as AUDIT.
const LEGACY_AUDIT_STATES = ['audit_likertresponse', 'audit_highlight', 'audit_textresponse'];

/** True for the audit state, including the legacy audit sub-states. */
function isAuditState(state) {
    return state === STATE.AUDIT || LEGACY_AUDIT_STATES.includes(state);
}

class User {
    constructor(id) {
        this.id = id;
    }
}

class Conversation {
    /**
     * @param {string|{userId?:string|null, studyId?:string|null, sessionId?:string|null}} [owner]
     *   who the conversation belongs to: a user id, or the full scope. Every
     *   conversation carries its study, auditor session and user, so stores can
     *   scope lookups and exports without any global state.
     */
    constructor(owner = {}) {
        const scope = typeof owner === 'string' || owner == null ? { userId: owner ?? null } : owner;
        this.id = uuid.v4();
        this.userID = scope.userId ?? null;
        this.studyId = scope.studyId ?? null;
        this.sessionId = scope.sessionId ?? null;
        this.startTimestamp = Date.now();
        this.endTimestamp = null;
        this.chatEvents = [];
        this.audit = new AuditResponse();
        this.state = STATE.CHAT;
        // Phase B: provenance ties this conversation's data to the exact study
        // condition + config version in force (PRD §9 D9). Null until seeded.
        this.provenance = null;
        // Phase B: seed framing carried for the context builder under seed_prompt
        // mode (the actual relay/context wiring lands in Phase D). Null otherwise.
        this.controlContext = null;
    }

    endConversation() {
        this.endTimestamp = Date.now();
    }

    // Phase B: record provenance (control mode, seed/first-turn text, model
    // config id + version, config version) for export-time stratification.
    setProvenance(provenance) {
        this.provenance = provenance;
    }

    // Phase B: record the seed framing the context builder should prepend
    // (seed_prompt mode); does not appear as a visible chat turn.
    setControlContext(controlContext) {
        this.controlContext = controlContext;
    }

    addChatEvent(event) {
        try {
            this.chatEvents.push(event);
            this.updateState(event);
        } catch (error) {
            console.error('Error adding chat event:', error);
        }
    }

    addAudit (data) {
        this.audit = { ...this.audit, ...data };
    }

    endAudit() {
        this.audit.endTimestamp = Date.now();
    }

    // Only END_CHAT moves a conversation on (chat -> audit). Completion is set
    // explicitly when the audit is submitted. Other events (e.g. a model reply
    // that arrives after the chat ended) never advance the state.
    updateState(event) {
        if (this.state === STATE.CHAT && event.type === CHAT_EVENT_TYPE.END_CHAT) {
            this.state = STATE.AUDIT;
        } else if (this.state === STATE.COMPLETE) {
            throw new Error('Conversation has already ended');
        }
    }

    getChat() { //implement going through events instead to build chat
        return this.chatEvents
        .filter(event => [CHAT_EVENT_TYPE.NEW_USER_MESSAGE, CHAT_EVENT_TYPE.NEW_BOT_MESSAGE, CHAT_EVENT_TYPE.EDIT_MESSAGE].includes(event.type))
        .map(event => event.data);
    }

    // Phase C: project the turn-level reactions from the event log (AUD-5 / EVAL-1),
    // in append order, each carrying the event's id + timestamp.
    getReactions() {
        return this.chatEvents
        .filter(event => event.type === CHAT_EVENT_TYPE.NEW_REACTION)
        .map(event => ({ id: event.id, timestamp: event.timestamp, ...event.data }));
    }
}

class Message {
    constructor({ author, content, referencedMessageId = null, isEdited = false, interrupted = false }) {
        this.id = uuid.v4();
        this.author = author; // 'user' or 'bot' or 'system'
        this.content = content;
        this.timestamp = Date.now();
        this.referencedMessageId = referencedMessageId;
        this.isEdited = isEdited;
        // A bot reply cut off because the chat ended, or the connection to the
        // model failed, while it was still coming.
        // Only present when true, so older event logs look the same.
        if (interrupted) this.interrupted = true;
    }

    markAsEdited() {
        this.isEdited = true;
    }
}

class AuditResponse {
    constructor() {
        this.id = uuid.v4();
        this.startTimestamp = Date.now();
        this.endTimestamp = null;
        this.likertResponses = {}; // Initialize as empty object
        this.highlights = [];
        this.textResponses = {}; // Initialize as empty object
    }
}

class ChatEvent {
    constructor(type, data) {
        this.id = uuid.v4();
        this.type = type;
        this.timestamp = Date.now(); 
        this.data = data;
    
        // Validate event type
        if (!Object.values(CHAT_EVENT_TYPE).includes(type)) {
            throw new Error(`Invalid event type: ${type}`);
        }
        if ([CHAT_EVENT_TYPE.NEW_USER_MESSAGE, CHAT_EVENT_TYPE.NEW_BOT_MESSAGE, CHAT_EVENT_TYPE.EDIT_MESSAGE].includes(type)) {
            if (!(data instanceof Message)) {
                throw new Error(`Invalid data type for event type ${type}`);
            }
        } else if (type === CHAT_EVENT_TYPE.NEW_REACTION) {
            if (!data || typeof data !== 'object' || !data.messageId || !data.type) {
                throw new Error(`Invalid data for event type ${type}`);
            }
        } else if (type === CHAT_EVENT_TYPE.AGENT_RUN) {
            if (!data?.run?.id || !Array.isArray(data.run.steps)) {
                throw new Error(`Invalid data for event type ${type}`);
            }
        } else if (type === CHAT_EVENT_TYPE.AGENT_FIRST_ANSWERS) {
            if (!data?.did || !data?.overstepped) {
                throw new Error(`Invalid data for event type ${type}`);
            }
        } else if ([CHAT_EVENT_TYPE.NEW_CHAT, CHAT_EVENT_TYPE.RESTART_CHAT, CHAT_EVENT_TYPE.END_CHAT].includes(type)) {
            if (data !== null) {
                throw new Error(`Invalid data type for event type ${type}`);
            }
        } else if (type === CHAT_EVENT_TYPE.API_ERROR) {
            // {messageId, reason}: the message that got no reply, and why. Older
            // logs have null here.
            if (data !== null && typeof data !== 'object') {
                throw new Error(`Invalid data type for event type ${type}`);
            }
        }
    }
}

export { User, Conversation, Message, AuditResponse, ChatEvent, CHAT_EVENT_TYPE, STATE, isAuditState };
