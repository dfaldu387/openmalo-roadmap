// Small checks shared by every write module. Each one throws an HttpError with a
// message that is safe to show the user.

import type { z } from "zod";
import type { Run } from "./scope.js";
import type { Tx } from "./events.js";
import { HttpError, notFound } from "../http/errors.js";

export type Row = Record<string, unknown>;

export function parseOrFail<S extends z.ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue?.path.join(".") ?? "";
    throw new HttpError(400, field ? `${field}: ${issue?.message ?? "not valid"}` : (issue?.message ?? "Some details are not valid."));
  }
  return result.data;
}

export const txRun =
  (c: Tx): Run =>
  async (sql, params) =>
    (await c.query(sql, params)).rows as Row[];

export async function requireClient(c: Tx, clientId: number): Promise<void> {
  const rows = await c.query("SELECT id FROM clients WHERE id = $1 AND archived_at IS NULL", [clientId]);
  if (rows.rowCount === 0) throw notFound();
}

/** Owners, project managers and project members must be active team members, never client users. */
export async function requireTeamUser(c: Tx, userId: number, field = "Owner"): Promise<void> {
  const rows = await c.query(
    "SELECT id FROM users WHERE id = $1 AND role IN ('admin', 'manager', 'team') AND archived_at IS NULL",
    [userId],
  );
  if (rows.rowCount === 0) throw new HttpError(400, `${field}: pick a team member who is still active.`);
}

/** Start dates must not come after the dates they lead up to. ISO dates compare as strings. */
export function assertOrderedDates(
  row: Row,
  pairs: Array<{ start: string; end: string; message: string }>,
): void {
  for (const { start, end, message } of pairs) {
    const s = row[start];
    const e = row[end];
    if (typeof s === "string" && typeof e === "string" && s > e) throw new HttpError(400, message);
  }
}
