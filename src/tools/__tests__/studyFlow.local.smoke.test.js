// End-to-end smoke test of one study run on the LOCAL backend (createBackend with
// backend 'local': mock auth/studies/sessions + IndexedDB via fake-indexeddb).
// The flow itself lives in helpers/studyFlowScenario.js and is shared with the
// Supabase smoke test.

import 'fake-indexeddb/auto';
import { createBackend, createDemoConversationStore } from '../../backend';
import { loadLayAuditConfig } from '../../config/layauditConfig';
import { runStudyFlow, registerSharedFlowTests, stubApiClient } from './helpers/studyFlowScenario';

describe('study flow smoke test (local backend)', () => {
  let result;
  let backend;
  const apiClient = stubApiClient();

  beforeAll(async () => {
    backend = createBackend(loadLayAuditConfig({ REACT_APP_BACKEND: 'local' }, { origin: 'http://relay.test' }), { dbName: 'smoke-local' });
    expect(backend.kind).toBe('local');
    result = await runStudyFlow({ backend, apiClient });
  });

  registerSharedFlowTests(() => result, () => apiClient);

  test('other studies, the demo and older unlinked conversations stay out of a study\'s data', async () => {
    const store = backend.conversations;
    await store.createConversation({ studyId: 'another-study', userId: 'someone-else' });
    await store.addConversation({ id: 'legacy-1', chatEvents: [], audit: {}, state: 'complete', startTimestamp: 1 });
    await createDemoConversationStore().createConversation({ studyId: 'demo', userId: 'demo-guest' });

    const mine = await store.listConversations({ studyId: result.study.id });
    expect(mine.map((c) => c.id)).toEqual([result.created.id]);
    expect((await store.listConversations({ studyId: null })).map((c) => c.id)).toEqual(['legacy-1']);
    // The demo lives in its own database.
    expect((await store.listConversations({ studyId: 'demo' }))).toEqual([]);
  });
});
