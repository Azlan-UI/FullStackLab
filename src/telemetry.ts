import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from "@nestjs/common";
import type { NextFunction, Response } from "express";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { Histogram, collectDefaultMetrics, Counter } from "prom-client";
import type { Actor } from "./auth";

export const node =
  process.env.INSTANCE_ID || (process.env.VERCEL ? "vercel" : hostname());
export const release =
  process.env.RELEASE || process.env.VERCEL_GIT_COMMIT_SHA || "local";
collectDefaultMetrics();
const latency = new Histogram({
  name: "parallax_http_seconds",
  help: "HTTP latency by route template",
  labelNames: ["method", "route", "status"],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
});
const refusals = new Counter({
  name: "parallax_refusals_total",
  help: "Commands refused",
  labelNames: ["status"],
});
type Logged = Actor & { outcome?: Record<string, unknown> };

export function trace(req: Logged, res: Response, next: NextFunction) {
  const given = req.headers["x-request-id"];
  req.request =
    typeof given === "string" && /^[A-Za-z0-9-]{8,64}$/.test(given)
      ? given
      : randomUUID();
  res.setHeader("X-Request-Id", req.request);
  res.setHeader("X-Node", node);
  res.setHeader("X-Release", release);
  res.setHeader("X-Content-Type-Options", "nosniff");
  const began = process.hrtime.bigint(),
    path = req.path;
  res.on("finish", () => {
    const seconds = Number(process.hrtime.bigint() - began) / 1e9;
    // Route templates only, so show names never become metric labels.
    const route = (req.route?.path as string) ?? "static";
    if (path !== "/metrics")
      latency.observe(
        { method: req.method, route, status: String(res.statusCode) },
        seconds,
      );
    if (path === "/health" || path === "/metrics" || route === "static") return;
    if (
      req.method === "POST" &&
      route === "/api/show/:id" &&
      res.statusCode >= 400
    )
      refusals.inc({ status: String(res.statusCode) });
    console.log(
      JSON.stringify({
        at: new Date().toISOString(),
        request: req.request,
        node,
        release,
        method: req.method,
        path,
        status: res.statusCode,
        ms: +(seconds * 1000).toFixed(1),
        actor: req.actor,
        cache: res.getHeader("X-Cache"),
        ...req.outcome,
      }),
    );
  });
  next();
}

const OFFLINE =
  /ECONN|ENOTFOUND|EHOSTUNREACH|EAI_AGAIN|ETIMEDOUT|57P0|08\d{3}|terminated|timeout exceeded|not initialized|Driver not Connected/i;
@Catch()
export class Problems implements ExceptionFilter {
  catch(e: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp(),
      req = http.getRequest<Logged>(),
      res = http.getResponse<Response>();
    let status = 500,
      code = "INTERNAL",
      message: unknown = "Something went wrong. Nothing was recorded";
    const err = e as {
      code?: string;
      message?: string;
      type?: string;
      status?: number;
    };
    if (e instanceof HttpException) {
      status = e.getStatus();
      const body = e.getResponse() as string | { message?: unknown };
      message = typeof body === "string" ? body : (body.message ?? e.message);
      code =
        {
          400: "MALFORMED",
          401: "UNAUTHENTICATED",
          403: "FORBIDDEN",
          404: "NOT_FOUND",
          409: "CONFLICT",
          503: "BUSY",
        }[status] ?? "ERROR";
    } else if (err.type?.startsWith("entity.")) {
      status = err.status ?? 400;
      code = "MALFORMED";
      message = "The request body is not valid JSON";
    } else if (OFFLINE.test(`${err.code} ${err.message}`)) {
      status = 503;
      code = "DATABASE_UNAVAILABLE";
      message =
        "The performance record is unavailable. This does not mean the show is unopened";
    }
    if (status === 500)
      console.error(
        JSON.stringify({ request: req.request, node, error: err.message }),
      );
    req.outcome = { ...req.outcome, error: code };
    res
      .status(status)
      .json({ statusCode: status, error: code, message, request: req.request });
  }
}
