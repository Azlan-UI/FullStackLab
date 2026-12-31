// Applies db/migrations/*.sql in name order. Each file runs once, tracked in
// schema_migrations. Everything runs in one transaction, so a failure changes nothing.
import { readdir, readFile } from 'node:fs/promises'
import '../server/env.js'
import pg from 'pg'

const dir = new URL('./migrations/', import.meta.url)

if (!process.env.DATABASE_URL) {
  if (process.env.VERCEL) {
    // Still deploy, so /api/health can report the missing variable.
    console.warn('WARNING: DATABASE_URL is not set, skipping migrations')
    process.exit(0)
  }
  console.error('DATABASE_URL is not set')
  process.exit(1)
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
await client.connect()
try {
  await client.query('BEGIN')
  // Stops two simultaneous deploys from migrating at once.
  await client.query('SELECT pg_advisory_xact_lock(727001)')
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`)
  const { rows } = await client.query('SELECT name FROM schema_migrations')
  const done = new Set(rows.map((r) => r.name))
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()
  const pending = files.filter((f) => !done.has(f))
  for (const file of pending) {
    await client.query(await readFile(new URL(file, dir), 'utf8'))
    await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file])
    console.log(`Applied ${file}`)
  }
  await client.query('COMMIT')
  console.log(`Migrations up to date (${files.length} total, ${pending.length} new)`)
} catch (err) {
  await client.query('ROLLBACK').catch(() => {})
  console.error('Migration failed:', err.message)
  process.exitCode = 1
} finally {
  await client.end()
}
