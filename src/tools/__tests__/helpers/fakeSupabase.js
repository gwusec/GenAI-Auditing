// In-memory stand-in for the parts of supabase-js the app uses, for tests only.
//
// What it models: the tables from supabase/migrations (with their defaults,
// NOT NULL / foreign-key / unique / check constraints), the auth calls the app
// makes, the query-builder chains the services use, and the SQL RPCs
// (redeem_access_code, append_chat_event, complete_conversation,
// attach_conversation_to_session, complete_session_conversation as of
// migrations 0003-0008), plus two row-level rules from 0008: only investigators
// read a study's row, and nobody updates a conversation directly.
//
// What it does NOT model: the rest of row-level security. The policies are
// tested against real Postgres in supabase/__tests__/migrations.test.js. Treat a
// pass here as "the app's calls line up with the schema and RPCs", not "the
// data is isolated".

import { v4 as uuid } from 'uuid';

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const pgError = (code, message) => ({ code, message, details: null, hint: null });

const NOT_NULL = {
  studies: ['owner_id', 'title'],
  study_members: ['study_id', 'user_id', 'role'],
  access_codes: ['study_id', 'code'],
  conversations: ['study_id'],
  auditor_sessions: ['study_id'],
};

const FOREIGN_KEYS = {
  study_members: { study_id: 'studies' },
  access_codes: { study_id: 'studies' },
  conversations: { study_id: 'studies' },
  auditor_sessions: { study_id: 'studies' },
};

/** @param {{maxRows?: number}} [options] the API's "Max rows" setting: longer results are cut off silently */
export function createFakeSupabase({ maxRows = 1000 } = {}) {
  const tables = {
    profiles: [], studies: [], study_members: [], access_codes: [],
    conversations: [], auditor_sessions: [], message_reactions: [], study_config_versions: [],
  };
  const users = new Map(); // id -> { id, email, password, is_anonymous, user_metadata }
  let currentUser = null;
  const listeners = new Set();

  const uid = () => (currentUser ? currentUser.id : null);
  const now = () => new Date().toISOString();
  const publicUser = (u) => (u ? { id: u.id, email: u.email, is_anonymous: u.is_anonymous, user_metadata: clone(u.user_metadata) } : null);
  const session = () => (currentUser ? { user: publicUser(currentUser), access_token: 'fake-token' } : null);
  const emit = (event) => listeners.forEach((cb) => cb(event, session()));

  // --- table defaults + constraints (mirrors the migrations) -----------------
  function withDefaults(table, row) {
    const r = { ...row };
    if (r.id === undefined) r.id = uuid();
    if (r.created_at === undefined) r.created_at = now();
    switch (table) {
      case 'studies':
        if (r.status === undefined) r.status = 'draft';
        if (r.config === undefined) r.config = {};
        r.updated_at = r.created_at;
        break;
      case 'access_codes':
        if (r.uses === undefined) r.uses = 0;
        break;
      case 'conversations':
        if (r.auditor_id === undefined) r.auditor_id = uid(); // default auth.uid() (0002)
        if (r.state === undefined) r.state = 'chat';
        if (r.chat_events === undefined) r.chat_events = [];
        if (r.audit === undefined) r.audit = {};
        r.updated_at = r.created_at;
        break;
      case 'auditor_sessions':
        if (r.auditor_id === undefined) r.auditor_id = uid();
        if (r.completed_conversations === undefined) r.completed_conversations = 0;
        if (r.conversation_ids === undefined) r.conversation_ids = [];
        if (r.status === undefined) r.status = 'in_progress';
        break;
      default:
        break;
    }
    return r;
  }

  function checkConstraints(table, row, { ignoreId } = {}) {
    for (const col of NOT_NULL[table] || []) {
      if (row[col] === null || row[col] === undefined) {
        return pgError('23502', `null value in column "${col}" of relation "${table}" violates not-null constraint`);
      }
    }
    for (const [col, target] of Object.entries(FOREIGN_KEYS[table] || {})) {
      if (row[col] != null && !tables[target].some((t) => t.id === row[col])) {
        return pgError('23503', `insert or update on table "${table}" violates foreign key constraint on "${col}"`);
      }
    }
    if (table === 'studies' && !['draft', 'open', 'closed'].includes(row.status)) {
      return pgError('23514', 'new row for relation "studies" violates check constraint "studies_status_check"');
    }
    if (table === 'study_members' && tables.study_members.some((m) => m.id !== ignoreId
        && m.study_id === row.study_id && m.user_id === row.user_id && m.role === row.role)) {
      return pgError('23505', 'duplicate key value violates unique constraint "study_members_study_id_user_id_role_key"');
    }
    if (table === 'access_codes' && tables.access_codes.some((c) => c.id !== ignoreId && c.code === row.code)) {
      return pgError('23505', 'duplicate key value violates unique constraint "access_codes_code_key"');
    }
    return null;
  }

  // --- query builder --------------------------------------------------------
  function from(table) {
    if (!tables[table]) throw new Error(`fakeSupabase: unknown table ${table}`);
    const q = { op: 'select', columns: '*', payload: null, filters: [], order: [], range: null, returning: false, mode: 'many' };
    const builder = {
      select(columns = '*') { if (q.op === 'select') q.columns = columns; else q.returning = true; return builder; },
      insert(payload) { q.op = 'insert'; q.payload = payload; return builder; },
      update(patch) { q.op = 'update'; q.payload = patch; return builder; },
      delete() { q.op = 'delete'; return builder; },
      eq(col, val) { q.filters.push((r) => r[col] === val); return builder; },
      is(col, val) { q.filters.push((r) => (val === null ? r[col] == null : r[col] === val)); return builder; },
      not(col, operator, val) {
        if (operator !== 'is') throw new Error('fakeSupabase: only not(col, "is", value) is supported');
        q.filters.push((r) => (val === null ? r[col] !== null && r[col] !== undefined : r[col] !== val));
        return builder;
      },
      order(col, { ascending = true } = {}) { q.order.push({ col, ascending }); return builder; },
      range(from, to) { q.range = [from, to]; return builder; },
      upsert(payload, { onConflict, ignoreDuplicates } = {}) {
        const cols = onConflict.split(',');
        const exists = tables[table].some((r) => cols.every((c) => r[c] === payload[c]));
        if (exists && !ignoreDuplicates) throw new Error('fakeSupabase: only ignoreDuplicates upserts are supported');
        q.op = exists ? 'noop' : 'insert';
        q.payload = payload;
        return builder;
      },
      single() { q.mode = 'single'; return builder; },
      maybeSingle() { q.mode = 'maybeSingle'; return builder; },
      then(resolve, reject) { return Promise.resolve().then(() => run(table, q)).then(resolve, reject); },
    };
    return builder;
  }

  function embed(table, columns, row) {
    const out = clone(row);
    if (table === 'study_members' && /studies\(\*\)/.test(columns)) {
      out.studies = clone(tables.studies.find((s) => s.id === row.study_id && isInvestigator(s.id)) || null);
    }
    return out;
  }

  function shape(rows, mode) {
    if (mode === 'single') {
      if (rows.length !== 1) return { data: null, error: pgError('PGRST116', `JSON object requested, multiple (or no) rows returned (${rows.length})`) };
      return { data: rows[0], error: null };
    }
    if (mode === 'maybeSingle') {
      if (rows.length > 1) return { data: null, error: pgError('PGRST116', 'multiple rows returned') };
      return { data: rows[0] ?? null, error: null };
    }
    return { data: rows, error: null };
  }

  function run(table, q) {
    const rows = tables[table];
    const match = (r) => q.filters.every((f) => f(r));

    if (q.op === 'noop') return { data: null, error: null };

    if (q.op === 'insert') {
      const incoming = (Array.isArray(q.payload) ? q.payload : [q.payload]).map((r) => withDefaults(table, clone(r)));
      for (const r of incoming) {
        const err = checkConstraints(table, r);
        if (err) return { data: null, error: err };
      }
      rows.push(...incoming);
      return q.returning ? shape(clone(incoming), q.mode) : { data: null, error: null };
    }

    if (q.op === 'update') {
      // 0008: nobody rewrites a saved conversation.
      const allowed = () => table !== 'conversations';
      const targets = rows.filter((r) => match(r) && allowed(r));
      for (const t of targets) {
        const next = { ...t, ...clone(q.payload) };
        if ('updated_at' in t) next.updated_at = now();
        const err = checkConstraints(table, next, { ignoreId: t.id });
        if (err) return { data: null, error: err };
        Object.assign(t, next);
      }
      return q.returning ? shape(clone(targets), q.mode) : { data: null, error: null };
    }

    if (q.op === 'delete') {
      tables[table] = rows.filter((r) => !match(r));
      return { data: null, error: null };
    }

    let result = rows.filter(match);
    if (table === 'studies') result = result.filter((r) => isInvestigator(r.id)); // 0008
    if (q.order.length) {
      result = [...result].sort((a, b) => q.order.reduce((d, { col, ascending }) => (
        d || ((a[col] > b[col]) - (a[col] < b[col])) * (ascending ? 1 : -1)
      ), 0));
    }
    if (q.range) result = result.slice(q.range[0], q.range[1] + 1);
    result = result.slice(0, maxRows);
    return shape(result.map((r) => embed(table, q.columns, r)), q.mode);
  }

  // --- RPCs (mirror migrations 0003-0008) -----------------------------------
  const isInvestigator = (studyId) => tables.studies.some((s) => s.id === studyId && s.owner_id === uid())
    || tables.study_members.some((m) => m.study_id === studyId && m.user_id === uid() && m.role === 'investigator');
  const acceptsChat = (studyId) => isInvestigator(studyId) || tables.studies.find((s) => s.id === studyId)?.status === 'open';

  const rpcs = {
    get_participant_study({ p_study_id }) {
      const study = tables.studies.find((s) => s.id === p_study_id);
      if (!study || !tables.study_members.some((m) => m.study_id === p_study_id && m.user_id === uid())) return null;
      const config = clone(study.config);
      const relayRunsModel = config.models?.[0]?.provider !== 'webllm';
      if (relayRunsModel) {
        for (const m of config.models || []) { delete m.systemPrompt; delete m.baseUrl; }
        if (config.conversationControl) delete config.conversationControl.seedPrompt;
      }
      const version = tables.study_config_versions.find((v) => v.study_id === p_study_id
        && JSON.stringify(v.config) === JSON.stringify(study.config));
      config.participantCopy = { relayRunsModel, configHash: version?.config_hash ?? 'md5-fake' };
      if (!tables.conversations.some((c) => c.study_id === p_study_id && c.auditor_id === uid() && c.state === 'complete')) delete config.completion;
      return { id: study.id, title: study.title, description: study.description, status: study.status, created_at: study.created_at, config };
    },

    redeem_access_code({ p_code }) {
      if (!uid()) throw pgError('P0001', 'Not authenticated');
      const code = tables.access_codes.find((c) => c.code === String(p_code).toUpperCase());
      if (!code) throw pgError('P0001', 'Invalid access code');
      const joined = tables.studies.find((s) => s.id === code.study_id);
      if (joined?.status === 'open' && tables.study_members.some((m) => m.study_id === code.study_id && m.user_id === uid() && m.role === 'auditor')) return code.study_id; // 0008
      if (code.expires_at && new Date() > new Date(code.expires_at)) throw pgError('P0001', 'This access code has expired');
      if (code.max_uses != null && code.uses >= code.max_uses) throw pgError('P0001', 'This access code has reached its use limit');
      const study = tables.studies.find((s) => s.id === code.study_id);
      if (!study || study.status !== 'open') throw pgError('P0001', 'This study is not currently open to auditors');
      code.uses += 1;
      if (!tables.study_members.some((m) => m.study_id === code.study_id && m.user_id === uid() && m.role === 'auditor')) {
        tables.study_members.push(withDefaults('study_members', { study_id: code.study_id, user_id: uid(), role: 'auditor' }));
      }
      return code.study_id;
    },

    append_chat_event({ p_conversation_id, p_event, p_state = null }) {
      if (!uid()) throw pgError('P0001', 'Not authenticated');
      if (p_state != null && !['chat', 'audit'].includes(p_state)) {
        throw pgError('P0001', `append_chat_event can only keep the chat open or end it (got ${p_state})`);
      }
      const conv = tables.conversations.find((c) => c.id === p_conversation_id && c.auditor_id === uid());
      if (!conv) throw pgError('P0001', 'Conversation not found or not yours');
      if (p_event?.id && (conv.chat_events || []).some((e) => e.id === p_event.id)) return null; // 0007
      if (conv.state !== 'chat') throw pgError('P0001', 'This conversation has ended; it can no longer be changed');
      if (['new_user_message', 'edit_message', 'restart_chat'].includes(p_event?.type) && !acceptsChat(conv.study_id)) { // 0008
        throw pgError('P0001', 'This study is closed, so no more messages can be sent');
      }
      conv.chat_events = [...(conv.chat_events || []), clone(p_event)];
      if (p_state != null) conv.state = p_state;
      conv.updated_at = now();
      return null;
    },

    complete_conversation({ p_conversation_id, p_audit = {}, p_end_timestamp = null }) {
      if (!uid()) throw pgError('P0001', 'Not authenticated');
      const conv = tables.conversations.find((c) => c.id === p_conversation_id && c.auditor_id === uid());
      if (!conv) throw pgError('P0001', 'Conversation not found or not yours');
      if (conv.state === 'complete') return clone(conv);
      if (!['audit', 'audit_likertresponse', 'audit_highlight', 'audit_textresponse'].includes(conv.state)) {
        throw pgError('P0001', 'End the conversation before submitting the audit');
      }
      conv.audit = { ...(conv.audit || {}), ...clone(p_audit || {}) };
      conv.end_timestamp = p_end_timestamp ?? Date.now();
      conv.state = 'complete';
      conv.updated_at = now();
      return clone(conv);
    },

    attach_conversation_to_session({ p_session_id, p_conversation_id }) {
      const s = tables.auditor_sessions.find((x) => x.id === p_session_id && x.auditor_id === uid());
      if (!s) throw pgError('P0001', 'Session not found or not yours');
      const conv = tables.conversations.find((c) => c.id === p_conversation_id && c.auditor_id === uid());
      if (!conv) throw pgError('P0001', 'Conversation not found or not yours');
      conv.session_id = p_session_id;
      if (!s.conversation_ids.includes(p_conversation_id)) s.conversation_ids = [...s.conversation_ids, p_conversation_id];
      return clone(s);
    },

    complete_session_conversation({ p_session_id }) {
      const s = tables.auditor_sessions.find((x) => x.id === p_session_id && x.auditor_id === uid());
      if (!s) throw pgError('P0001', 'Session not found or not yours');
      const done = tables.conversations.filter((c) => c.session_id === p_session_id && c.auditor_id === uid() && c.state === 'complete').length;
      s.completed_conversations = s.expected_conversations == null ? done : Math.min(done, s.expected_conversations);
      s.status = s.expected_conversations != null && done >= s.expected_conversations ? 'complete' : 'in_progress';
      return clone(s);
    },
  };

  async function rpc(name, args = {}) {
    if (!rpcs[name]) return { data: null, error: pgError('PGRST202', `Could not find the function public.${name}`) };
    try {
      return { data: rpcs[name](args), error: null };
    } catch (e) {
      return { data: null, error: e && e.code ? e : pgError('P0001', String(e && e.message ? e.message : e)) };
    }
  }

  // --- auth -------------------------------------------------------------------
  function createUser({ email = null, password = null, isAnonymous = false, metadata = {} }) {
    const u = { id: uuid(), email, password, is_anonymous: isAnonymous, user_metadata: { ...metadata } };
    users.set(u.id, u);
    tables.profiles.push(withDefaults('profiles', { id: u.id, email, is_anonymous: isAnonymous })); // handle_new_user trigger
    return u;
  }

  const auth = {
    async getSession() {
      return { data: { session: session() }, error: null };
    },
    async signUp({ email, password, options = {} }) {
      if ([...users.values()].some((u) => u.email === email)) {
        return { data: { user: null, session: null }, error: { message: 'User already registered' } };
      }
      currentUser = createUser({ email, password, metadata: options.data || {} });
      emit('SIGNED_IN');
      return { data: { user: publicUser(currentUser), session: session() }, error: null };
    },
    async signInWithPassword({ email, password }) {
      const u = [...users.values()].find((x) => x.email === email && x.password === password);
      if (!u) return { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } };
      currentUser = u;
      emit('SIGNED_IN');
      return { data: { user: publicUser(u), session: session() }, error: null };
    },
    async signInAnonymously() {
      currentUser = createUser({ isAnonymous: true });
      emit('SIGNED_IN');
      return { data: { user: publicUser(currentUser), session: session() }, error: null };
    },
    async updateUser({ email, password, data }) {
      if (!currentUser) return { data: { user: null }, error: { message: 'Auth session missing!' } };
      if (email !== undefined) { currentUser.email = email; currentUser.is_anonymous = false; }
      if (password !== undefined) currentUser.password = password;
      if (data) currentUser.user_metadata = { ...currentUser.user_metadata, ...data };
      emit('USER_UPDATED');
      return { data: { user: publicUser(currentUser) }, error: null };
    },
    async signOut() {
      currentUser = null;
      emit('SIGNED_OUT');
      return { error: null };
    },
    onAuthStateChange(cb) {
      listeners.add(cb);
      Promise.resolve().then(() => cb('INITIAL_SESSION', session()));
      return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } };
    },
  };

  return { from, rpc, auth, _tables: tables, _users: users };
}

export default createFakeSupabase;
