import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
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

test('changes only the authenticated account password, keeps current session, and invalidates other sessions', async (t) => {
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
  assert.deepEqual(sessionDelete.params, [account.id, 'current-session']);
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
