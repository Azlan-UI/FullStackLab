// Loads .env locally; on Vercel the file doesn't exist and real env vars are used.
try {
  process.loadEnvFile(new URL('../.env', import.meta.url))
} catch (err) {
  if (err.code !== 'ENOENT') throw err
}
