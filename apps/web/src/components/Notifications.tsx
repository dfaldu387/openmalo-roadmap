import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Bell, CalendarClock, CheckCircle2, Clock, Hand, Inbox, Layers, ShieldAlert } from "lucide-react";
import { useNotifications, useWrite } from "../lib/api";
import type { Alert, AlertSeverity } from "../lib/types";
import { cn } from "../lib/cn";
import { Button } from "./ui";

const ICON: Record<Alert["kind"], typeof Bell> = {
  overdue: AlertTriangle,
  due_soon: CalendarClock,
  blocked: ShieldAlert,
  waiting_client: Hand,
  project_risk: Layers,
  new_requests: Inbox,
  needs_you: Hand,
  done: CheckCircle2,
};

const TONE: Record<AlertSeverity, string> = {
  high: "bg-risk/12 text-risk",
  medium: "bg-blocked/12 text-blocked",
  info: "bg-progress/12 text-progress",
};

/** Header bell: unread count, and a panel listing alerts for the signed-in person. */
export function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const query = useNotifications(true);
  const write = useWrite();
  const navigate = useNavigate();
  const unread = query.data?.unread ?? 0;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const alerts = query.data?.alerts ?? [];
  const unreadKeys = alerts.filter((a) => !a.read).map((a) => a.key);

  function markRead(keys: string[]) {
    if (keys.length === 0) return;
    write.mutate({ action: "notifications.read", data: { keys } });
  }

  function openAlert(a: Alert) {
    if (!a.read) markRead([a.key]);
    setOpen(false);
    navigate(a.href);
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        title="Notifications"
        onClick={() => setOpen((v) => !v)}
        className="relative grid size-8 shrink-0 place-items-center rounded-input text-ink-2 hover:bg-raised hover:text-ink"
      >
        <Bell size={16} aria-hidden="true" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid min-w-[16px] place-items-center rounded-full bg-risk px-1 text-2xs font-bold leading-4 text-surface tabular" aria-hidden="true">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="motion-menu absolute right-0 top-full z-50 mt-1.5 flex max-h-[70vh] w-[360px] max-w-[calc(100vw-24px)] flex-col rounded-card border border-line bg-elevated shadow-menu"
        >
          <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
            <div>
              <p className="card-title">Notifications</p>
              <p className="text-xs text-ink-2">{unread === 0 ? "You're all caught up" : `${unread} unread`}</p>
            </div>
            <Button size="sm" variant="ghost" disabled={unreadKeys.length === 0 || write.isPending} onClick={() => markRead(unreadKeys)}>
              Mark all read
            </Button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {query.isLoading ? (
              <p className="p-4 text-sm text-ink-2">Loading…</p>
            ) : query.isError ? (
              <p className="p-4 text-sm text-risk" role="alert">Couldn't load notifications. Try again in a moment.</p>
            ) : alerts.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
                <span className="grid size-10 place-items-center rounded-full bg-brand-soft text-brand" aria-hidden="true">
                  <Clock size={18} />
                </span>
                <p className="text-sm font-semibold">Nothing needs your attention</p>
                <p className="text-xs text-ink-2">Overdue work, blocked items, requests and client input show up here.</p>
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {alerts.map((a) => {
                  const Icon = ICON[a.kind];
                  return (
                    <li key={a.key}>
                      <button
                        type="button"
                        onClick={() => openAlert(a)}
                        className={cn("flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-raised", !a.read && "bg-brand-pale")}
                      >
                        <span className={cn("grid size-8 shrink-0 place-items-center rounded-input", TONE[a.severity])} aria-hidden="true">
                          <Icon size={15} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={cn("block truncate text-sm", a.read ? "text-ink-2" : "font-semibold text-ink")}>{a.title}</span>
                          <span className="block truncate text-xs text-ink-2">{a.detail}</span>
                        </span>
                        {!a.read && <span className="mt-2 size-2 shrink-0 rounded-full bg-brand" aria-label="Unread" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
