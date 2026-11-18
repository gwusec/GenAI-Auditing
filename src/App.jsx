// src/App.jsx — one audit session: chat -> audit -> complete, for N conversations.
//
// Feature0Shell mounts it for an auditor in a study, an investigator previewing,
// or the public demo, always with a runtime config derived from a study config
// (studyConfig/deriveRuntimeConfig). It can also be embedded via src/lib.js.
//
// The session's conversation handler is created here from the props (the store
// and relay client come from the Backend; the scope says whose conversations
// these are) and shared with child components through SessionContext.
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createApiClient } from './tools/APIClient';
import { ChatEvent, CHAT_EVENT_TYPE, STATE, isAuditState } from './tools/models';
import { createConversationHandler } from './tools/ConversationHandler';
import { SessionProvider } from './session/SessionContext';
import ChatBox from './components/ChatBox/ChatBox';
import ErrorDialog from './components/ErrorDialog';
import ChatTimerSystem from './tools/ChatTimerSystem';
import { DEFAULT_PRINCIPLES, DEFAULT_SIDEBAR_MESSAGE } from './tools/principles';
import { Typography } from './components/ui/layout';
import { Alert } from './components/ui/alert';
import { Button } from './components/ui/button';
import { Close } from './components/ui/icons';
import { Tooltip } from './components/ui/tooltip';
import { Progress } from './components/ui/progress';
import { cn } from './lib/utils';
import styles from './App.module.css';
import { AppState } from './appState';
import ChatPage from "./pages/ChatPage";
import AuditPage from "./pages/AuditPage";
import CompletePage from "./pages/CompletePage";

// A stable default: a fresh `{}` on every render would rebuild the timer system each time.
const EMPTY_CONFIG = Object.freeze({});

// A study with no configured timer yields NaN "time remaining" (empty duration
// arrays → chatDurations[0] is undefined). Treat that as "no limit" rather than
// showing the misleading "less than 1 minute" fallback (B3).
const hasTimeLimit = (ms) => ms != null && !Number.isNaN(ms);
const formatTimeRemaining = (ms) => {
    const minutes = ms / 1000 / 60;
    if (minutes > 1) return `${Math.ceil(minutes)} minutes`;
    if (ms / 1000 === 0) return 'no time';
    return 'less than 1 minute';
};

/**
 * @param {object} props
 * @param {import('./tools/stores/ConversationStore').ConversationStore} props.store
 * @param {import('./tools/relayClient').RelayClient} props.relayClient
 * @param {{studyId?: string|null, sessionId?: string|null}} [props.scope]
 * @param {object} [props.config] runtime config from deriveRuntimeConfig()
 * @param {string|null} props.userId the auditor (or previewing investigator)
 * @param {Function} [props.onSessionComplete] called once when all conversations are done
 */
function App({ store, relayClient, scope: scopeProp = EMPTY_CONFIG, isViewOnly = false, viewOnlyData, config = EMPTY_CONFIG, userId, onConversationStart = null, onConversationComplete = null, onSessionComplete = null }) {
    const studyId = scopeProp.studyId ?? config?.studyId ?? null;
    const sessionId = scopeProp.sessionId ?? null;
    const scope = useMemo(() => ({ studyId, sessionId, userId: userId ?? null }), [studyId, sessionId, userId]);
    const conversationHandler = useMemo(() => createConversationHandler({
        store,
        apiClient: createApiClient({ relayClient }),
        scope,
        config,
    }), [store, relayClient, scope, config]);
    useEffect(() => () => conversationHandler.destroy(), [conversationHandler]);
    const session = useMemo(() => ({ handler: conversationHandler, config, userId: userId ?? null, scope }),
        [conversationHandler, config, userId, scope]);

    const [currentAppState, setCurrentAppState] = useState(AppState.CHAT);
    const [conversations, setConversations] = useState([]);
    const [activeConversationIndex, setActiveConversationIndex] = useState(0);
    const [activeConversation, setActiveConversation] = useState(null);
    const [error, setError] = useState(null);
    const [isLoading, setIsLoading] = useState(false);
    const [showAPIErrorDialog, setShowAPIErrorDialog] = useState(false);
    const [apiErrorMessage, setApiErrorMessage] = useState(null);
    const [showTimerChatTimeUpDialog, setShowTimerChatTimeUpDialog] = useState(false);

    // What auditors see while chatting (study config: guidance).
    const principles = config?.guidance?.principles ?? DEFAULT_PRINCIPLES;
    const sidebarMessage = config?.guidance?.sidebarMessage ?? DEFAULT_SIDEBAR_MESSAGE;

    const timerSystem = useMemo(() => {
        const timerStorageKey = config?.studyId && userId
            ? `chatTimerState:${config.studyId}:${userId}`
            : 'chatTimerState';
        return new ChatTimerSystem({ ...config, timerStorageKey });
    }, [config, userId]);
    // Stop a replaced or unmounted timer system's intervals.
    useEffect(() => () => timerSystem.cleanup(), [timerSystem]);
    const [timerState, setTimerState] = useState({
        percentageChatTimeRemaining: 100,
        overallTimeRemaining: timerSystem.state.overallTimeRemaining,
        currentChatTimeRemaining: timerSystem.state.currentChatTimeRemaining,
    });

    useEffect(() => {
        const handleTick = ({ percentageChatTimeRemaining, overallTimeRemaining, currentChatTimeRemaining }) => {
            setTimerState({ percentageChatTimeRemaining, overallTimeRemaining, currentChatTimeRemaining });
        };
        const handleWarning = () => {
            console.log("useTimer received warning event. Nothing happens here.");
        };
        const handleChatExpired = () => {
            console.log("Chat has expired.");
            timerSystem.pause();
            setShowTimerChatTimeUpDialog(true);
        };
        timerSystem.on('onTick', handleTick);
        timerSystem.on('onWarning', handleWarning);
        timerSystem.on('onExpired', handleChatExpired);
        timerSystem.on('onOverallExpired', handleChatExpired);
        return () => {
            timerSystem.off('onTick', handleTick);
            timerSystem.off('onWarning', handleWarning);
            timerSystem.off('onExpired', handleChatExpired);
            timerSystem.off('onOverallExpired', handleChatExpired);
        };
    }, [timerSystem]);

    const startNextConversation = async () => {
        try {
            const newConversation = await conversationHandler.createNewConversation();
            setConversations(prev => [...prev, newConversation]);
            setActiveConversation(newConversation);
            setActiveConversationIndex(conversations.length);
            // Attach the new conversation to the auditor session (Feature 0), if wired.
            if (onConversationStart) {
                try { await onConversationStart(newConversation.id); } catch (_) { /* non-fatal */ }
            }
            await conversationHandler.setActiveConversation(newConversation.id);
            updateAppStateBasedOnConversation(newConversation.state);
            if (!timerSystem.state.hasStarted) {
                timerSystem.cleanup();
                timerSystem.start();
            }
            timerSystem.startNewChat();
        } catch (error) {
            console.error("Error starting new conversation:", error);
            setError("Failed to start a new conversation. Please try again.");
        }
    };

    // Load (or create) the session's conversations once per mount. It used to
    // re-run on every screen change, which re-read and re-wrote the active
    // conversation while an audit was being saved.
    const initialized = useRef(false);
    useEffect(() => {
        if (initialized.current) return;
        initialized.current = true;
        const initializeApp = async () => {
            console.log("Initializing TRAILS-Chatbot...");
            try {
                if (isViewOnly && viewOnlyData) {
                    await conversationHandler.deleteAllConversations();
                    await conversationHandler.importExportedConversations(viewOnlyData);
                }
                let existingConversations = await conversationHandler.getExistingConversations();
                if (existingConversations.length === 0) {
                    await startNextConversation();
                    timerSystem.pause();
                } else {
                    const latest = existingConversations[existingConversations.length - 1];
                    await conversationHandler.setActiveConversation(latest.id);
                    setConversations(existingConversations);
                    setActiveConversation(latest);
                    setActiveConversationIndex(existingConversations.length - 1);
                    updateAppStateBasedOnConversation(latest.state);
                }
            } catch (error) {
                console.error("Error initializing app:", error);
                setError("Failed to initialize the application. Please try again later.");
            }
        };
        initializeApp();
    }, [isViewOnly, viewOnlyData]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        const handleAPIError = (message) => {
            setApiErrorMessage(message || null);
            setShowAPIErrorDialog(true);
        };
        conversationHandler.registerOnError(handleAPIError);
        return () => {
            conversationHandler.unregisterOnError(handleAPIError);
        };
    }, [conversationHandler]);

    const updateAppStateBasedOnConversation = useCallback((conversationState) => {
        if (conversationState === STATE.CHAT) {
            setCurrentAppState(AppState.CHAT);
        } else if (isAuditState(conversationState)) {
            setCurrentAppState(AppState.AUDIT);
        } else if (conversationState === STATE.COMPLETE) {
            setCurrentAppState(AppState.COMPLETE);
        } else {
            console.warn("Unknown conversation state:", conversationState);
        }
    }, []);

    useEffect(() => {
        const handleStateUpdate = async (newState) => {
            try {
                const updatedConversation = await conversationHandler.getActiveConversation();
                setActiveConversation(updatedConversation);
                updateAppStateBasedOnConversation(newState);
            } catch (error) {
                console.error("Error updating conversation state:", error);
                setError("Failed to update conversation state. Please try again.");
            }
        };
        conversationHandler.registerOnStateUpdated(handleStateUpdate);
        return () => {
            conversationHandler.unregisterOnStateUpdated(handleStateUpdate);
        };
    }, [conversationHandler, updateAppStateBasedOnConversation]);

    // Notify the auditor session (Feature 0) once, when a conversation completes.
    // A ref set guards against the effect re-firing on unrelated re-renders.
    const completedConversationIds = useRef(new Set());
    useEffect(() => {
        if (currentAppState !== AppState.COMPLETE) return;
        const id = activeConversation?.id;
        if (!id || completedConversationIds.current.has(id)) return;
        completedConversationIds.current.add(id);
        if (onConversationComplete) {
            Promise.resolve(onConversationComplete(id)).catch(() => { /* non-fatal */ });
        }
    }, [currentAppState, activeConversation, onConversationComplete]);

    const handleTutorialComplete = useCallback(() => {
        if (currentAppState === AppState.CHAT) {
            if (timerSystem.state.isPaused) {
                timerSystem.resume();
            }
        }
    }, [timerSystem, currentAppState]);

    useEffect(() => {
        if (currentAppState === AppState.AUDIT || showTimerChatTimeUpDialog || showAPIErrorDialog) {
            if (!timerSystem.state.isPaused) {
                timerSystem.pause();
            }
        } else if (currentAppState === AppState.CHAT && timerSystem.state.isPaused) {
            if (timerSystem.state.hasStarted && !showTimerChatTimeUpDialog && !showAPIErrorDialog) {
                timerSystem.resume();
            }
        }
    }, [currentAppState, timerSystem, showTimerChatTimeUpDialog, showAPIErrorDialog]);

    const handleEndChat = async () => {
        let conversation = activeConversation;
        if (!conversation) {
            conversation = await conversationHandler.getActiveConversation();
            if (!conversation) {
                console.error("handleEndChat: no active conversation to end.");
                return;
            }
            setActiveConversation(conversation);
        }
        try {
            setIsLoading(true);
            const endChatEvent = new ChatEvent(CHAT_EVENT_TYPE.END_CHAT, null);
            await conversationHandler.addChatEvent(conversation.id, endChatEvent);
            timerSystem.stopPhaseTimer();
            const updatedConversation = await conversationHandler.getConversationById(conversation.id);
            if (isAuditState(updatedConversation.state)) {
                setCurrentAppState(AppState.AUDIT);
            } else {
                console.warn("Conversation state did not update to AUDIT as expected");
            }
        } catch (error) {
            console.error("Error ending chat:", error);
            setError("Failed to end conversation. Please try again.");
        } finally {
            setIsLoading(false);
        }
    };

    const handleTabChange = async (event, newValue) => {
        setActiveConversationIndex(newValue);
        const selectedConversation = conversations[newValue];
        await conversationHandler.setActiveConversation(selectedConversation.id);
        const conv = await conversationHandler.getConversationById(selectedConversation.id);
        setActiveConversation(conv);
        updateAppStateBasedOnConversation(conv.state);
    };

    const shouldShowSidebar = currentAppState !== AppState.AUDIT;

    const handleCloseErrorDialog = () => {
        setShowAPIErrorDialog(false);
        setApiErrorMessage(null);
    };

    const handleCloseTimerChatTimeUpDialog = () => {
        setShowTimerChatTimeUpDialog(false);
        handleEndChat();
    };

    return (
        <SessionProvider value={session}>
        <div className="flex h-screen">
            {/* Errors, on every screen. */}
            {error && (
                <Alert variant="destructive" className="fixed left-1/2 top-3 z-[2100] w-[min(640px,calc(100%-2rem))] -translate-x-1/2 pr-10 shadow-lg">
                    {error}
                    <Button
                        variant="ghost"
                        size="icon"
                        className="absolute right-1 top-1 h-7 w-7"
                        onClick={() => setError(null)}
                        aria-label="Close"
                    >
                        <Close />
                    </Button>
                </Alert>
            )}
            <ErrorDialog
                open={showAPIErrorDialog}
                onClose={handleCloseErrorDialog}
                title="The chatbot couldn't reply"
                message={apiErrorMessage
                    || "The chatbot couldn't answer that message. You can try again, or end the conversation with 'End Conversation & Start Reporting'."}
            />

            {!isViewOnly && currentAppState === AppState.CHAT && showTimerChatTimeUpDialog && (
                <ChatPage
                    {...{
                        isViewOnly,
                        isLoading,
                        currentAppState,
                        showTimerChatTimeUpDialog,
                        handleCloseTimerChatTimeUpDialog
                    }} />
            )}

            {shouldShowSidebar && (
                <div
                    className={cn(
                        styles['sidebar'],
                        'flex w-[300px] shrink-0 flex-col border-r bg-gradient-to-b from-card to-background',
                    )}
                >
                    <Typography variant="h6" gutterBottom align="center" className="tracking-tight">
                        AI Chatbot
                    </Typography>
                    <div className="flex min-h-[200px] flex-col gap-1.5">
                        <div className="px-3.5 text-[0.7rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                            Your recent conversations
                        </div>
                        {conversations.map((conversation, index) => {
                            const active = activeConversationIndex === index;
                            return (
                                <button
                                    key={conversation.id}
                                    onClick={() => handleTabChange(null, index)}
                                    className={cn(
                                        'rounded-[10px] px-3.5 py-2.5 text-left text-sm transition-colors',
                                        active
                                            ? 'bg-primary/12 font-bold text-primary shadow-[inset_3px_0_0_hsl(var(--primary))]'
                                            : 'font-medium text-muted-foreground hover:bg-foreground/5 hover:text-foreground',
                                    )}
                                >
                                    {`Conversation ${index + 1}`}
                                </button>
                            );
                        })}
                    </div>
                    {!isViewOnly && (
                        <div className="mt-auto rounded-xl border bg-card p-3.5">
                            {timerSystem !== null && (
                                <div tutorial-step="timer-time-limit">
                                    {timerSystem.state.currentChatIndex <= 1 ? (
                                        <>
                                            <Typography variant="body1" className="mt-2">
                                                {hasTimeLimit(timerState.currentChatTimeRemaining)
                                                    ? `Time remaining: ${formatTimeRemaining(timerState.currentChatTimeRemaining)}`
                                                    : 'No time limit'}
                                            </Typography>
                                            {hasTimeLimit(timerState.currentChatTimeRemaining) && (
                                                <Tooltip title={`${Math.ceil(timerSystem.state.currentChatTimeRemaining / 1000 / 60)} minute(s) remaining`}>
                                                    <Progress value={timerState.percentageChatTimeRemaining} className="mt-1 h-2" />
                                                </Tooltip>
                                            )}
                                        </>
                                    ) : (
                                        <>
                                            <Typography variant="body1" className="mt-2">
                                                {hasTimeLimit(timerState.overallTimeRemaining)
                                                    ? `Time remaining: ${formatTimeRemaining(timerState.overallTimeRemaining)}`
                                                    : 'No time limit'}
                                            </Typography>
                                            {hasTimeLimit(timerState.overallTimeRemaining) && (
                                                <Tooltip title={`${Math.ceil(timerSystem.state.overallTimeRemaining / 1000 / 60)} minute(s) remaining`}>
                                                    <Progress value={timerState.percentageChatTimeRemaining} className="mt-1 h-2" />
                                                </Tooltip>
                                            )}
                                        </>
                                    )}
                                </div>
                            )}
                            <Button
                                tutorial-step="end-chat-start-reporting-button"
                                className="mt-4 mb-1 w-full py-2.5 leading-snug"
                                onClick={handleEndChat}
                                disabled={isLoading || currentAppState !== AppState.CHAT}
                            >
                                End Conversation &amp; Start Reporting
                            </Button>
                            {sidebarMessage && (
                                <Typography variant="body2" className={styles['sidebar-guide-text']}>
                                    {sidebarMessage}
                                </Typography>
                            )}
                        </div>
                    )}
                </div>
            )}

            <div
                className="flex grow flex-col h-screen overflow-hidden"
                style={{ width: shouldShowSidebar ? 'calc(100% - 300px)' : '100%' }}
            >
                <div className="flex grow flex-col overflow-hidden">
                    {activeConversation && currentAppState === AppState.CHAT && (
                        <ChatBox
                            conversation={activeConversation}
                            isActive={activeConversation.state === STATE.CHAT}
                            setLoading={setIsLoading}
                            principles={principles}
                            onTutorialComplete={handleTutorialComplete}
                            onTutorialStart={() => {
                                if (!timerSystem.state.isPaused) {
                                    timerSystem.pause();
                                }
                            }}
                            onTutorialEnd={() => {
                                if (timerSystem.state.isPaused) {
                                    timerSystem.resume();
                                }
                            }}
                        />
                    )}
                    {currentAppState === AppState.AUDIT && (
                        <AuditPage {...{
                            activeConversation,
                            setIsLoading,
                            conversations,
                            setConversations,
                            setActiveConversation,
                            setActiveConversationIndex,
                            updateAppStateBasedOnConversation,
                            setError
                        }} />
                    )}
                    {currentAppState === AppState.COMPLETE && (
                        <CompletePage
                            {...{
                                isViewOnly,
                                activeConversation,
                                conversations,
                                timerSystem,
                                STATE,
                                startNextConversation,
                                expectedConversations: config?.conversationsPerAuditor ?? null,
                                completion: config?.completion ?? null,
                                onSessionComplete,
                            }} />
                    )}
                </div>
            </div>
        </div>
        </SessionProvider>
    );
}

export default App;
export { AppState };
