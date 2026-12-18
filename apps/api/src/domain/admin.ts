// Clients and people. Every change runs inside the caller's transaction and is
// recorded in the append-only history. Team-only: a client user can never reach
// these functions, and each action checks the viewer's role again here.

import argon2 from "argon2";
import { z } from "zod";
import { HttpError, forbidden, notFound } from "../http/errors.js";
import { isTeam, type Viewer } from "../http/session.js";
import { withTransaction } from "../db.js";
import { recordEvent, type Tx } from "./events.js";
import { parseOrFail, requireClient, Row } from "./common.js";

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 200;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const optionalText = (max: number) =>
  z.string().trim().max(max, `Keep it under ${max} characters.`).transform((v) => (v === "" ? null : v)).nullable();
const optionalUrl = z
  .string()
  .trim()
  .max(2000)
  .transform((v) => (v === "" ? null : v))
  .refine((v) => v === null || /^https?:\/\//i.test(v), "Use a web link that starts with https://")
  .nullable();
const optionalEmail = z
  .string()
  .trim()
  .max(254)
  .transform((v) => (v === "" ? null : v.toLowerCase()))
  .refine((v) => v === null || EMAIL_RE.test(v), "Enter a valid email address, for example name@company.com.")
  .nullable();
const SLUG = z
  .string()
  .trim()
  .min(2, "Use at least 2 characters.")
  .max(60)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters and numbers, with single hyphens between words.");
export const PASSWORD = z.string().min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`).max(PASSWORD_MAX);

const CLIENT_FIELDS = {
  name: z.string().trim().min(1, "Enter the company name.").max(120, "Keep the company name under 120 characters."),
  slug: SLUG,
  status: z.enum(["active", "prospect", "on_hold"]),
  contactName: optionalText(120),
  contactEmail: optionalEmail,
  contactPhone: optionalText(40),
  website: optionalUrl,
  logoUrl: optionalUrl,
  description: optionalText(4000),
  internalNotes: optionalText(4000),
};

// Only the name and short name are required on create. Everything else may be left out.
const clientCreate = z
  .object({ ...CLIENT_FIELDS, status: CLIENT_FIELDS.status.default("active") })
  .partial({
    contactName: true, contactEmail: true, contactPhone: true, website: true,
    logoUrl: true, description: true, internalNotes: true,
  })
  .strict();
const clientUpdate = z.object(CLIENT_FIELDS).partial().strict();

const CLIENT_COLUMN: Record<string, string> = {
  name: "name",
  slug: "slug",
  status: "status",
  contactName: "contact_name",
  contactEmail: "contact_email",
  contactPhone: "contact_phone",
  website: "website",
  logoUrl: "logo_url",
  description: "description",
  internalNotes: "internal_notes",
};

const ROLE = z.enum(["admin", "manager", "team", "client"]);
const userCreate = z
  .object({
    name: z.string().trim().min(1, "Enter the person's name.").max(120),
    email: optionalEmail.refine((v) => v !== null, "Enter an email address."),
    role: ROLE,
    clientId: z.number().int().positive().nullable().optional(),
    temporaryPassword: PASSWORD,
  })
  .strict()
  .refine((v) => (v.role === "client") === (typeof v.clientId === "number"), {
    message: "A client login must be linked to a client. Team and admin accounts must not be linked.",
    path: ["clientId"],
  });
const userUpdate = z
  .object({
    name: z.string().trim().min(1).max(120),
    role: ROLE,
    clientId: z.number().int().positive().nullable(),
  })
  .partial()
  .strict();
const passwordReset = z.object({ temporaryPassword: PASSWORD }).strict();
const passwordChange = z
  .object({ currentPassword: z.string().min(1, "Enter your current password.").max(1024), newPassword: PASSWORD })
  .strict();

const USER_COLUMN: Record<string, string> = { name: "name", role: "role", clientId: "client_id" };

export const isAdminType = (type: unknown): type is "client" | "user" => type === "client" || type === "user";

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------

function requireAdmin(viewer: Viewer, message = "Only an admin can change clients and people.") {
  if (viewer.role !== "admin") throw forbidden(message);
}

async function createClient(c: Tx, viewer: Viewer, raw: unknown): Promise<number> {
  requireAdmin(viewer);
  const data = parseOrFail(clientCreate, raw) as Record<string, unknown>;
  const taken = await c.query("SELECT id FROM clients WHERE slug = $1", [data.slug]);
  if ((taken.rowCount ?? 0) > 0) throw new HttpError(409, "Another client already uses that short name (slug). Choose a different one.");

  const cols = ["name", "slug", "status"];
  const values: unknown[] = [data.name, data.slug, data.status];
  for (const key of Object.keys(CLIENT_FIELDS)) {
    if (key === "name" || key === "slug" || key === "status") continue;
    if (data[key] !== undefined) {
      cols.push(CLIENT_COLUMN[key]!);
      values.push(data[key]);
    }
  }
  cols.push("created_by", "updated_by");
  values.push(viewer.id, viewer.id);
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
  const result = await c.query(`INSERT INTO clients (${cols.join(", ")}) VALUES (${placeholders}) RETURNING id`, values);
  const id = result.rows[0].id as number;
  await recordEvent(c, {
    clientId: id, parentType: "client", parentId: id, actorId: viewer.id,
    action: "created", field: null, newValue: data.name as string,
  });
  return id;
}

async function updateClient(c: Tx, viewer: Viewer, id: number, raw: unknown) {
  requireAdmin(viewer);
  const current = (await c.query("SELECT * FROM clients WHERE id = $1 FOR UPDATE", [id])).rows[0] as Row | undefined;
  if (!current) throw notFound();
  const patch = parseOrFail(clientUpdate, raw) as Record<string, unknown>;

  const sets: string[] = [];
  const values: unknown[] = [];
  const changes: Array<{ col: string; oldValue: unknown; newValue: unknown }> = [];
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const col = CLIENT_COLUMN[key];
    if (!col) throw new HttpError(400, `${key} is not a field you can set here.`);
    const before = current[col] ?? null;
    if (String(before ?? "") === String(value ?? "")) continue;
    changes.push({ col, oldValue: before, newValue: value });
  }
  if (changes.length === 0) return { changed: 0 };
  if (patch.slug !== undefined) {
    const taken = await c.query("SELECT id FROM clients WHERE slug = $1 AND id <> $2", [patch.slug, id]);
    if ((taken.rowCount ?? 0) > 0) throw new HttpError(409, "Another client already uses that short name (slug). Choose a different one.");
  }
  for (const ch of changes) {
    values.push(ch.newValue);
    sets.push(`${ch.col} = $${values.length}`);
  }
  values.push(viewer.id);
  sets.push(`updated_by = $${values.length}`);
  sets.push("updated_at = now()");
  values.push(id);
  await c.query(`UPDATE clients SET ${sets.join(", ")} WHERE id = $${values.length}`, values);

  for (const ch of changes) {
    await recordEvent(c, {
      clientId: id, parentType: "client", parentId: id, actorId: viewer.id,
      action: "updated", field: ch.col, oldValue: ch.oldValue, newValue: ch.newValue,
    });
  }
  return { changed: changes.length };
}

async function setClientArchived(c: Tx, viewer: Viewer, id: number, archive: boolean) {
  requireAdmin(viewer);
  const current = (await c.query("SELECT archived_at FROM clients WHERE id = $1 FOR UPDATE", [id])).rows[0] as
    | { archived_at: Date | null }
    | undefined;
  if (!current) throw notFound();
  if ((current.archived_at !== null) === archive) return;
  // Projects, releases, requests and history are kept. Archiving only hides the
  // client from the roadmap and stops its people seeing it.
  await c.query("UPDATE clients SET archived_at = $1, updated_by = $2, updated_at = now() WHERE id = $3", [
    archive ? new Date().toISOString() : null,
    viewer.id,
    id,
  ]);
  await recordEvent(c, {
    clientId: id, parentType: "client", parentId: id, actorId: viewer.id,
    action: archive ? "archived" : "restored", field: "archived_at",
    oldValue: current.archived_at ? "archived" : null, newValue: archive ? "archived" : null,
  });
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

/** There must always be at least one active admin. */
async function assertAnotherActiveAdmin(c: Tx, exceptUserId: number) {
  const rows = await c.query(
    "SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND archived_at IS NULL AND id <> $1",
    [exceptUserId],
  );
  if ((rows.rows[0] as { n: number }).n === 0) {
    throw new HttpError(400, "Keep at least one active admin. Make another person an admin first.");
  }
}

async function createUser(c: Tx, viewer: Viewer, raw: unknown): Promise<number> {
  requireAdmin(viewer, "Only an admin can add people or give access.");
  const data = parseOrFail(userCreate, raw);
  const email = data.email as string;
  const taken = await c.query("SELECT id FROM users WHERE email = $1", [email]);
  if ((taken.rowCount ?? 0) > 0) throw new HttpError(409, "Someone already has an account with that email.");

  const clientId = data.role === "client" ? (data.clientId as number) : null;
  if (clientId !== null) {
    const found = await c.query("SELECT id FROM clients WHERE id = $1 AND archived_at IS NULL", [clientId]);
    if ((found.rowCount ?? 0) === 0) throw new HttpError(400, "Pick a client that is still active.");
  }

  const hash = await argon2.hash(data.temporaryPassword);
  const result = await c.query(
    `INSERT INTO users (email, name, password_hash, role, client_id, must_change_password, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, true, $6, $6) RETURNING id`,
    [email, data.name, hash, data.role, clientId, viewer.id],
  );
  const id = result.rows[0].id as number;
  await recordEvent(c, {
    clientId, parentType: "user", parentId: id, actorId: viewer.id,
    action: "created", field: "role", newValue: data.role,
  });
  return id;
}

async function updateUser(c: Tx, viewer: Viewer, id: number, raw: unknown) {
  requireAdmin(viewer, "Only an admin can change people or their access.");
  const current = (await c.query("SELECT * FROM users WHERE id = $1 FOR UPDATE", [id])).rows[0] as Row | undefined;
  if (!current) throw notFound();
  const patch = parseOrFail(userUpdate, raw) as Record<string, unknown>;

  const nextRole = (patch.role ?? current.role) as string;
  let nextClient = patch.clientId !== undefined ? patch.clientId : (current.client_id as number | null);
  if (nextRole !== "client") nextClient = null;
  if (nextRole === "client" && nextClient === null) {
    throw new HttpError(400, "A client login must be linked to a client. Pick one.");
  }
  if (nextClient !== null && nextClient !== current.client_id) {
    const found = await c.query("SELECT id FROM clients WHERE id = $1 AND archived_at IS NULL", [nextClient]);
    if ((found.rowCount ?? 0) === 0) throw new HttpError(400, "Pick a client that is still active.");
  }

  const isActive = current.archived_at === null;
  if (current.role === "admin" && isActive && nextRole !== "admin") {
    if (id === viewer.id) throw forbidden("You cannot remove your own admin access.");
    await assertAnotherActiveAdmin(c, id);
  }

  const changes: Array<{ col: string; oldValue: unknown; newValue: unknown }> = [];
  const next: Record<string, unknown> = { name: patch.name ?? current.name, role: nextRole, client_id: nextClient };
  for (const col of ["name", "role", "client_id"] as const) {
    if (String(current[col] ?? "") !== String(next[col] ?? "")) {
      changes.push({ col, oldValue: current[col] ?? null, newValue: next[col] ?? null });
    }
  }
  if (changes.length === 0) return { changed: 0 };

  const sets: string[] = [];
  const values: unknown[] = [];
  for (const ch of changes) {
    values.push(ch.newValue);
    sets.push(`${ch.col} = $${values.length}`);
  }
  // Losing client access also ends the sessions that were using it.
  if (changes.some((ch) => ch.col === "role" || ch.col === "client_id")) {
    await c.query("DELETE FROM sessions WHERE user_id = $1", [id]);
  }
  values.push(viewer.id);
  sets.push(`updated_by = $${values.length}`, "updated_at = now()");
  values.push(id);
  await c.query(`UPDATE users SET ${sets.join(", ")} WHERE id = $${values.length}`, values);

  for (const ch of changes) {
    await recordEvent(c, {
      clientId: (next.client_id as number | null) ?? (current.client_id as number | null),
      parentType: "user", parentId: id, actorId: viewer.id,
      action: "updated", field: ch.col, oldValue: ch.oldValue, newValue: ch.newValue,
    });
  }
  return { changed: changes.length };
}

async function setUserActive(c: Tx, viewer: Viewer, id: number, active: boolean) {
  requireAdmin(viewer, "Only an admin can turn accounts on or off.");
  const current = (await c.query("SELECT role, client_id, archived_at FROM users WHERE id = $1 FOR UPDATE", [id])).rows[0] as
    | { role: string; client_id: number | null; archived_at: Date | null }
    | undefined;
  if (!current) throw notFound();
  if ((current.archived_at === null) === active) return;
  if (!active) {
    if (id === viewer.id) throw forbidden("You cannot turn off your own account.");
    if (current.role === "admin") await assertAnotherActiveAdmin(c, id);
  }
  await c.query("UPDATE users SET archived_at = $1, updated_by = $2, updated_at = now() WHERE id = $3", [
    active ? null : new Date().toISOString(),
    viewer.id,
    id,
  ]);
  if (!active) await c.query("DELETE FROM sessions WHERE user_id = $1", [id]);
  await recordEvent(c, {
    clientId: current.client_id, parentType: "user", parentId: id, actorId: viewer.id,
    action: active ? "restored" : "archived", field: "archived_at",
    oldValue: active ? "off" : null, newValue: active ? null : "off",
  });
}

async function resetUserPassword(c: Tx, viewer: Viewer, id: number, raw: unknown) {
  requireAdmin(viewer, "Only an admin can set a temporary password.");
  if (id === viewer.id) throw forbidden("To change your own password, use Settings.");
  const data = parseOrFail(passwordReset, raw);
  const current = (await c.query("SELECT client_id FROM users WHERE id = $1 FOR UPDATE", [id])).rows[0] as
    | { client_id: number | null }
    | undefined;
  if (!current) throw notFound();
  const hash = await argon2.hash(data.temporaryPassword);
  await c.query(
    `UPDATE users SET password_hash = $1, must_change_password = true, password_changed_at = NULL,
                      updated_by = $2, updated_at = now() WHERE id = $3`,
    [hash, viewer.id, id],
  );
  // Every session that knew the old password is ended.
  await c.query("DELETE FROM sessions WHERE user_id = $1", [id]);
  // The password itself is never written to history.
  await recordEvent(c, {
    clientId: current.client_id, parentType: "user", parentId: id, actorId: viewer.id,
    action: "updated", field: "password", oldValue: null, newValue: "temporary password set",
  });
}

/** A person changes their own password. Other sessions are ended; this one stays signed in. */
export async function changeOwnPassword(userId: number, currentToken: string, raw: unknown, tokenHashOf: (t: string) => string) {
  const data = parseOrFail(passwordChange, raw);
  return withTransaction(async (c) => {
    const row = (await c.query("SELECT id, password_hash, client_id FROM users WHERE id = $1 FOR UPDATE", [userId])).rows[0] as
      | { id: number; password_hash: string; client_id: number | null }
      | undefined;
    if (!row) throw notFound();
    if (!(await argon2.verify(row.password_hash, data.currentPassword))) {
      throw new HttpError(400, "Your current password is not right. Check it and try again.");
    }
    if (data.currentPassword === data.newPassword) {
      throw new HttpError(400, "Choose a new password that is different from the current one.");
    }
    const hash = await argon2.hash(data.newPassword);
    await c.query(
      "UPDATE users SET password_hash = $1, must_change_password = false, password_changed_at = now(), updated_at = now() WHERE id = $2",
      [hash, userId],
    );
    await c.query("DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2", [userId, tokenHashOf(currentToken)]);
    await recordEvent(c, {
      clientId: row.client_id, parentType: "user", parentId: userId, actorId: userId,
      action: "updated", field: "password", oldValue: null, newValue: "changed by the user",
    });
  });
}

/** A person edits their own display name. */
export async function updateOwnName(userId: number, raw: unknown) {
  const data = parseOrFail(z.object({ name: z.string().trim().min(1, "Enter your name.").max(120) }).strict(), raw);
  return withTransaction(async (c) => {
    const row = (await c.query("SELECT name, client_id FROM users WHERE id = $1 FOR UPDATE", [userId])).rows[0] as
      | { name: string; client_id: number | null }
      | undefined;
    if (!row) throw notFound();
    if (row.name === data.name) return;
    await c.query("UPDATE users SET name = $1, updated_at = now(), updated_by = $2 WHERE id = $2", [data.name, userId]);
    await recordEvent(c, {
      clientId: row.client_id, parentType: "user", parentId: userId, actorId: userId,
      action: "updated", field: "name", oldValue: row.name, newValue: data.name,
    });
  });
}

// ---------------------------------------------------------------------------
// Entry point, called from the write endpoint for type client / user
// ---------------------------------------------------------------------------

export async function adminWrite(
  c: Tx,
  viewer: Viewer,
  body: { action: string; type?: string; id?: number; data?: Record<string, unknown>; reason?: string },
): Promise<{ id: number | null; changed?: number }> {
  if (!isTeam(viewer)) throw forbidden("Only the team can change clients and people.");
  const id = body.id;
  const need = () => {
    if (id === undefined) throw new HttpError(400, "Choose the item to change.");
    return id;
  };

  if (body.type === "client") {
    switch (body.action) {
      case "create":
        return { id: await createClient(c, viewer, body.data ?? {}) };
      case "update":
        return { id: need(), ...(await updateClient(c, viewer, need(), body.data ?? {})) };
      case "archive":
        await setClientArchived(c, viewer, need(), true);
        return { id: need() };
      case "restore":
        await setClientArchived(c, viewer, need(), false);
        return { id: need() };
    }
  }

  if (body.type === "user") {
    switch (body.action) {
      case "create":
        return { id: await createUser(c, viewer, body.data ?? {}) };
      case "update":
        return { id: need(), ...(await updateUser(c, viewer, need(), body.data ?? {})) };
      case "archive":
        await setUserActive(c, viewer, need(), false);
        return { id: need() };
      case "restore":
        await setUserActive(c, viewer, need(), true);
        return { id: need() };
      case "user.reset_password":
        await resetUserPassword(c, viewer, need(), body.data ?? {});
        return { id: need() };
    }
  }
  throw new HttpError(400, "That action is not supported for this item.");
}
