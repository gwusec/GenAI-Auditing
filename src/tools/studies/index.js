// Study service implementations. The app gets its study service from the Backend
// (src/backend); this factory builds one by kind (backend + tests).

import MockStudyService from './MockStudyService';
import SupabaseStudyService from './SupabaseStudyService';

/**
 * @param {'mock'|'local'|'supabase'} kind
 * @param {object} [options] e.g. { client } for Supabase, { persist } for the mock
 */
export function createStudyService(kind = 'mock', options = {}) {
  switch ((kind || '').toLowerCase()) {
    case 'supabase':
      return new SupabaseStudyService(options);
    case 'mock':
    case 'local':
    case '':
      return new MockStudyService({ persist: true, ...options });
    default:
      throw new Error(`Unknown study service: ${kind}`);
  }
}

export { MockStudyService, SupabaseStudyService };
export default createStudyService;
