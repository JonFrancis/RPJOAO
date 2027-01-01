import { HttpError, notFound } from './security.js';

const itemColumns = `id, character_id AS "characterId", kind, title, content,
  sort_order AS "sortOrder", x, y, created_at AS "createdAt", updated_at AS "updatedAt"`;

const invalidPositions = () => new HttpError(400, 'invalid_input', 'Informe um ou dois cartões diferentes para reorganizar.');
const positionConflict = () => new HttpError(409, 'notebook_positions_conflict', 'O quadro mudou em outra aba. Recarregue as anotações antes de mover os cartões.');

export async function lockNotebookCharacter(client, characterId, ownerId) {
  const result = await client.query(
    'SELECT id FROM characters WHERE id = $1 AND owner_id = $2 FOR UPDATE',
    [characterId, ownerId]
  );
  if (!result.rows[0]) throw notFound();
}

export async function assertNotebookCardSnapshot(client, { characterId, ownerId, expectedPositions }) {
  if (!Array.isArray(expectedPositions)
      || expectedPositions.some((position) => !position || typeof position.id !== 'string')
      || new Set(expectedPositions.map((position) => position.id)).size !== expectedPositions.length) {
    throw new HttpError(400, 'invalid_input', 'O quadro enviado para validação é inválido.');
  }

  const result = await client.query(
    `SELECT id, kind, x, y
       FROM character_notebook_items
      WHERE character_id = $1 AND owner_id = $2
      FOR UPDATE`,
    [characterId, ownerId]
  );
  const currentCards = result.rows.filter((item) => item.kind === 'card');
  if (currentCards.length !== expectedPositions.length) throw positionConflict();

  const expectedById = new Map(expectedPositions.map((position) => [position.id, position]));
  for (const item of currentCards) {
    const expected = expectedById.get(item.id);
    if (!expected || expected.x !== item.x || expected.y !== item.y) throw positionConflict();
  }

  return { items: result.rows, cards: currentCards };
}

export async function createNotebookItem(client, {
  characterId,
  ownerId,
  kind,
  title,
  content,
  sortOrder,
  x,
  y,
  expectedPositions,
  reflowPositions,
}) {
  await lockNotebookCharacter(client, characterId, ownerId);
  const updatedItems = [];
  if (kind === 'card') {
    if (!Number.isInteger(x) || !Number.isInteger(y)) {
      throw new HttpError(400, 'invalid_input', 'As posições dos cartões devem ser números inteiros.');
    }
    const snapshot = await assertNotebookCardSnapshot(client, { characterId, ownerId, expectedPositions });
    if (!Array.isArray(reflowPositions)
        || reflowPositions.length !== snapshot.cards.length
        || reflowPositions.some((position) => !position || typeof position.id !== 'string'
          || !Number.isInteger(position.x) || !Number.isInteger(position.y))
        || new Set(reflowPositions.map((position) => position.id)).size !== reflowPositions.length) {
      throw new HttpError(400, 'invalid_input', 'Envie a reorganização completa dos cartões antes de criar outro.');
    }
    const currentById = new Map(snapshot.cards.map((card) => [card.id, card]));
    const reflowById = new Map(reflowPositions.map((position) => [position.id, position]));
    if (snapshot.cards.some((card) => !reflowById.has(card.id))) {
      throw positionConflict();
    }
    const destinations = [...reflowPositions, { x, y }].map((position) => JSON.stringify([position.x, position.y]));
    if (new Set(destinations).size !== destinations.length) throw positionConflict();

    for (const position of reflowPositions) {
      const current = currentById.get(position.id);
      if (current.x === position.x && current.y === position.y) continue;
      const moved = await client.query(
        `UPDATE character_notebook_items
            SET x = $4, y = $5, updated_at = now()
          WHERE id = $1 AND character_id = $2 AND owner_id = $3 AND kind = 'card'
          RETURNING ${itemColumns}`,
        [position.id, characterId, ownerId, position.x, position.y]
      );
      if (!moved.rows[0]) throw notFound();
      updatedItems.push(moved.rows[0]);
    }
  } else if (reflowPositions?.length || expectedPositions?.length) {
    throw new HttpError(400, 'invalid_input', 'Somente cartões podem enviar posições do quadro.');
  }

  const result = await client.query(
    `INSERT INTO character_notebook_items(character_id, owner_id, kind, title, content, sort_order, x, y)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING ${itemColumns}`,
    [characterId, ownerId, kind, title, content, sortOrder, x, y]
  );
  if (!result.rows[0]) throw notFound();
  return { item: result.rows[0], items: updatedItems };
}

export async function updateNotebookCardPositions(client, {
  characterId,
  ownerId,
  expectedPositions,
  positions,
}) {
  if (!Array.isArray(positions)
      || positions.length < 1
      || positions.length > 2
      || new Set(positions.map((position) => position.id)).size !== positions.length) {
    throw invalidPositions();
  }

  const destinationKeys = new Set(positions.map((position) => JSON.stringify([position.x, position.y])));
  if (destinationKeys.size !== positions.length) throw invalidPositions();

  await lockNotebookCharacter(client, characterId, ownerId);
  const snapshot = await assertNotebookCardSnapshot(client, { characterId, ownerId, expectedPositions });
  const itemById = new Map(snapshot.items.map((item) => [item.id, item]));
  const movingIds = new Set(positions.map((position) => position.id));

  for (const position of positions) {
    const item = itemById.get(position.id);
    if (!item) throw notFound();
    if (item.kind !== 'card') {
      throw new HttpError(400, 'invalid_input', 'Só é possível reorganizar cartões do quadro.');
    }
    const occupied = snapshot.cards.some((card) => !movingIds.has(card.id)
      && card.x !== null && card.y !== null
      && card.x === position.x && card.y === position.y);
    if (occupied) throw positionConflict();
  }

  const updated = [];
  for (const position of positions) {
    const result = await client.query(
      `UPDATE character_notebook_items
          SET x = $4, y = $5, updated_at = now()
        WHERE id = $1 AND character_id = $2 AND owner_id = $3 AND kind = 'card'
        RETURNING ${itemColumns}`,
      [position.id, characterId, ownerId, position.x, position.y]
    );
    if (!result.rows[0]) throw notFound();
    updated.push(result.rows[0]);
  }
  return updated;
}
