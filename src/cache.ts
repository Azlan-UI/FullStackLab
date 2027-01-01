// Redis holds only immutable answers: px:<kind>:<show>:v<version>:<score>:<model>.
// The live version always comes from PostgreSQL first, so an acknowledged decision
// changes the key and no invalidation race can serve an older frame.
import { Injectable } from "@nestjs/common";
import { createClient } from "redis";
import { Counter } from "prom-client";
const reads = new Counter({
  name: "parallax_cache_reads_total",
  help: "Cache reads",
  labelNames: ["result"],
});
export const TTL_SECONDS = 300;
@Injectable()
export class Cache {
  private client = process.env.REDIS_URL
    ? createClient({
        url: process.env.REDIS_URL,
        disableOfflineQueue: true,
        socket: {
          connectTimeout: 1000,
          reconnectStrategy: (n) => Math.min(200 * n, 2000),
        },
      })
    : null;
  constructor() {
    this.client?.on("error", () => {});
    void this.client?.connect().catch(() => {});
  }
  get ready() {
    return !!this.client?.isReady;
  }
  private bounded<T>(p: Promise<T>) {
    return Promise.race([
      p,
      new Promise<null>((r) => setTimeout(() => r(null), 250).unref()),
    ]).catch(() => null);
  }
  async wrap<T>(
    key: string,
    build: () => Promise<T>,
  ): Promise<{ data: T; cache: string }> {
    if (!this.ready) {
      reads.inc({ result: "bypass" });
      return { data: await build(), cache: "bypass" };
    }
    const found = await this.bounded(this.client!.get(key));
    if (typeof found === "string") {
      reads.inc({ result: "hit" });
      return { data: JSON.parse(found), cache: "hit" };
    }
    reads.inc({ result: "miss" });
    const data = await build();
    if (this.ready)
      void this.client!.set(key, JSON.stringify(data), {
        EX: TTL_SECONDS,
      }).catch(() => {});
    return { data, cache: "miss" };
  }
}
