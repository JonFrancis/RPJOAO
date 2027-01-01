import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createLoginRateLimiters } from '../src/login-rate-limits.js';

async function createLoginTestServer(t, options) {
  const app = express();
  app.use(express.json());
  const limits = createLoginRateLimiters(options);

  app.post('/login', limits.coarse, limits.account, (req, res) => {
    if (typeof req.body?.username !== 'string' || !req.body.username.trim()) {
      return res.status(400).json({ error: { code: 'invalid_input' } });
    }
    return res.sendStatus(req.body.password === 'correct' ? 200 : 401);
  });

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));

  const address = server.address();
  return `http://127.0.0.1:${address.port}/login`;
}

async function postLogin(url, body) {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('limits failures per normalized account without blocking a different player', async (t) => {
  const url = await createLoginTestServer(t, { windowMs: 60_000, accountLimit: 2, coarseLimit: 20 });

  assert.equal((await postLogin(url, { username: 'Alice', password: 'bad' })).status, 401);
  assert.equal((await postLogin(url, { username: 'ALICE', password: 'correct' })).status, 200);
  assert.equal((await postLogin(url, { username: ' alice ', password: 'bad' })).status, 401);
  assert.equal((await postLogin(url, { username: 'ALICE', password: 'bad' })).status, 429);
  assert.equal((await postLogin(url, { username: 'bob', password: 'bad' })).status, 401);
});

test('missing and malformed usernames still count against the coarse proxy guard', async (t) => {
  const url = await createLoginTestServer(t, { windowMs: 60_000, accountLimit: 1, coarseLimit: 2 });

  assert.equal((await postLogin(url, { password: 'bad' })).status, 400);
  assert.equal((await postLogin(url, { username: 7, password: 'bad' })).status, 400);
  assert.equal((await postLogin(url, { password: 'bad' })).status, 429);
});
