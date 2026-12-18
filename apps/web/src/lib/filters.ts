import { daysBetween, weekStartMonday } from "@roadmap/shared";
import type { CheckModel, ProjectModel } from "./types";

export type Tile = "needs" | "risk" | "due" | "done" | "free";

export interface Filters {
  tile: Tile | null;
  projectId: number | null;
  q: string;
  owner: string | null;
  atRiskOnly: boolean;
}

// The tiles and the filters use the same predicates, so a tile count always matches the rows it opens.
export function matchesTile(c: CheckModel, tile: Tile, today: string): boolean {
  if (c.archived) return false;
  switch (tile) {
    case "needs":
      return c.status === "needs_client";
    case "risk":
      return c.flags.atRisk;
    case "due":
      return !c.flags.done && c.daysLeft !== null && c.daysLeft >= 0 && c.daysLeft <= 14;
    case "done":
      return c.flags.done && c.doneDate !== null && c.doneDate >= weekStartMonday(today) && c.doneDate <= today;
    case "free":
      return c.free === true;
  }
}

export function applyFilters(projects: ProjectModel[], f: Filters, today: string): ProjectModel[] {
  const q = f.q.trim().toLowerCase();
  const textMatch = (c: CheckModel) =>
    q === "" ||
    [c.text, c.noteForClient ?? "", c.noteInternal ?? "", c.ownerName ?? "", c.currentState ?? ""].join(" ").toLowerCase().includes(q);

  return projects
    .filter((p) => !p.archived && (f.projectId === null || p.id === f.projectId))
    .map((p) => ({
      ...p,
      milestones: p.milestones
        .map((m) => ({
          ...m,
          checks: m.checks.filter(
            (c) =>
              (f.tile === null || matchesTile(c, f.tile, today)) &&
              (!f.atRiskOnly || c.flags.atRisk) &&
              (f.owner === null || c.ownerName === f.owner) &&
              textMatch(c),
          ),
        }))
        .filter((m) => {
          const anyFilter = f.tile !== null || f.atRiskOnly || f.owner !== null || q !== "";
          return !anyFilter || m.checks.length > 0 || (q !== "" && m.name.toLowerCase().includes(q));
        }),
    }))
    .filter((p) => {
      const anyFilter = f.tile !== null || f.atRiskOnly || f.owner !== null || q !== "";
      return !anyFilter || p.milestones.length > 0 || (q !== "" && p.name.toLowerCase().includes(q));
    });
}

/** Days between two business dates, for the hover card and the agenda. */
export const daysFrom = (from: string, to: string) => daysBetween(from, to);
