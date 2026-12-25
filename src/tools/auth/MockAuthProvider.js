// MockAuthProvider — the local backend's accounts, kept in this browser (and in
// memory only for tests): accounts, anonymous sessions, anon->account upgrade.
//
// Passwords are stored as salted scrypt hashes, so nobody can read a password
// someone may also use elsewhere. That is all they protect: anyone who can use
// this browser profile can still open its saved data (docs/deploy-local.md).

import * as uuid from 'uuid';
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js';
import { BaseAuthProvider } from './AuthProvider';

const STORAGE_KEY = 'trails_mock_auth';
export const MIN_PASSWORD_LENGTH = 8;

const hash = async (password, salt) => bytesToHex(await scryptAsync(password.normalize('NFKC'), salt, { N: 2 ** 14, r: 8, p: 1, dkLen: 32 }));
async function hashed(password) {
  const passwordSalt = bytesToHex(randomBytes(16));
  return { passwordSalt, passwordHash: await hash(password, passwordSalt) };
}
function checkNewPassword(password) {
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`Use a password of at least ${MIN_PASSWORD_LENGTH} characters`);
}

export class MockAuthProvider extends BaseAuthProvider {
  constructor({ persist = false } = {}) {
    super();
    this.persist = persist;
    this.users = new Map();        // id -> { id, email, passwordSalt, passwordHash, displayName, isAnonymous }
    this.byEmail = new Map();      // email -> id
    this.currentId = null;
    this.listeners = new Set();
    this._load();
  }

  _load() {
    if (!this.persist || typeof localStorage === 'undefined') return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      (data.users || []).forEach((u) => {
        this.users.set(u.id, u);
        if (u.email) this.byEmail.set(u.email, u.id);
      });
      this.currentId = data.currentId || null;
    } catch (_) { /* ignore corrupt cache */ }
    this._hashOldPasswords();
  }

  // Accounts made by older versions hold the password itself: replace it.
  async _hashOldPasswords() {
    const old = [...this.users.values()].filter((u) => u.password);
    for (const user of old) await this._setPassword(user, user.password);
    if (old.length) this._save();
  }

  async _setPassword(user, password) {
    Object.assign(user, await hashed(password));
    delete user.password;
  }

  _save() {
    if (!this.persist || typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      users: [...this.users.values()],
      currentId: this.currentId,
    }));
  }

  _public(u) {
    if (!u) return null;
    return { id: u.id, email: u.email ?? null, displayName: u.displayName ?? null, isAnonymous: !!u.isAnonymous };
  }

  _emit() {
    const u = this.getCurrentUser();
    this.listeners.forEach((cb) => cb(u));
  }

  _setCurrent(id) {
    this.currentId = id;
    this._save();
    this._emit();
  }

  async signUp({ email, password, displayName = null }) {
    if (!email || !password) throw new Error('email and password are required');
    if (this.byEmail.has(email)) throw new Error('An account with that email already exists');
    checkNewPassword(password);
    const user = { id: uuid.v4(), email, ...await hashed(password), displayName, isAnonymous: false };
    this.users.set(user.id, user);
    this.byEmail.set(email, user.id);
    this._setCurrent(user.id);
    return this._public(user);
  }

  async signIn({ email, password }) {
    const id = this.byEmail.get(email);
    const user = id && this.users.get(id);
    const correct = user && (user.password
      ? user.password === password // an old account, about to be hashed
      : user.passwordHash === await hash(password || '', user.passwordSalt));
    if (!correct) throw new Error('Invalid email or password');
    this._setCurrent(user.id);
    return this._public(user);
  }

  async signInAnonymously() {
    const user = { id: uuid.v4(), email: null, displayName: null, isAnonymous: true };
    this.users.set(user.id, user);
    this._setCurrent(user.id);
    return this._public(user);
  }

  // Upgrade the current anonymous session into a real account, preserving the id
  // (so any data created while anonymous stays attached) — mirrors Supabase's
  // anonymous->permanent linking.
  async linkEmail({ email, password, displayName = null }) {
    const user = this.currentId && this.users.get(this.currentId);
    if (!user) throw new Error('No active session to upgrade');
    if (!user.isAnonymous) throw new Error('Current account is already permanent');
    if (this.byEmail.has(email)) throw new Error('An account with that email already exists');
    checkNewPassword(password || '');
    await this._setPassword(user, password);
    user.email = email;
    user.displayName = displayName;
    user.isAnonymous = false;
    this.byEmail.set(email, user.id);
    this._save();
    this._emit();
    return this._public(user);
  }

  async signOut() {
    this._setCurrent(null);
  }

  getCurrentUser() {
    return this._public(this.currentId && this.users.get(this.currentId));
  }

  onAuthChange(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
}

export default MockAuthProvider;
