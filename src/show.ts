// Performance decisions: who may do what, when, and with which result.
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from "class-validator";
import type { State } from "./entities";
import { Model } from "./light";
import { Policy, choiceAt, valueAt } from "./planner";
import { compareValue, judge, routes } from "./policy";
import {
  Score,
  cueDifference,
  label,
  opening,
  project,
  step,
  wall,
} from "./tower";

export const ROLES = ["director", "operator", "critic"];
export const AUTHORITY: Record<string, string> = {
  open: "director",
  queue: "director",
  record: "operator",
  submit: "director",
  publish: "critic",
};
export class Login {
  @IsIn(ROLES) name!: string;
  @IsString() @Length(8, 120) password!: string;
}
export class Command {
  @Matches(/^[A-Za-z0-9_-]{1,80}$/) key!: string;
  @IsInt() @Min(0) version!: number;
  @IsIn(Object.keys(AUTHORITY)) action!: string;
  @IsOptional()
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(4)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(17, { each: true })
  target?: number[];
  @IsOptional() @IsInt() @Min(-1) @Max(3) stall?: number;
}
export type CommandData = {
  action: string;
  key: string;
  version: number;
  target?: number[];
  stall?: number;
};

/** The full validated meaning of a command, in a fixed field order. */
export function normalise(c: Command): CommandData {
  const has = { target: c.target != null, stall: c.stall != null };
  if (has.target !== (c.action === "queue"))
    throw new BadRequestException(
      has.target
        ? `target does not belong to ${c.action}`
        : "queue needs a target",
    );
  if (has.stall !== (c.action === "record"))
    throw new BadRequestException(
      has.stall
        ? `stall does not belong to ${c.action}`
        : "record needs a stall index (-1 for full execution)",
    );
  return {
    action: c.action,
    key: c.key,
    version: c.version,
    ...(has.target ? { target: c.target } : {}),
    ...(has.stall ? { stall: c.stall } : {}),
  };
}
export const sameCommand = (a: CommandData, b: CommandData) =>
  JSON.stringify(a) === JSON.stringify(b);
export function authorise(action: string, actor: string) {
  if (AUTHORITY[action] !== actor)
    throw new ForbiddenException(`Only the ${AUTHORITY[action]} may ${action}`);
}
export const dark = (score: Score): State => ({
  phase: "Dark",
  version: 0,
  pending: [],
  ...opening(score),
});

/** Returns the next state or throws. Never changes its input. */
export function decide(
  score: Score,
  model: Model,
  policy: Policy | null,
  before: State,
  c: CommandData,
  actor: string,
): State {
  authorise(c.action, actor);
  if (c.version !== before.version)
    throw new ConflictException(
      `Version conflict: the show is at version ${before.version}, not ${c.version}`,
    );
  const s = structuredClone(before),
    H = score.haze.length;
  const unavailable = () =>
    new ConflictException(
      `Cannot ${c.action} while the show is ${s.phase} at beat ${s.tick} of ${H}`,
    );
  if (c.action === "open") {
    if (s.phase !== "Dark") throw unavailable();
    if (!policy || !valueAt(policy, s))
      throw new ConflictException(
        "This score has no guaranteed performance, so it cannot be opened",
      );
    s.phase = "Live";
  } else if (c.action === "queue") {
    if (s.phase !== "Live" || s.tick >= H) throw unavailable();
    if (c.target!.length !== s.cells.length)
      throw new BadRequestException(`target needs ${s.cells.length} cells`);
    const j = judge(score, model, policy!, s, c.target!);
    if (!j.admissible) {
      const o = j.outcomes.find((x) => x.value === null)!;
      throw new ConflictException(
        `Inadmissible target. ${o.outcome}: ${o.reason}`,
      );
    }
    s.pending = c.target!;
    s.phase = "Pending";
  } else if (c.action === "record") {
    if (s.phase !== "Pending") throw unavailable();
    const f = step(score, model, s, s.pending, c.stall);
    if (!f.legal) throw new ConflictException(f.reasons.join("; "));
    Object.assign(s, f.next, { pending: [], phase: "Live" });
  } else if (c.action === "submit") {
    if (s.phase !== "Live" || s.tick !== H) throw unavailable();
    s.phase = "Review";
  } else {
    if (s.phase !== "Review") throw unavailable();
    s.phase = "Published";
  }
  s.version++;
  return s;
}

export function view(score: Score, s: State) {
  const masks = project(s.cells),
    cue = cueDifference(score, s.tick, s.cells);
  return {
    ...s,
    masks,
    wall: wall(s.previous, s.cells, score.seal),
    cue,
    match: !cue || cue.every((d) => !d.missing.length && !d.extra.length),
    next: score.cues.find((c) => c.tick > s.tick) ?? null,
    closing: score.haze.length,
  };
}

/** Rebuilds a show from its commands alone and judges each decision. */
export function review(
  score: Score,
  model: Model,
  policy: Policy,
  events: {
    version: number;
    actor: string;
    command: CommandData;
    snapshot: State;
  }[],
) {
  let s = dark(score),
    divergence: { version: number; reason: string } | null = null;
  const beats = [];
  let queued: {
    preferred: number[] | null;
    target: number[];
    version: number;
  } | null = null;
  for (const e of events) {
    try {
      if (e.version !== s.version + 1)
        throw new Error("Versions are not consecutive");
      if (e.command.action === "queue")
        queued = {
          preferred: choiceAt(policy, s),
          target: e.command.target!,
          version: e.version,
        };
      const from = s;
      s = decide(score, model, policy, s, e.command, e.actor);
      if (e.command.action === "record") {
        const f = step(score, model, from, from.pending, e.command.stall!);
        beats.push({
          beat: s.tick,
          queuedAt: queued!.version,
          recordedAt: e.version,
          target: queued!.target,
          preferred: queued!.preferred,
          followsPolicy: queued!.target.join() === queued!.preferred?.join(),
          outcome: f.outcome,
          realised: s.cells,
          cost: f.cost,
          energy: s.energy,
          loss: s.loss,
          wall: f.wall!.visible,
          cue: f.cue ? "matched" : "none",
        });
      }
      const keys: (keyof State)[] = [
        "phase",
        "version",
        "cells",
        "tick",
        "energy",
        "loss",
        "fault",
        "pending",
        "previous",
      ];
      const bad = keys.find(
        (k) => JSON.stringify(e.snapshot[k]) !== JSON.stringify(s[k]),
      );
      if (bad)
        throw new Error(`Stored ${bad} differs from the recalculated value`);
    } catch (err) {
      divergence = { version: e.version, reason: (err as Error).message };
      break;
    }
  }
  const guaranteed = valueAt(policy, dark(score)),
    complete = s.tick === score.haze.length,
    total = { energy: s.energy, loss: s.loss },
    other = beats.find((b) => !b.followsPolicy);
  return {
    valid: !divergence && complete,
    divergence,
    complete,
    total,
    guaranteed,
    withinGuarantee: complete ? compareValue(total, guaranteed) <= 0 : null,
    classification:
      !complete || divergence
        ? "Incomplete"
        : other
          ? "Valid alternative performance"
          : "Follows the preferred policy",
    firstAlternative: other
      ? { beat: other.beat, queued: other.target, preferred: other.preferred }
      : null,
    stall:
      events.find((e) => e.command.action === "record" && e.command.stall! >= 0)
        ?.command.stall ?? null,
    stalledCube: ((x) => (x === undefined ? null : label(x)))(
      events.find((e) => (e.command.stall ?? -1) >= 0)?.command.stall,
    ),
    uninterrupted:
      routes(score, model, policy, dark(score)).uninterrupted?.total ?? null,
    beats,
    state: s,
  };
}
