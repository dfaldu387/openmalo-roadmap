import type { EntityType } from "./schemas.js";

/** Any function that runs SQL and returns rows. Works for the pool and for a transaction. */
export type Run = (sql: string, params?: unknown[]) => Promise<Array<Record<string, unknown>>>;

const CLIENT_SQL: Record<EntityType | "link", string> = {
  project: "SELECT client_id AS c FROM projects WHERE id = $1",
  milestone:
    "SELECT p.client_id AS c FROM milestones m JOIN projects p ON p.id = m.project_id WHERE m.id = $1",
  check:
    "SELECT p.client_id AS c FROM checks ch JOIN milestones m ON m.id = ch.milestone_id JOIN projects p ON p.id = m.project_id WHERE ch.id = $1",
  release: "SELECT client_id AS c FROM releases WHERE id = $1",
  // A link belongs to whatever it is attached to.
  link: "SELECT client_id AS c FROM links l WHERE l.id = $1",
};

/** The client that owns an entity, or null when it does not exist. The single source of scoping truth. */
export async function clientIdOf(run: Run, type: EntityType | "link", id: number): Promise<number | null> {
  if (type === "link") {
    const rows = await run(
      `SELECT CASE l.parent_type
                WHEN 'project' THEN (SELECT client_id FROM projects WHERE id = l.parent_id)
                WHEN 'milestone' THEN (SELECT p.client_id FROM milestones m JOIN projects p ON p.id = m.project_id WHERE m.id = l.parent_id)
                WHEN 'check' THEN (SELECT p.client_id FROM checks ch JOIN milestones m ON m.id = ch.milestone_id JOIN projects p ON p.id = m.project_id WHERE ch.id = l.parent_id)
                WHEN 'release' THEN (SELECT client_id FROM releases WHERE id = l.parent_id)
              END AS c
         FROM links l WHERE l.id = $1`,
      [id],
    );
    return (rows[0]?.c as number | null | undefined) ?? null;
  }
  const rows = await run(CLIENT_SQL[type], [id]);
  return (rows[0]?.c as number | null | undefined) ?? null;
}
