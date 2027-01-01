import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { after, test } from 'node:test';
import express from 'express';
import os from 'node:os';
import path from 'node:path';
import { pool } from '../src/db.js';
import { campaignsRouter } from '../src/routes/campaigns.js';
import { sessionsRouter } from '../src/routes/sessions.js';
import { rollsRouter } from '../src/routes/rolls.js';

const previousUploadDir = process.env.UPLOAD_DIR;
const testUploadDir = await mkdtemp(path.join(os.tmpdir(), 'rpjoao-shares-test-'));
process.env.UPLOAD_DIR = testUploadDir;
const { sharesRouter, removeUploadedShareImage } = await import('../src/routes/shares.js');
if (previousUploadDir === undefined) delete process.env.UPLOAD_DIR;
else process.env.UPLOAD_DIR = previousUploadDir;
after(() => rm(testUploadDir, { recursive: true, force: true }));

const campaign = {
  id: 'campaign-1',
  ownerId: 'owner-1',
  name: 'Mesa de teste',
  description: '',
  systemId: 'dnd-2024',
  systemName: 'D&D 2024',
  providerKey: 'dnd-2024',
  minimumAbilityScore: null,
  createdAt: '2027-01-01T00:00:00.000Z',
  memberRole: 'GM',
};
const gm = { id: 'gm-1', username: 'mestre', displayName: 'Mestre', role: 'GM' };

async function runRequest(t, router, mockQuery, pathName, options = {}, mountPath = '/api') {
  const originalQuery = pool.query;
  const originalConnect = pool.connect;
  pool.query = mockQuery;
  pool.connect = async () => ({
    query: async (sql, params) => {
      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return { rows: [], rowCount: 0 };
      return mockQuery(sql, params);
    },
    release() {},
  });
  t.after(() => {
    pool.query = originalQuery;
    pool.connect = originalConnect;
  });

  const app = express();
  app.use((req, res, next) => { req.user = gm; next(); });
  app.use(express.json());
  app.use(mountPath, router);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ code: error.code || 'internal_error' }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const address = server.address();
  return fetch('http://127.0.0.1:' + address.port + pathName, options);
}

function campaignAccessResult(role = 'GM') {
  return { rows: [{ ...campaign, memberRole: role }], rowCount: 1 };
}

test('session pause stores and returns the clock state for authorized campaign managers', async (t) => {
  const calls = [];
  const response = await runRequest(t, sessionsRouter, async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes('FROM campaigns c')) return campaignAccessResult();
    if (sql.includes('UPDATE campaign_sessions SET paused_at = now()')) {
      return { rows: [{
        id: 'session-1', campaignId: campaign.id, startedAt: '2027-01-01T00:00:00.000Z',
        endedAt: null, pausedAt: '2027-01-01T00:20:00.000Z', pausedSeconds: 0,
        status: 'active', startedBy: gm.id,
      }], rowCount: 1 };
    }
    if (sql.includes('FROM users WHERE id = $1')) return { rows: [{ id: gm.id, display_name: gm.displayName }], rowCount: 1 };
    throw new Error('Unexpected query in session pause test');
  }, '/api/campaigns/campaign-1/sessions/session-1/pause', { method: 'POST' });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.session.pausedAt, '2027-01-01T00:20:00.000Z');
  assert.equal(body.session.pausedSeconds, 0);
  assert.equal(body.session.createdBy.displayName, gm.displayName);
  assert.ok(calls.some(({ sql }) => sql.includes('UPDATE campaign_sessions SET paused_at = now()')));
});

test('session resume accumulates the paused interval for authorized campaign managers', async (t) => {
  const calls = [];
  const response = await runRequest(t, sessionsRouter, async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes('FROM campaigns c')) return campaignAccessResult();
    if (sql.includes('UPDATE campaign_sessions SET paused_seconds = paused_seconds +')) {
      return { rows: [{
        id: 'session-1', campaignId: campaign.id, startedAt: '2027-01-01T00:00:00.000Z',
        endedAt: null, pausedAt: null, pausedSeconds: 240, status: 'active', startedBy: gm.id,
      }], rowCount: 1 };
    }
    if (sql.includes('FROM users WHERE id = $1')) return { rows: [{ id: gm.id, display_name: gm.displayName }], rowCount: 1 };
    throw new Error('Unexpected query in session resume test');
  }, '/api/campaigns/campaign-1/sessions/session-1/resume', { method: 'POST' });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.session.pausedAt, null);
  assert.equal(body.session.pausedSeconds, 240);
  assert.ok(calls.some(({ sql }) => sql.includes('UPDATE campaign_sessions SET paused_seconds = paused_seconds +')));
});

test('GM can delete a shared scene without an image', async (t) => {
  let deleted = false;
  const response = await runRequest(t, sharesRouter, async (sql) => {
    if (sql.includes('FROM campaigns c')) return campaignAccessResult();
    if (sql.startsWith('SELECT image_filename')) return { rows: [{ imageFilename: null }], rowCount: 1 };
    if (sql.startsWith('DELETE FROM shared_posts')) {
      deleted = true;
      return { rows: [{ id: 'share-1' }], rowCount: 1 };
    }
    throw new Error('Unexpected query in shared scene delete test');
  }, '/api/campaigns/campaign-1/shares/share-1', { method: 'DELETE' });

  assert.equal(response.status, 204);
  assert.equal(deleted, true);
});

test('GM can delete an uploaded image with its shared scene', async (t) => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/gawAAAAASUVORK5CYII=', 'base64');
  const form = new FormData();
  form.append('text', 'Cena ilustrada');
  form.append('image', new Blob([png], { type: 'image/png' }), 'scene.png');
  let imageFilename = null;
  const createResponse = await runRequest(t, sharesRouter, async (sql, params) => {
    if (sql.includes('FROM campaigns c')) return campaignAccessResult();
    if (sql.startsWith('INSERT INTO shared_posts')) {
      imageFilename = params[3];
      return { rows: [{
        id: 'share-image-1', campaignId: campaign.id, text: params[2],
        imageFilename, createdBy: gm.id, createdAt: '2027-01-01T00:00:00.000Z',
      }], rowCount: 1 };
    }
    throw new Error('Unexpected query in image upload test');
  }, '/api/campaigns/campaign-1/shares', { method: 'POST', body: form });

  assert.equal(createResponse.status, 201);
  assert.ok(imageFilename);
  const filePath = path.join(testUploadDir, imageFilename);
  assert.deepEqual(await readFile(filePath), png);

  const deleteResponse = await runRequest(t, sharesRouter, async (sql, params) => {
    if (sql.includes('FROM campaigns c')) return campaignAccessResult();
    if (sql.startsWith('SELECT image_filename')) return { rows: [{ imageFilename }], rowCount: 1 };
    if (sql.startsWith('DELETE FROM shared_posts')) return { rows: [{ id: 'share-image-1' }], rowCount: 1 };
    throw new Error('Unexpected query in uploaded image delete test');
  }, '/api/campaigns/campaign-1/shares/share-image-1', { method: 'DELETE' });

  assert.equal(deleteResponse.status, 204);
  await assert.rejects(access(filePath), { code: 'ENOENT' });
});

test('image cleanup errors leave the uploaded file in place and report failure', async () => {
  const fileName = '11111111-1111-1111-1111-111111111111.png';
  const filePath = path.join(testUploadDir, fileName);
  await writeFile(filePath, Buffer.from('PNG fixture'));
  await assert.rejects(
    removeUploadedShareImage(fileName, {
      removeFile: async () => { const error = new Error('permission denied'); error.code = 'EACCES'; throw error; },
    }),
    (error) => error.status === 500 && error.code === 'image_cleanup_failed'
  );
  await access(filePath);
});

test('a roll waits for a locked session row and is rejected if pause won the race', async (t) => {
  const calls = [];
  const response = await runRequest(t, rollsRouter, async (sql) => {
    calls.push(sql);
    if (sql.includes('FROM campaigns c')) return campaignAccessResult();
    if (sql.includes('FROM campaign_sessions') && sql.includes('FOR UPDATE')) {
      return { rows: [{ id: 'session-1', pausedAt: '2027-01-01T00:20:00.000Z' }], rowCount: 1 };
    }
    throw new Error('A paused roll must stop before sequence allocation or insert');
  }, '/api/campaigns/campaign-1/rolls', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ expression: '1d20', reason: 'Teste', visibility: 'public', mode: 'normal' }),
  });

  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, 'session_paused');
  assert.ok(calls.some((sql) => sql.includes('FROM campaign_sessions') && sql.includes('FOR UPDATE')));
  assert.ok(!calls.some((sql) => sql.startsWith('INSERT INTO campaign_rolls')));
});

test('a session event locks the row and is rejected if pause won the race', async (t) => {
  const calls = [];
  const response = await runRequest(t, sessionsRouter, async (sql) => {
    calls.push(sql);
    if (sql.includes('FROM campaigns c')) return campaignAccessResult();
    if (sql.includes('FROM campaign_sessions') && sql.includes('FOR UPDATE')) {
      return { rows: [{ id: 'session-1', endedAt: null, pausedAt: '2027-01-01T00:20:00.000Z' }], rowCount: 1 };
    }
    throw new Error('A paused event must stop before insert');
  }, '/api/campaigns/campaign-1/sessions/session-1/events', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind: 'note', text: 'Cena de teste' }),
  });

  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, 'session_paused');
  assert.ok(calls.some((sql) => sql.includes('FROM campaign_sessions') && sql.includes('FOR UPDATE')));
  assert.ok(!calls.some((sql) => sql.startsWith('INSERT INTO session_events')));
});

test('GM can remove a participant from a campaign', async (t) => {
  let removedUserId = null;
  const response = await runRequest(t, campaignsRouter, async (sql, params) => {
    if (sql.includes('FROM campaigns c')) return campaignAccessResult();
    if (sql.startsWith('DELETE FROM campaign_members')) {
      removedUserId = params[1];
      return { rows: [{ user_id: params[1] }], rowCount: 1 };
    }
    throw new Error('Unexpected query in member removal test');
  }, '/api/campaigns/campaign-1/members/player-1', { method: 'DELETE' }, '/api/campaigns');

  assert.equal(response.status, 204);
  assert.equal(removedUserId, 'player-1');
});
