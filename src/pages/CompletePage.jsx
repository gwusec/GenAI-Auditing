// CompletePage — what an auditor sees after finishing a conversation's audit:
// the completed conversation, plus either a button for the study's next
// conversation or, once they're done, the study's completion code / return
// link (the demo shows its own ending instead: renderFinished). Shown inline (never a blocking dialog), so Exit stays reachable.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Card } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Typography } from "../components/ui/layout";
import { ContentCopy as ContentCopyIcon } from "../components/ui/icons";
import ConversationHistory from "../components/ConversationHistory/ConversationHistory";

/**
 * Where the auditor is in the session.
 * @returns {{kind: 'in-progress'|'next'|'finished', completed: number, expected: number, timeRanOut?: boolean}}
 */
export function sessionOutcome({ conversations, completeState, expectedConversations, canStartNewChat }) {
    const completed = conversations.filter((c) => c.state === completeState).length;
    const expected = Number.isInteger(expectedConversations) && expectedConversations > 0 ? expectedConversations : 1;
    const latestIsComplete = conversations.length > 0 && conversations[conversations.length - 1].state === completeState;
    if (!latestIsComplete) return { kind: 'in-progress', completed, expected };
    if (completed < expected && canStartNewChat) return { kind: 'next', completed, expected };
    return { kind: 'finished', completed, expected, timeRanOut: completed < expected };
}

export function FinishedCard({ outcome, completion, completionPending }) {
    const [copied, setCopied] = useState(false);
    const copy = async () => {
        try { await navigator.clipboard.writeText(completion.code); setCopied(true); } catch (_) { /* clipboard blocked */ }
    };
    return (
        <Card className="mx-auto mb-4 mt-4 w-full max-w-2xl p-6 text-center">
            <Typography variant="h6" className="font-semibold">
                {outcome.timeRanOut ? "Time's up. Thank you for taking part!" : "Thank you! You've finished this study."}
            </Typography>
            {completion?.code && (
                <div className="mt-4">
                    <Typography variant="body2" color="text.secondary">Your completion code</Typography>
                    <div className="mt-1 flex items-center justify-center gap-2">
                        <span className="rounded-md bg-muted px-3 py-1.5 font-mono text-lg tracking-[2px]">{completion.code}</span>
                        <Button variant="ghost" size="icon" onClick={copy} aria-label="Copy completion code"><ContentCopyIcon size={18} /></Button>
                    </div>
                    {copied && <Typography variant="caption" color="text.secondary">Copied</Typography>}
                </div>
            )}
            {completion?.redirectUrl && (
                <Button asChild className="mt-4">
                    <a href={completion.redirectUrl} rel="noreferrer">Return to the study platform</a>
                </Button>
            )}
            {completionPending && (
                <Typography variant="body2" color="text.secondary" className="mt-2">
                    Checking for a completion code. If this message stays, reload the page before you leave.
                </Typography>
            )}
            {!completionPending && !completion?.code && !completion?.redirectUrl && (
                <Typography variant="body2" color="text.secondary" className="mt-2">You can close this page now.</Typography>
            )}
        </Card>
    );
}

/**
 * Tell pages that embed LayAudit that the session is over, as a DOM event with the
 * conversation ids. The second name is from before the tool was called LayAudit;
 * pages may still listen for it.
 */
export function announceFinished(conversations) {
    for (const name of ['layaudit:audit-finished', 'trails-chatbot:audit-finished']) {
        document.dispatchEvent(new CustomEvent(name, {
            detail: { conversationIds: conversations.map((c) => c.id) },
            bubbles: true,
        }));
    }
}

function CompletePage({
    isViewOnly,
    activeConversation,
    conversations,
    timerSystem,
    STATE,
    startNextConversation,
    expectedConversations = null,
    completion = null,
    completionPending = false,
    onSessionComplete = null,
    renderFinished = null,
}) {
    const outcome = useMemo(() => sessionOutcome({
        conversations,
        completeState: STATE.COMPLETE,
        expectedConversations,
        canStartNewChat: timerSystem.canStartNewChat(),
    }), [conversations, STATE, expectedConversations, timerSystem]);

    // Announce the end of the session once: to the app (Feature 0) and, for pages
    // that embed LayAudit, as a DOM event with the conversation ids.
    const announced = useRef(false);
    useEffect(() => {
        if (outcome.kind !== 'finished' || announced.current) return;
        announced.current = true;
        if (onSessionComplete) onSessionComplete();
        announceFinished(conversations);
    }, [outcome.kind, onSessionComplete, conversations]);

    return (
        <div className="h-full overflow-y-auto px-4">
            {!isViewOnly && outcome.kind === 'next' && (
                <Card className="mx-auto mb-4 mt-4 flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 p-4">
                    <Typography variant="body1">
                        Conversation {outcome.completed} of {outcome.expected} done.
                    </Typography>
                    <Button onClick={startNextConversation}>Start conversation {outcome.completed + 1}</Button>
                </Card>
            )}
            {!isViewOnly && outcome.kind === 'finished' && renderFinished && renderFinished(conversations)}
            {!isViewOnly && outcome.kind === 'finished' && !renderFinished && <FinishedCard outcome={outcome} completion={completion} completionPending={completionPending} />}
            <ConversationHistory conversation={activeConversation} />
        </div>
    );
}

export default CompletePage;
