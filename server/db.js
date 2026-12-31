import './env.js'
import pg from 'pg'

// One shared pool per process (reused across warm serverless invocations).
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 10_000,
})

// Without this handler, a dropped idle connection would crash the process.
pool.on('error', (err) => console.error('Idle pg client error:', err.message))

export const query = (text, params) => pool.query(text, params)
