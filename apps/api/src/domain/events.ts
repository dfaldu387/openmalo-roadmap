// Append-only history. One row per changed field. Never updated or deleted.
// Team-only user events have no client, so client_id is null for them; Client
// View scopes by client_id and therefore never returns those rows.

import type pg from "pg";

export type Tx = pg.PoolClient;

export type EventAction =
  | "created"
  | "updated"
  | "archived"
  | "restored"
  | "requested"
  | "accepted"
  | "declined"
  | "moved";

export interface EventInput {
  clientId: number | null;
  parentType: "project" | "milestone" | "check" | "release" | "link" | "client" | "user";
  parentId: number;
  actorId: number;
  action: EventAction;
  field: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  reason?: string | null;
}

export function asText(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.join(",");
  return String(v);
}

export async function recordEvent(c: Tx, e: EventInput): Promise<void> {
  await c.query(
    `INSERT INTO events (client_id, parent_type, parent_id, actor_id, action, field, old_value, new_value, reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      e.clientId,
      e.parentType,
      e.parentId,
      e.actorId,
      e.action,
      e.field,
      asText(e.oldValue ?? null),
      asText(e.newValue ?? null),
      e.reason ?? null,
    ],
  );
}
