import ChatLayout from "../layouts/ChatLayout";
import React from "react";

function ChatPage(
    {
        isViewOnly = false,
        currentAppState,
        showTimerChatTimeUpDialog,
        handleCloseTimerChatTimeUpDialog
    }
) {
    return (
        <ChatLayout {...{
            isViewOnly,
            currentAppState,
            showTimerChatTimeUpDialog,
            handleCloseTimerChatTimeUpDialog,
        }} />
    )
}

export default ChatPage;
