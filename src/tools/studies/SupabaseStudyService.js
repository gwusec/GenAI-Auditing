// SupabaseStudyService — production studies/roles/access via supabase-js v2.
// Maps to studies / study_members / access_codes (see supabase/migrations).
// RLS enforces scoping server-side; redeemAccessCode uses the SECURITY DEFINER
// RPC from 0002_auth_glue.sql so anonymous auditors can join.

import { BaseStudyService } from './StudyService';
import { isMissingSchema } from '../supabaseRows';

const NEEDS_SETUP =
  'SupabaseStudyService is not configured. Set the Supabase URL and anon key and apply ' +
  'the migrations. See docs/deploy-supabase.md.';

// Crypto-random access codes (10 chars, unambiguous upper-case alphabet ≈ 50
// bits). The old Math.random 6-char base36 (~31 bits, non-crypto) was guessable
// for an unthrottled redeem RPC. Upper-case to match the RPC's upper() compare.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I/L/O/0/1
function genCode(length = 10) {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}
function mapStudy(r) {
  if (!r) return null;
  return {
    id: r.id, ownerId: r.owner_id, title: r.title, description: r.description,
    config: r.config, status: r.status, createdAt: r.created_at,
  };
}

export class SupabaseStudyService extends BaseStudyService {
  constructor({ client = null } = {}) {
    super();
    this.client = client; // the Backend's Supabase client
  }
  get isConfigured() { return Boolean(this.client); }
  _c() { if (!this.client) throw new Error(NEEDS_SETUP); return this.client; }

  async createStudy(ownerId, { title, description = '', config = {} } = {}) {
    const c = this._c();
    const { data: study, error } = await c
      .from('studies')
      .insert({ owner_id: ownerId, title, description, config })
      .select().single();
    if (error) throw error;
    const { error: memErr } = await c
      .from('study_members')
      .insert({ study_id: study.id, user_id: ownerId, role: 'investigator' });
    if (memErr) throw memErr;
    return mapStudy(study);
  }

  // Investigators read the study itself. Participants get a copy without the
  // settings they shouldn't see (migration 0008; before it, the study itself).
  async getStudy(id) {
    const { data, error } = await this._c().from('studies').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    if (data) return mapStudy(data);
    const { data: copy, error: copyError } = await this._c().rpc('get_participant_study', { p_study_id: id });
    if (isMissingSchema(copyError)) return null;
    if (copyError) throw copyError;
    return mapStudy(copy);
  }

  async listStudiesForUser(userId) {
    const { data, error } = await this._c()
      .from('study_members')
      .select('role, studies(*)')
      .eq('user_id', userId);
    if (error) throw error;
    const byId = new Map();
    for (const row of data || []) {
      const s = row.studies;
      if (!s) continue;
      if (!byId.has(s.id)) byId.set(s.id, { ...mapStudy(s), roles: [] });
      byId.get(s.id).roles.push(row.role);
    }
    return [...byId.values()].map((s) => ({ ...s, roles: [...new Set(s.roles)] }));
  }

  async updateStudy(id, _asUserId, patch = {}) {
    const allowed = (({ title, description, config, status }) => ({ title, description, config, status }))(patch);
    Object.keys(allowed).forEach((k) => allowed[k] === undefined && delete allowed[k]);
    const { data, error } = await this._c()
      .from('studies').update(allowed).eq('id', id).select().single();
    if (error) throw error;
    return mapStudy(data);
  }

  // Needs migration 0007. Without it, studies keep working and no copy is kept.
  async saveConfigVersion(studyId, _asUserId, { configHash, config }) {
    const { error } = await this._c().from('study_config_versions')
      .upsert({ study_id: studyId, config_hash: configHash, config }, { onConflict: 'study_id,config_hash', ignoreDuplicates: true });
    if (error && !isMissingSchema(error)) throw error;
  }

  async listConfigVersions(studyId) {
    const { data, error } = await this._c().from('study_config_versions')
      .select('*').eq('study_id', studyId).order('created_at', { ascending: true });
    if (isMissingSchema(error)) return [];
    if (error) throw error;
    return (data || []).map((r) => ({ configHash: r.config_hash, config: r.config, savedAt: r.created_at }));
  }

  async addMember(studyId, _asUserId, userId, role) {
    const { error } = await this._c()
      .from('study_members').insert({ study_id: studyId, user_id: userId, role });
    if (error) throw error;
  }

  async listMembers(studyId) {
    const { data, error } = await this._c()
      .from('study_members').select('*').eq('study_id', studyId);
    if (error) throw error;
    return data || [];
  }

  async getUserRoles(studyId, userId) {
    const { data, error } = await this._c()
      .from('study_members').select('role').eq('study_id', studyId).eq('user_id', userId);
    if (error) throw error;
    return [...new Set((data || []).map((r) => r.role))];
  }

  async createAccessCode(studyId, _asUserId, { maxUses = null, expiresAt = null } = {}) {
    const c = this._c();
    const code = genCode(); // stored upper-case to match the redeem RPC's upper()
    const { data, error } = await c
      .from('access_codes')
      .insert({
        study_id: studyId, code, max_uses: maxUses,
        expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
      })
      .select().single();
    if (error) throw error;
    return { code: data.code, studyId: data.study_id, maxUses: data.max_uses, uses: data.uses, expiresAt: data.expires_at };
  }

  async redeemAccessCode(code /* , userId (server uses auth.uid()) */) {
    // The study-open gate (SC-11) is enforced inside the redeem_access_code RPC in
    // SQL (migration 0003).
    const { data, error } = await this._c().rpc('redeem_access_code', { p_code: code });
    if (error) throw error;
    return data; // study_id (uuid)
  }

  async openStudy(id, asUserId) {
    return this.updateStudy(id, asUserId, { status: 'open' });
  }

  async closeStudy(id, asUserId) {
    return this.updateStudy(id, asUserId, { status: 'closed' });
  }
}

export default SupabaseStudyService;
