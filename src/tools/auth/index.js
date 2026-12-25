// Auth provider implementations. The app gets its auth provider from the Backend
// (src/backend); this factory builds one by kind (backend + tests).

import MockAuthProvider, { MIN_PASSWORD_LENGTH } from './MockAuthProvider';
import SupabaseAuthProvider from './SupabaseAuthProvider';

/**
 * @param {'mock'|'local'|'supabase'} kind
 * @param {object} [options] e.g. { client } for Supabase, { persist } for the mock
 */
export function createAuthProvider(kind = 'mock', options = {}) {
  switch ((kind || '').toLowerCase()) {
    case 'supabase':
      return new SupabaseAuthProvider(options);
    case 'mock':
    case 'local':
    case '':
      return new MockAuthProvider({ persist: true, ...options });
    default:
      throw new Error(`Unknown auth provider: ${kind}`);
  }
}

export { MockAuthProvider, SupabaseAuthProvider, MIN_PASSWORD_LENGTH };
export default createAuthProvider;
