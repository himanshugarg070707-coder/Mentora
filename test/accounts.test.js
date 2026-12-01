import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createApp } from '../server.js';
import { createAgent } from '../lib/agent.js';
import { importPilot } from '../lib/pilot-migration.js';
import { initializePilotQuota } from '../lib/pilot-quota.js';
import { openStudioDatabase } from '../lib/studio-db.js';

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('OpenAuth identities enter the correct lesson workspace and share only the team quota', async t => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'fixture', alg: 'RS256' };
  const encoded = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const grants = new Map();
  const identities = new Map();
  const issuer = await listen(t, createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/.well-known/oauth-authorization-server') {
      return res.end(JSON.stringify({ issuer, jwks_uri: issuer + '/jwks' }));
    }
    if (req.url === '/jwks') return res.end(JSON.stringify({ keys: [jwk] }));
    if (req.url !== '/token') return res.writeHead(404).end('{}');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const form = new URLSearchParams(Buffer.concat(chunks).toString());
    const code = form.get('code');
    const grant = grants.get(code);
    grants.delete(code);
    if (!grant || form.get('redirect_uri') !== 'http://127.0.0.1:3401/auth/callback' ||
      form.get('client_id') !== 'lesson-studio' ||
      createHash('sha256').update(form.get('code_verifier')).digest('base64url') !== grant.challenge) {
      return res.writeHead(400).end('{"error":"invalid_grant"}');
    }
    const token = encoded({ alg: 'RS256', kid: 'fixture' }) + '.' + encoded({
      iss: issuer, aud: grant.audience, exp: Math.floor(Date.now() / 1000) + 90, mode: 'access',
      sub: grant.id, type: 'user', properties: { id: grant.id, email: grant.email, emailVerified: true },
    });
    res.end(JSON.stringify({ access_token: token + '.' + sign('RSA-SHA256', Buffer.from(token), privateKey).toString('base64url') }));
  }));
  const app = createApp({
    filename: ':memory:', secret: 'fixture-owner', creatorOrigin: 'http://127.0.0.1:3401',
    identity: { issuer, ownerEmail: 'owner@example.test' },
    agent: createAgent({ project: '' }), voice: { tts: false, stt: false },
    teamAgent: {
      mode: 'pilot', fileTasks: true, github: false, model: 'gpt-6.1-terra', models: ['gpt-6.1-terra', 'gpt-6-luna'],
      async respond() { return { site: { title: 'Team draft', html: '<title>Team draft</title><main>Lesson</main>', media: {} } }; },
    },
  });
  const studio = await listen(t, app.server);
  t.after(() => app.studio.close());
  const request = (path, options = {}) => fetch(studio + path, { ...options, redirect: 'manual' });
  const authenticate = async (id, email, { audience = 'lesson-studio', status = 303, state } = {}) => {
    const start = await request('/sign-in?next=%2Flibrary');
    assert.equal(start.status, 303);
    const upstream = new URL(start.headers.get('Location'));
    assert.equal(upstream.searchParams.get('redirect_uri'), 'http://127.0.0.1:3401/auth/callback');
    assert.equal(upstream.searchParams.get('code_challenge_method'), 'S256');
    const flow = start.headers.getSetCookie()[0].split(';')[0];
    const code = id + '-fixture';
    if (!identities.has(id)) identities.set(id, randomUUID());
    grants.set(code, { id: identities.get(id), email, audience, challenge: upstream.searchParams.get('code_challenge') });
    const callback = '/auth/callback?' + new URLSearchParams({ code, state: state ?? upstream.searchParams.get('state') });
    const response = await request(callback, { headers: { Cookie: flow } });
    assert.equal(response.status, status);
    if (status !== 303) return;
    assert.equal(response.headers.get('Location'), '/library');
    assert.equal((await request(callback, { headers: { Cookie: flow } })).status, 400);
    return response.headers.getSetCookie().find(cookie => cookie.startsWith('studio-session=')).split(';')[0];
  };
  const op = async (cookie, action, args = {}, status = 200) => {
    const response = await request('/api/' + action, {
      method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(args),
    });
    assert.equal(response.status, status, action);
    return response.json();
  };
  await authenticate('bad-state', 'owner@example.test', { state: 'wrong', status: 400 });
  await authenticate('bad-audience', 'owner@example.test', { audience: 'different-app', status: 401 });
  await authenticate('stranger', 'stranger@example.test', { status: 403 });
  const owner = await authenticate('owner-id', 'owner@example.test');
  assert.equal((await op(owner, 'inviteAccount', { email: 'ALICE@example.test' })).email, 'alice@example.test');
  await op(owner, 'inviteAccount', { email: 'bob@example.test' });
  const alice = await authenticate('alice-id', 'alice@example.test');
  const bob = await authenticate('bob-id', 'bob@example.test');
  await authenticate('alice-second-id', 'alice@example.test', { status: 403 });
  assert.equal((await request('/admin', { headers: { Cookie: alice } })).status, 403);
  assert.equal((await request('/library', { headers: { Cookie: alice } })).status, 200);
  assert.equal((await request('/admin', { headers: { Cookie: owner } })).status, 200);

  const personal = await op(owner, 'create', { minutes: 10 });
  await op(alice, 'inspect', { id: personal.id }, 404);
  const draft = await op(alice, 'create', { minutes: 10 });
  await op(alice, 'message', { id: draft.id, text: 'Teach a test lesson' });
  const { path } = await op(alice, 'preview', { id: draft.id });
  for (const [cookie, status] of [[alice, 200], [bob, 404], [owner, 200]]) {
    assert.equal((await request(path, { headers: { Cookie: cookie } })).status, status);
  }
  assert.deepEqual((await op(bob, 'list')).lessons, []);
  const entries = (await op(owner, 'list')).lessons;
  assert.deepEqual(new Set(entries.map(lesson => lesson.accountLabel)), new Set(['owner@example.test','alice@example.test']));
  await op(bob, 'inspect', { id: draft.id }, 404);
  await op(alice, 'publish', { id: draft.id }, 403);
  await op(alice, 'refillTeamQuota', {}, 403);
  for (const cookie of [bob, alice, bob, alice, bob]) {
    const lesson = await op(cookie, 'create', { minutes: 5 });
    await op(cookie, 'message', { id: lesson.id, text: 'Teach another example' }, cookie === bob &&
      (await op(owner, 'accounts')).requestsRemaining === 0 ? 429 : 200);
  }
  const activity = await op(owner, 'accounts');
  assert.equal(activity.requestsRemaining, 0);
  assert.equal(activity.activity.filter(event => event.action === 'request').length, 5);
  assert.ok(activity.activity.some(event => event.account === 'bob@example.test'));
  assert.equal((await op(owner, 'refillTeamQuota')).requestsRemaining, 5);
  await op(owner, 'setAccountAccess', { id: activity.accounts.find(account => account.email === 'alice@example.test').id, disabled: true });
  assert.equal((await request('/api/config', { headers: { Cookie: alice } })).status, 401);
  await authenticate('alice-id', 'alice@example.test', { status: 403 });
  assert.equal((await request('/sign-out', { method: 'POST', headers: { Cookie: bob } })).status, 303);
  assert.equal((await request('/api/config', { headers: { Cookie: bob } })).status, 401);
});

test('the legacy pilot import retains lesson IDs, assets and quota and can safely run twice', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'studio-import-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const owner = join(directory, 'owner.sqlite');
  const pilot = join(directory, 'pilot.sqlite');
  openStudioDatabase(owner).close();
  const old = openStudioDatabase(pilot, { legacyPilot: true });
  initializePilotQuota(old);
  old.exec('UPDATE pilot_quota SET remaining = 0');
  old.prepare('INSERT INTO lessons (id, slug, state) VALUES (?, ?, ?)')
    .run('legacy-1', 'slug', JSON.stringify({ brief: { autoPublish: false }, published: null }));
  old.prepare('INSERT INTO media VALUES (?, ?, ?, ?)').run('legacy-1', 'revision', 'video', Buffer.from('asset'));
  old.close();
  assert.deepEqual(importPilot(owner, pilot), { imported: true, lessons: 1, media: 1, requestsRemaining: 0 });
  assert.deepEqual(importPilot(owner, pilot), { imported: false, requestsRemaining: 0 });
  const db = new DatabaseSync(owner);
  const saved = db.prepare('SELECT id, workspace, created_by FROM lessons').get();
  assert.equal(saved.id, 'legacy-1');
  assert.equal(saved.workspace, 'pilot');
  assert.equal(saved.created_by, null);
  assert.equal(Buffer.from(db.prepare('SELECT data FROM media').get().data).toString(), 'asset');
  db.close();
});
