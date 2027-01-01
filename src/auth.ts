import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { compare, hashSync } from "bcryptjs";
import type { Request } from "express";
import jwt from "jsonwebtoken";
import { randomBytes, randomUUID } from "node:crypto";
import { db, url } from "./database";
import { RevokedSession } from "./entities";
import { ROLES } from "./show";

const secret = process.env.JWT_SECRET || randomBytes(48).toString("hex");
if (url && (process.env.JWT_SECRET?.length ?? 0) < 32)
  throw new Error(
    "JWT_SECRET must be set to at least 32 characters, shared by every replica",
  );
// The hosted demo documents its examiner accounts. Compose requires generated passwords.
const demo = !!process.env.VERCEL;
const credentials = new Map(
  ROLES.map((role) => {
    const pass = process.env[role.toUpperCase() + "_PASSWORD"];
    if (url && !pass && !demo)
      throw new Error(`${role.toUpperCase()}_PASSWORD must be set`);
    return [role, hashSync(pass || role + "-local", 10)];
  }),
);
export const TTL = Number(process.env.SESSION_SECONDS || 2700);
const claims = { issuer: "parallax", audience: "console" };
export type Actor = Request & {
  actor: string;
  session: { jti: string; exp: number };
  request: string;
};

export async function signIn(name: string, password: string) {
  if (!(await compare(password, credentials.get(name)!)))
    throw new UnauthorizedException("Wrong desk or access phrase");
  const token = jwt.sign({}, secret, {
    ...claims,
    subject: name,
    expiresIn: TTL,
    jwtid: randomUUID(),
  });
  return { role: name, token, expiresAt: Math.floor(Date.now() / 1000) + TTL };
}
/** Recorded in PostgreSQL, so every replica refuses the token from now on. */
export async function signOut(s: { jti: string; exp: number }) {
  const repo = db.getRepository(RevokedSession);
  await repo
    .createQueryBuilder()
    .insert()
    .values({ jti: s.jti, expiresAt: s.exp })
    .orIgnore()
    .execute();
  await repo
    .createQueryBuilder()
    .delete()
    .where("expires_at < :now", { now: Math.floor(Date.now() / 1000) })
    .execute();
}
export const COOKIE = "parallax_session";

@Injectable()
export class SessionGuard implements CanActivate {
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Actor>();
    const header = req.headers.authorization;
    const token = header?.startsWith("Bearer ")
      ? header.slice(7)
      : req.headers.cookie
          ?.split("; ")
          .find((c) => c.startsWith(COOKIE + "="))
          ?.slice(COOKIE.length + 1);
    if (!token) throw new UnauthorizedException("Sign in first");
    let p: jwt.JwtPayload;
    try {
      p = jwt.verify(token, secret, {
        ...claims,
        algorithms: ["HS256"],
      }) as jwt.JwtPayload;
    } catch (e) {
      throw new UnauthorizedException(
        (e as Error).name === "TokenExpiredError"
          ? "Session expired"
          : "Invalid session",
      );
    }
    if (await db.getRepository(RevokedSession).findOneBy({ jti: p.jti! }))
      throw new UnauthorizedException("Signed out");
    req.actor = p.sub!;
    req.session = { jti: p.jti!, exp: p.exp! };
    return true;
  }
}
