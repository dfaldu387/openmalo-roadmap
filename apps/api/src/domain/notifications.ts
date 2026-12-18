// Alerts for the signed-in person. Alerts are computed from the same roadmap the viewer can
// already see, so nobody is told about anything outside their scope. Only "read" state is stored.
import { z } from "zod";
import type pg from "pg";
import { query } from "../db.js";
import { isTeam, type Viewer } from "../http/session.js";
import { loadRoadmap } from "./readModel.js";
import { HttpError } from "../http/errors.js";

export type AlertSeverity = "high" | "medium" | "info";

export interface Alert {
  key: string;
  kind: "overdue" | "due_soon" | "blocked" | "waiting_client" | "project_risk" | "new_requests" | "needs_you" | "done";
  severity: AlertSeverity;
  title: string;
  detail: string;
  href: string;
  read: boolean;
}

const SEVERITY_ORDER: Record<AlertSeverity, number> = { high: 0, medium: 1, info: 2 };

/** Keys are stable, so a read alert stays read until its underlying state changes kind. */
export async function listAlerts(viewer: Viewer): Promise<{ alerts: Alert[]; unread: number }> {
  const team = isTeam(viewer);
  const model = await loadRoadmap({ viewer, view: team ? "team" : "client" });
  const built = team ? teamAlerts(model, viewer) : clientAlerts(model);

  const readRows = await query<{ alert_key: string }>("SELECT alert_key FROM notification_reads WHERE user_id = $1", [viewer.id]);
  const readKeys = new Set(readRows.map((r) => r.alert_key));

  const alerts = built
    .map((a) => ({ ...a, read: readKeys.has(a.key) }))
    .sort((a, b) => Number(a.read) - Number(b.read) || SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  return { alerts, unread: alerts.filter((a) => !a.read).length };
}

type Model = Awaited<ReturnType<typeof loadRoadmap>>;

function teamAlerts(model: Model, viewer: Viewer): Omit<Alert, "read">[] {
  const out: Omit<Alert, "read">[] = [];
  for (const p of model.projects) {
    if (p.archived) continue;
    const mine = p.projectManagerId === viewer.id || (p.members ?? []).some((m) => m.id === viewer.id);
    if (mine && p.flags.atRisk) {
      out.push({
        key: `project_risk:${p.id}`,
        kind: "project_risk",
        severity: "high",
        title: `${p.code} is at risk`,
        detail: `${p.name} · ${p.flags.atRiskMilestones} milestone${p.flags.atRiskMilestones === 1 ? "" : "s"} at risk`,
        href: `/projects/${p.id}`,
      });
    }
    for (const m of p.milestones) {
      if (m.archived) continue;
      for (const c of m.checks) {
        const ownerId = "ownerId" in c ? c.ownerId : null;
        if (c.archived || c.status === "done" || ownerId !== viewer.id) continue;
        const where = `${p.code} · ${m.name}`;
        if (c.daysLeft !== null && c.daysLeft < 0) {
          out.push({ key: `overdue:${c.id}`, kind: "overdue", severity: "high", title: `Overdue: ${c.text}`, detail: `${where} · was due ${c.effectiveDue ?? "—"}`, href: "/tasks" });
        } else if (c.daysLeft !== null && c.daysLeft <= 2) {
          out.push({ key: `due_soon:${c.id}`, kind: "due_soon", severity: "medium", title: `Due ${c.daysLeft === 0 ? "today" : `in ${c.daysLeft} day${c.daysLeft === 1 ? "" : "s"}`}: ${c.text}`, detail: where, href: "/tasks" });
        }
        if (c.status === "blocked") {
          out.push({ key: `blocked:${c.id}`, kind: "blocked", severity: "high", title: `Blocked: ${c.text}`, detail: where, href: "/tasks" });
        }
        if (c.status === "needs_client") {
          out.push({ key: `waiting_client:${c.id}`, kind: "waiting_client", severity: "info", title: `Waiting on the client: ${c.text}`, detail: where, href: "/tasks" });
        }
      }
    }
  }
  const requests = model.summary.newRequests ?? 0;
  if (requests > 0) {
    out.push({
      key: `new_requests:${requests}`,
      kind: "new_requests",
      severity: "medium",
      title: `${requests} new client request${requests === 1 ? "" : "s"}`,
      detail: "Review them on the Requests page",
      href: "/requests",
    });
  }
  return out;
}

function clientAlerts(model: Model): Omit<Alert, "read">[] {
  const out: Omit<Alert, "read">[] = [];
  const weekAgo = addDays(model.today, -7);
  const threeDays = addDays(model.today, 3);
  for (const p of model.projects) {
    if (p.archived) continue;
    for (const m of p.milestones) {
      if (m.archived) continue;
      for (const c of m.checks) {
        if (c.archived) continue;
        if (c.status === "needs_client") {
          out.push({ key: `needs:${c.id}`, kind: "needs_you", severity: "high", title: `Needs your input: ${c.text}`, detail: `${p.name} · ${m.name}`, href: "/roadmap" });
        } else if (c.status === "done" && c.doneDate && c.doneDate >= weekAgo) {
          out.push({ key: `done:${c.id}`, kind: "done", severity: "info", title: `Finished: ${c.text}`, detail: `${p.name} · ${m.name}`, href: "/roadmap" });
        } else if (c.status !== "done" && c.effectiveDue && c.effectiveDue >= model.today && c.effectiveDue <= threeDays) {
          out.push({ key: `due_soon:${c.id}`, kind: "due_soon", severity: "medium", title: `Due soon: ${c.text}`, detail: `${p.name} · ${m.name}`, href: "/roadmap" });
        }
      }
    }
  }
  return out;
}

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const keysSchema = z.object({ keys: z.array(z.string().min(1).max(120)).max(500) });

/** Marks alerts read for this viewer. Runs inside the write transaction. */
export async function markAlertsRead(c: pg.PoolClient, viewer: Viewer, data: unknown): Promise<number> {
  const parsed = keysSchema.safeParse(data);
  if (!parsed.success) throw new HttpError(400, "Choose which alerts to mark as read.");
  const keys = [...new Set(parsed.data.keys)];
  if (keys.length === 0) return 0;
  await c.query(
    `INSERT INTO notification_reads (user_id, alert_key)
     SELECT $1, k FROM unnest($2::text[]) AS k
     ON CONFLICT (user_id, alert_key) DO NOTHING`,
    [viewer.id, keys],
  );
  return keys.length;
}
