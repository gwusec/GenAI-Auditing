// SupabaseSessionService — production AuditorSessions via supabase-js v2.
// Maps to the `auditor_sessions` table (migration 0003). RLS scopes a session
// to its auditor + the study's investigators. Inert until a Supabase client is
// configured.

import { BaseSessionService } from './SessionService';
import { fetchAllRows, isMissingSchema } from '../supabaseRows';

const NEEDS_SETUP =
  'SupabaseSessionService is not configured. Set the Supabase URL and anon key and apply ' +
  'the migrations. See docs/deploy-supabase.md.';

function mapSession(r) {
  if (!r) return null;
  return {
    id: r.id,
    studyId: r.study_id,
    auditorId: r.auditor_id,
    anonymous: !r.auditor_id,
    configVersion: r.config_version,
    configHash: r.config_hash ?? null,
    expectedConversations: r.expected_conversations,
    completedConversations: r.completed_conversations,
    conversationIds: r.conversation_ids || [],
    status: r.status,
    consentRecord: r.consent || null,
    launchMetadata: r.launch_metadata || null,
    preview: r.is_preview ?? null,
    createdAt: r.created_at,
  };
}

export class SupabaseSessionService extends BaseSessionService {
  constructor({ client = null } = {}) {
    super();
    this.client = client; // the Backend's Supabase client
  }

  get isConfigured() { return Boolean(this.client); }
  _c() { if (!this.client) throw new Error(NEEDS_SETUP); return this.client; }

  async createSession(studyId, auditorId = null, { configVersion = null, configHash = null, expectedConversations, launchMetadata = null, preview = false } = {}) {
    const row = {
      study_id: studyId,
      // Left out when unknown, so the column default (auth.uid()) applies: an
      // explicit null would fail the row-level rule (0006).
      ...(auditorId ? { auditor_id: auditorId } : {}),
      config_version: configVersion,
      config_hash: configHash,
      expected_conversations: expectedConversations,
      completed_conversations: 0,
      status: 'in_progress',
      launch_metadata: launchMetadata,
    };
    const insert = (values) => this._c().from('auditor_sessions').insert(values).select().single();
    let { data, error } = await insert({ ...row, is_preview: Boolean(preview) });
    // A database without migration 0007 has no is_preview column yet.
    if (isMissingSchema(error)) ({ data, error } = await insert(row));
    if (error) throw error;
    return mapSession(data);
  }

  async getSession(id) {
    const { data, error } = await this._c()
      .from('auditor_sessions').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    return mapSession(data);
  }

  async recordConsent(id, { version = null } = {}) {
    const consent = { version: version ?? null, agreed: true, timestamp: Date.now() };
    const { data, error } = await this._c()
      .from('auditor_sessions').update({ consent }).eq('id', id).select().single();
    if (error) throw error;
    return mapSession(data);
  }

  async attachConversation(id, conversationId) {
    // In SQL this is better modeled by conversations.session_id; this RPC-free
    // path is a placeholder until the Phase E migration wires the FK.
    const { data, error } = await this._c().rpc('attach_conversation_to_session', {
      p_session_id: id, p_conversation_id: conversationId,
    });
    if (error) throw error;
    return mapSession(data);
  }

  async completeConversation(id) {
    const { data, error } = await this._c().rpc('complete_session_conversation', { p_session_id: id });
    if (error) throw error;
    return mapSession(data);
  }

  async listSessionsForStudy(studyId) {
    const rows = await fetchAllRows(() => this._c()
      .from('auditor_sessions').select('*').eq('study_id', studyId)
      .order('created_at', { ascending: true }).order('id', { ascending: true }));
    return rows.map(mapSession);
  }
}

export default SupabaseSessionService;
