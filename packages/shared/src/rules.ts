// THE business rules. Pure functions, no I/O, no clock: "today" is always passed in.
// Every count, row colour and the Rules dialog text comes from this file, and the
// API and the web app both import it, so they cannot disagree.

import { fromDayNumber, toDayNumber, weekStartMonday, type DateString } from "./dates.js";
import type { CheckInput, MilestoneInput, MilestoneWithChecks, ProjectInput } from "./types.js";

export const DUE_SOON_DAYS = 14;
export const NEEDS_CLIENT_ESCALATE_AFTER_DAYS = 7;
export const REQUEST_TEXT_MAX = 200;
export const MOVE_REASON_MAX = 200;

/** Whole days from `from` to `to`. Positive when `to` is later. */
export function daysBetween(from: DateString, to: DateString): number {
  return toDayNumber(to) - toDayNumber(from);
}

/** The date `days` after `date` (negative goes back). */
export function addDays(date: DateString, days: number): DateString {
  return fromDayNumber(toDayNumber(date) + days);
}

// ---------------------------------------------------------------------------
// Which checks count
// ---------------------------------------------------------------------------

/**
 * Client requests count nowhere until accepted. A new or declined request is
 * excluded from progress, tiles, risk and the health summary.
 */
export function countsTowardRoadmap(check: CheckInput): boolean {
  if (check.archived) return false;
  return check.requestState === null || check.requestState === "accepted";
}

// ---------------------------------------------------------------------------
// Due dates and check flags
// ---------------------------------------------------------------------------

/** A check's due date: its own, else the milestone's our date. */
export function effectiveDue(
  check: Pick<CheckInput, "dueDate">,
  milestone: Pick<MilestoneInput, "ourDate">,
): DateString | null {
  return check.dueDate ?? milestone.ourDate;
}

export type CheckReason = "marked_at_risk" | "blocked" | "late" | "window_short";

export interface CheckFlags {
  done: boolean;
  needsClient: boolean;
  blocked: boolean;
  /** Due date has passed and the check is not done. */
  late: boolean;
  /** Fewer clean days remain before the due date than the time window needs. */
  windowShort: boolean;
  /** Counted as our risk. Needs-client checks never are. */
  atRisk: boolean;
  /** Nobody is on it, or it is marked free to pick up. Done checks are never free. */
  free: boolean;
  reasons: CheckReason[];
  /** Days from today to the effective due date. Null when there is no due date. */
  daysLeft: number | null;
}

export function checkFlags(
  check: CheckInput,
  milestone: Pick<MilestoneInput, "ourDate">,
  today: DateString,
): CheckFlags {
  const due = effectiveDue(check, milestone);
  const done = check.status === "done";
  const needsClient = check.status === "needs_client";
  const daysLeft = due === null ? null : daysBetween(today, due);

  const late = !done && daysLeft !== null && daysLeft < 0;
  const windowShort =
    !done && check.windowDays !== null && daysLeft !== null && daysLeft < check.windowDays;

  const reasons: CheckReason[] = [];
  if (!done && !needsClient) {
    if (check.status === "at_risk") reasons.push("marked_at_risk");
    if (check.status === "blocked") reasons.push("blocked");
    if (late) reasons.push("late");
    if (windowShort) reasons.push("window_short");
  }

  return {
    done,
    needsClient,
    blocked: check.status === "blocked",
    late,
    windowShort,
    atRisk: reasons.length > 0,
    free: !done && (check.ownerId === null || check.freeToPick),
    reasons,
    daysLeft,
  };
}

/** Days a needs-client check has waited since its status last changed. */
export function needsClientWaitDays(check: CheckInput, today: DateString): number {
  if (check.status !== "needs_client" || check.statusSinceDate === null) return 0;
  return Math.max(0, daysBetween(check.statusSinceDate, today));
}

/** Colour tone for a waiting-on-client item. It escalates after 7 days. */
export function needsClientTone(waitDays: number): "normal" | "escalated" {
  return waitDays > NEEDS_CLIENT_ESCALATE_AFTER_DAYS ? "escalated" : "normal";
}

// ---------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------

export interface Progress {
  done: number;
  total: number;
  /** 0 to 1. Zero when there are no counted checks. */
  ratio: number;
}

/** Done checks divided by all counted checks (archived and open requests excluded). */
export function progress(checks: CheckInput[]): Progress {
  const counted = checks.filter(countsTowardRoadmap);
  const done = counted.filter((c) => c.status === "done").length;
  const total = counted.length;
  return { done, total, ratio: total === 0 ? 0 : done / total };
}

// ---------------------------------------------------------------------------
// Milestones and projects
// ---------------------------------------------------------------------------

export type MilestoneReason = "check_at_risk" | "date_gap" | "overdue";

export interface MilestoneFlags {
  atRisk: boolean;
  /** Our date is after the client's date. */
  gap: boolean;
  /** Days our date is after the client's date. Zero when there is no gap. */
  gapDays: number;
  /** Our date has passed while counted checks are still open. */
  overdue: boolean;
  progress: Progress;
  reasons: MilestoneReason[];
}

export function milestoneFlags(
  milestone: MilestoneInput,
  checks: CheckInput[],
  today: DateString,
): MilestoneFlags {
  const counted = checks.filter(countsTowardRoadmap);
  const checkRisk = counted.some((c) => checkFlags(c, milestone, today).atRisk);

  const gapDays =
    milestone.ourDate !== null && milestone.clientDate !== null
      ? Math.max(0, daysBetween(milestone.clientDate, milestone.ourDate))
      : 0;
  const gap = gapDays > 0;

  // "Checks not done", but needs-client checks are excluded: they are never our risk.
  const openForUs = counted.some((c) => c.status !== "done" && c.status !== "needs_client");
  const overdue =
    milestone.ourDate !== null && daysBetween(milestone.ourDate, today) > 0 && openForUs;

  const reasons: MilestoneReason[] = [];
  if (checkRisk) reasons.push("check_at_risk");
  if (gap) reasons.push("date_gap");
  if (overdue) reasons.push("overdue");

  return {
    atRisk: reasons.length > 0,
    gap,
    gapDays,
    overdue,
    progress: progress(checks),
    reasons,
  };
}

export interface ProjectFlags {
  atRisk: boolean;
  atRiskMilestones: number;
  progress: Progress;
}

export function projectFlags(milestones: MilestoneWithChecks[], today: DateString): ProjectFlags {
  const live = milestones.filter((m) => !m.milestone.archived);
  const flags = live.map((m) => milestoneFlags(m.milestone, m.checks, today));
  const allChecks = live.flatMap((m) => m.checks);
  const atRiskMilestones = flags.filter((f) => f.atRisk).length;
  return {
    atRisk: atRiskMilestones > 0,
    atRiskMilestones,
    progress: progress(allChecks),
  };
}

// ---------------------------------------------------------------------------
// Actions the API enforces
// ---------------------------------------------------------------------------

export type Validation = { ok: true } | { ok: false; message: string };

/** Marking Done requires proof: a link or a short written report. */
export function canMarkDone(check: Pick<CheckInput, "proofUrl" | "proofNote">): Validation {
  const hasLink = typeof check.proofUrl === "string" && check.proofUrl.trim() !== "";
  const hasNote = typeof check.proofNote === "string" && check.proofNote.trim() !== "";
  if (hasLink || hasNote) return { ok: true };
  return {
    ok: false,
    message: "Add a link or a short report as proof before marking this check Done.",
  };
}

/**
 * Moving a date that already had a value needs a reason. Setting a date for
 * the first time does not. Clearing a set date counts as moving it.
 */
export function requiresDateReason(previous: DateString | null, next: DateString | null): boolean {
  return previous !== null && previous !== next;
}

export function validateMoveReason(reason: string | null | undefined): Validation {
  const text = (reason ?? "").trim();
  if (text === "") {
    return { ok: false, message: "Add a one-line reason for moving this date." };
  }
  if (/[\r\n]/.test(text)) {
    return { ok: false, message: "The reason must fit on one line." };
  }
  if (text.length > MOVE_REASON_MAX) {
    return {
      ok: false,
      message: `The reason is too long. Keep it under ${MOVE_REASON_MAX} characters.`,
    };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Free, due soon, done this week
// ---------------------------------------------------------------------------

/** Live checks counted toward the roadmap that are due from today to DUE_SOON_DAYS ahead. */
function isDueSoon(check: CheckInput, milestone: MilestoneInput, today: DateString): boolean {
  if (!countsTowardRoadmap(check) || check.status === "done") return false;
  const due = effectiveDue(check, milestone);
  if (due === null) return false;
  const days = daysBetween(today, due);
  return days >= 0 && days <= DUE_SOON_DAYS;
}

// ---------------------------------------------------------------------------
// Summary: the numbers behind the tiles, the health line and the weekly report
// ---------------------------------------------------------------------------

export interface ProjectSummaryRow {
  projectId: number;
  code: string;
  done: number;
  total: number;
  atRisk: boolean;
}

export interface Summary {
  projects: { total: number; atRisk: number; onTrack: number };
  checks: {
    total: number;
    done: number;
    progress: number;
    atRisk: number;
    dueSoon: number;
    free: number;
    doneThisWeek: number;
    needsClient: number;
  };
  needsClient: {
    count: number;
    longestWaitDays: number;
    escalated: number;
  };
  /** Client requests waiting for the team. Not part of any other count. */
  newRequests: number;
  perProject: ProjectSummaryRow[];
}

/**
 * Computes every count the UI needs. System projects (REQ) are excluded from
 * project and check counts. Their new requests appear only in `newRequests`.
 */
export function summarize(projects: ProjectInput[], today: DateString): Summary {
  const weekStart = weekStartMonday(today);
  const visible = projects.filter((p) => !p.archived && !p.isSystem);

  const perProject: ProjectSummaryRow[] = [];
  let projectsAtRisk = 0;
  let checkTotal = 0;
  let checkDone = 0;
  let checkAtRisk = 0;
  let dueSoon = 0;
  let free = 0;
  let doneThisWeek = 0;
  let needsClientCount = 0;
  let longestWait = 0;
  let escalated = 0;

  for (const project of visible) {
    const flags = projectFlags(project.milestones, today);
    if (flags.atRisk) projectsAtRisk += 1;
    perProject.push({
      projectId: project.id,
      code: project.code,
      done: flags.progress.done,
      total: flags.progress.total,
      atRisk: flags.atRisk,
    });

    for (const { milestone, checks } of project.milestones) {
      if (milestone.archived) continue;
      for (const check of checks) {
        if (!countsTowardRoadmap(check)) continue;
        checkTotal += 1;
        const f = checkFlags(check, milestone, today);
        if (f.done) checkDone += 1;
        if (f.atRisk) checkAtRisk += 1;
        if (f.free) free += 1;
        if (isDueSoon(check, milestone, today)) dueSoon += 1;
        if (
          f.done &&
          check.doneDate !== null &&
          check.doneDate >= weekStart &&
          check.doneDate <= today
        ) {
          doneThisWeek += 1;
        }
        if (check.status === "needs_client") {
          needsClientCount += 1;
          const wait = needsClientWaitDays(check, today);
          longestWait = Math.max(longestWait, wait);
          if (needsClientTone(wait) === "escalated") escalated += 1;
        }
      }
    }
  }

  let newRequests = 0;
  for (const project of projects) {
    if (project.archived) continue;
    for (const { checks } of project.milestones) {
      for (const check of checks) {
        if (!check.archived && check.requestState === "new") newRequests += 1;
      }
    }
  }

  const total = visible.length;
  return {
    projects: { total, atRisk: projectsAtRisk, onTrack: total - projectsAtRisk },
    checks: {
      total: checkTotal,
      done: checkDone,
      progress: checkTotal === 0 ? 0 : checkDone / checkTotal,
      atRisk: checkAtRisk,
      dueSoon,
      free,
      doneThisWeek,
      needsClient: needsClientCount,
    },
    needsClient: {
      count: needsClientCount,
      longestWaitDays: longestWait,
      escalated,
    },
    newRequests,
    perProject,
  };
}

/**
 * The one-line health summary under the title, e.g.
 * "3 projects on track, 1 at risk, 18 waiting on Acme Demo Co".
 */
export function healthSummary(summary: Summary, clientName: string): string {
  const { onTrack, atRisk } = summary.projects;
  const projectWord = onTrack === 1 ? "project" : "projects";
  return `${onTrack} ${projectWord} on track, ${atRisk} at risk, ${summary.needsClient.count} waiting on ${clientName}`;
}

// ---------------------------------------------------------------------------
// Rules dialog text. Built from the constants above so it cannot drift.
// ---------------------------------------------------------------------------

export const RULES_TEXT = [
  "Due date: a check uses its own due date. If it has none, it uses the milestone's our date.",
  "At risk: a check is at risk when it is marked At risk or Blocked, when its due date has passed and it is not Done (late), or when it needs a time window and fewer clean days remain before the due date than the window needs.",
  "Needs client: never counted as our risk. The dialog shows how many days it has waited, and the tint escalates after " +
    `${NEEDS_CLIENT_ESCALATE_AFTER_DAYS} days.`,
  `Due soon: an open check due within ${DUE_SOON_DAYS} days.`,
  "Milestone at risk: any check is at risk, our date is later than the client's date, or our date has passed while checks are still open (needs-client checks excluded).",
  "Project at risk: any of its milestones is at risk.",
  "Free: nobody is on the check, or it is marked free to pick up. Done checks are not free.",
  "Progress: done checks divided by all checks. Archived checks are excluded.",
  "Done needs proof: a link or a short written report, enforced by the server.",
  "Moving a date that already has a value needs a one-line reason. Setting a date for the first time does not.",
  `Client requests count nowhere until accepted. A request's text is at most ${REQUEST_TEXT_MAX} characters.`,
].join("\n");
