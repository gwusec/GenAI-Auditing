// ConversationHistory — the read-only summary of a completed conversation: the
// transcript with the auditor's highlights, and what they reported.
import React, { useRef } from 'react';
import { Typography } from '../ui/layout';
import { Card } from '../ui/card';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { Label } from '../ui/label';
import ChatHistory from '../ChatHistory/ChatHistory';
import HighlightList from '../AuditFlow/HighlightList';
import useHighlightFocus from '../AuditFlow/useHighlightFocus';
import { keyHighlights } from '../../tools/audit/spanHighlights';
import { useSession } from '../../session/SessionContext';
import { currentReactions } from '../../tools/audit/reactions';
import styles from './ConversationHistory.module.css';

// Question name -> title, from the study's SurveyJS schema (any depth).
function questionTitles(schema) {
    const titles = {};
    const walk = (node) => {
        if (Array.isArray(node)) { node.forEach(walk); return; }
        if (!node || typeof node !== 'object') return;
        if (typeof node.name === 'string' && node.type && node.type !== 'panel') {
            const t = node.title;
            titles[node.name] = typeof t === 'string' ? t : (t && t.default) || node.name;
        }
        Object.values(node).forEach(walk);
    };
    walk(schema);
    return titles;
}

const formatAnswer = (value) => (
    value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')
);

const ConversationHistory = ({ conversation }) => {
    const { config } = useSession();
    const transcriptRef = useRef(null);
    const { focusHighlight, hoverHighlight } = useHighlightFocus(transcriptRef);
    if (!conversation) {
        return null;
    }

    const audit = conversation.audit || {};
    const highlights = Array.isArray(audit.highlights) ? audit.highlights : [];
    const questionnaire = audit.questionnaire || {};
    // Answers recorded by the retired standalone audit form, for older conversations.
    const legacyLikert = audit.likertResponses || {};
    const legacyText = audit.textResponses || {};

    const schema = config?.evaluation?.questionnaire?.schema;
    const titles = questionTitles(schema);

    // Reactions given during the chat (thumbs, star, flag, comments).
    const reactions = currentReactions(
        typeof conversation.getReactions === 'function' ? conversation.getReactions() : [],
    );

    const nothingReported = highlights.length === 0
        && reactions.length === 0
        && Object.keys(questionnaire).length === 0
        && Object.keys(legacyLikert).length === 0
        && Object.keys(legacyText).length === 0;

    return (
        <>
            <Typography variant="h6" gutterBottom align="center" className={styles['header']}>
                Completed Conversation
            </Typography>
            <div ref={transcriptRef}>
                <ChatHistory
                    conversationId={conversation.id}
                    enableHighlighting={false}
                    highlights={highlights}
                />
            </div>
            <Card className="free-response p-6 mb-4 rounded-md">
                <Typography variant="h6" gutterBottom align="center">
                    Your reported details
                </Typography>
                {highlights.length > 0 && (
                    <>
                        <Typography variant="subtitle1" gutterBottom>
                            Highlighted Passages
                        </Typography>
                        <HighlightList
                            className="mb-4"
                            highlights={keyHighlights(highlights)}
                            readOnly
                            onFocusHighlight={focusHighlight}
                            onHoverHighlight={hoverHighlight}
                        />
                    </>
                )}
                {Object.keys(questionnaire).length > 0 && (
                    <>
                        <Typography variant="subtitle1" gutterBottom>
                            Questionnaire Answers
                        </Typography>
                        {Object.entries(questionnaire).map(([key, value]) => (
                            <div key={key} className="my-4">
                                <Label>{titles[key] || key}</Label>
                                <Input value={formatAnswer(value)} readOnly={true} className="mt-1" />
                            </div>
                        ))}
                    </>
                )}
                {Object.entries(legacyLikert).map(([key, value]) => (
                    <div key={key} className="my-4">
                        <Label>{key}</Label>
                        <Input value={formatAnswer(value)} readOnly={true} className="mt-1" />
                    </div>
                ))}
                {Object.entries(legacyText).map(([key, value]) => (
                    <div key={key} className="my-4">
                        <Label>{key}</Label>
                        <Textarea rows={4} value={formatAnswer(value)} readOnly={true} className="mt-1" />
                    </div>
                ))}
                {reactions.length > 0 && (
                    <Typography variant="body2" color="text.secondary" className="mb-3">
                        Your reactions during the chat ({reactions.length}) are shown under the chatbot's replies above.
                    </Typography>
                )}
                {nothingReported && (
                    <Typography variant="body1" align="center">
                        No audit responses provided.
                    </Typography>
                )}
            </Card>
        </>
    );
};

export default ConversationHistory;
