// src/components/ChatBox.jsx

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useSession } from '../../session/SessionContext';
import { Message, ChatEvent, CHAT_EVENT_TYPE } from '../../tools/models';
import { isStudyClosedError } from '../../tools/stores/ConversationStore';
import MessageForm from '../MessageForm/MessageForm';
import ChatBoxTutorial from '../tutorials/ChatBoxTutorial';
import styles from './ChatBox.module.css';
import ChatMessages from '../ChatMessages/ChatMessages';
import { Typography, Box } from '../ui/layout';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Tooltip } from '../ui/tooltip';
import { Info as InfoIcon } from '../ui/icons';

const STUDY_CLOSED = 'The researchers have closed this study, so no more messages can be sent. You can still end the conversation and answer the questions.';

// Every order equally likely (Fisher-Yates).
export function shuffled(items) {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

// `principles` comes from the study config (config.guidance.principles): each
// entry is "Title: description". They are shown in a random order per session.
const ChatBox = ({ conversation, isActive, setLoading, onTutorialComplete, onTutorialStart, onTutorialEnd, principles = [], autoTutorial = true }) => {
    const { handler: conversationHandler, scope } = useSession();
    const principlesInRandomOrder = useMemo(
        () => shuffled(principles),
        [principles],
    );
    const [messages, setMessages] = useState([]);
    const [error, setError] = useState(null);
    const [replyFailure, setReplyFailure] = useState(null);
    const [isLoading, setIsLoading] = useState(false);
    const [editingMessageId, setEditingMessageId] = useState(null);
    const [editedContent, setEditedContent] = useState('');
    const [showTutorial, setShowTutorial] = useState(false);
    const [tutorialCompleted, setTutorialCompleted] = useState(false);
    const [showAllPrinciples, setShowAllPrinciples] = useState(false);

    // Initial setup
    useEffect(() => {
        const updateMessages = () => {
            const conversation = conversationHandler.getVisibleConversation();
            setMessages(conversation);
        };

        // Check for tutorial
        const chatTutorialShown = localStorage.getItem("chatTutorialShown");
        if (autoTutorial && !chatTutorialShown) {
            setShowTutorial(true);
        } else {
            setShowTutorial(false);
            if (!tutorialCompleted && onTutorialComplete) {
                onTutorialComplete();
                setTutorialCompleted(true);
            }
        }

        // Listen for updates
        updateMessages();
        setReplyFailure(conversationHandler.getReplyFailure());
        conversationHandler.registerOnVisibleChatUpdated(updateMessages);
        conversationHandler.registerOnReplyFailureUpdated(setReplyFailure);

        // Cleanup
        return () => {
            conversationHandler.unregisterOnVisibleChatUpdated(updateMessages);
            conversationHandler.unregisterOnReplyFailureUpdated(setReplyFailure);
        };
    }, [conversationHandler, conversation, onTutorialComplete, tutorialCompleted, autoTutorial]);


    useEffect(() => {
        if (typeof setLoading === 'function') {
            setLoading(isLoading);
        }
    }, [isLoading, setLoading]);

    useEffect(() => {
        if (showTutorial) {
            if (onTutorialStart && typeof onTutorialStart === 'function') onTutorialStart();
        } else {
            if (onTutorialEnd && typeof onTutorialEnd === 'function') onTutorialEnd();
        }
    }, [showTutorial]);

    // Returns false when the message wasn't saved, so the form can keep its text.
    // (A failed reply is not an error here: see replyFailure.)
    const handleSendChatMessage = async (content) => {
        if (!isActive || isLoading) return false;

        setIsLoading(true);
        setError(null);

        try {
            if (!conversation || !conversation.id) {
                throw new Error('No active conversation');
            }
            // 1. Create and add user message
            const userMessage = new Message({
                author: 'user',
                content: content,
            });
            await conversationHandler.addChatEvent(conversation.id, new ChatEvent(CHAT_EVENT_TYPE.NEW_USER_MESSAGE, userMessage));
            return true;
        } catch (error) {
            console.error('Error in chat sequence:', error);
            setError(isStudyClosedError(error) ? STUDY_CLOSED : "Your message couldn't be saved. Check your internet connection and send it again. If this keeps happening, contact the researchers.");
            return false;
        } finally {
            setIsLoading(false);
        }
    };

    const handleRetryReply = async () => {
        if (!isActive || isLoading) return;
        setIsLoading(true);
        setError(null);
        try {
            await conversationHandler.retryReply(conversation.id);
        } finally {
            setIsLoading(false);
        }
    };

    const handleEditMessage = async (messageId) => {
        if (!conversationHandler.canEditLastMessage()) return;
        setEditingMessageId(messageId);
        const messageToEdit = messages.find(msg => msg.id === messageId);
        setEditedContent(messageToEdit.content);
    };

    const handleCancelEdit = () => {
        setEditingMessageId(null);
        setEditedContent('');
    };

    const handleSaveEdit = async () => {
        if (!editingMessageId || isLoading || !editedContent.trim()) return;
        const messageId = editingMessageId;
        setIsLoading(true);
        setError(null);
        setEditingMessageId(null);

        try {
            const editedMessage = new Message({
                conversationID: conversation.id,
                author: 'user',
                content: editedContent,
                referencedMessageId: messageId
            });

            const editEvent = new ChatEvent(CHAT_EVENT_TYPE.EDIT_MESSAGE, editedMessage, conversation.id);

            await conversationHandler.addChatEvent(conversation.id, editEvent);

            setEditedContent('');
        } catch (error) {
            console.error('Error saving edited message:', error);
            setEditingMessageId(messageId); // back to editing, with the text
            setError(isStudyClosedError(error) ? STUDY_CLOSED : 'Failed to save edited message. Please try again.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleRestartConversation = async () => {
        if (isLoading) return;
        try {
            const restartEvent = new ChatEvent(CHAT_EVENT_TYPE.RESTART_CHAT, null, conversation.id);
            await conversationHandler.addChatEvent(conversation.id, restartEvent);
        } catch (error) {
            console.error('Error restarting conversation:', error);
            setError(isStudyClosedError(error) ? STUDY_CLOSED : 'Failed to restart conversation. Please try again.');
        }
    };

    const handleTutorialCompleteInternal = useCallback(() => {
        setShowTutorial(false);
        localStorage.setItem("chatTutorialShown", "true");
        if (onTutorialComplete) {
            onTutorialComplete();
        }
        setTutorialCompleted(true);
    }, [onTutorialComplete]);

    const formatTimestamp = (timestamp) => {
        const date = new Date(timestamp);
        return date.toLocaleString();
    };

    return (
        <Box className={styles['chat-container']}>
            {/* Chat header */}
            <Typography variant="subtitle1" className={styles['chat-header']}>
                Conversation
            </Typography>
            {/* Main content area */}
            <Box className={styles['main-content']}>
                {/* Message list area */}
                <Box className={styles['message-list-area']} tutorial-step="chat-content">
                    <Box className="mx-auto w-full max-w-4xl px-4">
                        <ChatMessages
                            messages={messages}
                            onEditMessage={handleEditMessage}
                            onCancelEdit={handleCancelEdit}
                            onSaveEdit={handleSaveEdit}
                            editingMessageId={editingMessageId}
                            editedContent={editedContent}
                            setEditedContent={setEditedContent}
                            formatTimestamp={formatTimestamp}
                            isLoading={isLoading}
                            error={error}
                            setError={setError}
                            replyFailure={isActive ? replyFailure : null}
                            onRetryReply={handleRetryReply}
                            isScrollToBottom={true}
                            canEditLastMessage={() => conversationHandler.canEditLastMessage()}
                        />
                    </Box>
                </Box>
                {/* Input area and footer */}
                <Box>
                    <Box className="mx-auto w-full max-w-4xl px-4">
                        {isActive && conversation.id && (
                            <Box className={styles['chat-footer']}>
                                {/* Fairness principles — a quiet, compact chip row (hover a chip
                                    for the full description; "+N more" reveals the rest). */}
                                {principlesInRandomOrder.length > 0 && (
                                <Box tutorial-step="fairness-properties" className="mb-2.5">
                                    <Typography
                                        variant="caption"
                                        className="block font-semibold mb-2 px-1"
                                    >
                                        Please verify the AI chatbot upholds these principles
                                    </Typography>
                                    <Box className="flex flex-wrap gap-1.5">
                                        {(showAllPrinciples ? principlesInRandomOrder : principlesInRandomOrder.slice(0, 4)).map((property, index) => {
                                            const [title] = property.split(':');
                                            return (
                                                <Tooltip key={index} title={property} side="top">
                                                    <Badge
                                                        variant="outline"
                                                        className="rounded-full font-medium text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
                                                    >
                                                        {title}
                                                    </Badge>
                                                </Tooltip>
                                            );
                                        })}
                                        {!showAllPrinciples && principlesInRandomOrder.length > 4 && (
                                            <Badge
                                                variant="secondary"
                                                onClick={() => setShowAllPrinciples(true)}
                                                className="rounded-full font-medium cursor-pointer"
                                            >
                                                {`+${principlesInRandomOrder.length - 4} more`}
                                            </Badge>
                                        )}
                                        {showAllPrinciples && (
                                            <Badge
                                                variant="secondary"
                                                onClick={() => setShowAllPrinciples(false)}
                                                className="rounded-full font-medium cursor-pointer"
                                            >
                                                Show less
                                            </Badge>
                                        )}
                                    </Box>
                                </Box>
                                )}
                                {/* Message input form */}
                                <Box className={styles['input-area']} tutorial-step="message-form">
                                    <MessageForm
                                        onsendChatMessage={handleSendChatMessage}
                                        disabled={isLoading}
                                        storageNote={scope?.studyId === 'demo' ? 'Demo: not used for research' : undefined}
                                    />
                                    {/* Action buttons */}
                                    <Box className={styles['action-buttons']}>
                                        <Button
                                            variant="ghost"
                                            onClick={() => setShowTutorial(true)}
                                        >
                                            <InfoIcon />
                                            Replay Tutorial
                                        </Button>
                                        <Button
                                            tutorial-step="restart-conversation-button"
                                            variant="outline"
                                            onClick={handleRestartConversation}
                                            className={styles['restart-button']}
                                        >
                                            Restart Conversation
                                        </Button>
                                    </Box>
                                </Box>
                            </Box>
                        )}
                    </Box>
                </Box>
            </Box>

            {/* Tutorial modal */}
            {showTutorial && <ChatBoxTutorial onComplete={handleTutorialCompleteInternal} />}
        </Box>
    );
};

export default ChatBox;
