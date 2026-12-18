import { Router } from "express";
import { z } from "zod";
import { businessDate, businessToday } from "@roadmap/shared";
import { env } from "../config/index.js";
import { query } from "../db.js";
import { loadRoadmap, resolveScope } from "../domain/readModel.js";
import { clientIdOf } from "../domain/scope.js";
import { asyncHandler, firstZodMessage, HttpError, notFound } from "../http/errors.js";
import { isTeam, requireAuth, requireCurrentPassword, type Viewer } from "../http/session.js";
import { writeRouter } from "./write.js";
import { FIELD_LABELS } from "../domain/labels.js";

export const roadmapRouter = Router();
roadmapRouter.use(requireAuth, requireCurrentPassword);

const idParam = z.coerce.number().int().positive();
const optionalId = z.preprocess(
  (v) => (v === undefined || v === "" ? undefined : v),
  idParam.optional(),
);
const dateParam = z.preprocess(
  (v) => (v === undefined || v === "" ? undefined : v),
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a YYYY-MM-DD date.").optional(),
);

function parse<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new HttpError(400, firstZodMessage(result.error));
  return result.data;
}

const viewParam = z.enum(["team", "client"]).default("team");

// ---------------------------------------------------------------------------
// GET /api/roadmap?view=team|client&clientId=&archived=1
// ---------------------------------------------------------------------------
roadmapRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = parse(
      z.object({ view: viewParam, clientId: optionalId, archived: z.enum(["0", "1"]).optional() }),
      req.query,
    );
    const viewer = req.viewer!;
    const body = await loadRoadmap({
      viewer,
      view: isTeam(viewer) ? q.view : "client",
      clientId: q.clientId,
      includeArchived: q.archived === "1",
    });
    res.json({ ...body, viewer: { id: viewer.id, name: viewer.name, role: viewer.role } });
  }),
);

// ---------------------------------------------------------------------------
// Which client does an entity belong to? Used for scoping. Null when it does not exist.
// ---------------------------------------------------------------------------
type EntityType = "project" | "milestone" | "check" | "release";

const runQuery = (sql: string, params?: unknown[]) => query(sql, params);

/** Client users get 404 for anything that is not theirs, so existence is not revealed. */
export function assertCanSee(viewer: Viewer, clientId: number | null) {
  if (clientId === null) throw notFound();
  if (!isTeam(viewer) && clientId !== viewer.clientId) throw notFound();
}

// ---------------------------------------------------------------------------
// GET /api/roadmap/history?type=&id=&view=
// Field labels and id-to-name mapping are done here so the UI never shows ids.
// ---------------------------------------------------------------------------

export const historyRouter = Router();
historyRouter.get(
  "/history",
  asyncHandler(async (req, res) => {
    const q = parse(
      z.object({
        type: z.enum(["project", "milestone", "check", "release"]),
        id: idParam,
        view: viewParam,
      }),
      req.query,
    );
    const viewer = req.viewer!;
    const clientId = await clientIdOf(runQuery, q.type, q.id);
    assertCanSee(viewer, clientId);
    const teamView = isTeam(viewer) && q.view === "team";

    const rows = await query<{
      at: Date;
      action: string;
      field: string | null;
      old_value: string | null;
      new_value: string | null;
      reason: string | null;
      actor_name: string | null;
      actor_id: number | null;
    }>(
      `SELECT e.at, e.action, e.field, e.old_value, e.new_value, e.reason, e.actor_id,
              u.name AS actor_name
         FROM events e
         LEFT JOIN users u ON u.id = e.actor_id
        WHERE e.parent_type = $1 AND e.parent_id = $2 AND e.client_id = $3
        ORDER BY e.at DESC, e.id DESC
        LIMIT 200`,
      [q.type, q.id, clientId],
    );

    // Owner and milestone values are ids in storage. Show names instead.
    const ownerIds = new Set<number>();
    const milestoneIds = new Set<number>();
    const clientIds = new Set<number>();
    for (const r of rows) {
      if (r.field === "owner_id" || r.field === "project_manager_id" || r.field === "done_by") {
        for (const v of [r.old_value, r.new_value]) if (v) ownerIds.add(Number(v));
      }
      if (r.field === "client_id") {
        for (const v of [r.old_value, r.new_value]) if (v) clientIds.add(Number(v));
      }
      if (r.field === "milestone_id") {
        for (const v of [r.old_value, r.new_value]) if (v) milestoneIds.add(Number(v));
      }
    }
    const owners = ownerIds.size
      ? await query<{ id: number; name: string }>("SELECT id, name FROM users WHERE id = ANY($1)", [[...ownerIds]])
      : [];
    const clients = clientIds.size
      ? await query<{ id: number; name: string }>("SELECT id, name FROM clients WHERE id = ANY($1)", [[...clientIds]])
      : [];
    const clientName = new Map(clients.map((c) => [String(c.id), c.name]));
    const milestones = milestoneIds.size
      ? await query<{ id: number; name: string }>("SELECT id, name FROM milestones WHERE id = ANY($1)", [[...milestoneIds]])
      : [];
    const ownerName = new Map(owners.map((o) => [String(o.id), o.name]));
    const milestoneName = new Map(milestones.map((m) => [String(m.id), m.name]));
    const display = (field: string | null, value: string | null) => {
      if (value === null) return null;
      if (field === "owner_id" || field === "project_manager_id" || field === "done_by") return ownerName.get(value) ?? "Someone";
      if (field === "client_id") return clientName.get(value) ?? "a client";
      if (field === "milestone_id") return milestoneName.get(value) ?? "a milestone";
      return value;
    };

    const events = rows
      // Client View never shows team notes, not even that a team note changed.
      .filter((r) => teamView || r.field !== "note_internal")
      .map((r) => ({
        at: r.at,
        action: r.action,
        field: r.field === null ? null : (FIELD_LABELS[r.field] ?? r.field),
        oldValue: display(r.field, r.old_value),
        newValue: display(r.field, r.new_value),
        reason: r.reason,
        // Client View removes every event actor.
        actor: teamView ? (r.actor_name ?? "Removed user") : undefined,
      }));

    res.json({ events });
  }),
);

// ---------------------------------------------------------------------------
// GET /api/roadmap/recent?view=&clientId=
// Recent changes across the whole roadmap, newest first. Same rules as history.
// ---------------------------------------------------------------------------
export const recentRouter = Router();
recentRouter.get(
  "/recent",
  asyncHandler(async (req, res) => {
    const q = parse(z.object({ view: viewParam, clientId: optionalId }), req.query);
    const viewer = req.viewer!;
    const scope = resolveScope({ viewer, view: isTeam(viewer) ? q.view : "client", clientId: q.clientId });
    const teamView = scope.view === "team";

    const rows = await query<{
      at: Date;
      action: string;
      field: string | null;
      old_value: string | null;
      new_value: string | null;
      reason: string | null;
      parent_type: string;
      parent_id: number;
      actor_name: string | null;
      project_code: string | null;
      label: string | null;
    }>(
      `SELECT e.at, e.action, e.field, e.old_value, e.new_value, e.reason, e.parent_type, e.parent_id,
              u.name AS actor_name,
              CASE e.parent_type
                WHEN 'check' THEN (SELECT p.code FROM checks ch JOIN milestones m ON m.id = ch.milestone_id JOIN projects p ON p.id = m.project_id WHERE ch.id = e.parent_id)
                WHEN 'milestone' THEN (SELECT p.code FROM milestones m JOIN projects p ON p.id = m.project_id WHERE m.id = e.parent_id)
                WHEN 'project' THEN (SELECT code FROM projects WHERE id = e.parent_id)
                ELSE NULL
              END AS project_code,
              CASE e.parent_type
                WHEN 'check' THEN (SELECT text FROM checks WHERE id = e.parent_id)
                WHEN 'milestone' THEN (SELECT name FROM milestones WHERE id = e.parent_id)
                WHEN 'project' THEN (SELECT name FROM projects WHERE id = e.parent_id)
                WHEN 'release' THEN (SELECT title FROM releases WHERE id = e.parent_id)
                ELSE NULL
              END AS label
         FROM events e
         LEFT JOIN users u ON u.id = e.actor_id
        WHERE ($1::bigint[] IS NULL OR e.client_id = ANY($1))
        ORDER BY e.at DESC, e.id DESC
        LIMIT 80`,
      [scope.clientIds],
    );

    const changes = rows
      .filter((r) => teamView || r.field !== "note_internal")
      .map((r) => ({
        at: r.at,
        action: r.action,
        field: r.field === null ? null : (FIELD_LABELS[r.field] ?? r.field),
        oldValue: r.old_value,
        newValue: r.new_value,
        reason: r.reason,
        parentType: r.parent_type,
        projectCode: r.project_code,
        label: r.label,
        actor: teamView ? (r.actor_name ?? "Removed user") : undefined,
      }));
    res.json({ changes });
  }),
);

// ---------------------------------------------------------------------------
// GET /api/roadmap/releases?view=&clientId=&from=&to=
// ---------------------------------------------------------------------------
export const releasesRouter = Router();
releasesRouter.get(
  "/releases",
  asyncHandler(async (req, res) => {
    const q = parse(
      z.object({
        view: viewParam,
        clientId: optionalId,
        from: dateParam,
        to: dateParam,
        projectId: optionalId,
        environment: z.enum(["staging", "production"]).optional(),
      }),
      req.query,
    );
    const viewer = req.viewer!;
    const scope = resolveScope({
      viewer,
      view: isTeam(viewer) ? q.view : "client",
      clientId: q.clientId,
    });
    const teamFields = scope.view === "team";
    const zone = env.BUSINESS_TIME_ZONE;

    const rows = await query<{
      id: number;
      client_id: number;
      released_at: Date;
      finished_at: Date | null;
      title: string;
      type: string;
      environment: string;
      project_code: string | null;
      project_name: string | null;
      check_text: string | null;
      released_by: number[];
      project_id: number | null;
      status: string;
      note: string | null;
    }>(
      `SELECT r.id, r.client_id, r.released_at, r.finished_at, r.title, r.type, r.environment, r.project_id,
              r.released_by, r.status, r.note,
              p.code AS project_code, p.name AS project_name, ch.text AS check_text
         FROM releases r
         LEFT JOIN projects p ON p.id = r.project_id
         LEFT JOIN checks ch ON ch.id = r.check_id
        WHERE r.archived_at IS NULL
          AND ($1::bigint[] IS NULL OR r.client_id = ANY($1))
        ORDER BY r.released_at DESC, r.id DESC`,
      [scope.clientIds],
    );

    const personIds = [...new Set(rows.flatMap((r) => r.released_by))];
    const people = personIds.length
      ? await query<{ id: number; name: string }>("SELECT id, name FROM users WHERE id = ANY($1)", [personIds])
      : [];
    const personName = new Map(people.map((p) => [p.id, p.name]));

    const releases = rows
      .filter((r) => (q.from === undefined ? true : businessDate(r.released_at, zone) >= q.from))
      .filter((r) => (q.to === undefined ? true : businessDate(r.released_at, zone) <= q.to))
      .filter((r) => (q.projectId === undefined ? true : r.project_id === q.projectId))
      .filter((r) => (q.environment === undefined ? true : r.environment === q.environment))
      .map((r) => ({
        id: r.id,
        clientId: r.client_id,
        releasedDate: businessDate(r.released_at, zone),
        releasedAt: r.released_at,
        finishedAt: r.finished_at,
        title: r.title,
        type: r.type,
        environment: r.environment,
        projectCode: r.project_code,
        projectName: r.project_name,
        checkText: r.check_text,
        status: r.status,
        note: r.note,
        releasedBy: r.released_by.map((id) => personName.get(id) ?? "Someone"),
      }))
      // Client View hides who released it and the internal check wording.
      .map((r) => (teamFields ? r : { ...r, releasedBy: undefined, checkText: null }));

    res.json({ view: scope.view, today: businessToday(zone), releases });
  }),
);

// ---------------------------------------------------------------------------
// GET /api/roadmap/requests?clientId=
// Every request, in every state, for the viewer's scope.
// ---------------------------------------------------------------------------
export const requestsRouter = Router();
requestsRouter.get(
  "/requests",
  asyncHandler(async (req, res) => {
    const q = parse(z.object({ clientId: optionalId }), req.query);
    const viewer = req.viewer!;
    const scope = resolveScope({ viewer, view: isTeam(viewer) ? "team" : "client", clientId: q.clientId });
    const zone = env.BUSINESS_TIME_ZONE;

    const rows = await query<{
      id: number;
      client_id: number;
      text: string;
      request_state: string;
      request_details: string | null;
      request_by_name: string | null;
      request_wanted_by: string | null;
      request_priority: string | null;
      decline_reason: string | null;
      status: string;
      owner_id: number | null;
      due_date: string | null;
      done_at: Date | null;
      wanted_project_name: string | null;
      wanted_project_code: string | null;
      milestone_name: string;
      created_at: Date;
    }>(
      `SELECT ch.id, p.client_id, ch.text, ch.request_state, ch.request_details, ch.request_by_name,
              ch.request_wanted_by, ch.request_priority, ch.decline_reason, ch.status,
              ch.owner_id, ch.due_date, ch.done_at, ch.created_at,
              wp.name AS wanted_project_name, wp.code AS wanted_project_code,
              m.name AS milestone_name
         FROM checks ch
         JOIN milestones m ON m.id = ch.milestone_id
         JOIN projects p ON p.id = m.project_id
         LEFT JOIN projects wp ON wp.id = ch.request_project_id
        WHERE ch.request_state IS NOT NULL
          AND ($1::bigint[] IS NULL OR p.client_id = ANY($1))
        ORDER BY ch.created_at DESC, ch.id DESC`,
      [scope.clientIds],
    );

    const ownerIds = [...new Set(rows.map((r) => r.owner_id).filter((v): v is number => v !== null))];
    const owners = ownerIds.length
      ? await query<{ id: number; name: string }>("SELECT id, name FROM users WHERE id = ANY($1)", [ownerIds])
      : [];
    const ownerName = new Map(owners.map((o) => [o.id, o.name]));

    const requests = rows.map((r) => ({
      id: r.id,
      clientId: r.client_id,
      what: r.text,
      details: r.request_details,
      askedBy: r.request_by_name,
      wantedBy: r.request_wanted_by,
      priority: r.request_priority,
      wantedProject: r.wanted_project_name
        ? `${r.wanted_project_code} · ${r.wanted_project_name}`
        : null,
      state: r.request_state,
      // Readable by the client. This is why a decline needs a reason.
      declineReason: r.decline_reason,
      submittedDate: businessDate(r.created_at, zone),
      // Accepted requests show where they went and their progress.
      accepted:
        r.request_state === "accepted"
          ? {
              milestone: r.milestone_name,
              owner: r.owner_id === null ? null : (ownerName.get(r.owner_id) ?? null),
              ourDate: r.due_date,
              status: r.status,
              doneDate: r.done_at === null ? null : businessDate(r.done_at, zone),
            }
          : null,
    }));

    res.json({
      view: scope.view,
      newCount: requests.filter((r) => r.state === "new").length,
      requests,
    });
  }),
);

// Mount everything under /api/roadmap. Order matters: writes and sub-resources
// have their own paths, so the root GET never shadows them.
roadmapRouter.use("/", writeRouter);
roadmapRouter.use("/", historyRouter);
roadmapRouter.use("/", releasesRouter);
roadmapRouter.use("/", requestsRouter);
roadmapRouter.use("/", recentRouter);
