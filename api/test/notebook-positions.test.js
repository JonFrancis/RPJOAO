import assert from 'node:assert/strict';
import test from 'node:test';
import { runTransaction } from '../src/db.js';
import { createNotebookItem, updateNotebookCardPositions } from '../src/notebook-service.js';

const characterId = '10000000-0000-4000-8000-000000000001';
const otherCharacterId = '10000000-0000-4000-8000-000000000002';
const ownerId = '20000000-0000-4000-8000-000000000001';
const otherOwnerId = '20000000-0000-4000-8000-000000000002';
const firstId = '30000000-0000-4000-8000-000000000001';
const secondId = '30000000-0000-4000-8000-000000000002';
const thirdId = '30000000-0000-4000-8000-000000000003';

function note(id, x, y, kind = 'card', charId = characterId, userId = ownerId) {
  return { id, characterId: charId, ownerId: userId, kind, title: id, content: '', sortOrder: 0, x, y };
}

function snapshot(items) {
  return items.filter((item) => item.characterId === characterId && item.ownerId === ownerId && item.kind === 'card')
    .map(({ id, x, y }) => ({ id, x, y }));
}

function fakePool(initialNotes, failOnUpdate = null) {
  let persisted = new Map(initialNotes.map((item) => [item.id, { ...item }]));
  let staged = null;
  let updates = 0;
  let insertions = 0;
  let rollbacks = 0;
  let commits = 0;
  let released = false;
  const client = {
    async query(sql, params = []) {
      const statement = sql.trim().replace(/\s+/g, ' ');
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
      if (statement.startsWith('SELECT id FROM characters')) {
        const [selectedCharacterId, selectedOwnerId] = params;
        return {
          rows: [...staged.values()].some((item) => item.characterId === selectedCharacterId && item.ownerId === selectedOwnerId)
            ? [{ id: selectedCharacterId }]
            : [],
        };
      }
      if (statement.startsWith('SELECT id, kind, x, y FROM character_notebook_items')) {
        const [selectedCharacterId, selectedOwnerId] = params;
        return {
          rows: [...staged.values()]
            .filter((item) => item.characterId === selectedCharacterId && item.ownerId === selectedOwnerId)
            .map(({ id, kind, x, y }) => ({ id, kind, x, y })),
        };
      }
      if (statement.startsWith('INSERT INTO character_notebook_items')) {
        insertions += 1;
        const [selectedCharacterId, selectedOwnerId, kind, title, content, sortOrder, x, y] = params;
        const id = '40000000-0000-4000-8000-' + String(insertions).padStart(12, '0');
        const created = note(id, x, y, kind, selectedCharacterId, selectedOwnerId);
        created.title = title;
        created.content = content;
        created.sortOrder = sortOrder;
        staged.set(id, created);
        return { rows: [created] };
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
    get insertions() { return insertions; },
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
      expectedPositions: snapshot(initial),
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
    expectedPositions: snapshot(initial),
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

test('full snapshot rejects stale second swap before any writes and preserves unique slots', async () => {
  const initial = [note(firstId, 0, 0), note(secondId, 10, 0), note(thirdId, 20, 0)];
  const staleSnapshot = snapshot(initial);
  const database = fakePool(initial);

  await runTransaction(database.pool, (client) => updateNotebookCardPositions(client, {
    characterId,
    ownerId,
    expectedPositions: staleSnapshot,
    positions: [{ id: firstId, x: 10, y: 0 }, { id: secondId, x: 0, y: 0 }],
  }));

  await assert.rejects(
    runTransaction(database.pool, (client) => updateNotebookCardPositions(client, {
      characterId,
      ownerId,
      expectedPositions: staleSnapshot,
      positions: [{ id: secondId, x: 20, y: 0 }, { id: thirdId, x: 10, y: 0 }],
    })),
    (error) => error.status === 409 && error.code === 'notebook_positions_conflict',
  );

  assert.equal(database.updates, 2, 'the stale request performs no updates');
  assert.equal(database.commits, 1);
  assert.equal(database.rollbacks, 1);
  const finalCards = database.persisted.filter((item) => item.kind === 'card');
  assert.deepEqual(finalCards.map(({ id, x, y }) => ({ id, x, y })), [
    { id: firstId, x: 10, y: 0 },
    { id: secondId, x: 0, y: 0 },
    { id: thirdId, x: 20, y: 0 },
  ]);
  assert.equal(new Set(finalCards.map(({ x, y }) => JSON.stringify([x, y]))).size, finalCards.length);
});

test('snapshot detects card add or delete from another tab', async () => {
  const initial = [note(firstId, 0, 0), note(secondId, 10, 0), note(thirdId, 20, 0)];
  const database = fakePool(initial);

  await assert.rejects(
    runTransaction(database.pool, (client) => updateNotebookCardPositions(client, {
      characterId,
      ownerId,
      expectedPositions: snapshot(initial).slice(0, 2),
      positions: [{ id: firstId, x: 10, y: 0 }, { id: secondId, x: 0, y: 0 }],
    })),
    (error) => error.status === 409,
  );

  assert.equal(database.updates, 0);
});

test('snapshot preserves raw null positions from legacy cards', async () => {
  const initial = [note(firstId, null, null), note(secondId, 40, 50)];
  const database = fakePool(initial);

  const updated = await runTransaction(database.pool, (client) => updateNotebookCardPositions(client, {
    characterId,
    ownerId,
    expectedPositions: snapshot(initial),
    positions: [{ id: firstId, x: 40, y: 50 }, { id: secondId, x: 20, y: 30 }],
  }));

  assert.equal(database.commits, 1);
  assert.deepEqual(updated.map(({ id, x, y }) => ({ id, x, y })), [
    { id: firstId, x: 40, y: 50 },
    { id: secondId, x: 20, y: 30 },
  ]);
});

test('first card creation accepts an empty snapshot and integer coordinates', async () => {
  const initial = [note(firstId, 0, 0, 'page')];
  const database = fakePool(initial);

  const created = await runTransaction(database.pool, (client) => createNotebookItem(client, {
    characterId,
    ownerId,
    kind: 'card',
    title: 'First card',
    content: '',
    sortOrder: 0,
    x: 2,
    y: 1,
    expectedPositions: [],
    reflowPositions: [],
  }));

  assert.equal(database.insertions, 1);
  assert.equal(database.commits, 1);
  assert.deepEqual({ kind: created.item.kind, x: created.item.x, y: created.item.y }, { kind: 'card', x: 2, y: 1 });
  assert.deepEqual(created.items, []);
});

test('card creation rejects fractional coordinates before insert', async () => {
  const initial = [note(firstId, 0, 0, 'page')];
  const database = fakePool(initial);

  await assert.rejects(
    runTransaction(database.pool, (client) => createNotebookItem(client, {
      characterId,
      ownerId,
      kind: 'card',
      title: 'First card',
      content: '',
      sortOrder: 0,
      x: 2.2857142857,
      y: 1,
      expectedPositions: [],
      reflowPositions: [],
    })),
    (error) => error.status === 400,
  );

  assert.equal(database.insertions, 0);
  assert.equal(database.rollbacks, 1);
});

test('stale card creation rejects a slot another tab occupied after moving C', async () => {
  const initial = [note(firstId, 0, 0), note(secondId, 10, 0), note(thirdId, 20, 0)];
  const staleSnapshot = snapshot(initial);
  const database = fakePool(initial);

  await runTransaction(database.pool, (client) => updateNotebookCardPositions(client, {
    characterId,
    ownerId,
    expectedPositions: staleSnapshot,
    positions: [{ id: thirdId, x: 40, y: 0 }],
  }));

  await assert.rejects(
    runTransaction(database.pool, (client) => createNotebookItem(client, {
      characterId,
      ownerId,
      kind: 'card',
      title: 'New card',
      content: '',
      sortOrder: 3,
      x: 40,
      y: 0,
      expectedPositions: staleSnapshot,
      reflowPositions: initial.map(({ id, x, y }) => ({ id, x, y })),
    })),
    (error) => error.status === 409 && error.code === 'notebook_positions_conflict',
  );

  assert.equal(database.insertions, 0, 'stale create must not insert a colliding card');
  assert.equal(database.rollbacks, 1);
  const cards = database.persisted.filter((item) => item.kind === 'card');
  assert.deepEqual(cards.map(({ id, x, y }) => ({ id, x, y })), [
    { id: firstId, x: 0, y: 0 },
    { id: secondId, x: 10, y: 0 },
    { id: thirdId, x: 40, y: 0 },
  ]);
});

test('card creation rejects an occupied target even with a current snapshot', async () => {
  const initial = [note(firstId, 0, 0), note(secondId, 10, 0)];
  const database = fakePool(initial);

  await assert.rejects(
    runTransaction(database.pool, (client) => createNotebookItem(client, {
      characterId,
      ownerId,
      kind: 'card',
      title: 'New card',
      content: '',
      sortOrder: 2,
      x: 10,
      y: 0,
      expectedPositions: snapshot(initial),
      reflowPositions: snapshot(initial),
    })),
    (error) => error.status === 409 && error.code === 'notebook_positions_conflict',
  );

  assert.equal(database.insertions, 0);
  assert.equal(database.rollbacks, 1);
});

test('delete-and-create reflow moves a raw occupied slot before inserting', async () => {
  const initial = [
    note(firstId, 0, 0),
    note(secondId, 0, 0),
    note(thirdId, 40, 60),
    note('30000000-0000-4000-8000-000000000004', 1, 68),
  ];
  const database = fakePool(initial);
  const target = { x: 1, y: 68 };
  const reflowPositions = [
    { id: firstId, x: 1, y: 1 },
    { id: secondId, x: 50, y: 1 },
    { id: thirdId, x: 1, y: 35 },
    { id: '30000000-0000-4000-8000-000000000004', x: 50, y: 35 },
  ];
  assert.equal(initial.some((item) => item.x === target.x && item.y === target.y), true);

  const created = await runTransaction(database.pool, (client) => createNotebookItem(client, {
    characterId,
    ownerId,
    kind: 'card',
    title: 'Fifth card',
    content: '',
    sortOrder: 4,
    ...target,
    expectedPositions: snapshot(initial),
    reflowPositions,
  }));

  assert.equal(database.commits, 1);
  assert.equal(database.insertions, 1);
  assert.equal(database.updates, 4);
  assert.equal(created.items.length, 4);
  const cards = database.persisted.filter((item) => item.kind === 'card');
  const destinations = cards.map(({ x, y }) => JSON.stringify([x, y]));
  assert.equal(new Set(destinations).size, cards.length);
  assert.deepEqual(created.item && { x: created.item.x, y: created.item.y }, target);
});

test('batch rejects duplicate target slots between moving cards', async () => {
  const initial = [note(firstId, 0, 0), note(secondId, 10, 0)];
  const database = fakePool(initial);

  await assert.rejects(
    runTransaction(database.pool, (client) => updateNotebookCardPositions(client, {
      characterId,
      ownerId,
      expectedPositions: snapshot(initial),
      positions: [{ id: firstId, x: 50, y: 50 }, { id: secondId, x: 50, y: 50 }],
    })),
    (error) => error.status === 400,
  );

  assert.equal(database.updates, 0);
  assert.equal(database.rollbacks, 1);
});

test('atomic position batch rejects duplicate IDs before any update', async () => {
  const initial = [note(firstId, 10, 20)];
  const database = fakePool(initial);

  await assert.rejects(
    runTransaction(database.pool, (client) => updateNotebookCardPositions(client, {
      characterId,
      ownerId,
      expectedPositions: snapshot(initial),
      positions: [{ id: firstId, x: 1, y: 2 }, { id: firstId, x: 3, y: 4 }],
    })),
    (error) => error.status === 400,
  );

  assert.equal(database.updates, 0);
  assert.equal(database.rollbacks, 1);
});

test('atomic position batch rejects a card from another character', async () => {
  const own = note(firstId, 10, 20);
  const foreign = note(secondId, 40, 50, 'card', otherCharacterId, ownerId);
  const initial = [own, foreign];
  const database = fakePool(initial);

  await assert.rejects(
    runTransaction(database.pool, (client) => updateNotebookCardPositions(client, {
      characterId,
      ownerId,
      expectedPositions: snapshot(initial),
      positions: [{ id: firstId, x: 1, y: 2 }, { id: secondId, x: 3, y: 4 }],
    })),
    (error) => error.status === 404,
  );

  assert.equal(database.updates, 0);
  assert.equal(database.rollbacks, 1);
});

test('atomic position batch rejects a card owned by someone else on the same character', async () => {
  const own = note(firstId, 10, 20);
  const foreign = note(secondId, 40, 50, 'card', characterId, otherOwnerId);
  const initial = [own, foreign];
  const database = fakePool(initial);

  await assert.rejects(
    runTransaction(database.pool, (client) => updateNotebookCardPositions(client, {
      characterId,
      ownerId,
      expectedPositions: snapshot(initial),
      positions: [{ id: firstId, x: 1, y: 2 }, { id: secondId, x: 3, y: 4 }],
    })),
    (error) => error.status === 404,
  );

  assert.equal(database.updates, 0);
  assert.equal(database.rollbacks, 1);
});

test('atomic position batch rejects notebook pages', async () => {
  const initial = [note(firstId, 10, 20), note(secondId, 40, 50, 'page')];
  const database = fakePool(initial);

  await assert.rejects(
    runTransaction(database.pool, (client) => updateNotebookCardPositions(client, {
      characterId,
      ownerId,
      expectedPositions: snapshot(initial),
      positions: [{ id: firstId, x: 1, y: 2 }, { id: secondId, x: 3, y: 4 }],
    })),
    (error) => error.status === 400,
  );

  assert.equal(database.updates, 0);
  assert.equal(database.rollbacks, 1);
});
