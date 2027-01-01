import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import session from 'express-session';
import { pool } from '../src/db.js';
import { hashPassword, verifyPassword } from '../src/security.js';
import { profileRouter } from '../src/routes/profile.js';

const account = { id: 'account-1', username: 'mestre', displayName: 'Mestre', role: 'ADMIN', theme: 'dark' };
const oldHash = await hashPassword('senha-antiga');

async function runRequest(t, { currentPassword, newPassword, authenticated = true, storedHash = oldHash }) {
  const calls = [];
  let passwordHash = storedHash;
  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return { rows: [], rowCount: 0 };
      if (sql.includes('SELECT password_hash AS')) return { rows: [{ passwordHash }] };
      if (sql.startsWith('UPDATE users')) {
        passwordHash = params[1];
        return { rows: [{ ...account }] };
      }
      if (sql.startsWith('DELETE FROM web_sessions')) return { rows: [], rowCount: 1 };
      throw new Error('Unexpected query in password-change test: ' + sql);
    },
    release() { calls.push({ sql: 'RELEASE', params: [] }); },
  };
  const originalConnect = pool.connect;
  pool.connect = async () => client;
  t.after(() => { pool.connect = originalConnect; });

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    if (authenticated) {
      req.user = account;
      req.sessionID = 'current-session';
      req.session = {
        userId: account.id,
        regenerate(callback) {
          calls.push({ sql: 'SESSION_REGENERATE', params: [] });
          req.sessionID = 'rotated-session';
          this.userId = undefined;
          callback(null);
        },
        save(callback) {
          calls.push({ sql: 'SESSION_SAVE', params: [] });
          callback(null);
        },
      };
    }
    next();
  });
  app.use('/api/profile', profileRouter);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: { code: error.code || 'internal_error', message: error.message } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  const response = await fetch('http://127.0.0.1:' + address.port + '/api/profile/password', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  return { response, calls, getStoredHash: () => passwordHash };
}

test('changes the password and rotates the authenticated session', async (t) => {
  const { response, calls, getStoredHash } = await runRequest(t, {
    currentPassword: 'senha-antiga',
    newPassword: '5678',
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.user.id, account.id);
  assert.equal(body.user.username, account.username);
  assert.equal('passwordHash' in body.user, false);
  assert.equal('password_hash' in body.user, false);
  assert.ok(await verifyPassword('5678', getStoredHash()));
  assert.equal(await verifyPassword('senha-antiga', getStoredHash()), false);
  const sessionDelete = calls.find(({ sql }) => sql.startsWith('DELETE FROM web_sessions'));
  assert.deepEqual(sessionDelete.params, [account.id]);
  assert.ok(calls.some(({ sql }) => sql === 'SESSION_REGENERATE'));
  assert.ok(calls.some(({ sql }) => sql === 'SESSION_SAVE'));
  assert.ok(calls.some(({ sql }) => sql === 'COMMIT'));
  assert.ok(calls.some(({ sql }) => sql === 'RELEASE'));
});

test('rejects a wrong current password without updating or deleting sessions', async (t) => {
  const { response, calls, getStoredHash } = await runRequest(t, {
    currentPassword: 'errada',
    newPassword: '5678',
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, 'invalid_credentials');
  assert.equal(getStoredHash(), oldHash);
  assert.ok(calls.some(({ sql }) => sql === 'ROLLBACK'));
  assert.ok(!calls.some(({ sql }) => sql.startsWith('UPDATE users')));
  assert.ok(!calls.some(({ sql }) => sql.startsWith('DELETE FROM web_sessions')));
});

test('rejects a new password shorter than four characters', async (t) => {
  const { response, calls } = await runRequest(t, {
    currentPassword: 'senha-antiga',
    newPassword: '123',
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'invalid_input');
  assert.deepEqual(calls, []);
});

test('rejects unauthenticated password changes', async (t) => {
  const { response, calls } = await runRequest(t, {
    currentPassword: 'senha-antiga',
    newPassword: '5678',
    authenticated: false,
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, 'unauthenticated');
  assert.deepEqual(calls, []);
});


test('password change invalidates the old session cookie and preserves the user in a new session', async (t) => {
  const calls = [];
  let passwordHash = oldHash;
  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return { rows: [], rowCount: 0 };
      if (sql.includes('SELECT password_hash AS')) return { rows: [{ passwordHash }] };
      if (sql.startsWith('UPDATE users')) {
        passwordHash = params[1];
        return { rows: [{ ...account }] };
      }
      if (sql.startsWith('DELETE FROM web_sessions')) return { rows: [], rowCount: 1 };
      throw new Error('Unexpected query in real-session rotation test: ' + sql);
    },
    release() {},
  };
  const originalConnect = pool.connect;
  pool.connect = async () => client;
  t.after(() => { pool.connect = originalConnect; });

  const store = new session.MemoryStore();
  const app = express();
  app.use(express.json());
  app.use(session({
    name: 'test.rpjoao.sid',
    secret: 'unit-test-session-secret-long-enough-for-express-session',
    store,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', secure: false, path: '/' },
  }));
  app.use((req, res, next) => {
    if (req.session?.userId === account.id) req.user = account;
    next();
  });
  app.post('/seed', (req, res) => {
    req.session.userId = account.id;
    res.status(204).end();
  });
  app.get('/session-user', (req, res) => res.json({ userId: req.session?.userId ?? null }));
  app.use('/api/profile', profileRouter);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: { code: error.code || 'internal_error', message: error.message } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const baseUrl = 'http://127.0.0.1:' + server.address().port;

  const seeded = await fetch(baseUrl + '/seed', { method: 'POST' });
  assert.equal(seeded.status, 204);
  const oldCookie = seeded.headers.get('set-cookie')?.split(';', 1)[0];
  assert.ok(oldCookie);

  const changed = await fetch(baseUrl + '/api/profile/password', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: oldCookie },
    body: JSON.stringify({ currentPassword: 'senha-antiga', newPassword: '8765' }),
  });
  assert.equal(changed.status, 200);
  const newCookie = changed.headers.get('set-cookie')?.split(';', 1)[0];
  assert.ok(newCookie);
  assert.notEqual(newCookie, oldCookie);

  const oldSessionResponse = await fetch(baseUrl + '/session-user', { headers: { cookie: oldCookie } });
  assert.deepEqual(await oldSessionResponse.json(), { userId: null });
  const newSessionResponse = await fetch(baseUrl + '/session-user', { headers: { cookie: newCookie } });
  assert.deepEqual(await newSessionResponse.json(), { userId: account.id });
  assert.ok(calls.some(({ sql, params }) => sql.startsWith('DELETE FROM web_sessions') && params[0] === account.id));
});
