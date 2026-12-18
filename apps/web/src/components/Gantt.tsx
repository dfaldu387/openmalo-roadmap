import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { addDays, daysBetween, needsClientTone } from "@roadmap/shared";
import { cn } from "../lib/cn";
import { fmtDate, fmtDateShort, pct, REASON_LABEL, STATUS, STATUS_ORDER, StatusIcon, waitLabel } from "../lib/format";
import type { CheckModel, MilestoneModel, ProjectModel, Status } from "../lib/types";
import { Badge } from "./ui";
import { projectHex } from "../lib/colours";

export type Zoom = "days" | "weeks" | "months";
const PX_PER_DAY: Record<Zoom, number> = { days: 34, weeks: 12, months: 4 };
const LEFT_W = 440;

/** Project colour palette. The hex values are the only place colour names become colours. */
import { PROJECT_HEX } from "../lib/colours";
export { PROJECT_HEX };

interface Props {
  projects: ProjectModel[];
  zoom: Zoom;
  today: string;
  isTeam: boolean;
  expanded: Set<string>;
  toggle: (key: string) => void;
  focusedKey: string | null;
  onOpen: (type: "project" | "milestone" | "check", id: number) => void;
  onStatus: (check: CheckModel, status: Status) => void;
  onOwner: (check: CheckModel, ownerId: number | null) => void;
  onText: (check: CheckModel, text: string) => void;
  people: Array<{ id: number; name: string }>;
  setScrollRef: (el: HTMLDivElement | null) => void;
  todayTick: number;
}

function useDomain(projects: ProjectModel[], today: string, zoom: Zoom) {
  return useMemo(() => {
    const dates: string[] = [today];
    for (const p of projects) {
      for (const m of p.milestones) {
        for (const d of [m.startDate, m.ourDate, m.clientDate]) if (d) dates.push(d);
        for (const c of m.checks) if (c.effectiveDue) dates.push(c.effectiveDue);
      }
    }
    const min = dates.reduce((a, b) => (b < a ? b : a));
    const max = dates.reduce((a, b) => (b > a ? b : a));
    const start = addDays(min, -7);
    const end = addDays(max, zoom === "months" ? 45 : 21);
    const days = daysBetween(start, end) + 1;
    return { start, end, days };
  }, [projects, today, zoom]);
}

export function Gantt(props: Props) {
  const { projects, zoom, today, isTeam, expanded, toggle, focusedKey, onOpen, people, setScrollRef } = props;
  const ppd = PX_PER_DAY[zoom];
  const { start, days } = useDomain(projects, today, zoom);
  const width = days * ppd;
  const x = (date: string) => daysBetween(start, date) * ppd;
  const todayX = x(today);
  const dayAt = (i: number) => addDays(start, i);

  const columns = Array.from({ length: days }, (_, i) => dayAt(i));

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={setScrollRef} className="relative min-h-0 flex-1 overflow-auto" data-testid="gantt-scroll">
        <div style={{ width: LEFT_W + width, position: "relative" }}>
          {/* Header: month labels and ticks */}
          <div className="sticky top-0 z-20 flex border-b border-line bg-surface" style={{ height: 48 }}>
            <div className="sticky left-0 z-30 flex shrink-0 items-end gap-3 border-r border-line bg-surface px-4 pb-2 text-xs font-semibold text-ink-2" style={{ width: LEFT_W }}>
              Project · milestone · check
            </div>
            <div className="relative" style={{ width }}>
              {monthLabels(start, days, ppd).map((m) => (
                <span key={m.key} className="absolute top-1 whitespace-nowrap px-1 text-xs font-semibold text-ink" style={{ left: m.left }}>
                  {m.label}
                </span>
              ))}
              {columns.map((d, i) => {
                const weekday = weekdayOf(d);
                const isWeekend = zoom === "days" && (weekday === 0 || weekday === 6);
                const showTick = zoom === "days" || (zoom === "weeks" && weekday === 1) || (zoom === "months" && d.endsWith("-01"));
                return (
                  <Fragment key={d}>
                    {isWeekend && <div className="absolute bottom-0 top-0 bg-raised/60" style={{ left: i * ppd, width: ppd }} aria-hidden="true" />}
                    {showTick && (
                      <span className="absolute bottom-1 text-2xs text-ink-2 tabular" style={{ left: i * ppd + 2 }}>
                        {zoom === "days" ? Number(d.slice(8)) : zoom === "weeks" ? fmtDateShort(d) : ""}
                      </span>
                    )}
                  </Fragment>
                );
              })}
            </div>
          </div>

          {/* Rows */}
          {projects.length === 0 && (
            <div className="px-6 py-12 text-center text-sm text-ink-2">Nothing matches these filters. Clear a filter, or add something to start planning.</div>
          )}
          {projects.map((p) => {
            const pKey = `p-${p.id}`;
            const hex = projectHex(p.colour);
            const open = expanded.has(pKey);
            const bounds = projectBounds(p);
            return (
              <Fragment key={pKey}>
                <Row
                  rowKey={pKey}
                  focused={focusedKey === pKey}
                  edge={hex}
                  left={
                    <button type="button" onClick={() => toggle(pKey)} aria-expanded={open} aria-label={`${open ? "Collapse" : "Expand"} ${p.name}`} className="flex w-full items-center gap-2 text-left" onDoubleClick={() => onOpen("project", p.id)}>
                      <span className="text-xs text-ink-2">{open ? "▾" : "▸"}</span>
                      <span className="rounded px-1.5 py-0.5 font-semibold tracking-wide tabular text-2xs font-bold" style={{ background: `${hex}26`, color: hex }}>
                        {p.code}
                      </span>
                      <span className="flex-1 truncate font-semibold">{p.name}</span>
                      <MiniBar ratio={p.progress.ratio} />
                      <span className="w-12 text-right text-xs tabular text-ink-2">{p.progress.done}/{p.progress.total}</span>
                      {p.flags.atRisk && <Badge tone="risk">At risk</Badge>}
                    </button>
                  }
                  bar={
                    bounds && (
                      <div
                        className="absolute top-[calc(var(--row-h)/2-7px)] h-3.5 rounded-full"
                        style={{ left: x(bounds.start), width: Math.max(4, x(bounds.end) - x(bounds.start)), background: `${hex}40`, borderLeft: `3px solid ${hex}` }}
                        aria-label={`${p.name}: ${fmtDate(bounds.start)} to ${fmtDate(bounds.end)}`}
                        role="img"
                        onClick={() => onOpen("project", p.id)}
                      />
                    )
                  }
                  todayX={todayX}
                  ppd={ppd}
                  width={width}
                  leftWidth={LEFT_W}
                />
                {open &&
                  p.milestones.map((m) => {
                    const mKey = `m-${m.id}`;
                    const mOpen = expanded.has(mKey);
                    return (
                      <Fragment key={mKey}>
                        <MilestoneRow
                          m={m}
                          today={today}
                          x={x}
                          ppd={ppd}
                          width={width}
                          leftWidth={LEFT_W}
                          todayX={todayX}
                          focused={focusedKey === mKey}
                          rowKey={mKey}
                          edge={hex}
                          open={mOpen}
                          onToggle={() => toggle(mKey)}
                          onOpen={() => onOpen("milestone", m.id)}
                          onCheckOpen={(id) => onOpen("check", id)}
                        />
                        {mOpen &&
                          m.checks.map((c) => (
                            <CheckRow
                              key={c.id}
                              c={c}
                              today={today}
                              x={x}
                              ppd={ppd}
                              width={width}
                              leftWidth={LEFT_W}
                              todayX={todayX}
                              isTeam={isTeam}
                              people={people}
                              focused={focusedKey === `k-${c.id}`}
                              rowKey={`k-${c.id}`}
                              edge={hex}
                              onOpen={() => onOpen("check", c.id)}
                              onStatus={(s) => props.onStatus(c, s)}
                              onOwner={(id) => props.onOwner(c, id)}
                              onText={(t) => props.onText(c, t)}
                            />
                          ))}
                      </Fragment>
                    );
                  })}
              </Fragment>
            );
          })}

          {/* Today line: full height, with a small label at the top. */}
          <div className="pointer-events-none absolute bottom-0 top-0 z-10 w-px bg-today" style={{ left: LEFT_W + todayX }} aria-hidden="true">
            <span className="absolute -top-0 left-1 whitespace-nowrap rounded-b bg-today px-1 text-2xs font-bold text-brand-ink">Today</span>
          </div>
        </div>
      </div>

      <div className="no-print flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2 text-xs text-ink-2" aria-label="Legend">
        {STATUS_ORDER.map((s) => {
          const { Icon, colour, label } = STATUS[s];
          return (
            <span key={s} className="flex items-center gap-1.5">
              <Icon size={13} className={colour} />
              {label}
            </span>
          );
        })}
        <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-5 rounded-full bg-ink-2/40" aria-hidden="true" />Time window needed</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-3 w-px bg-ink" aria-hidden="true" />Due date</span>
        <span className="flex items-center gap-1.5"><span className="inline-block size-2 rotate-45 bg-brand" aria-hidden="true" />Client date</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-5 bg-risk/30" aria-hidden="true" />Our date after client date</span>
        <span className="flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-full border-2 border-dashed border-ink-2" aria-hidden="true" />Nobody on it</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-3 w-px bg-today" aria-hidden="true" />Today</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function projectBounds(p: ProjectModel): { start: string; end: string } | null {
  const starts: string[] = [];
  const ends: string[] = [];
  for (const m of p.milestones) {
    if (m.startDate) starts.push(m.startDate);
    for (const d of [m.ourDate, m.clientDate]) if (d) ends.push(d);
    for (const c of m.checks) if (c.effectiveDue) ends.push(c.effectiveDue);
  }
  if (starts.length === 0 && ends.length === 0) return null;
  const start = [...starts, ...ends].reduce((a, b) => (b < a ? b : a));
  const end = [...ends, ...starts].reduce((a, b) => (b > a ? b : a));
  return { start, end };
}

/** 0 = Sunday ... 6 = Saturday, for a YYYY-MM-DD date. Uses Date.UTC, never new Date(string). */
function weekdayOf(d: string): number {
  const [y, m, day] = d.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, day)).getUTCDay();
}

function monthLabels(start: string, days: number, ppd: number) {
  const out: Array<{ key: string; label: string; left: number }> = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(start, i);
    if (i === 0 || d.endsWith("-01")) {
      const [y, m] = d.split("-").map(Number) as [number, number];
      out.push({ key: d, label: new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }), left: i * ppd });
    }
  }
  return out;
}

function MiniBar({ ratio }: { ratio: number }) {
  return (
    <span className="h-1.5 w-16 overflow-hidden rounded-full bg-raised" aria-hidden="true">
      <span className="block h-full rounded-full bg-done transition-[width] duration-300" style={{ width: pct(ratio) }} />
    </span>
  );
}

interface RowProps {
  rowKey: string;
  focused: boolean;
  edge: string;
  left: ReactNode;
  bar?: ReactNode;
  width: number;
  todayX: number;
  ppd: number;
  leftWidth: number;
}

function Row({ rowKey, focused, edge, left, bar, width, leftWidth }: RowProps & { bar?: ReactNode }) {
  return (
    <div data-row={rowKey} className={cn("flex border-b border-line/60 hover:bg-raised/40", focused && "bg-raised/70")} style={{ height: "var(--row-h)" }}>
      <div className="sticky left-0 z-10 flex shrink-0 items-center border-r border-line bg-surface px-4" style={{ width: leftWidth, boxShadow: `inset 3px 0 0 ${edge}` }}>
        {left}
      </div>
      <div className="relative" style={{ width }}>
        {bar}
      </div>
    </div>
  );
}

function MilestoneRow(p: {
  m: MilestoneModel;
  today: string;
  x: (d: string) => number;
  ppd: number;
  width: number;
  leftWidth: number;
  todayX: number;
  focused: boolean;
  rowKey: string;
  edge: string;
  open: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onCheckOpen: (id: number) => void;
}) {
  const { m, x, width, leftWidth, focused, rowKey, edge, open, onToggle, onOpen } = p;
  const [hover, setHover] = useState(false);
  const start = m.startDate ?? m.ourDate;
  const ourX = m.ourDate ? x(m.ourDate) : null;
  const clientX = m.clientDate ? x(m.clientDate) : null;
  const barLeft = start ? x(start) : null;
  const barWidth = start && m.ourDate ? Math.max(6, x(m.ourDate) - x(start)) : 0;
  const gapStart = m.flags.gap && m.clientDate ? x(m.clientDate) : null;
  const gapEnd = m.flags.gap && m.ourDate ? x(m.ourDate) : null;
  const ratioPct = pct(m.progress.ratio);

  return (
    <Row
      rowKey={rowKey}
      focused={focused}
      edge={edge}
      width={width}
      todayX={p.todayX}
      ppd={p.ppd}
      leftWidth={leftWidth}
      left={
        <button type="button" onClick={onToggle} onDoubleClick={onOpen} aria-expanded={open} aria-label={`${open ? "Collapse" : "Expand"} ${m.name}`} className="flex w-full items-center gap-2 pl-4 text-left">
          <span className="text-xs text-ink-2">{open ? "▾" : "▸"}</span>
          <span className="flex-1 truncate font-semibold" onDoubleClick={onOpen}>{m.name}</span>
          <span className="text-xs text-ink-2 tabular">{m.progress.done} of {m.progress.total}</span>
          {m.flags.atRisk && <Badge tone="risk">At risk</Badge>}
        </button>
      }
      bar={
        <div className="absolute inset-0" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
          {gapStart !== null && gapEnd !== null && (
            <div className="absolute top-[calc(var(--row-h)/2-8px)] h-4 bg-risk/25" style={{ left: gapStart, width: Math.max(2, gapEnd - gapStart) }} aria-hidden="true" title="Our date is after the client's date" />
          )}
          {barLeft !== null && ourX !== null && (
            <button
              type="button"
              onClick={onOpen}
              aria-label={`${m.name}: ${m.progress.done} of ${m.progress.total} done. Our date ${fmtDate(m.ourDate)}.`}
              className={cn(
                "absolute top-[calc(var(--row-h)/2-11px)] h-[22px] overflow-hidden rounded-full bg-progress/15 text-left transition-shadow hover:shadow-elevated",
                m.flags.atRisk && "bg-risk/15",
              )}
              style={{ left: barLeft, width: barWidth }}
            >
              <span className={cn("block h-full rounded-full", m.flags.atRisk ? "bg-risk/70" : "bg-progress")} style={{ width: ratioPct }} />
              <span className="absolute inset-0 flex items-center px-2.5 text-xs font-semibold text-ink tabular">
                {m.progress.done} of {m.progress.total}
              </span>
            </button>
          )}
          {clientX !== null && (
            <span className="absolute top-[calc(var(--row-h)/2-5px)] size-2.5 rotate-45 bg-brand" style={{ left: clientX - 5 }} title={`Client date ${fmtDate(m.clientDate)}`} aria-label={`Client date ${fmtDate(m.clientDate)}`} />
          )}
          {m.flags.atRisk && ourX !== null && (
            <span className="absolute top-1 whitespace-nowrap rounded bg-risk px-1 text-2xs font-bold text-surface" style={{ left: ourX + 6 }}>At risk</span>
          )}
          {hover && (
            <HoverCard
              left={(ourX ?? 0) + 12}
              lines={[
                m.name,
                `${m.progress.done} of ${m.progress.total} done`,
                `Our date ${fmtDate(m.ourDate)} · client date ${fmtDate(m.clientDate)}`,
                ...m.flags.reasons.map((r) => REASON_LABEL[r] ?? r),
              ]}
            />
          )}
        </div>
      }
    />
  );
}

function CheckRow(p: {
  c: CheckModel;
  today: string;
  x: (d: string) => number;
  ppd: number;
  width: number;
  leftWidth: number;
  todayX: number;
  isTeam: boolean;
  people: Array<{ id: number; name: string }>;
  focused: boolean;
  rowKey: string;
  edge: string;
  onOpen: () => void;
  onStatus: (s: Status) => void;
  onOwner: (id: number | null) => void;
  onText: (t: string) => void;
}) {
  const { c, x, width, leftWidth, focused, rowKey, edge, isTeam, people } = p;
  const [menu, setMenu] = useState(false);
  const [hover, setHover] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const meta = STATUS[c.status];
  const btnRef = useRef<HTMLButtonElement>(null);
  const due = c.effectiveDue;
  const dueX = due ? x(due) : null;
  const windowBox = c.flags.windowShort && due && c.windowDays ? { left: x(addDays(due, -c.windowDays)), width: Math.max(4, c.windowDays * p.ppd) } : null;
  const tone = needsClientTone(c.statusSince && c.status === "needs_client" ? daysBetween(c.statusSince, p.today) : 0);
  const waiting = c.status === "needs_client" && c.statusSince ? daysBetween(c.statusSince, p.today) : 0;

  return (
    <Row
      rowKey={rowKey}
      focused={focused}
      edge={edge}
      width={width}
      todayX={p.todayX}
      ppd={p.ppd}
      leftWidth={leftWidth}
      left={
        <div className="relative flex w-full items-center gap-2 pl-8">
          <button ref={btnRef} type="button" aria-label={`Status: ${meta.label}. Change status`} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((o) => !o)} className="shrink-0 rounded p-0.5 hover:bg-raised">
            <meta.Icon size={14} className={meta.colour} />
          </button>
          {menu && btnRef.current && (
            <StatusMenu
              anchor={btnRef.current}
              current={c.status}
              onPick={(s) => { setMenu(false); p.onStatus(s); }}
              onClose={() => setMenu(false)}
            />
          )}
          <input
            aria-label={`Check: ${c.text}`}
            value={draft ?? c.text}
            onFocus={() => setDraft(c.text)}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
              if (draft !== null && draft.trim() !== c.text && draft.trim() !== "") p.onText(draft.trim());
              setDraft(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") { setDraft(null); (e.target as HTMLInputElement).blur(); }
            }}
            className={cn("min-w-0 flex-1 truncate rounded bg-transparent px-1 py-0.5 text-sm hover:bg-raised focus:bg-surface", c.status === "done" && "text-ink-2 line-through")}
          />
          {c.status === "needs_client" && (
            <Badge tone={tone === "escalated" ? "risk" : "needs"}>{waitLabel(waiting)}</Badge>
          )}
          {c.requestState === "accepted" && <Badge tone="brand">From request</Badge>}
          {isTeam ? (
            <select aria-label={`Owner of ${c.text}`} value={c.ownerId ?? ""} onChange={(e) => p.onOwner(e.target.value === "" ? null : Number(e.target.value))} className="h-7 w-28 shrink-0 rounded-input border border-transparent bg-transparent text-xs text-ink-2 hover:border-line">
              <option value="">Nobody</option>
              {people.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
          ) : (
            <span className="w-28 shrink-0 truncate text-xs text-ink-2">{c.ownerName ?? "Nobody yet"}</span>
          )}
          <button type="button" onClick={p.onOpen} aria-label={`Open ${c.text}`} className="shrink-0 rounded px-1 text-xs text-ink-2 hover:text-ink">
            ⋯
          </button>
        </div>
      }
      bar={
        <div className="absolute inset-0" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
          {windowBox && (
            <div className="absolute top-[calc(var(--row-h)/2-6px)] h-3 rounded-small border-2 border-dashed border-risk" style={{ left: windowBox.left, width: windowBox.width }} aria-label="Needs clean days but fewer are left" />
          )}
          {dueX !== null && (
            <span className={cn("absolute top-[calc(var(--row-h)/2-7px)] h-3.5 w-px", c.flags.atRisk ? "bg-risk" : "bg-ink")} style={{ left: dueX }} aria-hidden="true" />
          )}
          {dueX !== null && (
            <span className={cn("absolute top-[calc(var(--row-h)/2-4px)] size-2 rotate-45", c.flags.atRisk ? "bg-risk" : c.status === "done" ? "bg-done" : "bg-ink")} style={{ left: dueX - 4 }} aria-hidden="true" />
          )}
          {c.status === "done" && dueX !== null && (
            <span className="absolute top-[calc(var(--row-h)/2-2px)] h-0.5 bg-done" style={{ left: x(c.doneDate ?? due!), width: 4 }} />
          )}
          {hover && (
            <HoverCard
              left={(dueX ?? 0) + 12}
              lines={[
                c.text,
                `Owner ${c.ownerName ?? "nobody"} · ${meta.label}`,
                c.dueDate || c.effectiveDue ? `Due ${fmtDate(c.effectiveDue)}${c.daysLeft !== null ? ` · ${c.daysLeft < 0 ? `${-c.daysLeft} days late` : `${c.daysLeft} days left`}` : ""}` : "No due date",
                ...c.flags.reasons.map((r) => REASON_LABEL[r] ?? r),
              ]}
            />
          )}
        </div>
      }
    />
  );
}

function HoverCard({ lines, left }: { lines: string[]; left: number }) {
  return (
    <div role="tooltip" className="pointer-events-none absolute -top-1 z-40 w-64 rounded-card border border-line bg-raised p-3 text-xs shadow-elevated" style={{ left }}>
      {lines.map((l, i) => (
        <p key={i} className={i === 0 ? "mb-1 font-semibold text-ink" : "text-ink-2"}>
          {l}
        </p>
      ))}
    </div>
  );
}

/**
 * Status picker. It is drawn in a portal at the button's position, so it sits above the
 * timeline and the rows below instead of being clipped by the row.
 */
function StatusMenu({ anchor, current, onPick, onClose }: { anchor: HTMLElement; current: Status; onPick: (s: Status) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const rect = anchor.getBoundingClientRect();

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !anchor.contains(t)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    // Scrolling or resizing moves the anchor, so the menu closes rather than floating away from it.
    const onMove = () => onClose();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [anchor, onClose]);

  const top = Math.min(rect.bottom + 4, window.innerHeight - 260);
  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label="Choose a status"
      style={{ top, left: rect.left }}
      className="motion-menu fixed z-50 flex w-48 flex-col rounded-card border border-line bg-elevated p-1 shadow-menu"
    >
      {STATUS_ORDER.map((s) => (
        <button
          key={s}
          role="menuitem"
          type="button"
          onClick={() => onPick(s)}
          className={cn("flex items-center gap-2 rounded-input px-2.5 py-2 text-left text-sm hover:bg-raised", s === current && "bg-brand-soft font-semibold text-brand-dark")}
        >
          <StatusIcon status={s} size={13} />
          {STATUS[s].label}
        </button>
      ))}
    </div>,
    document.body,
  );
}
