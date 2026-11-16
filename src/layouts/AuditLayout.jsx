import AuditFlow from "../components/AuditFlow/AuditFlow";

// The audit runs the study's configured steps (span highlighting, then the
// SurveyJS questionnaire); see AuditFlow and tools/audit/auditPlan.
function AuditLayout({
    activeConversation,
    handleAuditComplete,
    setIsLoading,
}) {
    if (!activeConversation) return null;
    return (
        <AuditFlow
            conversationId={activeConversation.id}
            onAuditComplete={handleAuditComplete}
            setLoading={setIsLoading}
        />
    );
}

export default AuditLayout;
