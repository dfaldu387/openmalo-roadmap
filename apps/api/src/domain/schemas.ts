import { z, type ZodTypeAny } from "zod";
import {
  CHECK_STATUSES,
  isDateString,
  isProjectColour,
  WARNING_KINDS,
} from "@roadmap/shared";

// ---------------------------------------------------------------------------
// Field registry. `col` is the only place a column name comes from, so user
// input never reaches SQL as an identifier. `kind` decides how values are
// compared, stored and written to the event log.
// ---------------------------------------------------------------------------

export type Kind = "text" | "date" | "bool" | "int" | "id" | "datetime" | "idlist";
export interface FieldSpec {
  col: string;
  kind: Kind;
  schema: ZodTypeAny;
}

const DATE = z.string().refine(isDateString, "Use a real date (YYYY-MM-DD).");
const DATETIME = z
  .string()
  .refine((s) => /^\d{4}-\d{2}-\d{2}T/.test(s) && !Number.isNaN(Date.parse(s)), "Use a date and time.");
const requiredText = (max: number) =>
  z.string().trim().min(1, "This field is required.").max(max, `Keep it under ${max} characters.`);
const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters.`)
    .transform((v) => (v === "" ? null : v))
    .nullable();
const nullableUrl = z
  .string()
  .trim()
  .max(2000)
  .transform((v) => (v === "" ? null : v))
  .refine((v) => v === null || /^https?:\/\//i.test(v), "Use a web link that starts with https://")
  .nullable();
const nullableId = z.number().int().positive().nullable();
const CODE = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .refine((s) => /^[A-Z]{1,6}$/.test(s), "Use 1 to 6 letters, for example WEB.");

export const PROJECT_FIELDS: Record<string, FieldSpec> = {
  code: { col: "code", kind: "text", schema: CODE },
  name: { col: "name", kind: "text", schema: requiredText(120) },
  subtitle: { col: "subtitle", kind: "text", schema: nullableText(200) },
  colour: {
    col: "colour",
    kind: "text",
    schema: z
      .string()
      .refine(isProjectColour, "Pick a colour: one of the presets, or any hex value like #3b82f6.")
      .transform((c) => c.toLowerCase()),
  },
  description: { col: "description", kind: "text", schema: nullableText(4000) },
  scope: { col: "scope", kind: "text", schema: nullableText(8000) },
  position: { col: "position", kind: "int", schema: z.number().int().min(0).max(9999) },
  projectManagerId: { col: "project_manager_id", kind: "id", schema: nullableId },
  startDate: { col: "start_date", kind: "date", schema: DATE.nullable() },
  ourDate: { col: "our_date", kind: "date", schema: DATE.nullable() },
  clientDate: { col: "client_date", kind: "date", schema: DATE.nullable() },
};

export const MILESTONE_FIELDS: Record<string, FieldSpec> = {
  name: { col: "name", kind: "text", schema: requiredText(160) },
  description: { col: "description", kind: "text", schema: nullableText(4000) },
  startDate: { col: "start_date", kind: "date", schema: DATE.nullable() },
  ourDate: { col: "our_date", kind: "date", schema: DATE.nullable() },
  clientDate: { col: "client_date", kind: "date", schema: DATE.nullable() },
  warningKind: { col: "warning_kind", kind: "text", schema: z.enum(WARNING_KINDS) },
  warningText: { col: "warning_text", kind: "text", schema: nullableText(500) },
  position: { col: "position", kind: "int", schema: z.number().int().min(0).max(9999) },
  ownerId: { col: "owner_id", kind: "id", schema: nullableId },
};

export const CHECK_FIELDS: Record<string, FieldSpec> = {
  text: { col: "text", kind: "text", schema: requiredText(500) },
  status: { col: "status", kind: "text", schema: z.enum(CHECK_STATUSES) },
  ownerId: { col: "owner_id", kind: "id", schema: nullableId },
  dueDate: { col: "due_date", kind: "date", schema: DATE.nullable() },
  freeToPick: { col: "free_to_pick", kind: "bool", schema: z.boolean() },
  windowDays: { col: "window_days", kind: "int", schema: z.number().int().min(1).max(365).nullable() },
  currentState: { col: "current_state", kind: "text", schema: nullableText(300) },
  noteInternal: { col: "note_internal", kind: "text", schema: nullableText(4000) },
  noteForClient: { col: "note_for_client", kind: "text", schema: nullableText(4000) },
  proofUrl: { col: "proof_url", kind: "text", schema: nullableUrl },
  priority: { col: "priority", kind: "text", schema: z.enum(["low", "normal", "high", "urgent"]) },
  startDate: { col: "start_date", kind: "date", schema: DATE.nullable() },
  proofNote: { col: "proof_note", kind: "text", schema: nullableText(4000) },
  sourceLabel: { col: "source_label", kind: "text", schema: nullableText(200) },
  sourceFolder: { col: "source_folder", kind: "text", schema: nullableText(300) },
  position: { col: "position", kind: "int", schema: z.number().int().min(0).max(9999) },
};

export const RELEASE_FIELDS: Record<string, FieldSpec> = {
  releasedAt: { col: "released_at", kind: "datetime", schema: DATETIME },
  finishedAt: { col: "finished_at", kind: "datetime", schema: DATETIME.nullable() },
  title: { col: "title", kind: "text", schema: requiredText(200) },
  type: { col: "type", kind: "text", schema: z.enum(["feature", "fix", "data_fix"]) },
  environment: { col: "environment", kind: "text", schema: z.enum(["staging", "production"]) },
  projectId: { col: "project_id", kind: "id", schema: nullableId },
  checkId: { col: "check_id", kind: "id", schema: nullableId },
  releasedBy: {
    col: "released_by",
    kind: "idlist",
    schema: z.array(z.number().int().positive()).max(20),
  },
  status: { col: "status", kind: "text", schema: z.enum(["live", "partial", "rolled_back"]) },
  note: { col: "note", kind: "text", schema: nullableText(4000) },
};

export const TABLE_FOR = { project: "projects", milestone: "milestones", check: "checks", release: "releases" } as const;
export const FIELDS_FOR = {
  project: PROJECT_FIELDS,
  milestone: MILESTONE_FIELDS,
  check: CHECK_FIELDS,
  release: RELEASE_FIELDS,
} as const;

export type EntityType = keyof typeof TABLE_FOR;

/** Columns that are dates a team member can move. Moving a set one needs a reason. */
export const isMovableDate = (spec: FieldSpec) => spec.kind === "date";

// ---------------------------------------------------------------------------
// Schemas built from the registry
// ---------------------------------------------------------------------------

function shapeOf(fields: Record<string, FieldSpec>, optionalKeys: string[] | "all" = []) {
  const shape: Record<string, ZodTypeAny> = {};
  for (const [key, spec] of Object.entries(fields)) {
    const isOptional = optionalKeys === "all" || optionalKeys.includes(key);
    shape[key] = isOptional ? spec.schema.optional() : spec.schema;
  }
  return shape;
}

const positiveId = z.number().int().positive();

export const updateSchema = (type: EntityType) =>
  z.object(shapeOf(FIELDS_FOR[type])).partial().strict();

export const createSchema = {
  project: z
    .object({
      clientId: positiveId,
      ...shapeOf(PROJECT_FIELDS, ["subtitle", "description", "scope", "position", "projectManagerId", "startDate", "ourDate", "clientDate"]),
    })
    .strict(),
  milestone: z
    .object({
      projectId: positiveId,
      ...shapeOf(MILESTONE_FIELDS, ["description", "startDate", "ourDate", "clientDate", "warningKind", "warningText", "position", "ownerId"]),
    })
    .strict(),
  check: z
    .object({
      milestoneId: positiveId,
      ...shapeOf(CHECK_FIELDS, [
        "status",
        "ownerId",
        "dueDate",
        "freeToPick",
        "windowDays",
        "currentState",
        "noteInternal",
        "noteForClient",
        "proofUrl",
        "proofNote",
        "sourceLabel",
        "sourceFolder",
        "position",
        "priority",
        "startDate",
      ]),
    })
    .strict(),
  release: z
    .object({
      clientId: positiveId,
      ...shapeOf(RELEASE_FIELDS, ["finishedAt", "projectId", "checkId", "releasedBy", "status", "note"]),
    })
    .strict(),
};

export const linkAddSchema = z
  .object({
    parentType: z.enum(["project", "milestone", "check", "release"]),
    parentId: positiveId,
    kind: z.enum(["repo", "call", "spec", "report", "live", "other"]),
    url: z.string().trim().max(2000).refine((v) => /^https?:\/\//i.test(v), "Use a web link that starts with https://"),
    label: nullableText(120).optional(),
  })
  .strict();

export const moveSchema = z
  .object({ milestoneId: positiveId, position: z.number().int().min(0).max(9999).optional() })
  .strict();

export const requestCreateSchema = z
  .object({
    clientId: positiveId.optional(),
    what: requiredText(200),
    details: nullableText(4000).optional(),
    askedBy: nullableText(120).optional(),
    projectId: positiveId,
    wantedBy: DATE.nullable().optional(),
    priority: z.enum(["low", "normal", "high"]).default("normal"),
  })
  .strict();

export const requestAcceptSchema = z
  .object({ milestoneId: positiveId, ownerId: positiveId, dueDate: DATE })
  .strict();

export const requestDeclineSchema = z
  .object({ reason: requiredText(300) })
  .strict();

export const bodySchema = z
  .object({
    action: z.enum([
      "create",
      "update",
      "archive",
      "restore",
      "link.add",
      "link.remove",
      "check.move",
      "request.create",
      "request.accept",
      "request.decline",
      "release.create",
      "release.update",
      "members.set",
      "user.reset_password",
      "notifications.read",
      "upload.create",
      "upload.tasks",
      "upload.update",
      "upload.delete",
    ]),
    type: z.enum(["project", "milestone", "check", "release", "client", "user"]).optional(),
    id: positiveId.optional(),
    data: z.record(z.unknown()).optional(),
    reason: z.string().max(400).optional(),
  })
  .strict();
