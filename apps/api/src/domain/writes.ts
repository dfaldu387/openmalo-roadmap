// Every roadmap change goes through here. Each call runs in one transaction and
// writes one event row per changed field. The rules that the spec says the
// server must enforce are checked here: Done needs proof, a set date needs a
// reason to move, every id must belong to the same client, and owners are team members.

import type pg from "pg";
import { canMarkDone, requiresDateReason, validateMoveReason, type CheckStatus } from "@roadmap/shared";
import { withTransaction } from "../db.js";
import { markAlertsRead } from "./notifications.js";
import { createUpload, deleteUpload, projectAssignees, updateUpload } from "./uploads.js";
import { businessToday } from "@roadmap/shared";
import { env } from "../config/index.js";
import { forbidden, HttpError, notFound } from "../http/errors.js";
import { isTeam, type Viewer } from "../http/session.js";
import { clientIdOf } from "./scope.js";
import { asText, recordEvent, type Tx } from "./events.js";
import { assertOrderedDates, parseOrFail, requireClient, requireTeamUser, Row, txRun } from "./common.js";
import { adminWrite, isAdminType } from "./admin.js";
import {
  bodySchema,
  createSchema,
  FIELDS_FOR,
  isMovableDate,
  linkAddSchema,
  moveSchema,
  requestAcceptSchema,
  requestCreateSchema,
  requestDeclineSchema,
  TABLE_FOR,
  updateSchema,
  type EntityType,
  type FieldSpec,
} from "./schemas.js";
import { z } from "zod";

export const REQ_PROJECT_CODE = "REQ";
export const REQ_PROJECT_NAME = "Client Requests";
export const REQ_MILESTONE_NAME = "Requests From The Client";

/** Columns whose value must be an active team member. */
const TEAM_USER_COLUMNS: Record<string, string> = {
  owner_id: "Owner",
  project_manager_id: "Project manager",
};

/** Start-before-end rules per entity, using column names. */
const DATE_ORDER: Partial<Record<EntityType, Array<{ start: string; end: string; message: string }>>> = {
  project: [{ start: "start_date", end: "our_date", message: "Start date must be on or before our target date." }],
  milestone: [{ start: "start_date", end: "our_date", message: "Start date must be on or before our target date." }],
  check: [{ start: "start_date", end: "due_date", message: "Start date must be on or before the due date." }],
};

/** Done needs a link or a written report. Checked on the merged result, not just the request. */
function assertDoneHasProof(status: unknown, proofUrl: unknown, proofNote: unknown) {
  if (status !== "done") return;
  const result = canMarkDone({
    proofUrl: typeof proofUrl === "string" ? proofUrl : null,
    proofNote: typeof proofNote === "string" ? proofNote : null,
  });
  if (!result.ok) throw new HttpError(400, result.message);
}

/** Values that come from the request body, already validated, ready for SQL. */
function toStorage(spec: FieldSpec, value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (spec.kind === "datetime") return new Date(value as string).toISOString();
  return value;
}

function sameValue(spec: FieldSpec, stored: unknown, incoming: unknown): boolean {
  if (spec.kind === "datetime") {
    if (incoming === null) return stored === null;
    return stored instanceof Date && stored.getTime() === new Date(incoming as string).getTime();
  }
  if (spec.kind === "idlist") {
    const a = Array.isArray(stored) ? (stored as number[]) : [];
    const b = Array.isArray(incoming) ? (incoming as number[]) : [];
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }
  return asText(stored) === asText(incoming);
}

function fieldEntries(type: EntityType, data: Row): Array<[string, FieldSpec]> {
  const specs = FIELDS_FOR[type] as Record<string, FieldSpec>;
  return Object.keys(data).map((key) => {
    const spec = specs[key];
    if (!spec) throw new HttpError(400, `${key} is not a field you can set here.`);
    return [key, spec];
  });
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

async function createEntity(c: Tx, viewer: Viewer, type: EntityType, raw: unknown): Promise<number> {
  const schema = createSchema[type as keyof typeof createSchema];
  const data = parseOrFail(schema, raw) as Row;

  // The parent id decides the client. It is not a column of the new row (except
  // for the project and milestone ids, which are real columns), so it is
  // resolved here and removed from the field list.
  let clientId: number;
  const inserts: Row = {};
  if (type === "project") {
    clientId = data.clientId as number;
    await requireClient(c, clientId);
    inserts.client_id = clientId;
  } else if (type === "milestone") {
    const projectId = data.projectId as number;
    const found = await clientIdOf(txRun(c), "project", projectId);
    if (found === null) throw notFound();
    clientId = found;
    inserts.project_id = projectId;
  } else if (type === "check") {
    const milestoneId = data.milestoneId as number;
    const found = await clientIdOf(txRun(c), "milestone", milestoneId);
    if (found === null) throw notFound();
    clientId = found;
    inserts.milestone_id = milestoneId;
  } else {
    clientId = data.clientId as number;
    await requireClient(c, clientId);
    // Release project and check ids are ordinary fields, so validate them here.
    await requireRelatedInClient(c, clientId, {
      projectId: (data.projectId ?? null) as number | null,
      checkId: (data.checkId ?? null) as number | null,
    });
    inserts.client_id = clientId;
  }
  for (const key of ["clientId", "projectId", "milestoneId"]) {
    if (key in data && type !== "release") delete data[key];
  }
  if (type === "release") delete data.clientId; // stored as client_id above

  for (const [key, spec] of fieldEntries(type, data).filter(([key]) => data[key] !== undefined)) {
    inserts[spec.col] = toStorage(spec, data[key]);
  }

  for (const col of Object.keys(TEAM_USER_COLUMNS)) {
    if (inserts[col] !== undefined && inserts[col] !== null) {
      await requireTeamUser(c, inserts[col] as number, TEAM_USER_COLUMNS[col]);
    }
  }
  assertOrderedDates(inserts, DATE_ORDER[type] ?? []);

  if (type === "check") {
    const status = (data.status ?? "not_started") as CheckStatus;
    assertDoneHasProof(status, data.proofUrl, data.proofNote);
    inserts.status = status;
    if (status === "done") {
      inserts.done_at = new Date().toISOString();
      inserts.done_by = viewer.id;
    }
  }
  if (type === "release") {
    const releasedBy = (data.releasedBy as number[] | undefined) ?? [viewer.id];
    inserts.released_by = releasedBy;
  }

  inserts.created_by = viewer.id;
  inserts.updated_by = viewer.id;
  const cols = Object.keys(inserts);
  const placeholders = cols.map((_, i) => `$${i + 1}`);
  const result = await c.query(
    `INSERT INTO ${TABLE_FOR[type]} (${cols.join(", ")}) VALUES (${placeholders.join(", ")}) RETURNING id`,
    cols.map((k) => inserts[k]),
  );
  const id = result.rows[0].id as number;

  await recordEvent(c, {
    clientId,
    parentType: type,
    parentId: id,
    actorId: viewer.id,
    action: "created",
    field: null,
    newValue: (data.name ?? data.text ?? data.title ?? null) as string | null,
  });
  return id;
}

/** A project, milestone or release id must belong to the same client as the parent. */
async function requireRelatedInClient(
  c: Tx,
  clientId: number,
  refs: { projectId?: number | null; checkId?: number | null },
) {
  if (refs.projectId) {
    const sameClient = await clientIdOf(txRun(c), "project", refs.projectId);
    if (sameClient !== clientId) throw new HttpError(400, "That project belongs to a different client.");
  }
  if (refs.checkId) {
    const sameClient = await clientIdOf(txRun(c), "check", refs.checkId);
    if (sameClient !== clientId) throw new HttpError(400, "That check belongs to a different client.");
  }
}

// ---------------------------------------------------------------------------
// Update: one event per changed field, with a reason on every set date that moved
// ---------------------------------------------------------------------------

async function updateEntity(c: Tx, viewer: Viewer, type: EntityType, id: number, raw: unknown, reason: string | undefined) {
  const clientId = await clientIdOf(txRun(c), type, id);
  if (clientId === null) throw notFound();

  const table = TABLE_FOR[type];
  const current = (await c.query(`SELECT * FROM ${table} WHERE id = $1 FOR UPDATE`, [id])).rows[0] as Row | undefined;
  if (!current) throw notFound();

  const patch = parseOrFail(updateSchema(type), raw) as Row;
  const specs = FIELDS_FOR[type] as Record<string, FieldSpec>;
  const changes: Array<{ key: string; spec: FieldSpec; oldValue: unknown; newValue: unknown }> = [];
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const spec = specs[key];
    if (!spec) throw new HttpError(400, `${key} is not a field you can set here.`);
    if (sameValue(spec, current[spec.col], value)) continue;
    changes.push({ key, spec, oldValue: current[spec.col], newValue: value });
  }
  if (changes.length === 0) return { changed: 0 };

  // Date rule: moving a date that already had a value needs a reason.
  const moved = changes.filter(
    (ch) => isMovableDate(ch.spec) && requiresDateReason(asText(ch.oldValue), asText(ch.newValue)),
  );
  let eventReason: string | null = null;
  if (moved.length > 0) {
    const check = validateMoveReason(reason);
    if (!check.ok) throw new HttpError(400, check.message);
    eventReason = reason!.trim();
  }

  const merged: Row = { ...current };
  for (const ch of changes) merged[ch.spec.col] = toStorage(ch.spec, ch.newValue);
  assertOrderedDates(merged, DATE_ORDER[type] ?? []);

  const sets: string[] = [];
  const values: unknown[] = [];
  const push = (col: string, value: unknown) => {
    values.push(value);
    sets.push(`${col} = $${values.length}`);
  };

  for (const ch of changes) {
    const teamLabel = TEAM_USER_COLUMNS[ch.spec.col];
    if (teamLabel && ch.newValue !== null) await requireTeamUser(c, ch.newValue as number, teamLabel);
    push(ch.spec.col, toStorage(ch.spec, ch.newValue));
  }

  if (type === "check") {
    const statusChange = changes.find((ch) => ch.spec.col === "status");
    if (statusChange) {
      assertDoneHasProof(merged.status, merged.proof_url, merged.proof_note);
      push("status_since", new Date().toISOString());
      const nowDone = merged.status === "done";
      push("done_at", nowDone ? new Date().toISOString() : null);
      push("done_by", nowDone ? viewer.id : null);
    }
    if (!statusChange && changes.some((ch) => ch.spec.col === "proof_url" || ch.spec.col === "proof_note")) {
      // Editing proof on an already-done check still has to leave proof behind.
      assertDoneHasProof(merged.status, merged.proof_url, merged.proof_note);
    }
  }
  if (type === "release") {
    await requireRelatedInClient(c, clientId, {
      projectId: merged.project_id as number | null,
      checkId: merged.check_id as number | null,
    });
  }

  push("updated_by", viewer.id);
  push("updated_at", new Date().toISOString());
  values.push(id);
  await c.query(`UPDATE ${table} SET ${sets.join(", ")} WHERE id = $${values.length}`, values);

  for (const ch of changes) {
    const isMoved = moved.includes(ch);
    await recordEvent(c, {
      clientId,
      parentType: type,
      parentId: id,
      actorId: viewer.id,
      action: isMoved ? "moved" : "updated",
      field: ch.spec.col,
      oldValue: ch.oldValue,
      newValue: ch.spec.kind === "datetime" ? toStorage(ch.spec, ch.newValue) : ch.newValue,
      reason: isMoved ? eventReason : null,
    });
  }
  return { changed: changes.length };
}

async function archiveEntity(c: Tx, viewer: Viewer, type: EntityType, id: number, archive: boolean) {
  const clientId = await clientIdOf(txRun(c), type, id);
  if (clientId === null) throw notFound();
  const table = TABLE_FOR[type];
  const current = (await c.query(`SELECT archived_at FROM ${table} WHERE id = $1 FOR UPDATE`, [id])).rows[0] as
    | { archived_at: Date | null }
    | undefined;
  if (!current) throw notFound();
  if ((current.archived_at !== null) === archive) return;

  await c.query(`UPDATE ${table} SET archived_at = $1, updated_by = $2, updated_at = now() WHERE id = $3`, [
    archive ? new Date().toISOString() : null,
    viewer.id,
    id,
  ]);
  await recordEvent(c, {
    clientId,
    parentType: type,
    parentId: id,
    actorId: viewer.id,
    action: archive ? "archived" : "restored",
    field: "archived_at",
    oldValue: current.archived_at ? "archived" : null,
    newValue: archive ? "archived" : null,
  });
}

// ---------------------------------------------------------------------------
// Project team: the set of team members on a project, changed as one action
// ---------------------------------------------------------------------------

async function setProjectMembers(c: Tx, viewer: Viewer, projectId: number, raw: unknown) {
  const data = parseOrFail(z.object({ userIds: z.array(z.number().int().positive()).max(100) }).strict(), raw);
  const clientId = await clientIdOf(txRun(c), "project", projectId);
  if (clientId === null) throw notFound();
  const wanted = [...new Set(data.userIds)];
  for (const userId of wanted) await requireTeamUser(c, userId, "Team member");

  const current = (await c.query(
    `SELECT pm.user_id, u.name FROM project_members pm JOIN users u ON u.id = pm.user_id WHERE pm.project_id = $1`,
    [projectId],
  )).rows as Array<{ user_id: number; name: string }>;
  const have = new Set(current.map((r) => r.user_id));
  const want = new Set(wanted);

  const removed = current.filter((r) => !want.has(r.user_id));
  const added = wanted.filter((id) => !have.has(id));
  if (removed.length === 0 && added.length === 0) return { changed: 0 };

  for (const r of removed) {
    await c.query("DELETE FROM project_members WHERE project_id = $1 AND user_id = $2", [projectId, r.user_id]);
    await recordEvent(c, {
      clientId, parentType: "project", parentId: projectId, actorId: viewer.id,
      action: "updated", field: "member", oldValue: r.name, newValue: null,
    });
  }
  for (const userId of added) {
    await c.query(
      "INSERT INTO project_members (project_id, user_id, added_by) VALUES ($1, $2, $3)",
      [projectId, userId, viewer.id],
    );
    const name = (await c.query("SELECT name FROM users WHERE id = $1", [userId])).rows[0] as { name: string };
    await recordEvent(c, {
      clientId, parentType: "project", parentId: projectId, actorId: viewer.id,
      action: "updated", field: "member", oldValue: null, newValue: name.name,
    });
  }
  return { changed: removed.length + added.length };
}

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

async function addLink(c: Tx, viewer: Viewer, raw: unknown) {
  const data = parseOrFail(linkAddSchema, raw);
  const clientId = await clientIdOf(txRun(c), data.parentType, data.parentId);
  if (clientId === null) throw notFound();
  const result = await c.query(
    `INSERT INTO links (parent_type, parent_id, kind, url, label, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING id`,
    [data.parentType, data.parentId, data.kind, data.url, data.label ?? null, viewer.id],
  );
  await recordEvent(c, {
    clientId,
    parentType: data.parentType,
    parentId: data.parentId,
    actorId: viewer.id,
    action: "created",
    field: "link",
    newValue: data.label ?? data.url,
  });
  return result.rows[0].id as number;
}

async function removeLink(c: Tx, viewer: Viewer, id: number) {
  const row = (await c.query("SELECT parent_type, parent_id, label, url FROM links WHERE id = $1 AND archived_at IS NULL FOR UPDATE", [id])).rows[0] as
    | { parent_type: EntityType; parent_id: number; label: string | null; url: string }
    | undefined;
  if (!row) throw notFound();
  const clientId = await clientIdOf(txRun(c), row.parent_type, row.parent_id);
  if (clientId === null) throw notFound();
  await c.query("UPDATE links SET archived_at = now(), updated_by = $1, updated_at = now() WHERE id = $2", [viewer.id, id]);
  await recordEvent(c, {
    clientId,
    parentType: row.parent_type,
    parentId: row.parent_id,
    actorId: viewer.id,
    action: "archived",
    field: "link",
    oldValue: row.label ?? row.url,
  });
}

// ---------------------------------------------------------------------------
// Move a check to another milestone of the same client
// ---------------------------------------------------------------------------

async function moveCheck(c: Tx, viewer: Viewer, id: number, raw: unknown) {
  const data = parseOrFail(moveSchema, raw);
  const current = (await c.query("SELECT milestone_id, position FROM checks WHERE id = $1 FOR UPDATE", [id])).rows[0] as
    | { milestone_id: number; position: number }
    | undefined;
  if (!current) throw notFound();
  const clientId = await clientIdOf(txRun(c), "check", id);
  if (clientId === null) throw notFound();
  const targetClient = await clientIdOf(txRun(c), "milestone", data.milestoneId);
  if (targetClient !== clientId) throw new HttpError(400, "A check can only move within its own client's roadmap.");

  const newPosition = data.position ?? current.position;
  if (current.milestone_id === data.milestoneId && newPosition === current.position) return;

  await c.query("UPDATE checks SET milestone_id = $1, position = $2, updated_by = $3, updated_at = now() WHERE id = $4", [
    data.milestoneId,
    newPosition,
    viewer.id,
    id,
  ]);
  if (current.milestone_id !== data.milestoneId) {
    await recordEvent(c, {
      clientId,
      parentType: "check",
      parentId: id,
      actorId: viewer.id,
      action: "moved",
      field: "milestone_id",
      oldValue: current.milestone_id,
      newValue: data.milestoneId,
    });
  }
}

// ---------------------------------------------------------------------------
// Requests: create, accept, decline
// ---------------------------------------------------------------------------

async function ensureRequestsMilestone(c: Tx, viewer: Viewer, clientId: number): Promise<number> {
  let project = (await c.query(
    "SELECT id FROM projects WHERE client_id = $1 AND is_system = true AND archived_at IS NULL",
    [clientId],
  )).rows[0] as { id: number } | undefined;
  if (!project) {
    const inserted = await c.query(
      `INSERT INTO projects (client_id, code, name, subtitle, colour, is_system, position, created_by, updated_by)
       VALUES ($1, $2, $3, 'Items the client has asked for', 'slate', true, 999, $4, $4) RETURNING id`,
      [clientId, REQ_PROJECT_CODE, REQ_PROJECT_NAME, viewer.id],
    );
    project = inserted.rows[0] as { id: number };
  }
  let milestone = (await c.query(
    "SELECT id FROM milestones WHERE project_id = $1 AND name = $2 AND archived_at IS NULL",
    [project.id, REQ_MILESTONE_NAME],
  )).rows[0] as { id: number } | undefined;
  if (!milestone) {
    const inserted = await c.query(
      `INSERT INTO milestones (project_id, name, description, position, created_by, updated_by)
       VALUES ($1, $2, 'Requests waiting for the team to accept or decline.', 1, $3, $3) RETURNING id`,
      [project.id, REQ_MILESTONE_NAME, viewer.id],
    );
    milestone = inserted.rows[0] as { id: number };
  }
  return milestone.id;
}

async function createRequest(c: Tx, viewer: Viewer, raw: unknown): Promise<number> {
  const data = parseOrFail(requestCreateSchema, raw);
  const clientId = isTeam(viewer) ? data.clientId : viewer.clientId;
  if (clientId === undefined || clientId === null) throw new HttpError(400, "Choose the client this request is for.");
  await requireClient(c, clientId);

  const wanted = (await c.query(
    "SELECT client_id, is_system, archived_at FROM projects WHERE id = $1",
    [data.projectId],
  )).rows[0] as { client_id: number; is_system: boolean; archived_at: Date | null } | undefined;
  if (!wanted || wanted.client_id !== clientId || wanted.is_system || wanted.archived_at) {
    throw new HttpError(400, "Pick one of this client's projects for the request.");
  }

  const milestoneId = await ensureRequestsMilestone(c, viewer, clientId);
  const result = await c.query(
    `INSERT INTO checks (milestone_id, text, status, request_state, request_details, request_by_name,
                         requested_by_id, request_project_id, request_wanted_by, request_priority,
                         status_since, created_by, updated_by)
     VALUES ($1, $2, 'not_started', 'new', $3, $4, $5, $6, $7, $8, now(), $5, $5)
     RETURNING id`,
    [
      milestoneId,
      data.what,
      data.details ?? null,
      data.askedBy ?? viewer.name,
      viewer.id,
      data.projectId,
      data.wantedBy ?? null,
      data.priority,
    ],
  );
  const id = result.rows[0].id as number;
  await recordEvent(c, {
    clientId,
    parentType: "check",
    parentId: id,
    actorId: viewer.id,
    action: "requested",
    field: null,
    newValue: data.what,
  });
  return id;
}

async function loadNewRequest(c: Tx, id: number) {
  const row = (await c.query(
    `SELECT ch.request_state, m.project_id, p.client_id
       FROM checks ch
       JOIN milestones m ON m.id = ch.milestone_id
       JOIN projects p ON p.id = m.project_id
      WHERE ch.id = $1 FOR UPDATE OF ch`,
    [id],
  )).rows[0] as { request_state: string | null; project_id: number; client_id: number } | undefined;
  if (!row || row.request_state === null) throw notFound();
  if (row.request_state !== "new") {
    throw new HttpError(409, `This request is already ${row.request_state}. Refresh to see its current state.`);
  }
  return row;
}

async function acceptRequest(c: Tx, viewer: Viewer, id: number, raw: unknown) {
  const data = parseOrFail(requestAcceptSchema, raw);
  const req = await loadNewRequest(c, id);
  const target = (await c.query(
    `SELECT p.client_id, p.is_system, m.archived_at
       FROM milestones m JOIN projects p ON p.id = m.project_id WHERE m.id = $1`,
    [data.milestoneId],
  )).rows[0] as { client_id: number; is_system: boolean; archived_at: Date | null } | undefined;
  if (!target || target.client_id !== req.client_id || target.is_system || target.archived_at) {
    throw new HttpError(400, "Pick a live milestone from this client's roadmap.");
  }
  await requireTeamUser(c, data.ownerId);

  const before = (await c.query("SELECT milestone_id, owner_id, due_date FROM checks WHERE id = $1", [id])).rows[0] as {
    milestone_id: number;
    owner_id: number | null;
    due_date: string | null;
  };
  await c.query(
    `UPDATE checks SET milestone_id = $1, request_state = 'accepted', owner_id = $2, due_date = $3,
                       updated_by = $4, updated_at = now()
     WHERE id = $5`,
    [data.milestoneId, data.ownerId, data.dueDate, viewer.id, id],
  );

  const base = { clientId: req.client_id, parentType: "check", parentId: id, actorId: viewer.id } as const;
  await recordEvent(c, { ...base, action: "accepted", field: "request_state", oldValue: "new", newValue: "accepted" });
  if (before.milestone_id !== data.milestoneId) {
    await recordEvent(c, { ...base, action: "moved", field: "milestone_id", oldValue: before.milestone_id, newValue: data.milestoneId });
  }
  if (before.owner_id !== data.ownerId) {
    await recordEvent(c, { ...base, action: "updated", field: "owner_id", oldValue: before.owner_id, newValue: data.ownerId });
  }
  if (before.due_date !== data.dueDate) {
    await recordEvent(c, { ...base, action: "updated", field: "due_date", oldValue: before.due_date, newValue: data.dueDate });
  }
}

async function declineRequest(c: Tx, viewer: Viewer, id: number, raw: unknown) {
  const data = parseOrFail(requestDeclineSchema, raw);
  const req = await loadNewRequest(c, id);
  await c.query(
    `UPDATE checks SET request_state = 'declined', decline_reason = $1, archived_at = now(),
                       updated_by = $2, updated_at = now()
     WHERE id = $3`,
    [data.reason, viewer.id, id],
  );
  await recordEvent(c, {
    clientId: req.client_id,
    parentType: "check",
    parentId: id,
    actorId: viewer.id,
    action: "declined",
    field: "request_state",
    oldValue: "new",
    newValue: "declined",
    reason: data.reason,
  });
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

const TEAM_ONLY_ACTIONS = new Set([
  "upload.create",
  "upload.tasks",
  "upload.update",
  "upload.delete",
  "create",
  "update",
  "archive",
  "restore",
  "link.add",
  "link.remove",
  "check.move",
  "request.accept",
  "request.decline",
  "release.create",
  "release.update",
  "members.set",
  "user.reset_password",
]);

export async function applyWrite(viewer: Viewer, raw: unknown): Promise<{ id: number | null; changed?: number }> {
  const body = parseOrFail(bodySchema, raw);
  if (TEAM_ONLY_ACTIONS.has(body.action) && !isTeam(viewer)) {
    throw forbidden("Only the team can change the roadmap. Clients can send requests.");
  }

  return withTransaction(async (c) => {
    // Clients and users are administered by the admin module; it does its own role checks.
    if (isAdminType(body.type)) return adminWrite(c, viewer, body);

    const type = body.type as EntityType | undefined;
    const need = (v: unknown, what: string) => {
      if (v === undefined || v === null) throw new HttpError(400, `Choose ${what}.`);
      return v;
    };

    switch (body.action) {
      case "upload.create":
        return { id: await createUpload(c, viewer, body.data ?? {}, businessToday(env.BUSINESS_TIME_ZONE)) };
      case "upload.update":
        return { id: await updateUpload(c, body.data ?? {}, businessToday(env.BUSINESS_TIME_ZONE)) };
      case "upload.delete":
        return { id: await deleteUpload(c, body.data ?? {}) };
      case "upload.tasks":
        return { id: null, changed: await createTasksFromUpload(c, viewer, body.data ?? {}) };
      case "notifications.read":
        return { id: null, changed: await markAlertsRead(c, viewer, body.data) };
      case "create": {
        const t = need(type, "what to create") as EntityType;
        return { id: await createEntity(c, viewer, t, body.data ?? {}) };
      }
      case "release.create":
        return { id: await createEntity(c, viewer, "release", body.data ?? {}) };
      case "update": {
        const t = need(type, "what to change") as EntityType;
        const id = need(body.id, "the item to change") as number;
        return { id, ...(await updateEntity(c, viewer, t, id, body.data ?? {}, body.reason)) };
      }
      case "release.update": {
        const id = need(body.id, "the release to change") as number;
        return { id, ...(await updateEntity(c, viewer, "release", id, body.data ?? {}, body.reason)) };
      }
      case "archive":
      case "restore": {
        const t = need(type, "what to change") as EntityType;
        const id = need(body.id, "the item to change") as number;
        await archiveEntity(c, viewer, t, id, body.action === "archive");
        return { id };
      }
      case "members.set": {
        const id = need(body.id, "the project") as number;
        return { id, ...(await setProjectMembers(c, viewer, id, body.data ?? {})) };
      }
      case "link.add":
        return { id: await addLink(c, viewer, body.data ?? {}) };
      case "link.remove": {
        const id = need(body.id, "the link to remove") as number;
        await removeLink(c, viewer, id);
        return { id };
      }
      case "check.move": {
        const id = need(body.id, "the check to move") as number;
        await moveCheck(c, viewer, id, body.data ?? {});
        return { id };
      }
      case "request.create":
        return { id: await createRequest(c, viewer, body.data ?? {}) };
      case "request.accept": {
        const id = need(body.id, "the request to accept") as number;
        await acceptRequest(c, viewer, id, body.data ?? {});
        return { id };
      }
      case "request.decline": {
        const id = need(body.id, "the request to decline") as number;
        await declineRequest(c, viewer, id, body.data ?? {});
        return { id };
      }
      default:
        throw new HttpError(400, "That action is not supported for this item.");
    }
  });
}

// ---------------------------------------------------------------------------
// Tasks from an upload. Every draft becomes an ordinary check, created through the same
// path as any other check, so it gets history, owner rules and notifications for free.
// ---------------------------------------------------------------------------
const uploadTasksSchema = z
  .object({
    uploadId: z.number().int().positive(),
    milestoneId: z.number().int().positive(),
    items: z
      .array(
        z.object({
          text: z.string().trim().min(3).max(200),
          ownerId: z.number().int().positive().nullable(),
          dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
        }),
      )
      .min(1)
      .max(50),
  })
  .strict();

async function createTasksFromUpload(c: Tx, viewer: Viewer, raw: unknown): Promise<number> {
  const data = parseOrFail(uploadTasksSchema, raw);
  const upload = (await c.query("SELECT project_id, processed_at FROM project_uploads WHERE id = $1 FOR UPDATE", [data.uploadId])).rows[0] as
    | { project_id: number; processed_at: Date | null }
    | undefined;
  if (!upload) throw notFound();
  if (upload.processed_at) throw new HttpError(409, "These notes already became tasks.");

  const milestone = (await c.query("SELECT project_id, archived_at FROM milestones WHERE id = $1", [data.milestoneId])).rows[0] as
    | { project_id: number; archived_at: Date | null }
    | undefined;
  if (!milestone || milestone.project_id !== upload.project_id) throw new HttpError(400, "Choose a milestone on this project.");
  if (milestone.archived_at) throw new HttpError(400, "That milestone is archived. Choose another.");

  const assignees = new Set((await projectAssignees(c, upload.project_id)).map((m) => m.id));
  for (const item of data.items) {
    if (item.ownerId !== null && !assignees.has(item.ownerId)) {
      throw new HttpError(400, "Assign each task to someone on this project's team.");
    }
  }

  let created = 0;
  for (const item of data.items) {
    const fields: Record<string, unknown> = { milestoneId: data.milestoneId, text: item.text, status: "not_started" };
    if (item.ownerId !== null) fields.ownerId = item.ownerId;
    if (item.dueDate !== null) fields.dueDate = item.dueDate;
    await createEntity(c, viewer, "check", fields);
    created += 1;
  }
  await c.query("UPDATE project_uploads SET processed_at = now() WHERE id = $1", [data.uploadId]);
  return created;
}
