// ChatHistory — a finished conversation's transcript (audit steps and the end
// screen). Read-only: no reactions; selecting text adds highlights when enabled.
// Highlights may overlap; each is drawn in its own colour (see sourceMarks).

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "../../session/SessionContext";
import ChatMessages from '../ChatMessages/ChatMessages';
import useTouchSelection, { keepSelection } from '../ChatMessages/useTouchSelection';
import { Button } from '../ui/button';
import { keyHighlights } from "../../tools/audit/spanHighlights";
import { sourceRangeFromDom, trimRange } from "../../tools/audit/sourceMarks";


const ChatHistory = ({
  conversationId,
  addHighlight,
  enableHighlighting,
  highlights = []
}) => {
  const { handler: conversationHandler } = useSession();
  const [messages, setMessages] = useState([]);

  // Highlights arrive in either the legacy shape ({text,startIndex}) — from the
  // live highlight step — or the hardened shape ({quotedText,startOffset}) — from
  // a saved audit re-rendered on the summary page. Normalize once (with an id
  // and colour each) so the renderer below never reads `.text` / `.startIndex`
  // off the wrong shape (this was the post-audit white-screen crash).
  const renderableHighlights = keyHighlights(highlights);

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

  // Each chatbot message gets the ranges of its own text to mark. The message
  // text itself is never changed: highlights are drawn by MarkdownContent, one
  // block at a time, so a highlight across bullets or paragraphs shows in full.
  // A highlight whose text no longer matches its place is not drawn (the
  // spanHighlights rule: flag, never render a mismatch).
  const processedMessages = useMemo(() => messages.map((message) => {
    if (message.author !== "bot") return message;
    const content = String(message.content ?? "");
    const highlightRanges = renderableHighlights
      .filter((h) => h.messageId === message.id
        && content.slice(h.startIndex, h.startIndex + h.text.length) === h.text)
      .map((h) => ({ id: h.id, color: h.color, start: h.startIndex, end: h.startIndex + h.text.length }));
    return highlightRanges.length ? { ...message, highlightRanges } : message;
  }), [messages, highlights]); // eslint-disable-line react-hooks/exhaustive-deps -- renderableHighlights derives from highlights

  const formatTimestamp = (timestamp) => {
    const date = new Date(timestamp);
    return date.toLocaleString();
  };

  const canHighlight = Boolean(enableHighlighting && addHighlight);

  // The auditor's selection inside one message, as a new highlight, or null.
  // The range is read from the rendered message (sourceRangeFromDom), so it is
  // exact whichever way the selection was made and however many bullets or
  // paragraphs it crosses; the stored text is the message's own text for it.
  const selectedHighlight = (messageId, content, element) => {
    const selection = window.getSelection();
    if (!element || !selection || selection.isCollapsed || !selection.rangeCount) return null;
    const source = String(content ?? "");
    const range = trimRange(source, sourceRangeFromDom(element, selection.getRangeAt(0)));
    if (!range) return null;
    // Overlapping highlights are fine (each is drawn in its own colour); only
    // the exact same passage twice is ignored.
    const duplicate = renderableHighlights.some((h) => h.messageId === messageId
      && h.startIndex === range.start && h.startIndex + h.text.length === range.end);
    if (duplicate) return null;
    return {
      messageId,
      text: source.slice(range.start, range.end),
      startIndex: range.start,
      // What the auditor saw (no Markdown symbols), for the list of highlights.
      displayText: selection.toString().replace(/\s+/g, " ").trim(),
    };
  };

  const root = useRef(null);
  const readTouchSelection = () => {
    for (const element of root.current?.querySelectorAll("[data-message]") ?? []) {
      const message = messages.find((m) => m.author === "bot" && String(m.id) === element.dataset.message);
      const found = message && selectedHighlight(message.id, message.content, element);
      if (found) return found;
    }
    return null;
  };
  const touch = useTouchSelection(canHighlight, readTouchSelection);

  // A mouse selection becomes a highlight when the button is released.
  const handleTextSelection = (messageId, author, content, element) => {
    if (!canHighlight || author !== "bot" || touch.isTouch()) return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return;
    const found = selectedHighlight(messageId, content, element);
    if (found) addHighlight(found);
    selection.removeAllRanges();
  };

  const addTouchSelection = () => {
    if (!touch.selection) return;
    addHighlight(touch.selection);
    touch.clear();
  };

  return (
    <div ref={root}>
      <ChatMessages
        messages={processedMessages}
        isScrollToBottom={false}
        handleTextSelection={handleTextSelection}
        formatTimestamp={formatTimestamp}
        annotateSource={canHighlight}
        readOnly
      />
      {touch.selection && (
        // Stays at the bottom of the scrolling conversation, clear of the screen's own buttons.
        <div className="sticky bottom-0 z-10 bg-background py-3">
          <Button className="h-11 w-full" {...keepSelection} onClick={addTouchSelection}>
            Highlight the selected words
          </Button>
        </div>
      )}
    </div>
  );
};

export default ChatHistory;
