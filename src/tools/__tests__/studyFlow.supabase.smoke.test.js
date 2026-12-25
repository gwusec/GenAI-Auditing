// End-to-end smoke test of one study run on the SUPABASE backend: createBackend
// with backend 'supabase' and an in-memory fake of supabase-js injected
// (helpers/fakeSupabase.js). The fake enforces the schema's constraints and
// mirrors the SQL RPCs, but not row-level security.

import { createBackend } from '../../backend';
import { loadLayAuditConfig } from '../../config/layauditConfig';
import { createFakeSupabase } from './helpers/fakeSupabase';
import { runStudyFlow, registerSharedFlowTests, stubApiClient, CONSENT } from './helpers/studyFlowScenario';

describe('study flow smoke test (Supabase backend)', () => {
  let result;
  let backend;
  let fake;
  const apiClient = stubApiClient();

  beforeAll(async () => {
    fake = createFakeSupabase();
    const config = loadLayAuditConfig(
      { REACT_APP_BACKEND: 'supabase', REACT_APP_SUPABASE_URL: 'https://proj.supabase.test', REACT_APP_SUPABASE_ANON_KEY: 'anon' },
      { origin: 'http://relay.test' },
    );
    backend = createBackend(config, { supabaseClient: fake });
    expect(backend.kind).toBe('supabase');
    result = await runStudyFlow({ backend, apiClient });
  });

  registerSharedFlowTests(() => result, () => apiClient);

  test('the database records membership, code use, consent and the session link', () => {
    const t = fake._tables;
    expect(t.study_members).toEqual(expect.arrayContaining([
      expect.objectContaining({ study_id: result.study.id, user_id: result.investigator.id, role: 'investigator' }),
      expect.objectContaining({ study_id: result.study.id, user_id: result.auditor.id, role: 'auditor' }),
    ]));
    expect(t.access_codes[0].uses).toBe(1);
    expect(t.auditor_sessions[0].consent).toMatchObject({ version: CONSENT.version, agreed: true });
    expect(t.auditor_sessions[0].conversation_ids).toEqual([result.created.id]);
    expect(t.conversations[0]).toMatchObject({ study_id: result.study.id, session_id: result.session.id, auditor_id: result.auditor.id });
  });

  test('the relay client sends the signed-in user\'s token', async () => {
    expect(await backend.relay.authHeaders()).toEqual({ Authorization: 'Bearer fake-token' });
  });

  test('the database still refuses a conversation that has no study', async () => {
    await expect(backend.conversations.createConversation({})).rejects.toMatchObject({ code: '23502' });
  });
});
