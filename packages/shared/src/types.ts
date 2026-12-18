import type { DateString } from "./dates.js";

export const CHECK_STATUSES = [
  "not_started",
  "in_progress",
  "at_risk",
  "blocked",
  "needs_client",
  "done",
] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];

export const REQUEST_STATES = ["new", "accepted", "declined"] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

export const WARNING_KINDS = ["none", "fixed_date", "risk"] as const;
export type WarningKind = (typeof WARNING_KINDS)[number];

export const PROJECT_COLOURS = [
  "indigo",
  "teal",
  "amber",
  "rose",
  "emerald",
  "sky",
  "violet",
  "orange",
  "lime",
  "slate",
] as const;
export type ProjectColour = (typeof PROJECT_COLOURS)[number];

/** A project colour is one of the curated names, or any six-digit hex value such as #3b82f6. */
export const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;
export const isProjectColour = (value: string): boolean =>
  (PROJECT_COLOURS as readonly string[]).includes(value) || HEX_COLOUR.test(value);

/**
 * Domain shapes the rules work on. The API maps database rows into these, so
 * the rules never see SQL types, and every date is already a business-zone
 * "YYYY-MM-DD" string.
 */
export interface CheckInput {
  id: number;
  text: string;
  status: CheckStatus;
  ownerId: number | null;
  /** The check's own due date. Null means it inherits the milestone's our date. */
  dueDate: DateString | null;
  freeToPick: boolean;
  /** Clean days needed before the due date. Null when no time window applies. */
  windowDays: number | null;
  /** Business date the current status began. */
  statusSinceDate: DateString | null;
  /** Business date the check was marked Done. */
  doneDate: DateString | null;
  proofUrl: string | null;
  proofNote: string | null;
  archived: boolean;
  /** Null for ordinary checks. Set only on client requests. */
  requestState: RequestState | null;
}

export interface MilestoneInput {
  id: number;
  name: string;
  ourDate: DateString | null;
  clientDate: DateString | null;
  warningKind: WarningKind;
  warningText: string | null;
  archived: boolean;
}

export interface MilestoneWithChecks {
  milestone: MilestoneInput;
  checks: CheckInput[];
}

export interface ProjectInput {
  id: number;
  clientId: number;
  code: string;
  name: string;
  /** True for the hidden "REQ / Client Requests" project. */
  isSystem: boolean;
  archived: boolean;
  milestones: MilestoneWithChecks[];
}
