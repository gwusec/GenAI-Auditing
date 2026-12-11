// ConversationStore implementations. The app gets its store from the Backend
// (src/backend); this factory is for building one by kind (backend + tests).

import IndexedDBStore from './IndexedDBStore';
import SupabaseStore from './SupabaseStore';
import MemoryStore, { createReplayStore } from './MemoryStore';

/**
 * @param {'local'|'indexeddb'|'supabase'|'memory'} kind
 * @param {{dbName?: string, client?: object, conversations?: object[]}} [options]
 */
export function createConversationStore(kind = 'local', options = {}) {
  switch ((kind || '').toLowerCase()) {
    case 'supabase':
      return new SupabaseStore(options);
    case 'memory':
      return new MemoryStore(options.conversations);
    case 'indexeddb':
    case 'local':
    case '':
      return new IndexedDBStore(options.dbName);
    default:
      throw new Error(`Unknown persistence backend: ${kind}`);
  }
}

export { matchesScope, ConversationClosedError, isConversationClosedError } from './ConversationStore';
export { IndexedDBStore, SupabaseStore, MemoryStore, createReplayStore };
export default createConversationStore;
