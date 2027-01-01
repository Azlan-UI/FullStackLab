import { DataSource } from "typeorm";
import { Decision, ModelRow, RevokedSession, ScoreRow, Show } from "./entities";
import { migrations } from "./migrations";
import { shippedModels, shippedScores } from "./library";

export const url = process.env.DATABASE_URL;
const entities = [Show, Decision, ScoreRow, ModelRow, RevokedSession];
export const db = new DataSource(
  url
    ? {
        type: "postgres",
        url,
        entities,
        migrations,
        synchronize: false,
        migrationsTransactionMode: "all",
        extra: {
          max: Number(process.env.DB_POOL || (process.env.VERCEL ? 3 : 12)),
          connectionTimeoutMillis: 4000,
          idleTimeoutMillis: 10000,
        },
      }
    : {
        // Private development profile only. The assessed deployment uses PostgreSQL.
        type: "sqljs",
        location: process.env.DB_FILE || "parallax.sqlite",
        autoSave: true,
        entities,
        synchronize: true,
      },
);
/** Adds shipped scores and models that this release introduces. Never updates a row. */
export async function seed() {
  const at = new Date().toISOString();
  for (const s of shippedScores)
    await db
      .createQueryBuilder()
      .insert()
      .into(ScoreRow)
      .values({
        id: s.id,
        title: s.body.title,
        body: s.body,
        parentId: null,
        edits: null,
        at,
      })
      .orIgnore()
      .execute();
  for (const m of shippedModels)
    await db
      .createQueryBuilder()
      .insert()
      .into(ModelRow)
      .values({ id: m.id, version: m.body.version, body: m.body, at })
      .orIgnore()
      .execute();
}
