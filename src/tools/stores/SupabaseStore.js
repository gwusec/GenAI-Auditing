// SupabaseStore — ConversationStore on Supabase/Postgres (the `conversations`
// table). Rehydrates rows into Conversation instances so ConversationHandler can
// call their methods. Row-level security limits what each caller can see; the
// scope filters below narrow it to one study / user.

import { Conversation } from '../models';
import { fetchAllRows } from '../supabaseRows';
import { BaseConversationStore, ConversationClosedError, isConversationClosedError } from './ConversationStore';

// The database refuses changes to an ended chat (migration 0006); surface that
// as the same error the local stores throw.
const closedOr = (error) => (isConversationClosedError(error) ? new ConversationClosedError() : error);

const NEEDS_SETUP =
  'SupabaseStore has no Supabase client. Run the Supabase backend with its URL and ' +
  'anon key set. See docs/deploy-supabase.md.';

function rowToConversation(row) {
  if (!row) return undefined;
  const c = Object.create(Conversation.prototype); // instance with methods, our data
  c.id = row.id;
  c.userID = row.auditor_id ?? null;
  c.studyId = row.study_id ?? null;
  c.sessionId = row.session_id ?? null;
  c.startTimestamp = row.start_timestamp ?? null;
  c.endTimestamp = row.end_timestamp ?? null;
  c.chatEvents = row.chat_events || [];
  c.audit = row.audit || {};
  c.state = row.state;
  // Provenance columns (0003, PRD §9 D9) → in-app provenance/controlContext,
  // so seed_prompt context building survives a reload against Supabase.
  c.provenance = row.control_mode || row.config_hash
    ? {
        controlMode: row.control_mode ?? null,
        seedOrFirstTurnText: row.seed_or_first_turn_text ?? null,
        modelConfigId: row.model_config_id ?? null,
        modelConfigVersion: row.model_config_version ?? null,
        configVersion: row.config_version ?? null,
        configHash: row.config_hash ?? null,
      }
    : null;
  c.controlContext = row.control_mode === 'seed_prompt'
    ? { mode: 'seed_prompt', seedPrompt: row.seed_or_first_turn_text ?? null }
    : null;
  return c;
}

function toRow(conv) {
  const p = conv.provenance || null;
  return {
    id: conv.id,
    study_id: conv.studyId ?? null,
    session_id: conv.sessionId ?? null,
    state: conv.state,
    chat_events: conv.chatEvents || [],
    audit: conv.audit || {},
    start_timestamp: conv.startTimestamp ?? null,
    end_timestamp: conv.endTimestamp ?? null,
    // Provenance columns (0003) — explicit, exportable condition record.
    control_mode: p ? p.controlMode ?? null : null,
    seed_or_first_turn_text: p ? p.seedOrFirstTurnText ?? null : null,
    model_config_id: p ? p.modelConfigId ?? null : null,
    model_config_version: p ? p.modelConfigVersion ?? null : null,
    config_version: p ? p.configVersion ?? null : null,
    config_hash: p ? p.configHash ?? null : null, // 0006
  };
}

/** Apply the present keys of a scope as filters on a conversations query. */
function scoped(query, scope = {}) {
  let q = query;
  if (scope.studyId !== undefined) q = scope.studyId === null ? q.is('study_id', null) : q.eq('study_id', scope.studyId);
  if (scope.sessionId !== undefined) q = scope.sessionId === null ? q.is('session_id', null) : q.eq('session_id', scope.sessionId);
  if (scope.userId !== undefined) q = q.eq('auditor_id', scope.userId);
  return q;
}

export class SupabaseStore extends BaseConversationStore {
  /** @param {{client?: object|null}} options the Backend's Supabase client */
  constructor({ client = null } = {}) {
    super();
    this.client = client;
  }

  get isConfigured() { return Boolean(this.client); }
  _c() { if (!this.client) throw new Error(NEEDS_SETUP); return this.client; }

  async createConversation(scope = {}) {
    // auditor_id defaults to auth.uid() in the database (0002_auth_glue.sql).
    const row = toRow(new Conversation(scope));
    const { data, error } = await this._c().from('conversations').insert(row).select().single();
    if (error) throw error;
    return rowToConversation(data);
  }

  async getConversationById(id) {
    const { data, error } = await this._c()
      .from('conversations').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    return rowToConversation(data);
  }

  async listConversations(scope = {}) {
    const rows = await fetchAllRows(() => scoped(this._c().from('conversations').select('*'), scope)
      .order('start_timestamp', { ascending: true }).order('id', { ascending: true }));
    return rows.map(rowToConversation);
  }

  // Row-level security (0006) lets an auditor update only their own open chat;
  // anything else updates no row.
  async updateConversation(id, updatedData) {
    const row = toRow(updatedData);
    delete row.id;
    const { data, error } = await this._c()
      .from('conversations').update(row).eq('id', id).select().maybeSingle();
    if (error) throw error;
    if (!data) throw new ConversationClosedError();
    return rowToConversation(data);
  }

  // Append ONE chat event (and optionally end the chat) via the
  // append_chat_event RPC, so two tabs / a retry can't clobber each other's
  // events. The database refuses it once the chat has ended (0006).
  async appendChatEvent(id, event, state = null) {
    const { error } = await this._c().rpc('append_chat_event', {
      p_conversation_id: id,
      p_event: event,
      p_state: state ?? null,
    });
    if (error) throw closedOr(error);
  }

  // Audit answers + complete in one statement (complete_conversation, 0006).
  async completeConversation(id, { audit = {}, endTimestamp = null } = {}) {
    const { data, error } = await this._c().rpc('complete_conversation', {
      p_conversation_id: id,
      p_audit: audit,
      p_end_timestamp: endTimestamp,
    });
    if (error) throw error;
    return rowToConversation(Array.isArray(data) ? data[0] : data);
  }

  async addConversation(conversation) {
    const { data, error } = await this._c()
      .from('conversations').insert(toRow(conversation)).select().single();
    if (error) throw error;
    return rowToConversation(data);
  }
}

export default SupabaseStore;
