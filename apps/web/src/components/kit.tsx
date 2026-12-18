// Shared building blocks for the platform screens: empty states, tabs, confirmations,
// avatars, badges, pagination and stat cards. Colours come from design tokens only.
import { useId, type ReactNode } from "react";
import { Circle, Inbox, type LucideIcon } from "lucide-react";
import { cn } from "../lib/cn";
import { pct, STATUS } from "../lib/format";
import { PRIORITY_LABEL, type ClientStatus, type Role, type Status, type TaskPriority } from "../lib/types";
import { Badge, Button, Dialog } from "./ui";

export function EmptyState({ title, body, action, Icon = Inbox }: { title: string; body?: string; action?: ReactNode; Icon?: LucideIcon }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
      <span className="mb-1 grid size-12 place-items-center rounded-full bg-brand-soft text-brand" aria-hidden="true">
        <Icon size={22} />
      </span>
      <p className="text-md font-semibold">{title}</p>
      {body && <p className="max-w-md text-sm text-ink-2">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-2 rounded-card border border-risk/40 bg-risk/10 px-4 py-3 text-sm">
      <p>{message}</p>
      {onRetry && <Button size="sm" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: Array<{ value: T; label: string; count?: number }>; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-line">
      {items.map((it) => {
        const selected = it.value === value;
        return (
          <button
            key={it.value}
            role="tab"
            type="button"
            aria-selected={selected}
            onClick={() => onChange(it.value)}
            className={cn(
              "relative shrink-0 px-3 py-2 text-sm font-semibold",
              selected ? "text-ink" : "text-ink-2 hover:text-ink",
            )}
          >
            {it.label}
            {it.count !== undefined && <span className="ml-1.5 text-xs tabular text-ink-2">{it.count}</span>}
            {selected && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-brand" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}

/** Confirmation for anything consequential. Nothing is archived or reset without this. */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  tone = "primary",
  busy = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  tone?: "primary" | "danger";
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} title={title} onClose={onCancel}>
      <p className="text-sm text-ink-2">{body}</p>
      <div className="mt-6 flex justify-end gap-2">
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant={tone === "danger" ? "danger" : "primary"} onClick={onConfirm} disabled={busy}>
          {busy ? "Working…" : confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}

export function Initials({ name, className }: { name: string; className?: string }) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <span aria-hidden="true" className={cn("grid size-8 shrink-0 place-items-center rounded-input bg-raised text-xs font-bold text-ink-2", className)}>
      {letters || "?"}
    </span>
  );
}

/** A company logo when one is set; otherwise the company's initials. */
export function ClientMark({ name, logoUrl, size = "md" }: { name: string; logoUrl: string | null; size?: "sm" | "md" | "lg" }) {
  const dim = size === "lg" ? "size-14 text-lg" : size === "sm" ? "size-6 text-2xs" : "size-9 text-xs";
  if (logoUrl) {
    return <img src={logoUrl} alt="" className={cn("shrink-0 rounded-input bg-surface object-contain", dim)} loading="lazy" />;
  }
  return <Initials name={name} className={cn(dim, "bg-brand/15 text-brand")} />;
}

const CLIENT_TONE: Record<ClientStatus, "done" | "brand" | "blocked"> = { active: "done", prospect: "brand", on_hold: "blocked" };
const CLIENT_LABEL: Record<ClientStatus, string> = { active: "Active", prospect: "Prospect", on_hold: "On hold" };
export function ClientStatusBadge({ status }: { status: ClientStatus }) {
  return <Badge tone={CLIENT_TONE[status]}>{CLIENT_LABEL[status]}</Badge>;
}

export function StatusBadge({ status }: { status: Status }) {
  const s = STATUS[status];
  const Icon = s?.Icon ?? Circle;
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm font-medium", s?.colour)}>
      <Icon size={14} aria-hidden="true" />
      <span className="text-ink">{s?.label ?? status}</span>
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  const tone = priority === "urgent" ? "risk" : priority === "high" ? "blocked" : "neutral";
  return <Badge tone={tone}>{PRIORITY_LABEL[priority]}</Badge>;
}

export function RoleBadge({ role }: { role: Role }) {
  const label = role === "admin" ? "Admin" : role === "manager" ? "Manager" : role === "team" ? "Team" : "Client";
  const tone = role === "client" ? "needs" : role === "admin" ? "brand" : role === "manager" ? "progress" : "neutral";
  return <Badge tone={tone}>{label}</Badge>;
}

export function ProgressBar({ ratio, label }: { ratio: number; label?: string }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-full min-w-[60px] overflow-hidden rounded-full bg-raised" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)} aria-label={label ?? "Progress"}>
        <div className="h-full rounded-full bg-done" style={{ width: pct(ratio) }} />
      </div>
      <span className="w-10 text-right text-xs tabular text-ink-2">{pct(ratio)}</span>
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone,
  Icon,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: "risk" | "done" | "needs" | "brand" | "neutral";
  Icon?: LucideIcon;
}) {
  const box = tone === "risk" ? "bg-risk/12 text-risk" : tone === "done" ? "bg-done/12 text-done" : tone === "needs" ? "bg-needs/12 text-needs" : tone === "brand" ? "bg-brand/12 text-brand" : "bg-raised text-ink-2";
  const accent = tone === "risk" ? "text-risk" : tone === "done" ? "text-done" : tone === "needs" ? "text-needs" : tone === "brand" ? "text-brand" : "text-ink";
  return (
    <div className="flex flex-col gap-1.5 rounded-card border border-line bg-surface p-4 transition-shadow duration-150 hover:shadow-elevated">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink-2">{label}</span>
        {Icon && (
          <span className={cn("grid size-8 shrink-0 place-items-center rounded-input", box)} aria-hidden="true">
            <Icon size={16} />
          </span>
        )}
      </div>
      <span className={cn("text-kpi font-semibold tabular tracking-tight", accent)}>{value}</span>
      {hint && <span className="text-xs text-ink-2">{hint}</span>}
    </div>
  );
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-sm text-ink-2">
      <span className="tabular">{total === 0 ? "No results" : `${from}–${to} of ${total}`}</span>
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
        <span className="tabular">Page {page} of {pages}</span>
        <Button size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</Button>
      </div>
    </nav>
  );
}

export function Section({ title, action, children, id }: { title: string; action?: ReactNode; children: ReactNode; id?: string }) {
  const generated = useId();
  const headingId = id ?? generated;
  return (
    <section aria-labelledby={headingId} className="rounded-card border border-line bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h2 id={headingId} className="section-title">{title}</h2>
        {action}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

export function KeyValue({ items }: { items: Array<{ label: string; value: ReactNode }> }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
      {items.map((it) => (
        <div key={it.label} className="contents">
          <dt className="text-ink-2">{it.label}</dt>
          <dd className="min-w-0 break-words text-ink">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ActivityList({ items }: { items: Array<{ at: string; action: string; field: string | null; oldValue: string | null; newValue: string | null; reason: string | null; actor?: string }> }) {
  if (items.length === 0) return <p className="text-sm text-ink-2">Nothing has changed yet.</p>;
  return (
    <ol className="flex flex-col divide-y divide-line">
      {items.map((a, i) => (
        <li key={i} className="flex flex-col gap-0.5 py-2.5 text-sm">
          <span className="text-ink">
            <span className="font-semibold">{a.actor ?? "Someone"}</span> {describe(a)}
          </span>
          {a.reason && <span className="text-xs text-ink-2">Reason: {a.reason}</span>}
          <span className="text-xs text-ink-2 tabular">{new Date(a.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</span>
        </li>
      ))}
    </ol>
  );
}

function describe(a: { action: string; field: string | null; oldValue: string | null; newValue: string | null }): string {
  if (a.action === "created") return a.newValue ? `created “${a.newValue}”` : "created this";
  if (a.action === "archived") return a.field === null ? "archived this" : `removed ${a.field.toLowerCase()}`;
  if (a.action === "restored") return "restored this";
  if (a.action === "requested") return `asked for “${a.newValue ?? "something"}”`;
  if (a.action === "accepted") return "accepted a request";
  if (a.action === "declined") return "declined a request";
  if (a.action === "moved") return `moved ${a.field?.toLowerCase() ?? "this"}${a.newValue ? ` to ${a.newValue}` : ""}`;
  if (a.field) {
    const from = a.oldValue ?? "nothing";
    const to = a.newValue ?? "nothing";
    return `changed ${a.field.toLowerCase()} from ${from} to ${to}`;
  }
  return "made a change";
}

/** Page heading for the platform screens: a title, an optional line of context, and actions on the right. */
export type ModuleTone = "brand" | "sky" | "green" | "coral" | "amber" | "lavender" | "teal" | "red";
const MODULE_BAR: Record<ModuleTone, string> = {
  brand: "bg-brand",
  sky: "bg-sky",
  green: "bg-green",
  coral: "bg-coral",
  amber: "bg-amber",
  lavender: "bg-lavender",
  teal: "bg-teal",
  red: "bg-red",
};

export function PageTitle({ title, subtitle, actions, tone }: { title: string; subtitle?: ReactNode; actions?: ReactNode; tone?: ModuleTone }) {
  return (
    <header className="no-print flex flex-wrap items-end justify-between gap-3 border-b border-line bg-surface px-4 py-4 sm:px-6">
      <div className="flex min-w-0 items-start gap-3">
        {tone && <span className={cn("mt-1 h-7 w-1 shrink-0 rounded-full", MODULE_BAR[tone])} aria-hidden="true" />}
        <div className="min-w-0">
        <h1 className="page-title truncate">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-ink-2">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
