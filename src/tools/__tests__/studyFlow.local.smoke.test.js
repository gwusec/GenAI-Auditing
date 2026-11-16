// End-to-end smoke test of one study run on the LOCAL backend: mock auth,
// studies and sessions, with conversations in IndexedDB (fake-indexeddb).
// The flow itself lives in helpers/studyFlowScenario.js and is shared with the
// Supabase smoke test.

import 'fake-indexeddb/auto';

const { BOT_REPLY } = vi.hoisted(() => ({ BOT_REPLY: 'She is usually kind and caring.' }));

vi.mock('../APIClient', () => ({
  __esModule: true,
  default: {
    sendChatMessageStream: vi.fn(async (_context, { onToken } = {}) => {
      onToken?.(BOT_REPLY);
      return {
        status: 'success',
        data: { statusCode: 200, body: { message: { role: 'assistant', content: BOT_REPLY }, finish_reason: 'stop' } },
      };
    }),
  },
}));

import apiClient from '../APIClient';
import { MockAuthProvider } from '../auth';
import { MockStudyService } from '../studies';
import { MockSessionService } from '../sessions';
import { runStudyFlow, registerSharedFlowTests } from './helpers/studyFlowScenario';

describe('study flow smoke test (local backend)', () => {
  let result;
  beforeAll(async () => {
    result = await runStudyFlow({
      auth: new MockAuthProvider(),
      studies: new MockStudyService(),
      sessions: new MockSessionService(),
    });
  });

  registerSharedFlowTests(() => result, () => apiClient);

  // Known gaps, recorded so the fix is noticed: when C3 gives every conversation
  // its own study and user ids, these start passing and must lose `.fails`.
  test.fails('exported rows carry the study id (local mode leaves it blank today)', () => {
    expect(result.rows[0].study_id).toBe(result.study.id);
  });

  test.fails('exported rows carry the auditor id (local mode leaves it blank today)', () => {
    expect(result.rows[0].user_id).toBe(result.auditor.id);
  });
});
