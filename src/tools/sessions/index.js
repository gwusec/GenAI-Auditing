// Session service implementations. The app gets its session service from the Backend
// (src/backend); this factory builds one by kind (backend + tests).

import MockSessionService from './MockSessionService';
import SupabaseSessionService from './SupabaseSessionService';

/**
 * @param {'mock'|'local'|'supabase'} kind
 * @param {object} [options] e.g. { client } for Supabase, { persist } for the mock
 */
export function createSessionService(kind = 'mock', options = {}) {
  switch ((kind || '').toLowerCase()) {
    case 'supabase':
      return new SupabaseSessionService(options);
    case 'mock':
    case 'local':
    case '':
      return new MockSessionService({ persist: true, ...options });
    default:
      throw new Error(`Unknown session service: ${kind}`);
  }
}

export { MockSessionService, SupabaseSessionService };
export { parseLaunchMetadata } from './launchMetadata';
export default createSessionService;
