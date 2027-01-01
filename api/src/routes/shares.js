import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { pool, withTransaction } from '../db.js';
import { asyncRoute, campaignAccess, HttpError, notFound, requireAuth, requireCampaignManager } from '../security.js';

export const sharesRouter = Router();
sharesRouter.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter(req, file, callback) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype)) {
      return callback(new HttpError(400, 'invalid_image', 'Use uma imagem PNG, JPEG ou WebP.'));
    }
    callback(null, true);
  },
});

function imageFormat(buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return { ext: 'png', type: 'image/png' };
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' };
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return { ext: 'webp', type: 'image/webp' };
  return null;
}

const uploadDir = path.resolve(process.env.UPLOAD_DIR || '/app/uploads');

export async function removeUploadedShareImage(filename, {
  directory = uploadDir,
  readImage = readFile,
  removeFile = unlink,
} = {}) {
  if (!filename || !/^[0-9a-f-]+\.(png|jpg|webp)$/.test(filename)) {
    throw new HttpError(500, 'invalid_image_filename', 'A publicação contém uma referência de imagem inválida.');
  }
  const filePath = path.join(directory, filename);
  let buffer;
  try {
    buffer = await readImage(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new HttpError(500, 'image_cleanup_failed', 'Não foi possível acessar a imagem; a publicação foi mantida.');
  }
  try {
    await removeFile(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new HttpError(500, 'image_cleanup_failed', 'Não foi possível remover o arquivo da imagem; a publicação foi mantida.');
  }
  return { filePath, buffer };
}

sharesRouter.get('/campaigns/:campaignId/shares', asyncRoute(async (req, res) => {
  const { campaign } = await campaignAccess(req.user, req.params.campaignId);
  const result = await pool.query(
    `SELECT p.id, p.campaign_id AS "campaignId", p.text, p.image_filename AS "imageFilename",
            json_build_object('id', u.id, 'displayName', COALESCE(NULLIF(u.display_name, ''), u.username)) AS "createdBy",
            p.created_at AS "createdAt"
       FROM shared_posts p
       LEFT JOIN users u ON u.id = p.author_id
      WHERE p.campaign_id = $1 ORDER BY p.created_at DESC LIMIT 100`,
    [campaign.id]
  );
  res.json({ shares: result.rows.map((row) => ({
    id: row.id, campaignId: row.campaignId, text: row.text,
    imageUrl: row.imageFilename ? `/api/shares/${row.id}/image` : null,
    createdBy: row.createdBy, createdAt: row.createdAt,
  })) });
}));

sharesRouter.post('/campaigns/:campaignId/shares',
  asyncRoute(async (req, res, next) => {
    req.authorizedCampaign = await requireCampaignManager(req.user, req.params.campaignId);
    next();
  }),
  upload.single('image'),
  asyncRoute(async (req, res) => {
  const campaign = req.authorizedCampaign;
  const parsed = z.object({ text: z.string().trim().max(4000).optional().default('') }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'invalid_input', 'Texto do compartilhamento inválido.');
  if (!parsed.data.text && !req.file) throw new HttpError(400, 'invalid_input', 'Adicione um texto ou uma imagem.');
  if (req.file && !parsed.data.text) {
    throw new HttpError(400, 'missing_image_description', 'Adicione uma descrição para a imagem; ela será exibida como texto alternativo para a mesa.');
  }
  let filename = null;
  if (req.file) {
    const format = imageFormat(req.file.buffer);
    if (!format || format.type !== req.file.mimetype) throw new HttpError(400, 'invalid_image', 'O arquivo não corresponde a uma imagem PNG, JPEG ou WebP válida.');
    await mkdir(uploadDir, { recursive: true, mode: 0o700 });
    filename = `${randomUUID()}.${format.ext}`;
    await writeFile(path.join(uploadDir, filename), req.file.buffer, { flag: 'wx', mode: 0o600 });
  }
  try {
    const result = await pool.query(
      `INSERT INTO shared_posts(campaign_id, author_id, text, image_filename)
       VALUES ($1, $2, $3, $4)
       RETURNING id, campaign_id AS "campaignId", text, image_filename AS "imageFilename",
                 author_id AS "createdBy", created_at AS "createdAt"`,
      [campaign.id, req.user.id, parsed.data.text, filename]
    );
    const row = result.rows[0];
    res.status(201).json({ share: {
      id: row.id, campaignId: row.campaignId, text: row.text,
      imageUrl: row.imageFilename ? `/api/shares/${row.id}/image` : null,
      createdBy: { id: req.user.id, displayName: req.user.displayName || req.user.username || 'Mestre' }, createdAt: row.createdAt,
    } });
  } catch (error) {
    if (filename) await unlink(path.join(uploadDir, filename)).catch(() => {});
    throw error;
  }
  })
);

sharesRouter.delete('/campaigns/:campaignId/shares/:shareId', asyncRoute(async (req, res) => {
  const campaign = await requireCampaignManager(req.user, req.params.campaignId);
  let removedImage = null;
  try {
    await withTransaction(async (client) => {
      const found = await client.query(
        'SELECT image_filename AS "imageFilename" FROM shared_posts WHERE id = $1 AND campaign_id = $2 FOR UPDATE',
        [req.params.shareId, campaign.id]
      );
      const share = found.rows[0];
      if (!share) throw notFound();
      if (share.imageFilename) removedImage = await removeUploadedShareImage(share.imageFilename);
      const deleted = await client.query(
        'DELETE FROM shared_posts WHERE id = $1 AND campaign_id = $2 RETURNING id',
        [req.params.shareId, campaign.id]
      );
      if (!deleted.rowCount) throw notFound();
    });
  } catch (error) {
    if (removedImage) {
      await writeFile(removedImage.filePath, removedImage.buffer, { flag: 'wx', mode: 0o600 })
        .catch((restoreError) => console.error('Could not restore a shared image after a failed database delete:', restoreError.message));
    }
    throw error;
  }
  res.status(204).end();
}));

sharesRouter.get('/shares/:shareId/image', asyncRoute(async (req, res) => {
  const result = await pool.query(
    `SELECT p.id, p.campaign_id AS "campaignId", p.image_filename AS "imageFilename"
       FROM shared_posts p WHERE p.id = $1 AND p.image_filename IS NOT NULL`,
    [req.params.shareId]
  );
  const row = result.rows[0];
  if (!row || !/^[0-9a-f-]+[.](png|jpg|webp)$/.test(row.imageFilename)) throw notFound();
  await campaignAccess(req.user, row.campaignId);
  const filePath = path.join(uploadDir, row.imageFilename);
  const buffer = await readFile(filePath).catch(() => null);
  if (!buffer) throw notFound();
  const format = imageFormat(buffer);
  if (!format) throw notFound();
  res.set({
    'Content-Type': format.type,
    'Content-Length': String(buffer.length),
    'Cache-Control': 'private, max-age=60',
    'X-Content-Type-Options': 'nosniff',
  });
  res.send(buffer);
}));
