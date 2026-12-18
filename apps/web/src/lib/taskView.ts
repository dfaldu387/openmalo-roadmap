// Pure grouping for the Tasks screen. The server decides every flag; these
// helpers only arrange tasks for the board, the calendar and the workload panel.
import type { Status, TaskItem } from "./types";
import { STATUS_ORDER } from "./format";

export function groupByStatus(tasks: TaskItem[]): Record<Status, TaskItem[]> {
  const out = Object.fromEntries(STATUS_ORDER.map((s) => [s, [] as TaskItem[]])) as Record<Status, TaskItem[]>;
  for (const t of tasks) out[t.status].push(t);
  return out;
}

/** Tasks that fall on a given date. Uses the effective due date, so a task with no own date still lands on the milestone's. */
export function tasksOnDate(tasks: TaskItem[], date: string): TaskItem[] {
  return tasks.filter((t) => t.effectiveDue === date);
}

export function unassigned(tasks: TaskItem[]): TaskItem[] {
  return tasks.filter((t) => t.ownerId === null && !t.flags.done);
}

export function overdue(tasks: TaskItem[]): TaskItem[] {
  return tasks.filter((t) => t.flags.late && !t.flags.done);
}

export function mine(tasks: TaskItem[], userId: number): TaskItem[] {
  return tasks.filter((t) => t.ownerId === userId && !t.flags.done);
}

const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

/** Overdue first, then by due date, then by priority. Tasks without a date go last. */
export function sortForWork(tasks: TaskItem[]): TaskItem[] {
  return [...tasks].sort((a, b) => {
    if (a.flags.done !== b.flags.done) return a.flags.done ? 1 : -1;
    if (a.flags.late !== b.flags.late) return a.flags.late ? -1 : 1;
    const da = a.effectiveDue ?? "9999-12-31";
    const db = b.effectiveDue ?? "9999-12-31";
    if (da !== db) return da < db ? -1 : 1;
    return (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);
  });
}
