import "reflect-metadata";
import { db, seed, url } from "./database";
// Controlled release step: run once, before new replicas start.
async function main() {
  if (!url) return console.log("DATABASE_URL is not set: nothing to migrate");
  await db.initialize();
  const guard = db.createQueryRunner();
  try {
    // Held by a transaction, because a pooler may run a later unlock on another connection.
    await guard.startTransaction();
    await guard.query("SET LOCAL lock_timeout = '60s'");
    await guard.query("SELECT pg_advisory_xact_lock(727002)");
    const done = await db.runMigrations();
    await seed();
    console.log(
      `Applied ${done.length} migration(s)`,
      done.map((m) => m.name),
    );
  } finally {
    await guard.rollbackTransaction().catch(() => {});
    await guard.release();
    await db.destroy();
  }
}
main().catch((e) => {
  console.error("Migration failed:", e.message);
  process.exit(1);
});
