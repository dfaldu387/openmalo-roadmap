import { createHash, randomBytes } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { env } from "../config/index.js";
import { query } from "../db.js";
import { forbidden, HttpError } from "./errors.js";

export const SESSION_COOKIE = "rm_session";

export type Role = "admin" | "manager" | "team" | "client";

export interface Viewer {
  id: number;
  name: string;
  email: string;
  role: Role;
  clientId: number | null;
  /** True after an admin set a temporary password. Only password changes are allowed until it is replaced. */
  mustChangePassword: boolean;
}

declare module "express-serve-static-core" {
  interface Request {
    viewer?: Viewer;
  }
}

// Managers and team members work on the roadmap; only admins also manage clients and people.
export const isTeam = (viewer: Viewer) => viewer.role === "admin" || viewer.role === "manager" || viewer.role === "team";

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

/** Creates a session row and returns the raw token for the cookie. Only its hash is stored. */
export async function createSession(userId: number): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await query(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + make_interval(hours => $3))`,
    [hashToken(token), userId, env.SESSION_TTL_HOURS],
  );
  return token;
}

export function setSessionCookie(res: Response, token: string) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: env.SESSION_COOKIE_SECURE,
    sameSite: "lax",
    path: "/",
    maxAge: env.SESSION_TTL_HOURS * 3600 * 1000,
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    secure: env.SESSION_COOKIE_SECURE,
    sameSite: "lax",
    path: "/",
  });
}

/** Loads the signed-in user from the session cookie. Attaches req.viewer or does nothing. */
export async function loadViewer(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (!token) return next();
    const rows = await query<{
      id: number;
      name: string;
      email: string;
      role: Role;
      client_id: number | null;
      must_change_password: boolean;
    }>(
      `SELECT u.id, u.name, u.email, u.role, u.client_id, u.must_change_password
         FROM sessions s
         JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1
          AND s.expires_at > now()
          AND u.archived_at IS NULL`,
      [hashToken(token)],
    );
    const row = rows[0];
    if (row) {
      req.viewer = {
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        clientId: row.client_id,
        mustChangePassword: row.must_change_password,
      };
      void query("UPDATE sessions SET last_seen_at = now() WHERE token_hash = $1", [
        hashToken(token),
      ]).catch(() => {});
    }
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.viewer) return next(new HttpError(401, "Sign in to continue."));
  next();
}

/** Blocks everything except password changes until a temporary password is replaced. */
export function requireCurrentPassword(req: Request, _res: Response, next: NextFunction) {
  if (req.viewer?.mustChangePassword) {
    return next(
      new HttpError(403, "Set a new password before you continue."),
    );
  }
  next();
}

export function requireTeam(req: Request, _res: Response, next: NextFunction) {
  if (!req.viewer) return next(new HttpError(401, "Sign in to continue."));
  if (!isTeam(req.viewer)) return next(forbidden("Only the team can do that."));
  next();
}

/**
 * Every write must come from our own web origin. Browsers always send Origin on
 * cross-site POSTs, so a missing or different value is refused.
 */
export function requireSameOrigin(req: Request, _res: Response, next: NextFunction) {
  const origin = req.headers.origin;
  if (origin !== env.WEB_ORIGIN) {
    return next(forbidden("That request came from a different site, so it was refused."));
  }
  next();
}
