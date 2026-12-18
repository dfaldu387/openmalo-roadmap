import { Router } from "express";
import argon2 from "argon2";
import { z } from "zod";
import { query } from "../db.js";
import { changeOwnPassword, updateOwnName } from "../domain/admin.js";
import { asyncHandler, firstZodMessage, HttpError } from "../http/errors.js";
import {
  clearSessionCookie,
  createSession,
  hashToken,
  parseCookies,
  requireAuth,
  requireSameOrigin,
  SESSION_COOKIE,
  setSessionCookie,
} from "../http/session.js";

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;
const failures = new Map<string, { count: number; firstAt: number }>();

function tooManyAttempts(key: string): boolean {
  const entry = failures.get(key);
  if (!entry) return false;
  if (Date.now() - entry.firstAt > LOGIN_WINDOW_MS) {
    failures.delete(key);
    return false;
  }
  return entry.count >= LOGIN_MAX_FAILURES;
}

function recordFailure(key: string) {
  const entry = failures.get(key);
  if (!entry || Date.now() - entry.firstAt > LOGIN_WINDOW_MS) {
    failures.set(key, { count: 1, firstAt: Date.now() });
  } else {
    entry.count += 1;
  }
}

// Used when no account matches the email, so an unknown address costs the same time as a wrong password.
let decoyHash: Promise<string> | null = null;
function unknownUserHash(): Promise<string> {
  decoyHash ??= argon2.hash("decoy-password-that-matches-nothing");
  return decoyHash;
}

const loginSchema = z.object({
  email: z.string().trim().min(1, "Enter your email.").max(254),
  password: z.string().min(1, "Enter your password.").max(1024),
});

export const authRouter = Router();

authRouter.post(
  "/login",
  requireSameOrigin,
  asyncHandler(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, firstZodMessage(parsed.error));

    const email = parsed.data.email.toLowerCase();
    const limitKey = `${email}|${req.ip}`;
    if (tooManyAttempts(limitKey)) {
      throw new HttpError(429, "Too many sign-in attempts. Wait 15 minutes, then try again.");
    }

    const rows = await query<{ id: number; password_hash: string }>(
      "SELECT id, password_hash FROM users WHERE email = $1 AND archived_at IS NULL",
      [email],
    );
    const user = rows[0];
    const matches = await argon2.verify(user ? user.password_hash : await unknownUserHash(), parsed.data.password);
    if (!user || !matches) {
      recordFailure(limitKey);
      throw new HttpError(401, "That email and password do not match. Check them and try again.");
    }

    failures.delete(limitKey);
    const token = await createSession(user.id);
    setSessionCookie(res, token);
    res.json({ ok: true });
  }),
);

authRouter.post(
  "/logout",
  requireSameOrigin,
  asyncHandler(async (req, res) => {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (token) {
      await query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  }),
);

authRouter.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const viewer = req.viewer!;
    let clientName: string | null = null;
    if (viewer.clientId !== null) {
      const rows = await query<{ name: string }>("SELECT name FROM clients WHERE id = $1", [
        viewer.clientId,
      ]);
      clientName = rows[0]?.name ?? null;
    }
    res.json({
      id: viewer.id,
      name: viewer.name,
      email: viewer.email,
      role: viewer.role,
      clientId: viewer.clientId,
      clientName,
      mustChangePassword: viewer.mustChangePassword,
    });
  }),
);

// Own profile and password. These stay open while a temporary password must be changed.
authRouter.post(
  "/profile",
  requireSameOrigin,
  requireAuth,
  asyncHandler(async (req, res) => {
    await updateOwnName(req.viewer!.id, req.body);
    res.json({ ok: true });
  }),
);

authRouter.post(
  "/password",
  requireSameOrigin,
  requireAuth,
  asyncHandler(async (req, res) => {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE] ?? "";
    await changeOwnPassword(req.viewer!.id, token, req.body, hashToken);
    res.json({ ok: true });
  }),
);

/** The signed-in person's sessions, so they can see where they are signed in. */
authRouter.get(
  "/sessions",
  requireAuth,
  asyncHandler(async (req, res) => {
    const current = hashToken(parseCookies(req.headers.cookie)[SESSION_COOKIE] ?? "");
    const rows = await query<{ token_hash: string; created_at: Date; last_seen_at: Date; expires_at: Date }>(
      "SELECT token_hash, created_at, last_seen_at, expires_at FROM sessions WHERE user_id = $1 AND expires_at > now() ORDER BY last_seen_at DESC",
      [req.viewer!.id],
    );
    res.json({
      sessions: rows.map((r) => ({
        createdAt: r.created_at,
        lastSeenAt: r.last_seen_at,
        expiresAt: r.expires_at,
        current: r.token_hash === current,
      })),
    });
  }),
);

authRouter.post(
  "/sessions/revoke-others",
  requireSameOrigin,
  requireAuth,
  asyncHandler(async (req, res) => {
    const current = hashToken(parseCookies(req.headers.cookie)[SESSION_COOKIE] ?? "");
    await query("DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2", [req.viewer!.id, current]);
    res.json({ ok: true });
  }),
);
