import "reflect-metadata";
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Module,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import { ForbiddenException } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { Response } from "express";
import { json, static as files } from "express";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { register } from "prom-client";
import { Actor, COOKIE, SessionGuard, TTL, signIn, signOut } from "./auth";
import { Cache } from "./cache";
import { Compute } from "./compute";
import { db, seed, url } from "./database";
import {
  Accept,
  FreePreview,
  LightInput,
  ModelInput,
  NewShow,
  Preview,
  ScoreInput,
  ShowName,
  Version,
} from "./dto";
import { Ledger } from "./ledger";
import { evaluation, operationalModel, operationalModelId } from "./library";
import { lossFor, probability } from "./light";
import { choiceAt, valueAt } from "./planner";
import {
  certificate,
  chaser,
  decisions,
  fixedComparison,
  routes,
} from "./policy";
import { Command, Login, dark, normalise, review, view } from "./show";
import { Problems, node, release, trace } from "./telemetry";
import {
  identity,
  opening,
  placements,
  scoreId,
  step,
  validateScore,
} from "./tower";

type Logged = Actor & { outcome?: Record<string, unknown> };
const cookie = (token: string, age: number) =>
  `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}` +
  (process.env.VERCEL ? "; Secure" : "");
const director = (req: Actor) => {
  if (req.actor !== "director")
    throw new ForbiddenException("Only the director may do this");
};

class ShowNameOptional extends ShowName {
  transform(v?: string) {
    return v === undefined
      ? (undefined as unknown as string)
      : super.transform(v);
  }
}

@Controller()
export class Public {
  @Get("health") async health() {
    await db.query("SELECT 1");
    return { ok: true, node, release };
  }
  @Get("metrics")
  @Header("Content-Type", "text/plain; version=0.0.4")
  metrics() {
    return register.metrics();
  }
  @Post("login") async login(
    @Body() input: Login,
    @Res({ passthrough: true }) res: Response,
  ) {
    const s = await signIn(input.name, input.password);
    res.setHeader("Set-Cookie", cookie(s.token, TTL));
    return s;
  }
}

@Controller("api")
@UseGuards(SessionGuard)
export class ConsoleApi {
  constructor(
    private readonly ledger: Ledger,
    private readonly compute: Compute,
    private readonly cache: Cache,
  ) {}
  private async at(id: string, at?: number) {
    const head = await this.ledger.head(id);
    if (at !== undefined && at > head.version)
      throw new BadRequestException(
        `Version ${at} does not exist. The latest is ${head.version}`,
      );
    return { ...head, latest: head.version, version: at ?? head.version };
  }
  private async cached<T>(
    kind: string,
    id: string,
    at: number | undefined,
    res: Response,
    build: (h: Awaited<ReturnType<ConsoleApi["at"]>>) => Promise<T>,
  ) {
    const h = await this.at(id, at);
    const { data, cache } = await this.cache.wrap(
      `px:${kind}:${id}:v${h.version}:${h.scoreId}:${h.modelId}`,
      () => build(h),
    );
    res.setHeader("X-Cache", cache);
    return { data, h };
  }

  @Get("session") session(@Req() req: Actor) {
    return { role: req.actor, expiresAt: req.session.exp };
  }
  @Post("logout") @HttpCode(200) async logout(
    @Req() req: Actor,
    @Res({ passthrough: true }) res: Response,
  ) {
    await signOut(req.session);
    res.setHeader("Set-Cookie", cookie("", 0));
    return { signedOut: true };
  }

  // ---- scores ----
  @Get("score") async score(
    @Query("show", new ShowNameOptional()) show?: string,
    @Query("id") id?: string,
  ) {
    const head = show
      ? await this.ledger.head(show)
      : await this.ledger.head("-");
    const sid = id ?? head.scoreId;
    const score = await this.ledger.score(sid),
      model = await this.ledger.model(head.modelId);
    return { ...score, id: sid, model, modelId: head.modelId };
  }
  @Get("scores") scores() {
    return this.ledger.listScores();
  }
  @Post("scores/validate") @HttpCode(200) validate(@Body() input: ScoreInput) {
    const { score, errors } = validateScore(input.score);
    return { valid: !!score, errors, id: score ? scoreId(score) : null };
  }
  @Post("scores") async save(@Req() req: Actor, @Body() input: ScoreInput) {
    director(req);
    const { id } = await this.ledger.saveScore(
      input.score,
      input.parentId ?? null,
    );
    return { id };
  }
  /** Feasibility of any score, saved or not. Private: nothing is stored. */
  @Post("scores/analyse") @HttpCode(200) async analyse(
    @Body() input: ScoreInput,
  ) {
    const { score, errors } = validateScore(input.score);
    if (!score) throw new BadRequestException(errors);
    const id = scoreId(score),
      modelId = input.modelId ?? operationalModelId,
      model = await this.ledger.model(modelId);
    const began = performance.now();
    const policy = await this.compute.policy(id, score, modelId, model);
    const root = { tick: 0, cells: score.home, fault: false };
    const d = decisions(score, model, policy, root);
    return {
      scoreId: id,
      model: { id: modelId, version: model.version },
      placements: score.cues.map((c) => ({
        beat: c.tick,
        ...placements(score, c.masks),
      })),
      uninterrupted: valueAt(policy, { ...root, fault: true }),
      guaranteed: valueAt(policy, root),
      decisions: d,
      routes: routes(score, model, policy, root),
      fixed: fixedComparison(score, model, policy),
      chaser: chaser(score, model, policy),
      measure: {
        states: policy.states,
        winning: policy.winning,
        solveMs: +policy.ms.toFixed(1),
        requestMs: +(performance.now() - began).toFixed(1),
        peakMemoryMb: policy.peakMemoryMb,
      },
    };
  }
  @Post("scores/concession") @HttpCode(200) async concession(
    @Body() input: ScoreInput,
  ) {
    const { score, errors } = validateScore(input.score);
    if (!score) throw new BadRequestException(errors);
    return {
      scoreId: scoreId(score),
      original: score,
      ...(await this.compute.concession(scoreId(score), score)),
    };
  }
  @Post("scores/certificate") @HttpCode(200) async certify(
    @Body() input: ScoreInput,
  ) {
    const { score, errors } = validateScore(input.score);
    if (!score) throw new BadRequestException(errors);
    const modelId = input.modelId ?? operationalModelId,
      model = await this.ledger.model(modelId);
    return {
      score,
      model,
      certificate: certificate(
        score,
        model,
        await this.compute.policy(scoreId(score), score, modelId, model),
      ),
    };
  }
  @Post("preview") @HttpCode(200) async preview(@Body() input: FreePreview) {
    const { score, errors } = validateScore(input.score);
    if (!score) throw new BadRequestException(errors);
    if ((input.cells ?? score.home).length !== score.home.length)
      throw new BadRequestException("cells must match the cubes in home");
    const from = {
      ...opening(score),
      cells: input.cells ?? score.home,
      tick: input.tick ?? 0,
      fault: input.fault ?? false,
    };
    return {
      from: view(score, { ...dark(score), ...from }),
      frame: step(
        score,
        operationalModel,
        from,
        input.target,
        input.stall ?? -1,
      ),
    };
  }

  // ---- lighting ----
  @Get("models") models() {
    return this.ledger.listModels();
  }
  @Post("models") saveModel(@Req() req: Actor, @Body() input: ModelInput) {
    director(req);
    return this.ledger.saveModel(input.model);
  }
  @Get("evaluation") evaluation() {
    return {
      ...evaluation,
      operational: {
        id: operationalModelId,
        version: operationalModel.version,
      },
    };
  }
  @Post("visibility") @HttpCode(200) async visibility(
    @Body() input: LightInput,
  ) {
    const id = input.modelId ?? operationalModelId,
      m = await this.ledger.model(id);
    return {
      model: { id, version: m.version },
      p: probability(m, input),
      loss: lossFor(m, input),
    };
  }

  // ---- shows ----
  @Get("shows") shows() {
    return this.ledger.listShows();
  }
  @Post("shows") create(@Req() req: Actor, @Body() input: NewShow) {
    director(req);
    return this.ledger.createShow(input.id, input.scoreId, input.modelId);
  }
  @Post("concessions/accept") async accept(
    @Req() req: Actor,
    @Body() input: Accept,
  ) {
    director(req);
    if (input.parentShow === input.newShow)
      throw new BadRequestException("The new show needs its own name");
    const head = await this.ledger.head(input.parentShow),
      score = await this.ledger.score(head.scoreId),
      c = await this.compute.concession(head.scoreId, score);
    if (!c.found)
      throw new BadRequestException("No proposal is available for this score");
    if (!c.edits.length)
      throw new BadRequestException("This score is already guaranteed");
    return {
      ...(await this.ledger.accept(
        input.parentShow,
        input.newShow,
        c.edits,
        c.score,
      )),
      edits: c.edits,
    };
  }
  @Get("show/:id") async state(
    @Param("id", ShowName) id: string,
    @Res({ passthrough: true }) res: Response,
    @Query("at", Version) at?: number,
  ) {
    const { data, h } = await this.cached("view", id, at, res, async (h) =>
      view(
        await this.ledger.score(h.scoreId),
        await this.ledger.snapshot(id, h.version, h.scoreId),
      ),
    );
    return {
      ...data,
      id,
      exists: h.exists,
      latest: h.latest,
      historical: at !== undefined,
      scoreId: h.scoreId,
      modelId: h.modelId,
      parentShow: h.parentShow,
    };
  }
  @Get("show/:id/analysis") async analysis(
    @Param("id", ShowName) id: string,
    @Res({ passthrough: true }) res: Response,
    @Query("at", Version) at?: number,
  ) {
    return (
      await this.cached("analysis", id, at, res, async (h) => {
        const { score, model, policy } = await this.ledger.policy(
            h.scoreId,
            h.modelId,
          ),
          s = await this.ledger.snapshot(id, h.version, h.scoreId);
        return {
          show: id,
          version: h.version,
          scoreId: h.scoreId,
          modelId: h.modelId,
          beat: s.tick,
          ...decisions(score, model, policy, s),
        };
      })
    ).data;
  }
  @Get("show/:id/plan") async plan(
    @Param("id", ShowName) id: string,
    @Res({ passthrough: true }) res: Response,
    @Query("at", Version) at?: number,
  ) {
    return (
      await this.cached("plan", id, at, res, async (h) => {
        const { score, model, policy } = await this.ledger.policy(
            h.scoreId,
            h.modelId,
          ),
          s = await this.ledger.snapshot(id, h.version, h.scoreId);
        return {
          show: id,
          version: h.version,
          scoreId: h.scoreId,
          model: { id: h.modelId, version: model.version },
          beat: s.tick,
          target: s.tick < score.haze.length ? choiceAt(policy, s) : null,
          guaranteed: valueAt(policy, s),
          ...routes(score, model, policy, s),
          measure: {
            states: policy.states,
            solveMs: +policy.ms.toFixed(1),
            peakMemoryMb: policy.peakMemoryMb,
          },
        };
      })
    ).data;
  }
  @Post("show/:id/check") @HttpCode(200) async check(
    @Param("id", ShowName) id: string,
    @Body() input: Preview,
  ) {
    const h = await this.at(id, input.at),
      { score, model, policy } = await this.ledger.policy(h.scoreId, h.modelId),
      s = await this.ledger.snapshot(id, h.version, h.scoreId);
    const frame = step(score, model, s, input.target, input.stall ?? -1);
    return {
      private: true,
      version: h.version,
      proposed: input.target,
      realised: frame.next?.cells ?? null,
      frame,
      guaranteedAfter: frame.legal ? valueAt(policy, frame.next!) : null,
    };
  }
  /** What the preferred policy does from any pose, so a reviewer can expand a branch to the end. */
  @Get("show/:id/branch") async branch(
    @Param("id", ShowName) id: string,
    @Query("state") key = "",
  ) {
    const m = /^([0-8]):(\d{1,2}(?:,\d{1,2}){1,3}):([01])$/.exec(key);
    if (!m) throw new BadRequestException("state must look like 2:3,5,16:0");
    const h = await this.at(id),
      { score, model, policy } = await this.ledger.policy(h.scoreId, h.modelId);
    const s = {
      tick: Number(m[1]),
      cells: m[2].split(",").map(Number),
      fault: m[3] === "1",
    };
    if (
      s.cells.length !== score.home.length ||
      s.cells.some((c) => c > 17) ||
      s.tick > score.haze.length
    )
      throw new BadRequestException("That state does not belong to this score");
    const value = valueAt(policy, s),
      target = s.tick < score.haze.length ? choiceAt(policy, s) : null;
    const d = target
      ? decisions(score, model, policy, s).options.find(
          (o) => o.target.join() === target.join(),
        )!
      : null;
    return {
      state: s,
      value,
      target,
      outcomes: d?.outcomes ?? [],
      continuation: value
        ? routes(score, model, policy, s).uninterrupted!.beats.map(
            (b) => b.target,
          )
        : [],
    };
  }
  @Get("show/:id/events") events(@Param("id", ShowName) id: string) {
    return this.ledger.events(id);
  }
  @Get("show/:id/journal") async journal(@Param("id", ShowName) id: string) {
    const h = await this.at(id);
    return {
      format: "parallax-journal/1",
      show: id,
      release,
      scoreId: h.scoreId,
      modelId: h.modelId,
      score: await this.ledger.score(h.scoreId),
      model: await this.ledger.model(h.modelId),
      events: await this.ledger.events(id),
      state: await this.ledger.snapshot(id, h.version, h.scoreId),
    };
  }
  @Get("show/:id/certificate") async cert(@Param("id", ShowName) id: string) {
    const h = await this.at(id),
      { score, model, policy } = await this.ledger.policy(h.scoreId, h.modelId);
    return certificate(score, model, policy);
  }
  @Get("show/:id/report") async report(@Param("id", ShowName) id: string) {
    const h = await this.at(id),
      { score, model, policy } = await this.ledger.policy(h.scoreId, h.modelId);
    const events = await this.ledger.events(id);
    return {
      show: id,
      version: h.version,
      parentShow: h.parentShow,
      release,
      score,
      scoreId: h.scoreId,
      model: {
        id: h.modelId,
        version: model.version,
        check: identity(model) === h.modelId,
      },
      ...review(score, model, policy, events),
      comparison: chaser(score, model, policy).uninterrupted,
    };
  }
  @Post("show/:id") @HttpCode(200) async command(
    @Param("id", ShowName) id: string,
    @Body() c: Command,
    @Req() req: Logged,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = normalise(c);
    req.outcome = { show: id, action: data.action, key: data.key };
    const r = await this.ledger.apply(id, data, req.actor, req.request);
    req.outcome.version = (r.response as { version: number }).version;
    req.outcome.replayed = r.replayed;
    res.setHeader("X-Replayed", String(r.replayed));
    return r.response;
  }
}

@Module({
  controllers: [Public, ConsoleApi],
  providers: [SessionGuard, Ledger, Compute, Cache],
})
export class App {}

export async function createApp() {
  await db.initialize();
  if (!url) await seed();
  const app = await NestFactory.create(App, {
    logger: ["error", "warn"],
    bodyParser: false,
  });
  app.use(trace);
  app.use(json({ limit: "128kb" }));
  app.useGlobalFilters(new Problems());
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
  const web = join(__dirname, "..", "public");
  if (!process.env.VERCEL && existsSync(web)) {
    app.use(files(web));
    // Shareable addresses are client routes, so they all load the same page.
    app.use((req: Actor, res: Response, next: () => void) =>
      req.method === "GET" &&
      !/^\/(api|health|metrics|login)(\/|$)/.test(req.path)
        ? res.sendFile(join(web, "index.html"))
        : next(),
    );
  }
  app.enableShutdownHooks();
  return app;
}
