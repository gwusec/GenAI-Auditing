// ExportManager — the end-of-session button (its completion hand-off is reworked in C4).

import React from 'react';
import { Button } from './ui/button';
import { useSession } from '../session/SessionContext';

const ExportManager = () => {
  const { handler: conversationHandler } = useSession();
  const handleExport = async () => {
    try {
      const exportData = await conversationHandler.getExistingConversations();

      // Dispatch custom event with exported data
      const event = new CustomEvent('trails-chatbot:audit-finished', {
        detail: exportData,
        bubbles: true,
        cancelable: true,
      });
      document.dispatchEvent(event);

    } catch (error) {
      console.error('Error exporting data:', error);
    }
  };

  return (
    <Button
      onClick={handleExport}
      className="mt-4 w-full"
    >
      Finish audit. Export conversation data.
    </Button>
  );
};

export default ExportManager;
