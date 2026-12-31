import { query } from '../db.js'

export async function getDatabaseStatus() {
  const { rows } = await query(
    `SELECT now() AS time,
            current_setting('server_version') AS version,
            (SELECT count(*)::int FROM schema_migrations) AS migrations`,
  )
  return rows[0]
}
