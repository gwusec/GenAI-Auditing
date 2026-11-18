// ChatHistory — a finished conversation's transcript (audit steps and the end
// screen). Read-only: no reactions; text selection adds highlights when enabled.

import React, { useEffect, useState } from "react";
import { useSession } from "../../session/SessionContext";
import ChatMessages from '../ChatMessages/ChatMessages';
import { toRenderableHighlight } from "../../tools/audit/spanHighlights";
import styles from "./ChatHistory.module.css";


const ChatHistory = ({
  conversationId,
  addHighlight,
  enableHighlighting,
  highlights = []
}) => {
  const { handler: conversationHandler } = useSession();
  const [messages, setMessages] = useState([]);
  const [processedMessages, setProcessedMessages] = useState([]);

  // Highlights arrive in either the legacy shape ({text,startIndex}) — from the
  // live highlight step — or the hardened shape ({quotedText,startOffset}) — from
  // a saved audit re-rendered on the summary page. Normalize once so the renderer
  // below never reads `.text` / `.startIndex` off the wrong shape (this was the
  // post-audit white-screen crash).
  const renderableHighlights = (highlights || [])
    .map(toRenderableHighlight)
    .filter(Boolean);

  useEffect(() => {
    const handleVisibleChatUpdated = () => {
      setMessages(conversationHandler.getVisibleConversation());
    };

    conversationHandler.registerOnVisibleChatUpdated(handleVisibleChatUpdated);
    // Initial load
    setMessages(conversationHandler.getVisibleConversation());

    return () => {
      conversationHandler.unregisterOnVisibleChatUpdated(
        handleVisibleChatUpdated
      );
    };
  }, [conversationHandler, conversationId]);

  useEffect(() => {
    // Function to process message content with highlights
    const processMessageContent = (message) => {
      if (message.author === "user" || !renderableHighlights.length) {
        return message.content;
      }

      if (message.author === "bot" && renderableHighlights.length) {
        // Are there any highlights for this message?
        const highlightedPassages = renderableHighlights.filter((h) => h.messageId === message.id);

        // Return the message content if there are no highlights
        if (highlightedPassages.length === 0) {
          return message.content;
        }

        // Sort the highlights by startIndex
        highlightedPassages.sort((a, b) => a.startIndex - b.startIndex);

        // Generate the highlighted content with <mark> tags
        let result = [];
        let currentIndex = 0;

        highlightedPassages.forEach((highlight) => {
          const startIndex = highlight.startIndex;
          const endIndex = startIndex + highlight.text.length;

          // Add unmarked content
          if (currentIndex < startIndex) {
            result.push(message.content.slice(currentIndex, startIndex));
          }

          // Add highlighted content
          result.push(`<trails-audit-mark>${message.content.slice(startIndex, endIndex)}</trails-audit-mark>`);

          currentIndex = endIndex;
        });

        // Add remaining unmarked content after the last highlight
        result.push(message.content.slice(currentIndex));

        // Return the combined result as HTML
        return result.join("");
      }
    };

    // Process messages to include highlights
    setProcessedMessages(() => {
      return messages.map((message) => ({
        ...message,
        content: processMessageContent(message)
      }));
    });

  }, [messages, highlights]);

  const formatTimestamp = (timestamp) => {
    const date = new Date(timestamp);
    return date.toLocaleString();
  };

  const handleTextSelection = (messageId, author, content) => {
    
    if (!enableHighlighting || author !== "bot" || !addHighlight) return;
    const selection = window.getSelection();

    if (!selection.isCollapsed) {
      let selectedText = selection.toString().trim();

      let startIndex = -1;
      let selectionDirection = selection.anchorOffset > selection.focusOffset ? "backward" : "forward";
      if (selectionDirection === "forward") {
        startIndex = content
          .replace(/<trails-audit-mark>/g, "") // Replace all opening tags
          .replace(/<\/trails-audit-mark>/g, "") // Replace all closing tags
          .indexOf(selection.anchorNode.textContent) + selection.anchorOffset;
      } else if (selectionDirection === "backward") {
        startIndex = content
          .replace(/<trails-audit-mark>/g, "") // Replace all opening tags
          .replace(/<\/trails-audit-mark>/g, "") // Replace all closing tags
          .indexOf(selection.focusNode.textContent) + selection.focusOffset;
      }

      console.log("startIndex:", startIndex);
      
      if (startIndex !== -1) {
        // Check if the selection overlaps with any existing highlight
        const overlappingHighlight = renderableHighlights.find(
          (h) =>
            h.messageId === messageId &&
            (
              // is startIndex inside the highlight?
              (startIndex >= h.startIndex &&
                startIndex < h.startIndex + h.text.length) ||
                // is startIndex + selectedText.length inside the highlight?
                (startIndex + selectedText.length >= h.startIndex &&
                startIndex + selectedText.length < h.startIndex + h.text.length) ||
              // is the highlight inside startIndex and startIndex + selectedText.length?
              (startIndex < h.startIndex &&
                startIndex + selectedText.length >= h.startIndex + h.text.length) ||
              (h.startIndex < startIndex + selectedText.length &&
                h.startIndex + h.text.length > startIndex))
        );

        if (!overlappingHighlight) {
          addHighlight({
            messageId,
            text: selectedText,
            startIndex,
          });
        }
      }
      selection.removeAllRanges();
    }
  };

  return (
    <ChatMessages
      messages={processedMessages}
      isScrollToBottom={false}
      handleTextSelection={handleTextSelection}
      formatTimestamp={formatTimestamp}
      readOnly
    />
  );
};

export default ChatHistory;
