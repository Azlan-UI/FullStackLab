import { Model } from "./light";
import { Policy, concession, solve } from "./planner";
import { Score } from "./tower";
export type Job =
  | { kind: "solve"; score: Score; model: Model }
  | { kind: "concession"; score: Score; budget: number };
export type Solved = Policy & { peakMemoryMb: number };
export function runJob(job: Job) {
  if (job.kind === "concession") return concession(job.score, job.budget);
  const policy = solve(job.score, job.model);
  return {
    ...policy,
    peakMemoryMb: Math.round(process.resourceUsage().maxRSS / 1024),
  };
}
