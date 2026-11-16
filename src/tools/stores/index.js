// ConversationStore implementations. The app gets its store from the Backend
// (src/backend); this factory is for building one by kind (backend + tests).

import IndexedDBStore from './IndexedDBStore';
import SupabaseStore from './SupabaseStore';

/**
 * @param {'local'|'indexeddb'|'supabase'} kind
 * @param {{dbName?: string, client?: object}} [options]
 */
export function createConversationStore(kind = 'local', options = {}) {
  switch ((kind || '').toLowerCase()) {
    case 'supabase':
      return new SupabaseStore(options);
    case 'indexeddb':
    case 'local':
    case '':
      return new IndexedDBStore(options.dbName);
    default:
      throw new Error(`Unknown persistence backend: ${kind}`);
  }
}

export { matchesScope } from './ConversationStore';
export { IndexedDBStore, SupabaseStore };
export default createConversationStore;
