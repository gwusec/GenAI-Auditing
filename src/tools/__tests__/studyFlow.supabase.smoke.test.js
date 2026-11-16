// End-to-end smoke test of one study run on the SUPABASE backend, using the
// real Supabase auth/study/session/store adapters against an in-memory fake of
// supabase-js (helpers/fakeSupabase.js). The fake enforces the schema's
// constraints and mirrors the SQL RPCs, but not row-level security.

const { fake, BOT_REPLY } = vi.hoisted(() => ({
  fake: { client: null },
  BOT_REPLY: 'She is usually kind and caring.',
}));

vi.mock('../supabaseClient', () => ({
  __esModule: true,
  getSupabaseClient: () => fake.client,
  default: () => fake.client,
}));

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
import { SupabaseAuthProvider } from '../auth';
import { SupabaseStudyService } from '../studies';
import { SupabaseSessionService } from '../sessions';
import { setPersistenceOverride, getConversationStore } from '../stores';
import { createFakeSupabase } from './helpers/fakeSupabase';
import { runStudyFlow, registerSharedFlowTests, CONSENT } from './helpers/studyFlowScenario';

describe('study flow smoke test (Supabase backend)', () => {
  let result;
  beforeAll(async () => {
    fake.client = createFakeSupabase();
    setPersistenceOverride('supabase');
    result = await runStudyFlow({
      auth: new SupabaseAuthProvider(),
      studies: new SupabaseStudyService(),
      sessions: new SupabaseSessionService(),
    });
  });

  afterAll(() => setPersistenceOverride(null));

  registerSharedFlowTests(() => result, () => apiClient);

  test('exported rows carry the study id and the auditor id', () => {
    for (const row of result.rows) {
      expect(row.study_id).toBe(result.study.id);
      expect(row.user_id).toBe(result.auditor.id);
    }
  });

  test('the database records membership, code use, consent and the session link', () => {
    const t = fake.client._tables;
    expect(t.study_members).toEqual(expect.arrayContaining([
      expect.objectContaining({ study_id: result.study.id, user_id: result.investigator.id, role: 'investigator' }),
      expect.objectContaining({ study_id: result.study.id, user_id: result.auditor.id, role: 'auditor' }),
    ]));
    expect(t.access_codes[0].uses).toBe(1);
    expect(t.auditor_sessions[0].consent).toMatchObject({ version: CONSENT.version, agreed: true });
    expect(t.auditor_sessions[0].conversation_ids).toEqual([result.created.id]);
    expect(t.conversations[0]).toMatchObject({ session_id: result.session.id, auditor_id: result.auditor.id });
  });

  // Characterizes a fragile seam that C3 removes: the shared store only knows the
  // study because Feature0Shell assigns store.studyId before App creates a
  // conversation. Without that, the insert has no study and the database rejects it.
  test('creating a conversation fails unless the store was tagged with the study first', async () => {
    const store = getConversationStore();
    const saved = store.studyId;
    store.studyId = null;
    try {
      await expect(store.createConversation()).rejects.toMatchObject({ code: '23502' });
    } finally {
      store.studyId = saved;
    }
  });
});
