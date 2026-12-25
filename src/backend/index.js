// Backend — everything LayAudit persists or calls, built once from LayAuditConfig:
// accounts (auth), studies, auditor sessions, conversation storage and the relay
// client. All four data services come from the same place (all local, or all
// Supabase sharing one client), so they can't be mixed by accident.

import { createClient } from '@supabase/supabase-js';
import { MockAuthProvider, SupabaseAuthProvider } from '../tools/auth';
import { MockStudyService, SupabaseStudyService } from '../tools/studies';
import { MockSessionService, SupabaseSessionService } from '../tools/sessions';
import { IndexedDBStore, SupabaseStore } from '../tools/stores';
import { createRelayClient } from '../tools/relayClient';

/**
 * @typedef {Object} Backend
 * @property {'local'|'supabase'} kind
 * @property {object} auth           AuthProvider (MockAuthProvider | SupabaseAuthProvider)
 * @property {object} studies        StudyService
 * @property {object} sessions       SessionService (auditor sessions)
 * @property {import('../tools/stores/ConversationStore').ConversationStore} conversations
 * @property {import('../tools/relayClient').RelayClient} relay
 */

/**
 * @param {import('../config/layauditConfig').LayAuditConfig} config
 * @param {{supabaseClient?: object, dbName?: string}} [options] for tests: inject a
 *   Supabase client, or use a separate IndexedDB database
 * @returns {Backend}
 */
export function createBackend(config, { supabaseClient = null, dbName } = {}) {
  if (config.backend === 'supabase') {
    const client = supabaseClient || createClient(config.supabase.url, config.supabase.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    });
    const getAccessToken = async () => {
      const { data } = await client.auth.getSession();
      return (data && data.session && data.session.access_token) || null;
    };
    return {
      kind: 'supabase',
      auth: new SupabaseAuthProvider({ client }),
      studies: new SupabaseStudyService({ client }),
      sessions: new SupabaseSessionService({ client }),
      conversations: new SupabaseStore({ client }),
      relay: createRelayClient({ baseUrl: config.relayUrl, getAccessToken }),
    };
  }

  return {
    kind: 'local',
    auth: new MockAuthProvider({ persist: true }),
    studies: new MockStudyService({ persist: true }),
    sessions: new MockSessionService({ persist: true }),
    conversations: new IndexedDBStore(dbName),
    relay: createRelayClient({ baseUrl: config.relayUrl }),
  };
}

/** The public demo keeps its conversations in their own browser database, apart from any study. */
export function createDemoConversationStore() {
  return new IndexedDBStore('trailsDemo');
}

export default createBackend;
