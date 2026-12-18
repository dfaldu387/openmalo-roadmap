// Team reads for clients, people, tasks and search. Every answer is built on the
// same shared rules as the roadmap, so a count here always matches the roadmap.
// Client users never reach the team routes (requireTeam). Search is open to all
// signed-in users, but its scope is decided on the server for each viewer.

import { Router } from "express";
import { z } from "zod";
import {
  businessToday,
  checkFlags,
  CHECK_STATUSES,
  weekStartMonday,
  type DateString,
} from "@roadmap/shared";
import { env } from "../config/index.js";
import { query } from "../db.js";
import { assembleRoadmap, loadRows, toCheckInput, type CheckRow } from "../domain/readModel.js";
import { FIELD_LABELS } from "../domain/labels.js";
import { asyncHandler, HttpError, notFound } from "../http/errors.js";
import { isTeam, requireAuth, requireCurrentPassword, requireTeam, type Viewer } from "../http/session.js";

const zone = env.BUSINESS_TIME_ZONE;
const optionalId = z.preprocess((v) => (v === undefined || v === "" ? undefined : v), z.coerce.number().int().positive().optional());
const optionalText = z.preprocess((v) => (v === undefined || v === "" ? undefined : v), z.string().trim().max(120).optional());

function parse<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new HttpError(400, result.error.issues[0]?.message ?? "Some details are not valid.");
  return result.data;
}

type Snapshot = ReturnType<typeof assembleRoadmap>;
type OutProject = Snapshot["projects"][number];

/** The team's full roadmap picture, built the same way the roadmap page builds it. */
async function teamSnapshot(
  viewer: Viewer,
  opts: { clientId?: number; includeArchived?: boolean; includeArchivedClients?: boolean },
): Promise<Snapshot> {
  const rows = await loadRows({
    viewer,
    view: "team",
    clientId: opts.clientId,
    includeArchived: opts.includeArchived === true,
    includeArchivedClients: opts.includeArchivedClients === true,
  });
  return assembleRoadmap({ ...rows, today: businessToday(zone), timeZone: zone });
}

/** Counted checks in one project: archived ones and open client requests are excluded, as in the shared rules. */
function countedChecks(p: OutProject) {
  return p.milestones
    .flatMap((m) => m.checks)
    .filter((c) => !c.archived && (c.requestState === null || c.requestState === "accepted"));
}

function projectStats(p: OutProject) {
  const checks = countedChecks(p);
  const done = checks.filter((c) => c.flags.done).length;
  const total = checks.length;
  return { done, total, completed: total > 0 && done === total, atRisk: p.flags.atRisk };
}

/** Same definitions the roadmap uses: completed means every counted check is done; progress is done over counted. */
function clientStats(projects: OutProject[]) {
  let activeProjects = 0;
  let completedProjects = 0;
  let atRiskProjects = 0;
  let done = 0;
  let total = 0;
  let milestones = 0;
  for (const p of projects) {
    if (p.archived) continue;
    const s = projectStats(p);
    if (s.completed) completedProjects++;
    else activeProjects++;
    if (s.atRisk) atRiskProjects++;
    done += s.done;
    total += s.total;
    milestones += p.milestones.filter((m) => !m.archived).length;
  }
  return {
    projectCount: projects.filter((p) => !p.archived).length,
    activeProjects,
    completedProjects,
    atRiskProjects,
    milestones,
    progress: { done, total, ratio: total === 0 ? 0 : done / total },
    outstandingTasks: total - done,
    completedTasks: done,
  };
}

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------

export const clientsRouter = Router();
clientsRouter.use(requireAuth, requireCurrentPassword, requireTeam);

const clientListQuery = z.object({
  q: optionalText,
  status: z.enum(["active", "prospect", "on_hold"]).optional(),
  archived: z.enum(["0", "1"]).optional(),
  projects: z.enum(["any", "none", "with", "multi"]).optional(),
  sort: z.enum(["name", "created", "active", "atRisk", "progress", "projects"]).optional(),
  dir: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

clientsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = parse(clientListQuery, req.query);
    const viewer = req.viewer!;
    const archived = q.archived === "1";
    const snap = await teamSnapshot(viewer, { includeArchivedClients: true });

    const rows = await query<{
      id: number; name: string; slug: string; status: string; contact_name: string | null;
      contact_email: string | null; contact_phone: string | null; logo_url: string | null;
      created_at: Date; archived_at: Date | null;
    }>(
      `SELECT id, name, slug, status, contact_name, contact_email, contact_phone, logo_url, created_at, archived_at
         FROM clients
        WHERE ($1 AND archived_at IS NOT NULL) OR (NOT $1 AND archived_at IS NULL)`,
      [archived],
    );
    const users = await query<{ client_id: number; n: number }>(
      "SELECT client_id, count(*)::int AS n FROM users WHERE role = 'client' AND archived_at IS NULL GROUP BY client_id",
    );
    const userCount = new Map(users.map((u) => [u.client_id, u.n]));

    let items = rows.map((c) => {
      const projects = snap.projects.filter((p) => p.clientId === c.id);
      const stats = clientStats(projects);
      return {
        id: c.id,
        name: c.name,
        slug: c.slug,
        status: c.status,
        contactName: c.contact_name,
        contactEmail: c.contact_email,
        contactPhone: c.contact_phone,
        logoUrl: c.logo_url,
        archived: c.archived_at !== null,
        createdAt: c.created_at,
        userCount: userCount.get(c.id) ?? 0,
        ...stats,
      };
    });

    const term = q.q?.toLowerCase();
    if (term) {
      items = items.filter((c) =>
        [c.name, c.slug, c.contactName ?? "", c.contactEmail ?? ""].some((v) => v.toLowerCase().includes(term)),
      );
    }
    if (q.status) items = items.filter((c) => c.status === q.status);
    if (q.projects === "none") items = items.filter((c) => c.projectCount === 0);
    if (q.projects === "with") items = items.filter((c) => c.projectCount >= 1);
    if (q.projects === "multi") items = items.filter((c) => c.projectCount >= 3);

    const sortKey = q.sort ?? "name";
    const dir = (q.dir ?? (sortKey === "name" ? "asc" : "desc")) === "asc" ? 1 : -1;
    const value = (c: (typeof items)[number]): number | string => {
      switch (sortKey) {
        case "created": return new Date(c.createdAt).getTime();
        case "active": return c.activeProjects;
        case "atRisk": return c.atRiskProjects;
        case "progress": return c.progress.ratio;
        case "projects": return c.projectCount;
        default: return c.name.toLowerCase();
      }
    };
    items.sort((a, b) => {
      const va = value(a);
      const vb = value(b);
      if (va < vb) return -1 * dir;
      if (va > vb) return 1 * dir;
      return a.name.localeCompare(b.name);
    });

    const pageSize = q.pageSize ?? 20;
    const page = q.page ?? 1;
    const total = items.length;
    res.json({
      items: items.slice((page - 1) * pageSize, page * pageSize),
      total,
      page,
      pageSize,
      today: snap.today,
    });
  }),
);

clientsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = parse(z.coerce.number().int().positive(), req.params.id);
    const viewer = req.viewer!;
    const client = (await query<Record<string, unknown>>(
      `SELECT id, name, slug, status, contact_name, contact_email, contact_phone, website, logo_url,
              description, internal_notes, archived_at, created_at
         FROM clients WHERE id = $1`,
      [id],
    ))[0];
    if (!client) throw notFound();

    const snap = await teamSnapshot(viewer, { clientId: id, includeArchived: true, includeArchivedClients: true });
    const projects = snap.projects.filter((p) => p.clientId === id);
    const live = projects.filter((p) => !p.archived);

    // Upcoming deadlines: open counted checks due within the next 14 days, or already late.
    const deadlines = live
      .flatMap((p) =>
        p.milestones.flatMap((m) =>
          m.checks
            .filter((c) => !c.archived && !c.flags.done && (c.requestState === null || c.requestState === "accepted"))
            .filter((c) => c.daysLeft !== null && c.daysLeft <= 14)
            .map((c) => ({
              id: c.id,
              text: c.text,
              status: c.status,
              dueDate: c.effectiveDue,
              daysLeft: c.daysLeft,
              ownerName: c.ownerName,
              projectCode: p.code,
              projectName: p.name,
              milestoneName: m.name,
            })),
        ),
      )
      .sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0))
      .slice(0, 12);

    const contacts = await query<{ id: number; name: string; email: string; archived_at: Date | null; must_change_password: boolean; last_seen_at: Date | null }>(
      `SELECT u.id, u.name, u.email, u.archived_at, u.must_change_password,
              (SELECT max(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id) AS last_seen_at
         FROM users u WHERE u.client_id = $1 AND u.role = 'client' ORDER BY u.name`,
      [id],
    );

    const activity = await query<{
      at: Date; action: string; field: string | null; old_value: string | null; new_value: string | null;
      reason: string | null; parent_type: string; actor_name: string | null;
    }>(
      `SELECT e.at, e.action, e.field, e.old_value, e.new_value, e.reason, e.parent_type, u.name AS actor_name
         FROM events e LEFT JOIN users u ON u.id = e.actor_id
        WHERE e.client_id = $1
        ORDER BY e.at DESC, e.id DESC LIMIT 30`,
      [id],
    );

    const requestCounts = (await query<{ new_count: number; accepted: number; declined: number }>(
      `SELECT count(*) FILTER (WHERE ch.request_state = 'new')::int AS new_count,
              count(*) FILTER (WHERE ch.request_state = 'accepted')::int AS accepted,
              count(*) FILTER (WHERE ch.request_state = 'declined')::int AS declined
         FROM checks ch JOIN milestones m ON m.id = ch.milestone_id JOIN projects p ON p.id = m.project_id
        WHERE p.client_id = $1 AND ch.request_state IS NOT NULL`,
      [id],
    ))[0];
    const releaseCount = (await query<{ n: number }>(
      "SELECT count(*)::int AS n FROM releases WHERE client_id = $1 AND archived_at IS NULL",
      [id],
    ))[0]?.n ?? 0;

    res.json({
      client: {
        id: client.id,
        name: client.name,
        slug: client.slug,
        status: client.status,
        contactName: client.contact_name,
        contactEmail: client.contact_email,
        contactPhone: client.contact_phone,
        website: client.website,
        logoUrl: client.logo_url,
        description: client.description,
        internalNotes: client.internal_notes,
        archived: client.archived_at !== null,
        createdAt: client.created_at,
      },
      today: snap.today,
      stats: clientStats(projects),
      projects: projects.map((p) => {
        const s = projectStats(p);
        return {
          id: p.id,
          code: p.code,
          name: p.name,
          colour: p.colour,
          archived: p.archived,
          startDate: p.startDate,
          ourDate: p.ourDate,
          clientDate: p.clientDate,
          projectManagerName: p.projectManagerName ?? null,
          progress: p.progress,
          atRisk: s.atRisk,
          completed: s.completed,
        };
      }),
      contacts: contacts.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        active: u.archived_at === null,
        mustChangePassword: u.must_change_password,
        lastSeenAt: u.last_seen_at,
      })),
      deadlines,
      activity: activity.map((a) => ({
        at: a.at,
        action: a.action,
        parentType: a.parent_type,
        field: a.field === null ? null : (FIELD_LABELS[a.field] ?? a.field),
        oldValue: a.old_value,
        newValue: a.new_value,
        reason: a.reason,
        actor: a.actor_name ?? "Removed user",
      })),
      requests: {
        new: requestCounts?.new_count ?? 0,
        accepted: requestCounts?.accepted ?? 0,
        declined: requestCounts?.declined ?? 0,
      },
      releaseCount,
    });
  }),
);

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

export const usersRouter = Router();
usersRouter.use(requireAuth, requireCurrentPassword, requireTeam);

const userListQuery = z.object({
  q: optionalText,
  role: z.enum(["admin", "manager", "team", "client"]).optional(),
  status: z.enum(["active", "off", "all"]).optional(),
  clientId: optionalId,
});

usersRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = parse(userListQuery, req.query);
    const params: unknown[] = [];
    const where: string[] = [];
    const add = (sql: string, value: unknown) => {
      params.push(value);
      where.push(sql.replace("?", `$${params.length}`));
    };
    if (q.q) {
      params.push(q.q);
      const n = params.length;
      where.push(`(u.name ILIKE '%' || $${n} || '%' OR u.email ILIKE '%' || $${n} || '%')`);
    }
    if (q.role) add("u.role = ?", q.role);
    if (q.clientId) add("u.client_id = ?", q.clientId);
    if (q.status === "active" || q.status === undefined) where.push("u.archived_at IS NULL");
    if (q.status === "off") where.push("u.archived_at IS NOT NULL");

    const rows = await query<{
      id: number; name: string; email: string; role: string; client_id: number | null; client_name: string | null;
      archived_at: Date | null; must_change_password: boolean; last_seen_at: Date | null; last_activity_at: Date | null;
      open_tasks: number; done_tasks: number; project_count: number;
    }>(
      `SELECT u.id, u.name, u.email, u.role, u.client_id, c.name AS client_name, u.archived_at,
              u.must_change_password,
              (SELECT max(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id) AS last_seen_at,
              (SELECT max(e.at) FROM events e WHERE e.actor_id = u.id) AS last_activity_at,
              (SELECT count(*)::int FROM checks ch WHERE ch.owner_id = u.id AND ch.archived_at IS NULL
                 AND ch.status <> 'done' AND (ch.request_state IS NULL OR ch.request_state = 'accepted')) AS open_tasks,
              (SELECT count(*)::int FROM checks ch WHERE ch.owner_id = u.id AND ch.status = 'done'
                 AND (ch.request_state IS NULL OR ch.request_state = 'accepted')) AS done_tasks,
              (SELECT count(DISTINCT x.project_id)::int FROM (
                 SELECT pm.project_id FROM project_members pm WHERE pm.user_id = u.id
                 UNION SELECT p.id FROM projects p WHERE p.project_manager_id = u.id) x) AS project_count
         FROM users u LEFT JOIN clients c ON c.id = u.client_id
        ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY u.archived_at IS NOT NULL, u.name`,
      params,
    );
    res.json({
      items: rows.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        clientId: u.client_id,
        clientName: u.client_name,
        active: u.archived_at === null,
        mustChangePassword: u.must_change_password,
        lastSeenAt: u.last_seen_at,
        lastActivityAt: u.last_activity_at,
        openTasks: u.open_tasks,
        doneTasks: u.done_tasks,
        projectCount: u.project_count,
      })),
    });
  }),
);

usersRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = parse(z.coerce.number().int().positive(), req.params.id);
    const user = (await query<{ id: number; name: string; email: string; role: string; client_id: number | null; client_name: string | null; archived_at: Date | null; must_change_password: boolean; created_at: Date }>(
      `SELECT u.id, u.name, u.email, u.role, u.client_id, c.name AS client_name, u.archived_at, u.must_change_password, u.created_at
         FROM users u LEFT JOIN clients c ON c.id = u.client_id WHERE u.id = $1`,
      [id],
    ))[0];
    if (!user) throw notFound();

    const today = businessToday(zone);
    const tasks = await query<CheckRow & { milestone_name: string; our_date: string | null; project_code: string; project_name: string; client_name: string }>(
      `SELECT ch.*, m.name AS milestone_name, m.our_date, p.code AS project_code, p.name AS project_name, c.name AS client_name
         FROM checks ch
         JOIN milestones m ON m.id = ch.milestone_id
         JOIN projects p ON p.id = m.project_id
         JOIN clients c ON c.id = p.client_id
        WHERE ch.owner_id = $1 AND ch.archived_at IS NULL
          AND (ch.request_state IS NULL OR ch.request_state = 'accepted')
        ORDER BY (ch.status = 'done'), ch.due_date NULLS LAST, ch.id
        LIMIT 200`,
      [id],
    );
    const openTasks = tasks.filter((t) => t.status !== "done");
    const doneTasks = tasks.filter((t) => t.status === "done");

    const projects = await query<{ id: number; code: string; name: string; client_name: string; role: string }>(
      `SELECT p.id, p.code, p.name, c.name AS client_name,
              CASE WHEN p.project_manager_id = $1 THEN 'Project manager' ELSE 'Team member' END AS role
         FROM projects p JOIN clients c ON c.id = p.client_id
        WHERE p.archived_at IS NULL AND NOT p.is_system
          AND (p.project_manager_id = $1 OR p.id IN (SELECT project_id FROM project_members WHERE user_id = $1))
        ORDER BY c.name, p.code`,
      [id],
    );

    const activity = await query<{ at: Date; action: string; field: string | null; old_value: string | null; new_value: string | null; reason: string | null; parent_type: string }>(
      `SELECT at, action, field, old_value, new_value, reason, parent_type
         FROM events WHERE actor_id = $1 ORDER BY at DESC, id DESC LIMIT 40`,
      [id],
    );
    const sessions = await query<{ last_seen_at: Date | null }>(
      "SELECT max(last_seen_at) AS last_seen_at FROM sessions WHERE user_id = $1",
      [id],
    );

    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        clientId: user.client_id,
        clientName: user.client_name,
        active: user.archived_at === null,
        mustChangePassword: user.must_change_password,
        createdAt: user.created_at,
        lastSeenAt: sessions[0]?.last_seen_at ?? null,
      },
      today,
      openTasks: openTasks.map((t) => taskOut(t, today, zone)),
      doneTaskCount: doneTasks.length,
      projects: projects.map((p) => ({ id: p.id, code: p.code, name: p.name, clientName: p.client_name, role: p.role })),
      activity: activity.map((a) => ({
        at: a.at,
        action: a.action,
        parentType: a.parent_type,
        field: a.field === null ? null : (FIELD_LABELS[a.field] ?? a.field),
        oldValue: a.old_value,
        newValue: a.new_value,
        reason: a.reason,
      })),
    });
  }),
);

// ---------------------------------------------------------------------------
// Tasks (the checks table, shown as tasks)
// ---------------------------------------------------------------------------

export const tasksRouter = Router();
tasksRouter.use(requireAuth, requireCurrentPassword, requireTeam);

const taskQuery = z.object({
  clientId: optionalId,
  projectId: optionalId,
  milestoneId: optionalId,
  owner: optionalText, // "me", "unassigned", or a user id
  status: z.enum(CHECK_STATUSES).optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
  due: z.enum(["overdue", "week", "fortnight", "none"]).optional(),
  archived: z.enum(["0", "1"]).optional(),
  q: optionalText,
});

/** One task as the Tasks screen shows it. Uses the shared flags, so the colours match the roadmap. */
function taskOut(row: CheckRow & { milestone_name?: string; our_date?: string | null; project_code?: string; project_name?: string; client_name?: string; owner_name?: string | null; done_by_name?: string | null; client_id?: number; project_id?: number; milestone_id?: number; }, today: DateString, timeZone: string) {
  const ourDate = row.our_date ?? null;
  const cIn = toCheckInput(row, timeZone);
  const flags = checkFlags(cIn, { ourDate }, today);
  const effectiveDue = flags.daysLeft === null ? null : (row.due_date ?? ourDate);
  return {
    id: row.id,
    text: row.text,
    status: row.status,
    priority: row.priority,
    startDate: row.start_date,
    dueDate: row.due_date,
    effectiveDue,
    daysLeft: flags.daysLeft,
    ownerId: row.owner_id,
    ownerName: row.owner_name ?? null,
    free: !flags.done && (row.owner_id === null || row.free_to_pick),
    freeToPick: row.free_to_pick,
    windowDays: row.window_days,
    clientId: row.client_id ?? null,
    clientName: row.client_name ?? null,
    projectId: row.project_id ?? null,
    projectCode: row.project_code ?? null,
    projectName: row.project_name ?? null,
    milestoneId: row.milestone_id,
    milestoneName: row.milestone_name ?? null,
    noteInternal: row.note_internal,
    noteForClient: row.note_for_client,
    proofUrl: row.proof_url,
    proofNote: row.proof_note,
    doneDate: row.done_at ? businessDateOf(row.done_at, timeZone) : null,
    doneBy: row.done_by_name ?? null,
    archived: row.archived_at !== null,
    flags: {
      atRisk: flags.atRisk,
      late: flags.late,
      windowShort: flags.windowShort,
      blocked: flags.blocked,
      needsClient: flags.needsClient,
      done: flags.done,
      reasons: flags.reasons,
    },
    updatedAt: row.updated_at,
  };
}

function businessDateOf(d: Date, timeZone: string): DateString {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

const TASK_SELECT = `SELECT ch.*, m.name AS milestone_name, m.our_date, m.id AS milestone_id,
        p.code AS project_code, p.name AS project_name, p.id AS project_id,
        c.name AS client_name, c.id AS client_id,
        o.name AS owner_name, d.name AS done_by_name
   FROM checks ch
   JOIN milestones m ON m.id = ch.milestone_id
   JOIN projects p ON p.id = m.project_id
   JOIN clients c ON c.id = p.client_id
   LEFT JOIN users o ON o.id = ch.owner_id
   LEFT JOIN users d ON d.id = ch.done_by`;

tasksRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = parse(taskQuery, req.query);
    const viewer = req.viewer!;
    const params: unknown[] = [];
    const where: string[] = [
      "NOT p.is_system",
      "(ch.request_state IS NULL OR ch.request_state = 'accepted')",
    ];
    const add = (sql: string, value: unknown) => {
      params.push(value);
      where.push(sql.replace("?", `$${params.length}`));
    };
    if (q.archived !== "1") where.push("ch.archived_at IS NULL AND m.archived_at IS NULL AND p.archived_at IS NULL");
    if (q.clientId) add("c.id = ?", q.clientId);
    if (q.projectId) add("p.id = ?", q.projectId);
    if (q.milestoneId) add("m.id = ?", q.milestoneId);
    if (q.status) add("ch.status = ?", q.status);
    if (q.priority) add("ch.priority = ?", q.priority);
    if (q.owner === "me") add("ch.owner_id = ?", viewer.id);
    else if (q.owner === "unassigned") where.push("ch.owner_id IS NULL");
    else if (q.owner) {
      const ownerId = Number(q.owner);
      if (!Number.isInteger(ownerId) || ownerId < 1) throw new HttpError(400, "Choose an owner from the list.");
      add("ch.owner_id = ?", ownerId);
    }
    if (q.q) add("ch.text ILIKE '%' || ? || '%'", q.q);

    const rows = await query<CheckRow & Record<string, unknown>>(
      `${TASK_SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY ch.due_date NULLS LAST, ch.priority DESC, ch.id
       LIMIT 2000`,
      params,
    );
    const today = businessToday(zone);
    let tasks = rows.map((r) => taskOut(r as never, today, zone));

    if (q.due === "overdue") tasks = tasks.filter((t) => t.flags.late);
    if (q.due === "week") tasks = tasks.filter((t) => !t.flags.done && t.daysLeft !== null && t.daysLeft >= 0 && t.daysLeft <= 7);
    if (q.due === "fortnight") tasks = tasks.filter((t) => !t.flags.done && t.daysLeft !== null && t.daysLeft >= 0 && t.daysLeft <= 14);
    if (q.due === "none") tasks = tasks.filter((t) => t.effectiveDue === null);

    const weekStart = weekStartMonday(today);
    const open = tasks.filter((t) => !t.flags.done);
    const counts = {
      total: tasks.length,
      open: open.length,
      overdue: open.filter((t) => t.flags.late).length,
      atRisk: open.filter((t) => t.flags.atRisk).length,
      dueSoon: open.filter((t) => t.daysLeft !== null && t.daysLeft >= 0 && t.daysLeft <= 14).length,
      unassigned: open.filter((t) => t.ownerId === null).length,
      doneThisWeek: tasks.filter((t) => t.doneDate !== null && t.doneDate >= weekStart).length,
      byStatus: Object.fromEntries(CHECK_STATUSES.map((s) => [s, tasks.filter((t) => t.status === s).length])),
    };
    const owners = new Map<string, { ownerId: number | null; ownerName: string; open: number; overdue: number }>();
    for (const t of open) {
      const key = String(t.ownerId ?? "none");
      const entry = owners.get(key) ?? { ownerId: t.ownerId, ownerName: t.ownerName ?? "Unassigned", open: 0, overdue: 0 };
      entry.open++;
      if (t.flags.late) entry.overdue++;
      owners.set(key, entry);
    }
    res.json({
      today,
      tasks,
      counts,
      workload: [...owners.values()].sort((a, b) => b.open - a.open || a.ownerName.localeCompare(b.ownerName)),
    });
  }),
);

tasksRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = parse(z.coerce.number().int().positive(), req.params.id);
    const row = (await query<CheckRow & Record<string, unknown>>(`${TASK_SELECT} WHERE ch.id = $1`, [id]))[0];
    if (!row) throw notFound();
    const today = businessToday(zone);
    const links = await query<{ id: number; kind: string; url: string; label: string | null }>(
      "SELECT id, kind, url, label FROM links WHERE parent_type = 'check' AND parent_id = $1 AND archived_at IS NULL ORDER BY id",
      [id],
    );
    const history = await query<{ at: Date; action: string; field: string | null; old_value: string | null; new_value: string | null; reason: string | null; actor_name: string | null }>(
      `SELECT e.at, e.action, e.field, e.old_value, e.new_value, e.reason, u.name AS actor_name
         FROM events e LEFT JOIN users u ON u.id = e.actor_id
        WHERE e.parent_type = 'check' AND e.parent_id = $1 ORDER BY e.at DESC, e.id DESC LIMIT 100`,
      [id],
    );
    res.json({
      task: taskOut(row as never, today, zone),
      links,
      history: history.map((h) => ({
        at: h.at,
        action: h.action,
        field: h.field === null ? null : (FIELD_LABELS[h.field] ?? h.field),
        oldValue: h.old_value,
        newValue: h.new_value,
        reason: h.reason,
        actor: h.actor_name ?? "Removed user",
      })),
    });
  }),
);

// ---------------------------------------------------------------------------
// Search. Everyone signed in can search, but only inside their own scope.
// ---------------------------------------------------------------------------

export const searchRouter = Router();
searchRouter.use(requireAuth, requireCurrentPassword);

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

searchRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = parse(z.object({ q: z.string().trim().min(2, "Type at least 2 letters.").max(80) }), req.query);
    const viewer = req.viewer!;
    const team = isTeam(viewer);
    const pattern = `%${escapeLike(q.q)}%`;
    // Clients: their own client only. Team: everything, active items only.
    const scopeClient = team ? null : viewer.clientId;
    const LIMIT = 8;

    const clients = team
      ? await query<{ id: number; name: string; slug: string }>(
          "SELECT id, name, slug FROM clients WHERE archived_at IS NULL AND (name ILIKE $1 ESCAPE '\\' OR slug ILIKE $1 ESCAPE '\\') ORDER BY name LIMIT $2",
          [pattern, LIMIT],
        )
      : [];
    const projects = await query<{ id: number; code: string; name: string; client_id: number; client_name: string }>(
      `SELECT p.id, p.code, p.name, p.client_id, c.name AS client_name
         FROM projects p JOIN clients c ON c.id = p.client_id
        WHERE NOT p.is_system AND p.archived_at IS NULL AND c.archived_at IS NULL
          AND ($2::bigint IS NULL OR p.client_id = $2)
          AND (p.name ILIKE $1 ESCAPE '\\' OR p.code ILIKE $1 ESCAPE '\\')
        ORDER BY p.name LIMIT $3`,
      [pattern, scopeClient, LIMIT],
    );
    const milestones = await query<{ id: number; name: string; project_id: number; project_code: string; client_id: number }>(
      `SELECT m.id, m.name, m.project_id, p.code AS project_code, p.client_id
         FROM milestones m JOIN projects p ON p.id = m.project_id JOIN clients c ON c.id = p.client_id
        WHERE NOT p.is_system AND m.archived_at IS NULL AND p.archived_at IS NULL AND c.archived_at IS NULL
          AND ($2::bigint IS NULL OR p.client_id = $2)
          AND m.name ILIKE $1 ESCAPE '\\'
        ORDER BY m.name LIMIT $3`,
      [pattern, scopeClient, LIMIT],
    );
    // Tasks: titles only. Internal notes are never searched for clients.
    const tasks = await query<{ id: number; text: string; status: string; project_code: string; client_id: number; client_name: string }>(
      `SELECT ch.id, ch.text, ch.status, p.code AS project_code, p.client_id, c.name AS client_name
         FROM checks ch JOIN milestones m ON m.id = ch.milestone_id JOIN projects p ON p.id = m.project_id JOIN clients c ON c.id = p.client_id
        WHERE ch.archived_at IS NULL AND (ch.request_state IS NULL OR ch.request_state = 'accepted')
          AND NOT p.is_system AND p.archived_at IS NULL AND m.archived_at IS NULL AND c.archived_at IS NULL
          AND ($2::bigint IS NULL OR p.client_id = $2)
          AND ch.text ILIKE $1 ESCAPE '\\'
        ORDER BY ch.text LIMIT $3`,
      [pattern, scopeClient, LIMIT],
    );
    const releases = await query<{ id: number; title: string; client_id: number; environment: string }>(
      `SELECT r.id, r.title, r.client_id, r.environment FROM releases r JOIN clients c ON c.id = r.client_id
        WHERE r.archived_at IS NULL AND c.archived_at IS NULL AND ($2::bigint IS NULL OR r.client_id = $2)
          AND r.title ILIKE $1 ESCAPE '\\'
        ORDER BY r.released_at DESC LIMIT $3`,
      [pattern, scopeClient, LIMIT],
    );
    const requests = await query<{ id: number; text: string; state: string; client_id: number }>(
      `SELECT ch.id, ch.text, ch.request_state AS state, p.client_id
         FROM checks ch JOIN milestones m ON m.id = ch.milestone_id JOIN projects p ON p.id = m.project_id
        WHERE ch.request_state IS NOT NULL AND ($2::bigint IS NULL OR p.client_id = $2)
          AND ch.text ILIKE $1 ESCAPE '\\'
        ORDER BY ch.created_at DESC LIMIT $3`,
      [pattern, scopeClient, LIMIT],
    );

    res.json({
      results: [
        ...clients.map((c) => ({ type: "client", id: c.id, label: c.name, sublabel: c.slug, clientId: c.id, href: `/clients/${c.id}` })),
        ...projects.map((p) => ({ type: "project", id: p.id, label: `${p.code} · ${p.name}`, sublabel: p.client_name, clientId: p.client_id, href: `/projects/${p.id}` })),
        ...milestones.map((m) => ({ type: "milestone", id: m.id, label: m.name, sublabel: `${m.project_code}`, clientId: m.client_id, href: `/projects/${m.project_id}?tab=milestones` })),
        ...tasks.map((t) => ({ type: "task", id: t.id, label: t.text, sublabel: `${t.project_code} · ${t.client_name}`, clientId: t.client_id, href: `/tasks?open=${t.id}` })),
        ...releases.map((r) => ({ type: "release", id: r.id, label: r.title, sublabel: r.environment, clientId: r.client_id, href: `/releases` })),
        ...requests.map((r) => ({ type: "request", id: r.id, label: r.text, sublabel: r.state, clientId: r.client_id, href: `/requests` })),
      ],
    });
  }),
);
