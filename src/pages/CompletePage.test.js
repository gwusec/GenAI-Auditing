import { sessionOutcome } from './CompletePage';

const COMPLETE = 'complete';
const conv = (state) => ({ state });
const outcome = (states, expected, canStartNewChat = true) =>
  sessionOutcome({ conversations: states.map(conv), completeState: COMPLETE, expectedConversations: expected, canStartNewChat });

describe('sessionOutcome', () => {
  test('offers the next conversation until the configured N is complete', () => {
    expect(outcome([COMPLETE], 2)).toEqual({ kind: 'next', completed: 1, expected: 2 });
  });

  test('finishes exactly at the configured N', () => {
    expect(outcome([COMPLETE, COMPLETE], 2)).toEqual({ kind: 'finished', completed: 2, expected: 2, timeRanOut: false });
  });

  test('finishes early when there is no time left for another conversation', () => {
    expect(outcome([COMPLETE], 2, false)).toEqual({ kind: 'finished', completed: 1, expected: 2, timeRanOut: true });
  });

  test('is in progress while the latest conversation is unfinished', () => {
    expect(outcome([COMPLETE, 'chat'], 2).kind).toBe('in-progress');
  });

  test('treats a missing N as one conversation', () => {
    expect(outcome([COMPLETE], null).kind).toBe('finished');
  });
});
