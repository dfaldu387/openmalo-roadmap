// Builds the roadmap JSON. The SERVER decides what each viewer may see: the
// browser is never trusted to hide team-only fields.

import {
  businessDate,
  businessToday,
  checkFlags,
  healthSummary,
  milestoneFlags,
  projectFlags,
  summarize,
  type CheckInput,
  type MilestoneInput,
  type ProjectInput,
  type Summary,
} from "@roadmap/shared";
import { env } from "../config/index.js";
import { query } from "../db.js";
import { forbidden, HttpError } from "../http/errors.js";
import { isTeam, type Viewer } from "../http/session.js";

// ---------------------------------------------------------------------------
// Row shapes (snake_case, as the database returns them)
// ---------------------------------------------------------------------------

interface ClientRow {
  id: number;
  name: string;
  slug: string;
}
interface ProjectRow {
  id: number;
  client_id: number;
  code: string;
  name: string;
  subtitle: string | null;
  colour: string;
  description: string | null;
  scope: string | null;
  is_system: boolean;
  position: number;
  archived_at: Date | null;
  project_manager_id: number | null;
  start_date: string | null;
  our_date: string | null;
  client_date: string | null;
}
interface MemberRow {
  project_id: number;
  user_id: number;
  name: string;
}
interface MilestoneRow {
  id: number;
  project_id: number;
  name: string;
  description: string | null;
  start_date: string | null;
  our_date: string | null;
  client_date: string | null;
  warning_kind: "none" | "fixed_date" | "risk";
  warning_text: string | null;
  position: number;
  archived_at: Date | null;
  owner_id: number | null;
}
export interface CheckRow {
  id: number;
  milestone_id: number;
  text: string;
  status: CheckInput["status"];
  owner_id: number | null;
  due_date: string | null;
  free_to_pick: boolean;
  window_days: number | null;
  current_state: string | null;
  note_internal: string | null;
  note_for_client: string | null;
  proof_url: string | null;
  proof_note: string | null;
  source_label: string | null;
  source_folder: string | null;
  source_at: Date | null;
  status_since: Date | null;
  done_at: Date | null;
  done_by: number | null;
  priority: "low" | "normal" | "high" | "urgent";
  start_date: string | null;
  position: number;
  request_state: CheckInput["requestState"];
  request_details: string | null;
  request_by_name: string | null;
  requested_by_id: number | null;
  request_project_id: number | null;
  request_wanted_by: string | null;
  request_priority: string | null;
  decline_reason: string | null;
  archived_at: Date | null;
  created_by: number | null;
  updated_by: number | null;
  updated_at: Date;
}
interface LinkRow {
  id: number;
  parent_type: "project" | "milestone" | "check" | "release";
  parent_id: number;
  kind: "repo" | "call" | "spec" | "report" | "live" | "other";
  url: string;
  label: string | null;
}
interface UserRow {
  id: number;
  name: string;
  role: Viewer["role"];
}

export interface LoadOptions {
  viewer: Viewer;
  /** "client" makes a team member preview exactly what one client sees. */
  view: "team" | "client";
  clientId?: number;
  includeArchived?: boolean;
  /** Team client list only: also load archived clients. */
  includeArchivedClients?: boolean;
}

// ---------------------------------------------------------------------------
// Scope: which clients the viewer may read. This is the one place it is decided.
// ---------------------------------------------------------------------------

export function resolveScope(opts: LoadOptions): { view: "team" | "client"; clientIds: number[] | null } {
  const { viewer } = opts;
  if (!isTeam(viewer)) {
    if (viewer.clientId === null) throw forbidden("Your account is not linked to a client.");
    if (opts.clientId !== undefined && opts.clientId !== viewer.clientId) {
      throw forbidden("You can only see your own company's roadmap.");
    }
    return { view: "client", clientIds: [viewer.clientId] };
  }
  if (opts.view === "client") {
    if (opts.clientId === undefined) {
      throw new HttpError(400, "Choose a client to preview its Client View.");
    }
    return { view: "client", clientIds: [opts.clientId] };
  }
  return { view: "team", clientIds: opts.clientId === undefined ? null : [opts.clientId] };
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

export async function loadRows(opts: LoadOptions) {
  const scope = resolveScope(opts);
  const team = scope.view === "team";
  const includeArchived = team && opts.includeArchived === true;

  const clients = await query<ClientRow>(
    `SELECT id, name, slug FROM clients
      WHERE ($2 OR archived_at IS NULL)
        AND ($1::bigint[] IS NULL OR id = ANY($1))
      ORDER BY name`,
    [scope.clientIds, team && opts.includeArchivedClients === true],
  );
  const clientIds = clients.map((c) => c.id);
  if (clientIds.length === 0) return { clients, projects: [], milestones: [], checks: [], links: [], users: [], members: [] as MemberRow[], scope, includeArchived };

  const projects = await query<ProjectRow>(
    `SELECT id, client_id, code, name, subtitle, colour, description, scope, is_system, position, archived_at,
            project_manager_id, start_date, our_date, client_date
       FROM projects
      WHERE client_id = ANY($1)
        AND ($2 OR archived_at IS NULL)
      ORDER BY client_id, position, id`,
    [clientIds, includeArchived],
  );
  const projectIds = projects.map((p) => p.id);
  const milestones = projectIds.length
    ? await query<MilestoneRow>(
        `SELECT id, project_id, name, description, start_date, our_date, client_date,
                warning_kind, warning_text, position, archived_at, owner_id
           FROM milestones
          WHERE project_id = ANY($1) AND ($2 OR archived_at IS NULL)
          ORDER BY project_id, position, id`,
        [projectIds, includeArchived],
      )
    : [];
  const milestoneIds = milestones.map((m) => m.id);
  const checks = milestoneIds.length
    ? await query<CheckRow>(
        `SELECT * FROM checks
          WHERE milestone_id = ANY($1) AND ($2 OR archived_at IS NULL)
          ORDER BY milestone_id, position, id`,
        [milestoneIds, includeArchived],
      )
    : [];

  const parentIds = {
    project: projectIds,
    milestone: milestoneIds,
    check: checks.map((c) => c.id),
  };
  const links = await query<LinkRow>(
    `SELECT id, parent_type, parent_id, kind, url, label FROM links
      WHERE archived_at IS NULL
        AND ((parent_type = 'project' AND parent_id = ANY($1))
          OR (parent_type = 'milestone' AND parent_id = ANY($2))
          OR (parent_type = 'check' AND parent_id = ANY($3)))`,
    [parentIds.project, parentIds.milestone, parentIds.check],
  );

  const members = projectIds.length
    ? await query<MemberRow>(
        `SELECT pm.project_id, pm.user_id, u.name
           FROM project_members pm
           JOIN users u ON u.id = pm.user_id
          WHERE pm.project_id = ANY($1) AND u.archived_at IS NULL
          ORDER BY u.name`,
        [projectIds],
      )
    : [];

  // Team sees the full people list (for owner pickers). Client view only needs
  // names for the people who own its checks, never the team roster.
  const userIds = new Set<number>();
  for (const c of checks) {
    if (c.owner_id !== null) userIds.add(c.owner_id);
    if (c.created_by !== null) userIds.add(c.created_by);
    if (c.updated_by !== null) userIds.add(c.updated_by);
    if (c.done_by !== null) userIds.add(c.done_by);
  }
  for (const p of projects) if (p.project_manager_id !== null) userIds.add(p.project_manager_id);
  for (const m of milestones) if (m.owner_id !== null) userIds.add(m.owner_id);
  for (const mem of members) userIds.add(mem.user_id);
  const users = await query<UserRow>(
    `SELECT id, name, role FROM users
      WHERE archived_at IS NULL
        AND (($1 AND role IN ('admin', 'manager', 'team')) OR id = ANY($2))
      ORDER BY name`,
    [team, [...userIds]],
  );

  return { clients, projects, milestones, checks, links, users, members, scope, includeArchived };
}

// ---------------------------------------------------------------------------
// Pure assembly. Exported so the Client View rules can be tested without a database.
// ---------------------------------------------------------------------------

export interface AssembleInput extends Awaited<ReturnType<typeof loadRows>> {
  today: string;
  timeZone: string;
}

const toDate = (d: Date | null, zone: string) => (d === null ? null : businessDate(d, zone));

export function toCheckInput(row: CheckRow, zone: string): CheckInput {
  return {
    id: row.id,
    text: row.text,
    status: row.status,
    ownerId: row.owner_id,
    dueDate: row.due_date,
    freeToPick: row.free_to_pick,
    windowDays: row.window_days,
    statusSinceDate: toDate(row.status_since, zone),
    doneDate: toDate(row.done_at, zone),
    proofUrl: row.proof_url,
    proofNote: row.proof_note,
    archived: row.archived_at !== null,
    requestState: row.request_state,
  };
}

function toMilestoneInput(row: MilestoneRow): MilestoneInput {
  return {
    id: row.id,
    name: row.name,
    ourDate: row.our_date,
    clientDate: row.client_date,
    warningKind: row.warning_kind,
    warningText: row.warning_text,
    archived: row.archived_at !== null,
  };
}

/**
 * Builds the response body. Team-only fields are added only when `teamFields`
 * is true. That flag is set from the view being served, not from the viewer's
 * role, so a team member previewing the Client View gets exactly the client's JSON.
 */
export function assembleRoadmap(input: AssembleInput) {
  const { today, timeZone, clients, projects, milestones, checks, links, users, members, scope, includeArchived } = input;
  const teamFields = scope.view === "team";
  const clientName = clients.length === 1 ? (clients[0]?.name ?? "") : "all clients";

  const userName = new Map(users.map((u) => [u.id, u.name]));
  const clientNameById = new Map(clients.map((c) => [c.id, c.name]));
  const linksFor = (type: LinkRow["parent_type"], id: number) =>
    links
      .filter((l) => l.parent_type === type && l.parent_id === id)
      .filter((l) => teamFields || l.kind !== "repo") // repo names are technical
      .map((l) => ({ id: l.id, kind: l.kind, url: l.url, label: l.label }));

  // Rules input for every project, including the hidden REQ project, so the
  // summary can count new requests. Only the timeline output below hides REQ.
  const projectInputs: ProjectInput[] = projects.map((p) => ({
    id: p.id,
    clientId: p.client_id,
    code: p.code,
    name: p.name,
    isSystem: p.is_system,
    archived: p.archived_at !== null,
    milestones: milestones
      .filter((m) => m.project_id === p.id)
      .map((m) => ({
        milestone: toMilestoneInput(m),
        checks: checks
          .filter((c) => c.milestone_id === m.id)
          .map((c) => toCheckInput(c, timeZone)),
      })),
  }));
  const summary: Summary = summarize(projectInputs, today);

  const timeline = projects
    .filter((p) => !p.is_system)
    .map((p) => {
      const pInputs = projectInputs.find((x) => x.id === p.id)!;
      const pFlags = projectFlags(pInputs.milestones, today);
      const milestoneOut = milestones
        .filter((m) => m.project_id === p.id)
        .map((m) => {
          const mIn = toMilestoneInput(m);
          const mChecks = checks.filter((c) => c.milestone_id === m.id);
          const mChecksIn = mChecks.map((c) => toCheckInput(c, timeZone));
          const mFlags = milestoneFlags(mIn, mChecksIn, today);
          const checkOut = mChecks.map((row) => {
            const cIn = toCheckInput(row, timeZone);
            const f = checkFlags(cIn, mIn, today);
            const base = {
              id: row.id,
              text: row.text,
              status: row.status,
              ownerName: row.owner_id === null ? null : (userName.get(row.owner_id) ?? null),
              dueDate: row.due_date,
              effectiveDue: f.daysLeft === null ? null : (row.due_date ?? m.our_date),
              daysLeft: f.daysLeft,
              windowDays: row.window_days,
              currentState: row.current_state,
              noteForClient: row.note_for_client,
              proofUrl: row.proof_url,
              proofNote: row.proof_note,
              statusSince: toDate(row.status_since, timeZone),
              doneDate: toDate(row.done_at, timeZone),
              archived: row.archived_at !== null,
              requestState: row.request_state,
              startDate: row.start_date,
              flags: {
                atRisk: f.atRisk,
                late: f.late,
                windowShort: f.windowShort,
                blocked: f.blocked,
                needsClient: f.needsClient,
                done: f.done,
                reasons: f.reasons,
              },
              links: linksFor("check", row.id),
            };
            if (!teamFields) return base;
            return {
              ...base,
              ownerId: row.owner_id,
              priority: row.priority,
              doneBy: row.done_by === null ? null : (userName.get(row.done_by) ?? null),
              freeToPick: row.free_to_pick,
              free: f.free,
              noteInternal: row.note_internal,
              sourceLabel: row.source_label,
              sourceFolder: row.source_folder,
              sourceAt: row.source_at,
              createdBy: row.created_by === null ? null : (userName.get(row.created_by) ?? null),
              updatedBy: row.updated_by === null ? null : (userName.get(row.updated_by) ?? null),
              updatedAt: row.updated_at,
            };
          });
          return {
            id: m.id,
            name: m.name,
            description: m.description,
            startDate: m.start_date,
            ourDate: m.our_date,
            clientDate: m.client_date,
            warningKind: m.warning_kind,
            warningText: m.warning_text,
            position: m.position,
            archived: m.archived_at !== null,
            progress: mFlags.progress,
            flags: {
              atRisk: mFlags.atRisk,
              gap: mFlags.gap,
              gapDays: mFlags.gapDays,
              overdue: mFlags.overdue,
              reasons: mFlags.reasons,
            },
            ...(teamFields
              ? { ownerId: m.owner_id, ownerName: m.owner_id === null ? null : (userName.get(m.owner_id) ?? null) }
              : {}),
            links: linksFor("milestone", m.id),
            checks: checkOut,
          };
        })
        .filter((m) => includeArchived || !m.archived);

      return {
        id: p.id,
        clientId: p.client_id,
        clientName: clientNameById.get(p.client_id) ?? "",
        code: p.code,
        name: p.name,
        subtitle: p.subtitle,
        colour: p.colour,
        description: p.description,
        scope: p.scope,
        archived: p.archived_at !== null,
        progress: pFlags.progress,
        flags: { atRisk: pFlags.atRisk, atRiskMilestones: pFlags.atRiskMilestones },
        startDate: p.start_date,
        ourDate: p.our_date,
        clientDate: p.client_date,
        ...(teamFields
          ? {
              projectManagerId: p.project_manager_id,
              projectManagerName: p.project_manager_id === null ? null : (userName.get(p.project_manager_id) ?? null),
              members: members.filter((m) => m.project_id === p.id).map((m) => ({ id: m.user_id, name: m.name })),
            }
          : {}),
        links: linksFor("project", p.id),
        milestones: milestoneOut,
      };
    })
    .filter((p) => includeArchived || !p.archived);

  const summaryOut = teamFields
    ? summary
    : {
        // Client View: no "free" tile, and no team counts beyond what the client can act on.
        projects: summary.projects,
        checks: { ...summary.checks, free: undefined },
        needsClient: summary.needsClient,
        newRequests: summary.newRequests,
        perProject: summary.perProject,
      };

  return {
    view: scope.view,
    today,
    timeZone,
    client: clients.length === 1 ? { id: clients[0]!.id, name: clients[0]!.name } : null,
    clients: teamFields ? clients.map((c) => ({ id: c.id, name: c.name })) : undefined,
    people: teamFields ? users.map((u) => ({ id: u.id, name: u.name, role: u.role })) : undefined,
    health: healthSummary(summary, clientName),
    summary: summaryOut,
    projects: timeline,
  };
}

/** Loads the rows for the viewer's scope and assembles the roadmap response. */
export async function loadRoadmap(opts: LoadOptions) {
  const rows = await loadRows(opts);
  return assembleRoadmap({ ...rows, today: businessToday(env.BUSINESS_TIME_ZONE), timeZone: env.BUSINESS_TIME_ZONE });
}
