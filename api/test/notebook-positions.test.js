import assert from 'node:assert/strict';
import test from 'node:test';
import { runTransaction } from '../src/db.js';
import { updateNotebookCardPositions } from '../src/notebook-service.js';

const characterId = '10000000-0000-4000-8000-000000000001';
const ownerId = '20000000-0000-4000-8000-000000000001';
const firstId = '30000000-0000-4000-8000-000000000001';
const secondId = '30000000-0000-4000-8000-000000000002';

function note(id, x, y, kind = 'card', charId = characterId, userId = ownerId) {
  return { id, characterId: charId, ownerId: userId, kind, title: id, content: '', sortOrder: 0, x, y };
}

function fakePool(initialNotes, failOnUpdate = null) {
  let persisted = new Map(initialNotes.map((item) => [item.id, { ...item }]));
  let staged = null;
  let updates = 0;
  let rollbacks = 0;
  let commits = 0;
  let released = false;
  const client = {
    async query(sql, params = []) {
      const statement = sql.trim();
      if (statement === 'BEGIN') {
        staged = new Map([...persisted].map(([id, item]) => [id, { ...item }]));
        return { rows: [] };
      }
      if (statement === 'COMMIT') {
        persisted = staged;
        staged = null;
        commits += 1;
        return { rows: [] };
      }
      if (statement === 'ROLLBACK') {
        staged = null;
        rollbacks += 1;
        return { rows: [] };
      }
      if (statement.startsWith('SELECT id, kind')) {
        const [ids, selectedCharacterId, selectedOwnerId] = params;
        return {
          rows: ids
            .map((id) => staged.get(id))
            .filter((item) => item && item.characterId === selectedCharacterId && item.ownerId === selectedOwnerId)
            .map(({ id, kind }) => ({ id, kind })),
        };
      }
      if (statement.startsWith('UPDATE character_notebook_items')) {
        updates += 1;
        if (updates === failOnUpdate) throw new Error('injected second update failure');
        const [id, selectedCharacterId, selectedOwnerId, x, y] = params;
        const current = staged.get(id);
        if (!current || current.characterId !== selectedCharacterId || current.ownerId !== selectedOwnerId || current.kind !== 'card') {
          return { rows: [] };
        }
        const updated = { ...current, x, y };
        staged.set(id, updated);
        return { rows: [updated] };
      }
      throw new Error('Unexpected SQL in test client: ' + statement);
    },
    release() { released = true; },
  };
  return {
    pool: { connect: async () => client },
    get persisted() { return [...persisted.values()].map((item) => ({ ...item })); },
    get updates() { return updates; },
    get rollbacks() { return rollbacks; },
    get commits() { return commits; },
    get released() { return released; },
  };
}

test('atomic card swap rolls back both positions if the second update fails', async () => {
  const initial = [note(firstId, 10, 20), note(secondId, 40, 50)];
  const database = fakePool(initial, 2);

  await assert.rejects(
    runTransaction(database.pool, (client) => updateNotebookCardPositions(client, {
      characterId,
      ownerId,
      positions: [{ id: firstId, x: 40, y: 50 }, { id: secondId, x: 10, y: 20 }],
    })),
    /injected second update failure/,
  );

  assert.equal(database.updates, 2);
  assert.equal(database.rollbacks, 1);
  assert.equal(database.commits, 0);
  assert.equal(database.released, true);
  assert.deepEqual(database.persisted, initial, 'the first staged update must not survive the rollback');
});

test('atomic card swap commits both new positions after both updates succeed', async () => {
  const initial = [note(firstId, 10, 20), note(secondId, 40, 50)];
  const database = fakePool(initial);

  const updated = await runTransaction(database.pool, (client) => updateNotebookCardPositions(client, {
    characterId,
    ownerId,
    positions: [{ id: firstId, x: 40, y: 50 }, { id: secondId, x: 10, y: 20 }],
  }));

  assert.equal(database.commits, 1);
  assert.equal(database.rollbacks, 0);
  assert.deepEqual(updated.map(({ id, x, y }) => ({ id, x, y })), [
    { id: firstId, x: 40, y: 50 },
    { id: secondId, x: 10, y: 20 },
  ]);
  assert.deepEqual(database.persisted.map(({ id, x, y }) => ({ id, x, y })), updated.map(({ id, x, y }) => ({ id, x, y })));
});

test('atomic position batch rejects duplicate IDs before any update', async () => {
  const database = fakePool([note(firstId, 10, 20)]);

  await assert.rejects(
    runTransaction(database.pool, (client) => updateNotebookCardPositions(client, {
      characterId,
      ownerId,
      positions: [{ id: firstId, x: 1, y: 2 }, { id: firstId, x: 3, y: 4 }],
    })),
    (error) => error.status === 400,
  );

  assert.equal(database.updates, 0);
  assert.equal(database.rollbacks, 1);
});

test('atomic position batch rejects a card from another character', async () => {
  const foreign = note(secondId, 40, 50, 'card', '10000000-0000-4000-8000-000000000002', ownerId);
  const database = fakePool([note(firstId, 10, 20), foreign]);

  await assert.rejects(
    runTransaction(database.pool, (client) => updateNotebookCardPositions(client, {
      characterId,
      ownerId,
      positions: [{ id: firstId, x: 1, y: 2 }, { id: secondId, x: 3, y: 4 }],
    })),
    (error) => error.status === 404,
  );

  assert.equal(database.updates, 0);
  assert.equal(database.rollbacks, 1);
});

test('atomic position batch rejects a card owned by someone else on the same character', async () => {
  const otherOwnerId = '20000000-0000-4000-8000-000000000002';
  const foreign = note(secondId, 40, 50, 'card', characterId, otherOwnerId);
  const database = fakePool([note(firstId, 10, 20), foreign]);

  await assert.rejects(
    runTransaction(database.pool, (client) => updateNotebookCardPositions(client, {
      characterId,
      ownerId,
      positions: [{ id: firstId, x: 1, y: 2 }, { id: secondId, x: 3, y: 4 }],
    })),
    (error) => error.status === 404,
  );

  assert.equal(database.updates, 0);
  assert.equal(database.rollbacks, 1);
});

test('atomic position batch rejects notebook pages', async () => {
  const database = fakePool([note(firstId, 10, 20), note(secondId, 40, 50, 'page')]);

  await assert.rejects(
    runTransaction(database.pool, (client) => updateNotebookCardPositions(client, {
      characterId,
      ownerId,
      positions: [{ id: firstId, x: 1, y: 2 }, { id: secondId, x: 3, y: 4 }],
    })),
    (error) => error.status === 400,
  );

  assert.equal(database.updates, 0);
  assert.equal(database.rollbacks, 1);
});
