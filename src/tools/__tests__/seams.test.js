// Tests for the Phase 2 persistence seam (ConversationStore).
// We avoid opening Dexie by only exercising factory selection + guardrails.

import { createConversationStore, IndexedDBStore, SupabaseStore } from '../stores';
import { SupabaseStore as DirectSupabaseStore } from '../stores/SupabaseStore';

describe('ConversationStore factory', () => {
  test('defaults to IndexedDBStore', () => {
    const store = createConversationStore('indexeddb');
    expect(store).toBeInstanceOf(IndexedDBStore);
  });

  test('returns SupabaseStore when asked', () => {
    const store = createConversationStore('supabase');
    expect(store).toBeInstanceOf(SupabaseStore);
  });

  test('throws on an unknown backend', () => {
    expect(() => createConversationStore('mongo')).toThrow(/Unknown persistence backend/);
  });
});

describe('SupabaseStore — unconfigured guardrails', () => {
  test('is not configured without env/credentials', () => {
    const store = new DirectSupabaseStore({});
    expect(store.isConfigured).toBe(false);
  });

  test('every operation throws a clear setup error until configured', async () => {
    const store = new DirectSupabaseStore({});
    await expect(store.createConversation('u')).rejects.toThrow(/not configured/i);
    await expect(store.getAllConversations()).rejects.toThrow(/not configured/i);
  });
});
