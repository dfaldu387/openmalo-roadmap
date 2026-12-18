import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import request from "supertest";
import type { Express } from "express";

export const ORIGIN = "http://localhost:5174";
export const DEV_PASSWORD = "DevOnly-OpenMalo-2026!";
export const ADMIN = "admin@roadmap.test";
export const TEAM = "team@roadmap.test";
export const CLIENT = "client@acme.test";

const REPO_ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../..");

/** Drops, recreates and seeds the test database through the real migration runner and seed script. */
export function resetDatabase() {
  const env = { ...process.env, NODE_ENV: "test" };
  const run = (script: string, args: string[]) =>
    execFileSync(process.execPath, [resolve(REPO_ROOT, script), ...args], { cwd: REPO_ROOT, env, stdio: "pipe" });
  try {
    run("db/migrate.mjs", ["drop", "--yes"]);
  } catch {
    // Nothing to drop on a fresh database.
  }
  run("db/migrate.mjs", ["create"]);
  run("db/seed.mjs", []);
}

/** A supertest agent that keeps the session cookie between requests. */
export async function signIn(app: Express, email: string) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/login").set("Origin", ORIGIN).send({ email, password: DEV_PASSWORD });
  if (res.status !== 200) throw new Error(`sign-in failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return agent;
}

/** Writes go through the same-origin check, so every mutating request sets Origin. */
export async function write(agent: ReturnType<typeof request.agent>, body: Record<string, unknown>) {
  return agent.post("/api/roadmap").set("Origin", ORIGIN).send(body);
}

export interface RoadmapBody {
  view: "team" | "client";
  health: string;
  summary: {
    projects: { total: number; atRisk: number; onTrack: number };
    checks: { total: number; done: number; atRisk: number; dueSoon: number; needsClient: number; free?: number };
    newRequests: number;
  };
  projects: Array<{
    id: number;
    code: string;
    name: string;
    milestones: Array<{
      id: number;
      name: string;
      checks: Array<Record<string, unknown> & { id: number; text: string; status: string }>;
    }>;
  }>;
}

export async function getRoadmap(agent: ReturnType<typeof request.agent>, query = ""): Promise<RoadmapBody> {
  const res = await agent.get(`/api/roadmap${query}`);
  if (res.status !== 200) throw new Error(`GET roadmap failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as RoadmapBody;
}

/** Finds a check by its text anywhere in a roadmap body. */
export function findCheck(body: RoadmapBody, text: string) {
  for (const p of body.projects) {
    for (const m of p.milestones) {
      const c = m.checks.find((x) => x.text === text);
      if (c) return { project: p, milestone: m, check: c };
    }
  }
  throw new Error(`no check named "${text}"`);
}
