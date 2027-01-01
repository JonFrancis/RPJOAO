import { HttpError, notFound } from './security.js';

const itemColumns = `id, character_id AS "characterId", kind, title, content,
  sort_order AS "sortOrder", x, y, created_at AS "createdAt", updated_at AS "updatedAt"`;

export async function updateNotebookCardPositions(client, { characterId, ownerId, positions }) {
  if (!Array.isArray(positions)
      || positions.length !== 2
      || new Set(positions.map((position) => position.id)).size !== positions.length) {
    throw new HttpError(400, 'invalid_input', 'Informe dois cartões diferentes para reorganizar.');
  }

  const ids = positions.map((position) => position.id);
  const existing = await client.query(
    `SELECT id, kind
       FROM character_notebook_items
      WHERE id = ANY($1::uuid[]) AND character_id = $2 AND owner_id = $3
      FOR UPDATE`,
    [ids, characterId, ownerId]
  );
  if (existing.rows.length !== positions.length) throw notFound();
  if (existing.rows.some((row) => row.kind !== 'card')) {
    throw new HttpError(400, 'invalid_input', 'Só é possível reorganizar cartões do quadro.');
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
