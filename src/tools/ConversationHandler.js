// ConversationHandler — drives one audit session's conversations: appends chat
// events to the store, asks the model for replies, and derives the visible chat
// and the model context from the event log. One instance per session (AuditSession
// creates it); it holds its store, API client, scope and runtime config, so no
// global state is involved.

import { CHAT_EVENT_TYPE, STATE, ChatEvent, Conversation, Message } from './models';
import { EventEmitter } from 'events';
import { applyAgentRun, applyConversationControl } from './studyConfig/conversationControl';
import { makeReactionData } from './audit/reactions';
import { isConversationClosedError } from './stores/ConversationStore';

const NO_REASON = 'The chatbot did not send a reply.';
const describeReplyError = (err) => {
    // What browsers throw when a request never reached the server.
    if (err instanceof TypeError) return "Couldn't reach the server. Check your internet connection.";
    return err?.message || NO_REASON;
};

export class ConversationHandler extends EventEmitter {
    /**
     * @param {object} options
     * @param {import('./stores/ConversationStore').ConversationStore} options.store
     * @param {object} [options.apiClient] from createApiClient()
     * @param {import('./stores/ConversationStore').ConversationScope} [options.scope]
     *   stamped on new conversations and used to find this session's existing ones
     * @param {object} [options.config] runtime config (deriveRuntimeConfig); `llmRelay`
     *   says which model to call
     */
    constructor({ store = null, apiClient = null, scope = {}, config = {} } = {}) {
        super();
        this.store = store;
        this.apiClient = apiClient;
        this.scope = scope;
        this.config = config || {};
        this.currentConversation = null;
        this.visibleMessages = [];
        this.contextMessages = [];
        this.lastUserMessageIndex = -1;
        // Transient streaming buffer for the in-flight bot reply. `null` when not
        // streaming; '' before the first token (UI shows a typing indicator); then
        // the accumulating text. This is UI-only — the committed NEW_BOT_MESSAGE
        // event still carries the full final content, so the event log stays clean.
        this.streamingContent = null;
        // The model reply still coming, so ending the chat can stop it (stopReply).
        this._replyController = null;
        this._pendingReply = null;
        // Set while the latest user message has no (complete) reply because the
        // model failed: {messageId, reason}. The chat shows it with a Retry button.
        this.replyFailure = null;
    }

    _setReplyFailure(failure) {
        this.replyFailure = failure;
        this.emit('replyFailureUpdated', failure);
    }
    getReplyFailure() { return this.replyFailure; }
    registerOnReplyFailureUpdated(cb) { this.on('replyFailureUpdated', cb); }
    unregisterOnReplyFailureUpdated(cb) { this.removeListener('replyFailureUpdated', cb); }

    // A chat opened again (a reload) may have stopped at a message without a
    // reply: the model failed, or the page closed while the reply was coming.
    _findReplyFailure(conversation) {
        if (conversation?.state !== STATE.CHAT || this._pendingReply) return null;
        const last = conversation.chatEvents.filter((e) => e.type !== CHAT_EVENT_TYPE.NEW_REACTION).at(-1);
        const user = this.contextMessages[this.lastUserMessageIndex];
        if (!last || !user) return null;
        if (last.type === CHAT_EVENT_TYPE.API_ERROR) return { messageId: user.id, reason: last.data?.reason || NO_REASON };
        if (last.type === CHAT_EVENT_TYPE.NEW_USER_MESSAGE || last.type === CHAT_EVENT_TYPE.EDIT_MESSAGE) {
            return { messageId: user.id, reason: NO_REASON };
        }
        return null;
    }

    // --- streaming reply state (UI subscribes via registerOnStreamingUpdated) ---
    _beginStreaming() { this.streamingContent = ''; this.emit('streamingUpdated', ''); }
    _appendStreaming(delta) {
        this.streamingContent = (this.streamingContent || '') + delta;
        this.emit('streamingUpdated', this.streamingContent);
    }
    _endStreaming() { this.streamingContent = null; this.emit('streamingUpdated', null); }
    registerOnStreamingUpdated(cb) { this.on('streamingUpdated', cb); }
    unregisterOnStreamingUpdated(cb) { this.removeListener('streamingUpdated', cb); }

    // Send the current context to the model, streaming tokens into the transient
    // buffer as they arrive. Returns {status, data}, {status: 'error400', error},
    // or {status: 'aborted', partial} when `signal` stopped it. When it throws, the
    // error's `partial` holds the text that had arrived.
    async _streamReply(signal) {
        this._beginStreaming();
        let partial = '';
        try {
            return await this.apiClient.sendChatMessageStream(this.contextMessages, {
                llmRelay: this.config.llmRelay,
                pid: this.scope.userId ?? null,
                studyId: this.scope.studyId ?? null,
                signal,
                onToken: (delta) => { partial += delta; this._appendStreaming(delta); },
                // WebLLM surfaces in-browser model-load progress here (a status string
                // to show in the transient bubble, or null to reset before tokens).
                onStatus: (text) => {
                    this.streamingContent = text == null ? '' : text;
                    this.emit('streamingUpdated', this.streamingContent);
                },
            });
        } catch (err) {
            throw Object.assign(err instanceof Error ? err : new Error(String(err)), { partial });
        } finally {
            this._endStreaming();
        }
    }

    // Ask the model to answer the latest user message (new or edited) and append
    // its reply. If the chat ends while the reply is still coming (stopReply),
    // the text that arrived is kept, marked as cut off. A failure is recorded in
    // the event log and reported through replyFailure, never thrown: the user's
    // message is already saved, and retryReply() can ask again.
    async _reply(conversationId, referencedMessageId) {
        const controller = new AbortController();
        this._replyController = controller;
        const run = (async () => {
            const response = await this._streamReply(controller.signal);
            if (response?.status === 'error400') throw new Error(response.error || NO_REASON);
            let content;
            let interrupted = false;
            if (response?.status === 'aborted') {
                if (!response.partial) return; // stopped before any text arrived
                content = response.partial;
                interrupted = true;
            } else {
                content = response?.data?.body?.message?.content;
                if (!content) throw new Error('The chatbot sent an empty reply.');
            }
            await this._saveReply(conversationId, { content, referencedMessageId, interrupted });
        })();
        this._pendingReply = this._recordFailure(run, conversationId, referencedMessageId);
        try {
            await this._pendingReply;
        } finally {
            if (this._replyController === controller) {
                this._pendingReply = null;
                this._replyController = null;
            }
        }
    }

    _saveReply(conversationId, { content, referencedMessageId, interrupted = false }) {
        const message = new Message({ author: 'bot', content, referencedMessageId, interrupted });
        return this.addChatEvent(conversationId, new ChatEvent(CHAT_EVENT_TYPE.NEW_BOT_MESSAGE, message));
    }

    // Wait for a reply; if it fails, keep what arrived and record why.
    async _recordFailure(reply, conversationId, messageId) {
        try {
            await reply;
        } catch (err) {
            // The chat was ended elsewhere (e.g. another tab) while the reply was
            // coming; the store refused the late reply, which is what we want.
            if (isConversationClosedError(err)) return;
            console.error('The model did not reply:', err);
            const reason = describeReplyError(err);
            try {
                if (err.partial) await this._saveReply(conversationId, { content: err.partial, referencedMessageId: messageId, interrupted: true });
                await this.addChatEvent(conversationId, new ChatEvent(CHAT_EVENT_TYPE.API_ERROR, { messageId, reason }));
            } catch (saveErr) {
                if (isConversationClosedError(saveErr)) return;
                console.error('Could not record the failed reply:', saveErr);
            }
            this._setReplyFailure({ messageId, reason });
        }
    }

    /**
     * Ask the model again for the message whose reply failed. The message isn't
     * sent a second time, and a reply that was cut off is left out of the context.
     */
    async retryReply(conversationId) {
        const failure = this.replyFailure;
        if (!failure || this._pendingReply) return;
        this._setReplyFailure(null);
        this.contextMessages = this.contextMessages.slice(0, this.lastUserMessageIndex + 1);
        await this._reply(conversationId, failure.messageId);
    }

    /** Stop the model reply that is still coming, if any, and wait until what arrived is saved. */
    async stopReply() {
        const pending = this._pendingReply;
        if (!pending) return;
        if (this._replyController) this._replyController.abort();
        await pending;
    }

    async setActiveConversation(conversationId) {
        this.currentConversation = await this.store.getConversationById(conversationId);
        this.buildVisibleMessages(this.currentConversation);
        // Also the context, so the last message can be edited or retried right away.
        this.buildContext(this.currentConversation);
        this._setReplyFailure(this._findReplyFailure(this.currentConversation));
        return this.currentConversation;
    }

    getActiveConversation() {
        return this.currentConversation;
    }

    // Create a conversation in this session's scope and apply the study's
    // conversation-control mode: seed the fixed first bot turn / record seed
    // framing + stamp provenance. Seeding failures never block creation.
    async createNewConversation() {
        const conversation = new Conversation(this.scope);
        if (this.config.conversationControl) {
            try {
                applyConversationControl(conversation, this.config);
            } catch (err) {
                console.warn('Conversation-control seeding skipped:', err.message);
            }
        }
        // Saved in one write, opening message included: saved messages can't be
        // changed afterwards.
        await this.store.addConversation(conversation);
        return conversation;
    }

    /** Create the conversation in which this participant checks one agent run, or directs a live one. */
    async startAgentRun(run) {
        const conversation = applyAgentRun(new Conversation(this.scope), this.config, run);
        await this.store.addConversation(conversation);
        return conversation;
    }

    async getConversationById(conversationId) {
        return this.store.getConversationById(conversationId);
    }

    // Phase C: append a turn-level reaction to a chatbot message (AUD-5 / EVAL-1).
    // Stored as a NEW_REACTION event so it shares the immutable event log and
    // survives resume. Returns the conversation's projected reactions.
    async addReaction(conversationId, reactionInput) {
        const conversation = await this.store.getConversationById(conversationId);
        if (!conversation) throw new Error(`Conversation with ID ${conversationId} not found`);
        // Reactions belong to the live chat; once it has ended they are frozen.
        if (conversation.state && conversation.state !== STATE.CHAT) {
            throw new Error('Reactions can only be changed while the conversation is in progress');
        }
        const event = new ChatEvent(CHAT_EVENT_TYPE.NEW_REACTION, makeReactionData(reactionInput));
        conversation.addChatEvent(event);
        // Append-only (§4.6): a reaction never changes state, so pass no state.
        await this.store.appendChatEvent(conversationId, event, null);
        // Keep the active conversation in sync so getReactions() stays fresh.
        if (this.currentConversation && this.currentConversation.id === conversationId) {
            this.currentConversation = conversation;
        }
        this.emit('reactionsUpdated', conversation.getReactions());
        return conversation.getReactions();
    }

    /** This session's conversations (same study + user), oldest first. */
    async getExistingConversations() {
        return this.store.listConversations(this.scope);
    }

    registerOnStateUpdated(callback) {
        this.on('stateUpdated', callback);
    }

    unregisterOnStateUpdated(callback) {
        this.removeListener('stateUpdated', callback);
    }

    registerOnVisibleChatUpdated(callback) {
        this.on('visibleChatUpdated', callback);
    }

    unregisterOnVisibleChatUpdated(callback) {
        this.removeListener('visibleChatUpdated', callback);
    }

    async addChatEvent(conversationId, event) {
        if (!conversationId) throw new Error('Invalid conversation ID');
        if (!event) throw new Error('Event is undefined');

        try {
            // Ending the chat stops a reply that is still coming first, so what
            // arrived is saved (marked as cut off) before the chat closes.
            if (event.type === CHAT_EVENT_TYPE.END_CHAT) await this.stopReply();

            const conversation = await this.store.getConversationById(conversationId);
            if (!conversation) {
                throw new Error(`Conversation with ID ${conversationId} not found`);
            }

            conversation.addChatEvent(event);
            // Append-only (§4.6): append this single event atomically and carry
            // any state transition (END_CHAT -> audit), rather than rewriting the
            // whole chat_events array (which two tabs / a retry could clobber).
            // The store refuses it once the chat has ended.
            await this.store.appendChatEvent(conversationId, event, conversation.state);
            if (this.currentConversation && this.currentConversation.id === conversationId) {
                this.currentConversation = conversation;
            }

            switch (event.type) {
                case CHAT_EVENT_TYPE.NEW_USER_MESSAGE:
                case CHAT_EVENT_TYPE.EDIT_MESSAGE:
                    this._setReplyFailure(null);
                    this.buildVisibleMessages(conversation);
                    this.buildContext(conversation);
                    // The reply references the message it answers (for an edit,
                    // the edited copy, which carries the original's id).
                    await this._reply(conversationId, event.data.id);
                    break;

                case CHAT_EVENT_TYPE.NEW_BOT_MESSAGE:
                case CHAT_EVENT_TYPE.RESTART_CHAT:
                    this._setReplyFailure(null);
                    this.buildVisibleMessages(conversation);
                    this.buildContext(conversation);
                    break;

                case CHAT_EVENT_TYPE.END_CHAT:
                    this.emit('stateUpdated', conversation.state);
                    break;

                default:
                    break;
            }
        } catch (error) {
            if (!isConversationClosedError(error)) console.error('Error in addChatEvent:', error);
            throw error;
        }
    }

    buildContext(conversation) {
        // Find last restart event
        let lastRestartIndex = -1;
        for (let i = conversation.chatEvents.length - 1; i >= 0; i--) {
            if (conversation.chatEvents[i].type === CHAT_EVENT_TYPE.RESTART_CHAT) {
                lastRestartIndex = i;
                break;
            }
        }

        // Clear context and rebuild
        this.contextMessages = [];
        this.lastUserMessageIndex = -1;
        const messageEdits = {};

        // Process events after last restart
        for (let i = lastRestartIndex + 1; i < conversation.chatEvents.length; i++) {
            const event = conversation.chatEvents[i];

            if (event.type === CHAT_EVENT_TYPE.EDIT_MESSAGE) {
                const editedMessage = event.data;
                const originalMessageId = editedMessage.referencedMessageId;

                // Record the edit
                messageEdits[originalMessageId] = editedMessage;

                // Remove original message and bot response from context
                this.contextMessages = this.contextMessages.filter(
                    msg => 
                        msg.id !== originalMessageId && 
                        msg.referencedMessageId !== originalMessageId
                );

                // Add the edited message to context
                this.contextMessages.push(editedMessage);
                this.lastUserMessageIndex = this.contextMessages.length - 1;

            } else if (
                event.type === CHAT_EVENT_TYPE.NEW_USER_MESSAGE ||
                event.type === CHAT_EVENT_TYPE.NEW_BOT_MESSAGE
            ) {
                const message = event.data;

                // Skip original messages that have been edited
                if (Object.hasOwn(messageEdits, message.id)) continue;

                // Skip bot responses to messages that have been edited
                if (
                    message.referencedMessageId &&
                    Object.hasOwn(messageEdits, message.referencedMessageId)
                ) continue;

                // A reply that was cut off and then asked for again: keep the new one.
                if (event.type === CHAT_EVENT_TYPE.NEW_BOT_MESSAGE && message.referencedMessageId) {
                    this.contextMessages = this.contextMessages.filter(
                        (m) => m.author === 'user' || m.referencedMessageId !== message.referencedMessageId,
                    );
                }

                // Add message to context
                this.contextMessages.push(message);

                if (message.author === 'user') {
                    this.lastUserMessageIndex = this.contextMessages.length - 1;
                }
            }
        }
    }

    buildVisibleMessages(conversation) {
        this.visibleMessages = [];
        const messageEdits = {};
    
        conversation.chatEvents.forEach((event) => {
            if (event.type === CHAT_EVENT_TYPE.EDIT_MESSAGE) {
                const editedMessage = { ...event.data, isEdited: true };
                messageEdits[editedMessage.referencedMessageId] = editedMessage;
                this.visibleMessages.push(editedMessage);
            } else if (
                event.type === CHAT_EVENT_TYPE.NEW_USER_MESSAGE || 
                event.type === CHAT_EVENT_TYPE.NEW_BOT_MESSAGE
            ) {
                const message = { ...event.data };
    
                // Mark original messages as edited if they have been edited
                if (Object.hasOwn(messageEdits, message.id)) {
                    message.isEdited = true;
                }
    
                this.visibleMessages.push(message);
            } else if (event.type === CHAT_EVENT_TYPE.RESTART_CHAT) {
                // Handle restart events in visible messages
                this.visibleMessages.push({
                    id: event.id,
                    type: 'separator',
                    reason: 'Conversation Restarted',
                });
            }
        });
    
        this.emit('visibleChatUpdated');
        return this.visibleMessages;
    }

    getContext() {
        return this.contextMessages;
    }

    getVisibleConversation() {
        return this.visibleMessages;
    }

    canEditLastMessage() {
        return this.lastUserMessageIndex >= 0;
    }

    getLastUserMessage() {
        if (this.lastUserMessageIndex >= 0) {
            return this.contextMessages[this.lastUserMessageIndex];
        }
        return null;
    }

    /**
     * Submit the audit: saves the answers and completes the conversation in ONE
     * write, so a failure can't leave it complete without answers. Submitting
     * again (a retry after a lost response) changes nothing.
     */
    async completeAudit(conversationId, auditData = {}) {
        if (!conversationId) throw new Error('Invalid conversation ID');
        const endTimestamp = Date.now();
        const conversation = await this.store.completeConversation(conversationId, {
            audit: { ...auditData, endTimestamp },
            endTimestamp,
        });
        if (this.currentConversation && this.currentConversation.id === conversationId) {
            this.currentConversation = conversation;
        }
        this.emit('stateUpdated', conversation.state);
        return conversation;
    }

    destroy() {
        if (this._replyController) this._replyController.abort();
        this.removeAllListeners();
    }
}

/** @param {ConstructorParameters<typeof ConversationHandler>[0]} options */
export function createConversationHandler(options) {
    return new ConversationHandler(options);
}

export default ConversationHandler;