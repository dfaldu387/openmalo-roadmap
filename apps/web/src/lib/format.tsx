import { CheckCircle2, Circle, Hand, Octagon, TriangleAlert } from "lucide-react";
import type { ElementType } from "react";
import type { Status } from "./types";

// Dates arrive as YYYY-MM-DD. Shown as MM/DD/YYYY. Never parsed with new Date(string).
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "No date";
  const [y, m, d] = iso.split("-");
  return `${m}/${d}/${y}`;
}

export function fmtDateShort(iso: string | null | undefined): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const month = new Date(Date.UTC(y, m - 1, d)).toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  return `${month} ${d}`;
}

export const pct = (ratio: number) => `${Math.round(ratio * 100)}%`;
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const STATUS: Record<Status, { label: string; colour: string; Icon: ElementType }> = {
  not_started: { label: "Not started", colour: "text-muted", Icon: Circle },
  in_progress: { label: "In progress", colour: "text-progress", Icon: HalfCircle },
  at_risk: { label: "At risk", colour: "text-blocked", Icon: TriangleAlert },
  blocked: { label: "Blocked", colour: "text-risk", Icon: Octagon },
  needs_client: { label: "Needs client", colour: "text-needs", Icon: Hand },
  done: { label: "Done", colour: "text-done", Icon: CheckCircle2 },
};

export const STATUS_ORDER: Status[] = ["not_started", "in_progress", "at_risk", "blocked", "needs_client", "done"];

/** Half-filled circle for "in progress" (not in lucide). Same size as the others. */
function HalfCircle({ size = 14, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" />
      <path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" />
    </svg>
  );
}

/** Plain words for the at-risk reasons, shown on hover and in the detail sheet. */
export const REASON_LABEL: Record<string, string> = {
  marked_at_risk: "Marked at risk",
  blocked: "Blocked",
  late: "Past due",
  window_short: "Not enough clean days left",
  check_at_risk: "A check is at risk",
  date_gap: "Our date is after the client's date",
  overdue: "Our date has passed with work open",
};

export function waitLabel(days: number): string {
  return `Waiting ${days} ${days === 1 ? "day" : "days"}`;
}

/** Status icon, rendered by status key. Keeps JSX free of computed component names. */
export function StatusIcon({ status, size = 14 }: { status: Status; size?: number }) {
  const Icon = STATUS[status].Icon;
  return <Icon size={size} className={STATUS[status].colour} />;
}
