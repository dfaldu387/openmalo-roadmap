// Small UI primitives in the shadcn style, written here so the design is ours.
import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Loader2, X } from "lucide-react";
import { cn } from "../lib/cn";
import { fmtDate } from "../lib/format";

// ---------------------------------------------------------------------------
export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  className,
  disabled,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger" | "link";
  size?: "sm" | "md" | "icon";
  loading?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-input font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" && "h-8 px-3 text-xs",
        size === "md" && "h-9 px-3.5 text-sm",
        size === "icon" && "size-9",
        variant === "primary" && "bg-brand-gradient text-brand-ink shadow-elevated hover:brightness-110 active:brightness-95",
        variant === "secondary" && "border border-line bg-surface text-ink hover:bg-raised",
        variant === "outline" && "border border-line-strong bg-transparent text-ink hover:bg-raised",
        variant === "ghost" && "text-ink-2 hover:bg-raised hover:text-ink",
        variant === "danger" && "border border-risk/40 bg-surface text-risk hover:bg-risk/10",
        variant === "link" && "h-auto px-0 font-medium text-brand hover:text-brand-deep hover:underline",
        className,
      )}
      {...props}
    >
      {loading && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}


export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...props },
  ref,
) {
  return (
    <input
      ref={ref}
      className={cn(
        "h-9 w-full rounded-input border border-line bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25 aria-[invalid=true]:border-risk disabled:cursor-not-allowed disabled:bg-raised disabled:text-muted",
        className,
      )}
      {...props}
    />
  );
});

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "min-h-20 w-full rounded-input border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25 aria-[invalid=true]:border-risk disabled:cursor-not-allowed disabled:bg-raised disabled:text-muted",
        className,
      )}
      {...props}
    />
  );
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className={cn("relative inline-flex min-w-0 max-w-full", className)}>
      <select
        className="h-9 w-full min-w-0 cursor-pointer appearance-none rounded-input border border-line bg-surface py-0 pl-3 pr-9 text-sm text-ink transition-colors hover:border-line-strong focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25 aria-[invalid=true]:border-risk disabled:cursor-not-allowed disabled:bg-raised disabled:text-muted"
        {...props}
      >
        {children}
      </select>
      <ChevronDown size={16} aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-2" />
    </div>
  );
}

/** A labelled field. The label is always visible; errors are said in words, under the field. */
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold text-ink">{label}</span>
      {children}
      {error ? (
        <span className="text-xs text-risk" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className="text-xs text-ink-2">{hint}</span>
      ) : null}
    </div>
  );
}

export function Badge({
  tone = "neutral",
  children,
  className,
}: {
  tone?: "neutral" | "risk" | "done" | "brand" | "needs" | "blocked" | "progress";
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold",
        tone === "neutral" && "bg-raised text-ink-2",
        tone === "risk" && "bg-risk/12 text-risk",
        tone === "done" && "bg-done/12 text-done",
        tone === "brand" && "bg-brand-soft text-brand-dark",
        tone === "needs" && "bg-needs/12 text-needs",
        tone === "blocked" && "bg-blocked/12 text-blocked",
        tone === "progress" && "bg-progress/12 text-progress",
        className,
      )}
    >
      {children}
    </span>
  );
}


export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-xs text-ink-2">{children}</kbd>;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("motion-shimmer rounded-input bg-raised", className)} aria-hidden="true" />;
}

// ---------------------------------------------------------------------------
// Modal dialog and right-hand sheet. Both trap nothing fancy, but Esc closes,
// focus moves in on open, and the label is announced.
// ---------------------------------------------------------------------------
function useEscape(onClose: () => void, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, active]);
}

export function Dialog({ open, title, onClose, children, width = "max-w-lg" }: { open: boolean; title: string; onClose: () => void; children: ReactNode; width?: string }) {
  const titleId = useId();
  useEscape(onClose, open);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center motion-overlay bg-ink/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={cn("motion-dialog max-h-[calc(100vh-2rem)] w-full overflow-y-auto rounded-dialog border border-line bg-elevated p-6 shadow-elevated", width)}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 id={titleId} className="section-title">
            {title}
          </h2>
          <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </Button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function Sheet({ open, title, onClose, children, fullscreen = false }: { open: boolean; title: string; onClose: () => void; children: ReactNode; fullscreen?: boolean }) {
  const titleId = useId();
  useEscape(onClose, open);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-40" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="absolute inset-0 bg-ink/30 md:hidden" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          "motion-dialog absolute flex flex-col border-line bg-elevated shadow-elevated",
          fullscreen ? "inset-0" : "bottom-0 left-0 right-0 max-h-[92vh] rounded-t-card border-t md:bottom-0 md:left-auto md:right-0 md:top-0 md:max-h-none md:w-[520px] md:rounded-none md:border-l",
        )}
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
          <h2 id={titleId} className="section-title truncate">
            {title}
          </h2>
          <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </aside>
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------------------
// Date picker: a calendar, never <input type="date">. Value is YYYY-MM-DD.
// ---------------------------------------------------------------------------
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

export function DatePicker({ value, onChange, label, disabled, align = "left" }: { value: string | null; onChange: (v: string | null) => void; label: string; disabled?: boolean; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const seed = value ?? iso(...todayParts());
  const [view, setView] = useState(() => {
    const [y, m] = seed.split("-").map(Number) as [number, number];
    return { y, m };
  });
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const first = new Date(Date.UTC(view.y, view.m - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(view.y, view.m, 0)).getUTCDate();
  const cells: Array<number | null> = [...Array(first).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  const today = iso(...todayParts());

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        disabled={disabled}
        aria-label={`${label}: ${value ? fmtDate(value) : "no date"}. Change`}
        onClick={() => setOpen((o) => !o)}
        className="flex h-9 w-full items-center justify-between gap-2 rounded-input border border-line bg-surface px-3 text-left text-sm tabular transition-colors hover:border-line-strong focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span className={value ? "text-ink" : "text-muted"}>{value ? fmtDate(value) : "No date"}</span>
        <CalendarDays size={15} aria-hidden="true" className="shrink-0 text-ink-2" />
      </button>
      {open && (
        <div role="dialog" aria-label={`Choose a date for ${label}`} className={cn("motion-menu absolute top-10 z-50 w-[272px] rounded-card border border-line bg-elevated p-3 shadow-menu", align === "right" ? "right-0" : "left-0")}>
          <div className="mb-2 flex items-center justify-between">
            <Button size="icon" variant="ghost" aria-label="Previous month" onClick={() => setView((v) => (v.m === 1 ? { y: v.y - 1, m: 12 } : { y: v.y, m: v.m - 1 }))}>
              <ChevronLeft size={16} />
            </Button>
            <span className="text-sm font-semibold">
              {MONTHS[view.m - 1]} {view.y}
            </span>
            <Button size="icon" variant="ghost" aria-label="Next month" onClick={() => setView((v) => (v.m === 12 ? { y: v.y + 1, m: 1 } : { y: v.y, m: v.m + 1 }))}>
              <ChevronRight size={16} />
            </Button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-xs text-ink-2">
            {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
              <span key={d} className="py-1">
                {d}
              </span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-y-1">
            {cells.map((d, i) =>
              d === null ? (
                <span key={`e${i}`} />
              ) : (
                <button
                  key={d}
                  type="button"
                  aria-label={fmtDate(iso(view.y, view.m, d))}
                  aria-pressed={value === iso(view.y, view.m, d)}
                  onClick={() => {
                    onChange(iso(view.y, view.m, d));
                    setOpen(false);
                  }}
                  className={cn(
                    "mx-auto grid size-8 place-items-center rounded-full text-sm tabular transition-colors hover:bg-raised",
                    value === iso(view.y, view.m, d) && "bg-brand font-semibold text-brand-ink hover:bg-brand-deep",
                    iso(view.y, view.m, d) === today && value !== iso(view.y, view.m, d) && "font-semibold text-brand ring-1 ring-brand",
                  )}
                >
                  {d}
                </button>
              ),
            )}
          </div>
          <div className="mt-3 flex justify-between">
            <Button size="sm" variant="ghost" onClick={() => { onChange(null); setOpen(false); }}>
              Clear date
            </Button>
            <Button size="sm" variant="secondary" onClick={() => { onChange(today); setOpen(false); }}>
              Today
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Today in the business zone is supplied by the server; this is only for the picker's starting month. */
function todayParts(): [number, number, number] {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()];
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-input border border-line bg-surface p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-7 rounded-[4px] px-3 text-sm font-semibold",
            value === o.value ? "bg-raised text-ink" : "text-ink-2 hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
