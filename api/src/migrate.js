import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, withTransaction } from './db.js';

const migrationsPath = fileURLToPath(new URL('../migrations/', import.meta.url));

export async function runMigrations() {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const files = (await readdir(migrationsPath)).filter((file) => file.endsWith('.sql')).sort();
  for (const file of files) {
    const alreadyApplied = await pool.query('SELECT 1 FROM schema_migrations WHERE version = $1', [file]);
    if (alreadyApplied.rowCount) continue;
    const sql = await readFile(path.join(migrationsPath, file), 'utf8');
    await withTransaction(async (client) => {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations(version) VALUES ($1) ON CONFLICT DO NOTHING', [file]);
    });
    console.log(`Applied database migration ${file}`);
  }
}

export async function seedAdmin() {
  await withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [7482091]);
    const admins = await client.query("SELECT id FROM users WHERE role = 'ADMIN' LIMIT 1");
    if (admins.rowCount) return;
    await client.query("INSERT INTO users(username, display_name, password_hash, role) VALUES ('admin', 'Administrador', NULL, 'ADMIN') ON CONFLICT (username) DO UPDATE SET role = 'ADMIN', updated_at = now()");
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runMigrations()
    .then(seedAdmin)
    .then(() => console.log('Database schema is ready.'))
    .catch((error) => {
      console.error('Database migration failed:', error.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
