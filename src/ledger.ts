import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Counter } from "prom-client";
import { EntityManager } from "typeorm";
import { Compute } from "./compute";
import { db, url } from "./database";
import { Decision, ModelRow, ScoreRow, Show, State } from "./entities";
import { defaultScore, operationalModelId } from "./library";
import { Model, validateModel } from "./light";
import { Edit } from "./planner";
import {
  CommandData,
  authorise,
  dark,
  decide,
  review,
  sameCommand,
  view,
} from "./show";
import { Score, canonical, identity, scoreId, validateScore } from "./tower";

const decisions = new Counter({
  name: "parallax_decisions_total",
  help: "New accepted decisions",
  labelNames: ["action"],
});
const replays = new Counter({
  name: "parallax_replays_total",
  help: "Repeated commands answered from the journal",
});

@Injectable()
export class Ledger {
  constructor(private readonly compute: Compute) {}
  private tail: Promise<unknown> = Promise.resolve();
  // Scores and models are content-addressed and append-only, so they never go stale.
  private scores = new Map<string, Score>();
  private models = new Map<string, Model>();

  async score(id: string) {
    let s = this.scores.get(id);
    if (!s) {
      s = (await db.getRepository(ScoreRow).findOneBy({ id }))?.body;
      if (!s) throw new NotFoundException("Unknown score");
      this.scores.set(id, s);
    }
    return s;
  }
  async model(id = operationalModelId) {
    let m = this.models.get(id);
    if (!m) {
      m = (await db.getRepository(ModelRow).findOneBy({ id }))?.body as
        Model | undefined;
      if (!m) throw new NotFoundException("Unknown model");
      this.models.set(id, m);
    }
    return m;
  }
  async policy(scoreId: string, modelId: string) {
    const [score, model] = await Promise.all([
      this.score(scoreId),
      this.model(modelId),
    ]);
    return {
      score,
      model,
      policy: await this.compute.policy(scoreId, score, modelId, model),
    };
  }
  listScores() {
    return db
      .getRepository(ScoreRow)
      .find({ order: { at: "DESC" }, take: 100 });
  }
  listModels() {
    return db.getRepository(ModelRow).find({ order: { version: "ASC" } });
  }
  async saveScore(
    input: unknown,
    parentId: string | null = null,
    edits: Edit[] | null = null,
    m: EntityManager = db.manager,
  ) {
    const { score, errors } = validateScore(input);
    if (!score) throw new BadRequestException(errors);
    const id = scoreId(score);
    if (
      parentId &&
      !(await m.getRepository(ScoreRow).findOneBy({ id: parentId }))
    )
      throw new NotFoundException("Unknown parent score");
    await m
      .createQueryBuilder()
      .insert()
      .into(ScoreRow)
      .values({
        id,
        title: score.title,
        body: canonical(score),
        parentId: parentId === id ? null : parentId,
        edits,
        at: new Date().toISOString(),
      })
      .orIgnore()
      .execute();
    return { id, score };
  }
  async saveModel(body: unknown) {
    if (!validateModel(body))
      throw new BadRequestException(
        "Model must be a logit (w), constant (p) or grid (cells) with a version",
      );
    const id = identity(body);
    await db
      .createQueryBuilder()
      .insert()
      .into(ModelRow)
      .values({ id, version: body.version, body, at: new Date().toISOString() })
      .orIgnore()
      .execute();
    return { id, version: body.version };
  }
  async listShows() {
    const rows = await db
      .getRepository(Show)
      .find({ order: { id: "ASC" }, take: 200 });
    return rows.map((r) => ({
      id: r.id,
      phase: r.state.phase,
      version: r.state.version,
      tick: r.state.tick,
      scoreId: r.scoreId,
      parentShow: r.parentShow,
    }));
  }
  /** Prepares a Dark show at version zero. This is configuration, not a decision. */
  async createShow(
    id: string,
    sid: string,
    mid = operationalModelId,
    parentShow: string | null = null,
    m: EntityManager = db.manager,
  ) {
    const score = await m.getRepository(ScoreRow).findOneBy({ id: sid });
    if (!score) throw new NotFoundException("Unknown score");
    if (!(await m.getRepository(ModelRow).findOneBy({ id: mid })))
      throw new NotFoundException("Unknown model");
    if (
      parentShow &&
      !(await m.getRepository(Show).findOneBy({ id: parentShow }))
    )
      throw new NotFoundException("Unknown parent show");
    const r = await m
      .createQueryBuilder()
      .insert()
      .into(Show)
      .values({
        id,
        state: dark(score.body),
        scoreId: sid,
        modelId: mid,
        parentShow,
      })
      .orIgnore()
      .returning(url ? "id" : "*")
      .execute();
    if (url && !r.raw.length)
      throw new ConflictException("A show with this name already exists");
    return { id, scoreId: sid, modelId: mid, parentShow };
  }

  /** Which score, model and latest version a show has. Unopened shows use the default score. */
  async head(id: string) {
    const row = await db.getRepository(Show).findOneBy({ id });
    return row
      ? {
          exists: true,
          version: row.state.version,
          scoreId: row.scoreId,
          modelId: row.modelId,
          parentShow: row.parentShow,
        }
      : {
          exists: false,
          version: 0,
          scoreId: defaultScore.id,
          modelId: operationalModelId,
          parentShow: null,
        };
  }
  /** State after the first n accepted commands, from the journal alone. */
  async snapshot(id: string, version: number, scoreId: string): Promise<State> {
    if (version === 0) return dark(await this.score(scoreId));
    const row = await db
      .getRepository(Decision)
      .findOneBy({ show: id, version });
    if (!row) throw new BadRequestException("Unknown version");
    return row.snapshot;
  }
  events(id: string) {
    return db.getRepository(Decision).find({
      where: { show: id },
      order: { version: "ASC" },
      select: {
        seq: true,
        show: true,
        version: true,
        actor: true,
        key: true,
        command: true,
        snapshot: true,
        scoreId: true,
        modelId: true,
        requestId: true,
        at: true,
      },
    });
  }

  /**
   * One transaction per command. Lock order: advisory lock on the show name, then the
   * show row, then journal rows. The advisory lock covers a show that has no row yet.
   * Other shows hash to other locks and continue.
   */
  async apply(
    id: string,
    c: CommandData,
    actor: string,
    requestId: string | null,
  ) {
    authorise(c.action, actor);
    const head = await this.head(id);
    const needsPolicy = ["open", "queue", "publish"].includes(c.action);
    // Solved before any lock is taken, so a calculation never holds up the show.
    const policy = needsPolicy
      ? (await this.policy(head.scoreId, head.modelId)).policy
      : null;
    const score = await this.score(head.scoreId),
      model = await this.model(head.modelId);
    const run = () =>
      db.transaction(async (m) => {
        if (url) {
          await m.query("SET LOCAL lock_timeout = '3s'");
          await m.query(
            "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
            ["show:" + id],
          );
        }
        const shows = m.getRepository(Show),
          journal = m.getRepository(Decision);
        let show = await shows.findOne({
          where: { id },
          ...(url ? { lock: { mode: "pessimistic_write" as const } } : {}),
        });
        const prev = await journal.findOneBy({ show: id, key: c.key });
        if (prev) {
          if (prev.actor !== actor || !sameCommand(prev.command, c))
            throw new ConflictException(
              "This key was already used for a different command",
            );
          return {
            response: prev.response ?? view(score, prev.snapshot),
            replayed: true,
          };
        }
        if (!show) {
          show = shows.create({
            id,
            state: dark(score),
            scoreId: head.scoreId,
            modelId: head.modelId,
            parentShow: null,
          });
        } else if (
          show.scoreId !== head.scoreId ||
          show.modelId !== head.modelId
        )
          throw new ConflictException(
            "The show was configured with another score. Reload and try again",
          );
        const state = decide(score, model, policy, show.state, c, actor);
        if (c.action === "publish") {
          const r = review(
            score,
            model,
            policy!,
            await journal.find({
              where: { show: id },
              order: { version: "ASC" },
            }),
          );
          if (!r.valid)
            throw new ConflictException(
              r.divergence
                ? `Journal diverges at version ${r.divergence.version}: ${r.divergence.reason}`
                : "Performance is incomplete",
            );
        }
        show.state = state;
        await shows.save(show);
        const response = {
          ...view(score, state),
          scoreId: head.scoreId,
          modelId: head.modelId,
        };
        await journal.insert({
          show: id,
          version: state.version,
          key: c.key,
          actor,
          command: c,
          snapshot: state,
          response,
          scoreId: head.scoreId,
          modelId: head.modelId,
          requestId,
          at: new Date().toISOString(),
        });
        return { response, replayed: false };
      });
    let result;
    try {
      // The single-process development profile has one connection, so it queues here.
      if (url) result = await run();
      else {
        const turn = this.tail.then(run);
        this.tail = turn.catch(() => {});
        result = await turn;
      }
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === "55P03")
        throw new ServiceUnavailableException(
          "The show is busy. Nothing was recorded, retry with the same key",
        );
      if (code === "23505")
        throw new ConflictException("Another command was accepted first");
      throw e;
    }
    if (result.replayed) replays.inc();
    else decisions.inc({ action: c.action });
    return result;
  }

  /** Accepting a concession: new score revision and new linked show, atomically. */
  async accept(
    parentShow: string,
    newShow: string,
    edits: Edit[],
    body: Score,
  ) {
    const head = await this.head(parentShow);
    return db.transaction(async (m) => {
      if (!head.exists)
        await this.createShow(parentShow, head.scoreId, head.modelId, null, m);
      const { id } = await this.saveScore(body, head.scoreId, edits, m);
      return this.createShow(newShow, id, head.modelId, parentShow, m);
    });
  }
}
