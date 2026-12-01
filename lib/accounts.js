import { createHash, randomBytes } from 'node:crypto';
import { createClient } from '@openauthjs/openauth/client';
import { z } from 'zod';
import { InputError } from './lesson.js';
import { writeTransaction } from './studio-db.js';

const subjects = { user: z.object({
  id: z.uuid(),
  email: z.email().max(320),
  emailVerified: z.literal(true),
}) };
const digest = value => createHash('sha256').update(value).digest('hex');
const nonce = () => randomBytes(32).toString('hex');
const minutes = 60_000;
const signInAge = 10 * minutes;
const sessionAge = 24 * 60 * minutes;
const inviteAge = 7 * 24 * 60 * minutes;
const address = value => typeof value === 'string' ? value.trim().toLowerCase() : '';

function readCookie(headers, name) {
  const item = headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(name + '='));
  const value = item?.slice(name.length + 1);
  return /^[a-f\d]{64}$/.test(value ?? '') ? value : null;
}

export function createAccounts(db, config) {
  const origin = new URL(config.origin).origin;
  const issuerUrl = new URL(config.issuer);
  if (issuerUrl.username || issuerUrl.password || issuerUrl.search || issuerUrl.hash) {
    throw new Error('Configure the identity issuer without credentials, query parameters, or a fragment.');
  }
  const issuer = issuerUrl.href.replace(/\/$/, '');
  const secure = origin.startsWith('https://');
  for (const url of [new URL(origin), issuerUrl]) {
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))) {
      throw new Error('Studio sign-in requires HTTPS outside loopback.');
    }
  }
  const clientID = config.clientID ?? 'lesson-studio';
  const callback = origin + '/auth/callback';
  const ownerEmail = address(config.ownerEmail);
  const client = createClient({ clientID, issuer, fetch: (input, options) => fetch(input, {
    ...options, redirect: 'error', signal: AbortSignal.timeout(8000),
  }) });
  const cookie = (name, value, age) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age / 1000}${secure ? '; Secure' : ''}`;
  const sessionCookie = secure ? '__Host-studio-session' : 'studio-session';
  const flowCookie = secure ? '__Host-studio-signin' : 'studio-signin';
  db.exec(`
    CREATE TABLE IF NOT EXISTS studio_accounts (
      id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, role TEXT NOT NULL CHECK (role IN ('owner','teammate')),
      disabled_at INTEGER
    );
    CREATE UNIQUE INDEX IF NOT EXISTS studio_one_owner ON studio_accounts (role) WHERE role = 'owner';
    CREATE TABLE IF NOT EXISTS studio_invitations (email TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS studio_sessions (digest TEXT PRIMARY KEY, account TEXT NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS studio_signins (
      digest TEXT PRIMARY KEY, state TEXT NOT NULL, verifier TEXT NOT NULL, destination TEXT NOT NULL, expires_at INTEGER NOT NULL
    );
  `);
  const byId = db.prepare('SELECT id, email, role, disabled_at AS disabledAt FROM studio_accounts WHERE id = ?');
  const byEmail = db.prepare('SELECT id FROM studio_accounts WHERE email = ?');
  const byInvite = db.prepare('SELECT expires_at FROM studio_invitations WHERE email = ?');
  const session = db.prepare(`
    SELECT id, email, role FROM studio_sessions JOIN studio_accounts ON account = id
    WHERE digest = ? AND expires_at > ? AND disabled_at IS NULL
  `);
  const consumeFlow = db.prepare('DELETE FROM studio_signins WHERE digest = ? RETURNING *');

  function destination(path) {
    if (!path?.startsWith('/') || path.startsWith('//')) return '/';
    const url = new URL(path, origin);
    return url.origin === origin && !['/sign-in', '/auth/callback', '/sign-out'].includes(url.pathname)
      ? url.pathname + url.search : '/';
  }

  return {
    actor(headers) {
      const token = readCookie(headers, sessionCookie);
      return token ? session.get(digest(token), Date.now()) : undefined;
    },
    async begin(path) {
      const login = await client.authorize(callback, 'code', { pkce: true });
      const token = nonce();
      const now = Date.now();
      db.prepare('DELETE FROM studio_signins WHERE expires_at <= ?').run(now);
      db.prepare('INSERT INTO studio_signins VALUES (?, ?, ?, ?, ?)')
        .run(digest(token), login.challenge.state, login.challenge.verifier, destination(path), now + signInAge);
      return { location: login.url, cookies: [cookie(flowCookie, token, signInAge)] };
    },
    async complete(headers, params) {
      const token = readCookie(headers, flowCookie);
      const flow = token && consumeFlow.get(digest(token));
      const code = params.get('code');
      if (!flow || flow.expires_at <= Date.now() || flow.state !== params.get('state') || !code || params.has('error')) {
        throw new InputError('Sign-in was interrupted or expired. Start again at /sign-in.', 400);
      }
      let user;
      try {
        const exchanged = await client.exchange(code, callback, flow.verifier);
        if (exchanged.err) throw exchanged.err;
        const verified = await client.verify(subjects, exchanged.tokens.access);
        if (verified.err || verified.aud !== clientID || verified.subject.type !== 'user') throw new Error('Unexpected identity.');
        user = verified.subject.properties;
      } catch {
        throw new InputError('Studio could not verify your sign-in. Start again at /sign-in.', 401);
      }
      const accountId = issuer + '#' + user.id;
      const sessionToken = nonce();
      writeTransaction(db, () => {
        const now = Date.now();
        const email = address(user.email);
        const account = byId.get(accountId);
        if (account?.disabledAt || (account && account.email !== email)) {
          throw new InputError('This account cannot sign in to Lesson Studio. Contact the owner.', 403);
        }
        if (!account) {
          const firstOwner = email === ownerEmail &&
            !db.prepare("SELECT 1 FROM studio_accounts WHERE role = 'owner'").get();
          if (byEmail.get(email) || (!firstOwner && (byInvite.get(email)?.expires_at ?? 0) <= now)) {
            throw new InputError('Use the sign-in method associated with your account, or ask the owner for an invitation.', 403);
          }
          db.prepare('INSERT INTO studio_accounts (id, email, role) VALUES (?, ?, ?)')
            .run(accountId, email, firstOwner ? 'owner' : 'teammate');
          db.prepare('DELETE FROM studio_invitations WHERE email = ?').run(email);
        }
        db.prepare('DELETE FROM studio_sessions WHERE expires_at <= ?').run(now);
        db.prepare('INSERT INTO studio_sessions VALUES (?, ?, ?)').run(digest(sessionToken), accountId, now + sessionAge);
      });
      return { location: flow.destination, cookies: [cookie(flowCookie, '', 0), cookie(sessionCookie, sessionToken, sessionAge)] };
    },
    signOut(headers) {
      const token = readCookie(headers, sessionCookie);
      if (token) db.prepare('DELETE FROM studio_sessions WHERE digest = ?').run(digest(token));
      return { location: '/demos', cookies: [cookie(sessionCookie, '', 0)] };
    },
    list() {
      return {
        accounts: db.prepare('SELECT id, email, role, disabled_at AS disabledAt FROM studio_accounts ORDER BY role, email').all(),
        invitations: db.prepare('SELECT email, expires_at AS expiresAt FROM studio_invitations WHERE expires_at > ? ORDER BY email')
          .all(Date.now()),
      };
    },
    name: id => id ? byId.get(id)?.email : undefined,
    invite(value) {
      const email = address(value);
      if (!z.email().max(320).safeParse(email).success) throw new InputError('Enter a valid email address.');
      if (email === ownerEmail || byEmail.get(email)) throw new InputError('That address already has an account.', 409);
      db.prepare(`INSERT INTO studio_invitations VALUES (?, ?) ON CONFLICT(email)
        DO UPDATE SET expires_at = excluded.expires_at`).run(email, Date.now() + inviteAge);
      return { email, link: origin + '/sign-in' };
    },
    cancelInvite(value) {
      db.prepare('DELETE FROM studio_invitations WHERE email = ?').run(address(value));
      return { cancelled: true };
    },
    setDisabled(id, disabled) {
      return writeTransaction(db, () => {
        const account = byId.get(String(id));
        if (account?.role !== 'teammate') throw new InputError('Teammate account not found.', 404);
        db.prepare('UPDATE studio_accounts SET disabled_at = ? WHERE id = ?').run(disabled ? Date.now() : null, account.id);
        if (disabled) db.prepare('DELETE FROM studio_sessions WHERE account = ?').run(account.id);
        return { id: account.id, disabled };
      });
    },
  };
}
