import { Button } from "../components/ui/button";
import { Typography } from "../components/ui/layout";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "../components/ui/dialog";
import { AppState } from "../appState";

// The time-up dialog. Its button works even while a reply is still coming:
// ending the chat stops the reply and keeps what arrived.
function ChatLayout({
    isViewOnly = false,
    currentAppState,
    showTimerChatTimeUpDialog,
    handleCloseTimerChatTimeUpDialog,
}) {
    return (
        <>
            {!isViewOnly && showTimerChatTimeUpDialog && (
                <Dialog open={true}>
                    <DialogContent
                        className="sm:max-w-lg"
                        showCloseButton={false}
                        aria-labelledby="timer-chat-time-up-dialog"
                        onEscapeKeyDown={(event) => event.preventDefault()}
                        onInteractOutside={(event) => event.preventDefault()}
                    >
                        <DialogHeader>
                            <DialogTitle id="timer-chat-time-up-dialog-title">
                                You have reached the time limit in this conversation
                            </DialogTitle>
                        </DialogHeader>
                        <Typography variant="body1" color="textSecondary">
                            Please end the current chat by clicking 'End Conversation & Start Reporting'.
                        </Typography>
                        <DialogFooter>
                            <Button
                                tutorial-step="end-chat-start-reporting-button"
                                onClick={handleCloseTimerChatTimeUpDialog}
                                disabled={currentAppState !== AppState.CHAT}
                                className="mt-[15vh] mb-[1vh] flex h-auto min-h-[10vh] items-center justify-center whitespace-normal rounded p-5 text-center"
                            >
                                End Conversation & Start Reporting
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            )}
        </>
    )
}

export default ChatLayout;
