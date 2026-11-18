// ConversationHandler — drives one audit session's conversations: appends chat
// events to the store, asks the model for replies, and derives the visible chat
// and the model context from the event log. One instance per session (App
// creates it); it holds its store, API client, scope and runtime config, so no
// global state is involved.

import { CHAT_EVENT_TYPE, STATE, ChatEvent, Message } from './models';
import { EventEmitter } from 'events';
import { applyConversationControl } from './studyConfig/conversationControl';
import { makeReactionData } from './audit/reactions';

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
    // buffer as they arrive. Returns the same {status, data} shape as the
    // non-streaming path (and falls back to it automatically for non-streaming
    // providers/errors — see APIClient.sendChatMessageStream).
    async _streamReply() {
        this._beginStreaming();
        try {
            return await this.apiClient.sendChatMessageStream(this.contextMessages, {
                llmRelay: this.config.llmRelay,
                pid: this.scope.userId ?? null,
                onToken: (delta) => this._appendStreaming(delta),
                // WebLLM surfaces in-browser model-load progress here (a status string
                // to show in the transient bubble, or null to reset before tokens).
                onStatus: (text) => {
                    this.streamingContent = text == null ? '' : text;
                    this.emit('streamingUpdated', this.streamingContent);
                },
            });
        } finally {
            this._endStreaming();
        }
    }

    async setActiveConversation(conversationId) {
        this.currentConversation = await this.store.getConversationById(conversationId);
        this.buildVisibleMessages(this.currentConversation);
        // this.buildContext(this.currentConversation);
        await this.updateConversationState(conversationId, this.currentConversation.state);
        console.log('Active conversation set:', this.currentConversation);
        return this.currentConversation;
    }

    getActiveConversation() {
        return this.currentConversation;
    }

    // Create a conversation in this session's scope and apply the study's
    // conversation-control mode: seed the fixed first bot turn / record seed
    // framing + stamp provenance. Seeding failures never block creation.
    async createNewConversation() {
        const conversation = await this.store.createConversation(this.scope);
        if (this.config.conversationControl) {
            try {
                applyConversationControl(conversation, this.config);
                await this.store.updateConversation(conversation.id, conversation);
            } catch (err) {
                console.warn('Conversation-control seeding skipped:', err.message);
            }
        }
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

    registerOnError(callback) {
        this.on('TRAILS_API_error', callback);
    }

    unregisterOnError(callback) {
        this.removeListener('TRAILS_API_error', callback);
    }

    async addChatEvent(conversationId, event) {
        if (!conversationId) throw new Error('Invalid conversation ID');
        if (!event) throw new Error('Event is undefined');

        try {
            const conversation = await this.store.getConversationById(conversationId);
            if (!conversation) {
                throw new Error(`Conversation with ID ${conversationId} not found`);
            }

            conversation.addChatEvent(event);
            // Append-only (§4.6): append this single event atomically and carry
            // any state transition (e.g. END_CHAT -> audit), rather than rewriting
            // the whole chat_events array (which two tabs / a retry could clobber).
            await this.store.appendChatEvent(conversationId, event, conversation.state);

            switch (event.type) {
                case CHAT_EVENT_TYPE.NEW_USER_MESSAGE:
                    // Build context and visible messages
                    this.buildVisibleMessages(conversation);
                    this.buildContext(conversation);

                    const newResponse = await this._streamReply();
                    if (newResponse?.status === "error400") {
                        this.lastApiError = newResponse.error || null;
                        const newBotEvent = new ChatEvent(CHAT_EVENT_TYPE.API_ERROR, null);
                        await this.addChatEvent(conversationId, newBotEvent);
                        break;
                    }
                    const newBotMessageContent = newResponse.data.body.message.content;

                    if (!newBotMessageContent) {
                        throw new Error('Invalid API response structure');
                    }

                    // Create bot message only once
                    const newBotMessage = new Message({
                        author: 'bot',
                        content: newBotMessageContent,
                        referencedMessageId: event.data.id,
                    });

                    // Create and add bot event
                    const newBotEvent = new ChatEvent(CHAT_EVENT_TYPE.NEW_BOT_MESSAGE, newBotMessage);
                    await this.addChatEvent(conversationId, newBotEvent);
                    break;

                case CHAT_EVENT_TYPE.NEW_BOT_MESSAGE:
                    this.buildVisibleMessages(conversation);
                    this.buildContext(conversation);
                    break;

                case CHAT_EVENT_TYPE.EDIT_MESSAGE:
                    // Build context and visible messages
                    this.buildVisibleMessages(conversation);
                    this.buildContext(conversation);

                    // Send message to API (streamed)
                    const editResponse = await this._streamReply();
                    if (editResponse?.status === "error400") {
                        this.lastApiError = editResponse.error || null;
                        const newBotEvent = new ChatEvent(CHAT_EVENT_TYPE.API_ERROR, null);
                        await this.addChatEvent(conversationId, newBotEvent);
                        break;
                    }
                    const editbotMessageContent = editResponse.data.body.message.content;

                    if (!editbotMessageContent) {
                        throw new Error('Invalid API response structure');
                    }

                    // Create new bot message referencing the edited message
                    const editbotMessage = new Message({
                        author: 'bot',
                        content: editbotMessageContent,
                        referencedMessageId: event.data.id,
                    });

                    // Create and add bot event
                    const editbotEvent = new ChatEvent(CHAT_EVENT_TYPE.NEW_BOT_MESSAGE, editbotMessage);
                    await this.addChatEvent(conversationId, editbotEvent);
                    break;
        
                case CHAT_EVENT_TYPE.RESTART_CHAT:
                    // Rebuild context and visible messages
                    this.buildContext(conversation);
                    this.buildVisibleMessages(conversation);
                    break;

                case CHAT_EVENT_TYPE.END_CHAT:
                    console.log('end conversation event triggered');
                    await this.updateConversationState(conversationId, STATE.AUDIT);
                    console.log('conversation moved to the audit state');
                    break;
                case CHAT_EVENT_TYPE.API_ERROR:
                    // Listeners get the relay's explanation, when it gave one.
                    this.emit('TRAILS_API_error', this.lastApiError || null);
                    this.lastApiError = null;
                    break;
                default:
                    break;
            }
        } catch (error) {
            console.error('Error in addChatEvent:', error);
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
                if (messageEdits.hasOwnProperty(message.id)) continue;

                // Skip bot responses to messages that have been edited
                if (
                    message.referencedMessageId &&
                    messageEdits.hasOwnProperty(message.referencedMessageId)
                ) continue;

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
                if (messageEdits.hasOwnProperty(message.id)) {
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

    async updateConversationState(conversationId, newState) {
        try {
            const conversation = await this.store.getConversationById(conversationId);
            if (conversation) {
                conversation.state = newState;
                await this.store.updateConversation(conversationId, conversation);
                this.emit('stateUpdated', newState);
                console.log('Conversation state updated at conversationhandler:', newState);
            }
        } catch (error) {
            console.error('Error updating conversation state:', error);
            throw error;
        }
    }

    async addAuditResponse(conversationId, auditResponse) {
        if (!conversationId) throw new Error('Invalid conversation ID');
        if (!auditResponse) throw new Error('Audit response is undefined');

        try {
            const conversation = await this.store.getConversationById(conversationId);
            if (!conversation) {
                throw new Error(`Conversation with ID ${conversationId} not found`);
            }

            // Add audit response to conversation
            conversation.addAudit(auditResponse);

            if (conversation.state === STATE.COMPLETE) {
                conversation.endAudit();
                conversation.endConversation();
                await this.updateConversationState(conversationId, STATE.COMPLETE);
            }

            await this.store.updateConversation(conversationId, conversation);
        } catch (error) {
            console.error('Error in addAuditResponse:', error);
            throw error;
        }
    }

    async exportConversations(conversations) {
        const exportData = {
            conversations: []
        };

        for (const conversation of conversations) {
            const conversationData = await this.store.getConversationById(conversation.id);
            exportData.conversations.push(conversationData);
        }

        return exportData;
    }

    destroy() {
        this.removeAllListeners();
    }

    // View-only replay: import exported conversations into this session's scope.
    async importExportedConversations(exportData) {
        for (const conversationData of exportData) {
            await this.store.addConversation({
                ...conversationData,
                studyId: this.scope.studyId ?? null,
                userID: this.scope.userId ?? null,
            });
        }
    }

    // View-only replay: clear this session's conversations (only this scope).
    async deleteAllConversations() {
        return this.store.deleteConversations(this.scope);
    }
}

/** @param {ConstructorParameters<typeof ConversationHandler>[0]} options */
export function createConversationHandler(options) {
    return new ConversationHandler(options);
}

export default ConversationHandler;