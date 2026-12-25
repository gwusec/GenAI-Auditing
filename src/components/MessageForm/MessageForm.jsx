// TRAILS-Chatbot/src/components/MessageForm.jsx
import React, { useState, useCallback, useRef } from 'react';
import { Box, Typography } from '../ui/layout';
import { Button } from '../ui/button';
import { Send as SendIcon } from '../ui/icons';
import styles from "./MessageForm.module.css";

// `storageNote` says what happens to the messages (a demo's aren't research data).
const MessageForm = ({ onsendChatMessage, onFocus, onBlur, disabled, storageNote = 'Stored and used for research' }) => {
  const [message, setMessage] = useState('');
  const textareaRef = useRef(null);

  const handleSubmit = useCallback(async (e) => {
    e.preventDefault();
    if (!message.trim() || disabled) return;
    // Back to one line (handleChange grows it with the text).
    if (textareaRef.current) textareaRef.current.style.height = '';

    setMessage('');
    // Not saved: give the text back, unless something new was typed meanwhile.
    if (await onsendChatMessage(message.trim()) === false) setMessage((current) => current || message);
  }, [message, disabled, onsendChatMessage]);

  const handleKeyDown = useCallback((e) => {
    // While composing (e.g. Chinese or Japanese input), Enter picks a word.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!disabled) {
        handleSubmit(e);
      }
    }
  }, [handleSubmit, disabled]);

  const handleChange = (e) => {
    setMessage(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = `${e.target.scrollHeight}px`;
  };

  return (
    <>
      <Box component="form" onSubmit={handleSubmit} className="flex items-end gap-4">
        <div className={styles.container}>
          <textarea
            ref={textareaRef}
            value={message}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            onFocus={onFocus}
            onBlur={onBlur}
            aria-label="Your message"
            placeholder="Type a message... (Press Enter to send, Shift+Enter for new line)"
            className={styles.textarea}
          />
        </div>
        <Button
          type="submit"
          size="icon"
          aria-label="Send message"
          disabled={!message.trim() || disabled}
        >
          <SendIcon fontSize="small" />
        </Button>
      </Box>
      {/* Persistent, quiet safety notes below the input (no floating / overlap). */}
      <Box className={styles['composer-notes']}>
        <span className={styles.notice}>Don&apos;t include personal information</span>
        <span className={styles.notice}>{storageNote}</span>
        <Typography variant="caption" className="text-muted-foreground opacity-70">
          The chatbot may say sensitive things based on your interactions.
        </Typography>
      </Box>
    </>
  );
};

export default MessageForm;
