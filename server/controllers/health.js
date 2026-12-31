import { getDatabaseStatus } from '../queries/health.js'

// Reports only whether each variable is set, never its value.
export async function getHealth(req, res) {
  const missing = ['DATABASE_URL', 'JWT_SECRET'].filter((name) => !process.env[name])
  if (missing.includes('DATABASE_URL')) {
    return res.status(503).json({ error: 'DATABASE_URL is not set', missing })
  }
  try {
    const database = await getDatabaseStatus()
    res.json({ status: 'ok', database, missing })
  } catch (err) {
    console.error(err)
    res.status(503).json({ error: 'Could not query the database', missing })
  }
}
