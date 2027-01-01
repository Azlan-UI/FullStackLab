import { Injectable } from "@nestjs/common";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { Job, Solved } from "./jobs";
import { Model } from "./light";
import { concession } from "./planner";
import { Score } from "./tower";

@Injectable()
export class Compute {
  private policies = new Map<string, Promise<Solved>>();
  private proposals = new Map<string, Promise<ReturnType<typeof concession>>>();
  private run<T>(job: Job) {
    return new Promise<T>((done, fail) => {
      const w = new Worker(join(__dirname, "worker.js"), { workerData: job });
      w.once("message", done);
      w.once("error", fail);
      w.once("exit", (code) => code && fail(new Error("Calculation stopped")));
    });
  }
  private once<T>(
    store: Map<string, Promise<T>>,
    key: string,
    limit: number,
    job: () => Promise<T>,
  ) {
    let p = store.get(key);
    if (!p) {
      p = job();
      p.catch(() => store.delete(key));
      store.set(key, p);
      if (store.size > limit) store.delete(store.keys().next().value!);
    } else {
      store.delete(key); // most recently used goes last
      store.set(key, p);
    }
    return p;
  }
  policy(scoreId: string, score: Score, modelId: string, model: Model) {
    return this.once(this.policies, scoreId + modelId, 8, () =>
      this.run<Solved>({ kind: "solve", score, model }),
    );
  }
  concession(scoreId: string, score: Score) {
    return this.once(this.proposals, scoreId, 50, () =>
      this.run<ReturnType<typeof concession>>({
        kind: "concession",
        score,
        budget: 45000,
      }),
    );
  }
}
