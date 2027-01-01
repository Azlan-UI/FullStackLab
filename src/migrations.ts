import { MigrationInterface, QueryRunner } from "typeorm";
import { defaultScore, shippedModels, shippedScores } from "./library";

/** The starter's ops/schema.sql, so a database created by the baseline can be upgraded. */
export class Baseline1767200000000 implements MigrationInterface {
  name = "Baseline1767200000000";
  async up(q: QueryRunner) {
    await q.query(
      `CREATE TABLE IF NOT EXISTS show (id varchar PRIMARY KEY, state text NOT NULL)`,
    );
    await q.query(`CREATE TABLE IF NOT EXISTS decision (
      seq serial PRIMARY KEY, show varchar NOT NULL REFERENCES show(id),
      version integer NOT NULL, actor varchar NOT NULL, key varchar NOT NULL,
      command text NOT NULL, snapshot text NOT NULL, "at" varchar NOT NULL,
      UNIQUE(show,version), UNIQUE(show,key))`);
  }
  async down() {
    throw new Error("The baseline is not removed: it holds the journal");
  }
}

/** Scores, models, identities, stored responses, sign-out and append-only evidence. */
export class Evidence1767210000000 implements MigrationInterface {
  name = "Evidence1767210000000";
  async up(q: QueryRunner) {
    const now = new Date().toISOString();
    await q.query(`CREATE TABLE score (
      id varchar PRIMARY KEY, title varchar NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
      body text NOT NULL, parent_id varchar REFERENCES score(id) ON DELETE RESTRICT,
      edits text, "at" varchar NOT NULL)`);
    await q.query(`CREATE TABLE model (
      id varchar PRIMARY KEY, version varchar NOT NULL, body text NOT NULL, "at" varchar NOT NULL)`);
    await q.query(
      `CREATE TABLE revoked_session (jti varchar PRIMARY KEY, expires_at integer NOT NULL)`,
    );
    for (const s of shippedScores)
      await q.query(
        `INSERT INTO score (id,title,body,"at") VALUES ($1,$2,$3,$4)`,
        [s.id, s.body.title, JSON.stringify(s.body), now],
      );
    for (const m of shippedModels)
      await q.query(
        `INSERT INTO model (id,version,body,"at") VALUES ($1,$2,$3,$4)`,
        [m.id, m.body.version, JSON.stringify(m.body), now],
      );
    await q.query(`ALTER TABLE show ADD COLUMN score_id varchar REFERENCES score(id) ON DELETE RESTRICT,
      ADD COLUMN model_id varchar REFERENCES model(id) ON DELETE RESTRICT,
      ADD COLUMN parent_show varchar REFERENCES show(id) ON DELETE RESTRICT`);
    await q.query(`ALTER TABLE decision ADD COLUMN score_id varchar REFERENCES score(id) ON DELETE RESTRICT,
      ADD COLUMN model_id varchar REFERENCES model(id) ON DELETE RESTRICT,
      ADD COLUMN response text, ADD COLUMN request_id varchar`);
    // Rows written by the baseline used one score per database and the starter model.
    const old = shippedModels.find((m) => m.body.version === "logit-1")!.id;
    for (const t of ["show", "decision"])
      await q.query(
        `UPDATE ${t} SET score_id = $1, model_id = $2 WHERE score_id IS NULL`,
        [defaultScore.id, old],
      );
    // The baseline never stored the previous pose. Recover it from the journal.
    for (const { id } of await q.query(`SELECT id FROM show`)) {
      let before: number[] | null = null,
        tick = 0,
        cells: number[] = defaultScore.body.home,
        last: unknown = null;
      for (const r of await q.query(
        `SELECT seq, snapshot FROM decision WHERE show = $1 ORDER BY version`,
        [id],
      )) {
        const s = JSON.parse(r.snapshot);
        if (s.tick > tick) {
          before = cells;
          cells = s.cells;
          tick = s.tick;
        }
        last = { ...s, previous: before };
        await q.query(`UPDATE decision SET snapshot = $1 WHERE seq = $2`, [
          JSON.stringify(last),
          r.seq,
        ]);
      }
      if (last)
        await q.query(`UPDATE show SET state = $1 WHERE id = $2`, [
          JSON.stringify(last),
          id,
        ]);
    }
    for (const t of ["show", "decision"])
      await q.query(
        `ALTER TABLE ${t} ALTER COLUMN score_id SET NOT NULL, ALTER COLUMN model_id SET NOT NULL`,
      );
    await q.query(`ALTER TABLE decision ADD CHECK (version >= 1), ADD CHECK (actor IN ('director','operator','critic')),
      ADD CHECK (length(key) BETWEEN 1 AND 80)`);
    await q.query(`ALTER TABLE show ADD CHECK (id ~ '^[a-z0-9-]{1,40}$')`);
    // History cannot be edited by the application, and a published show is frozen.
    await q.query(`CREATE FUNCTION keep_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '42501'; END $$`);
    for (const t of ["decision", "score", "model"])
      await q.query(`CREATE TRIGGER ${t}_append_only BEFORE UPDATE OR DELETE ON ${t}
        FOR EACH ROW EXECUTE FUNCTION keep_evidence()`);
    await q.query(`CREATE TRIGGER show_published BEFORE UPDATE OR DELETE ON show
      FOR EACH ROW WHEN (OLD.state::jsonb->>'phase' = 'Published') EXECUTE FUNCTION keep_evidence()`);
  }
  async down() {
    throw new Error(
      "Restore the previous image instead: this step only adds to the schema",
    );
  }
}
export const migrations = [Baseline1767200000000, Evidence1767210000000];
