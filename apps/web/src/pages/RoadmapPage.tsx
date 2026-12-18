import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { canMarkDone, daysBetween } from "@roadmap/shared";
import { useScope } from "../lib/scope";
import { useRoadmap } from "../lib/api";
import { useActions } from "../lib/actions";
import { pct, plural } from "../lib/format";
import { applyFilters, type Filters, type Tile } from "../lib/filters";
import type { CheckModel, ProjectModel, RoadmapModel, Status } from "../lib/types";
import { Agenda } from "../components/Agenda";
import { Gantt, PROJECT_HEX, type Zoom } from "../components/Gantt";
import { DetailSheet, type Target } from "../components/DetailSheet";
import { ProofDialog, RecentSheet, RulesDialog } from "../components/Dialogs";
import { PageHeader } from "../components/PageHeader";
import { Button, Segmented, Skeleton } from "../components/ui";
import { cn } from "../lib/cn";
import { CalendarClock, CircleCheck, CircleDashed, Hand, TriangleAlert, type LucideIcon } from "lucide-react";
import { useMediaQuery } from "../lib/useMediaQuery";
import { projectHex } from "../lib/colours";

const TILES: Array<{ id: Tile; label: string; Icon: LucideIcon; tone: string; teamOnly?: boolean; count: (r: RoadmapModel) => number; hint: string }> = [
  { id: "needs", label: "Needs client", Icon: Hand, tone: "bg-needs/12 text-needs", count: (r) => r.summary.needsClient.count, hint: "Waiting on the client" },
  { id: "risk", label: "At risk", Icon: TriangleAlert, tone: "bg-blocked/12 text-blocked", count: (r) => r.summary.checks.atRisk, hint: "Checks at risk or late" },
  { id: "due", label: "Due in 14 days", Icon: CalendarClock, tone: "bg-progress/12 text-progress", count: (r) => r.summary.checks.dueSoon, hint: "Open checks due soon" },
  { id: "done", label: "Done this week", Icon: CircleCheck, tone: "bg-done/12 text-done", count: (r) => r.summary.checks.doneThisWeek, hint: "Finished since Monday" },
  { id: "free", label: "Free", Icon: CircleDashed, tone: "bg-brand/12 text-brand", teamOnly: true, count: (r) => r.summary.checks.free ?? 0, hint: "Nobody on it, or free to pick up" },
];

const EMPTY: Filters = { tile: null, projectId: null, q: "", owner: null, atRiskOnly: false };

export function RoadmapPage() {
  const scope = useScope();
  const actions = useActions();
  const [archived, setArchived] = useState(false);
  const roadmap = useRoadmap({ view: scope.view, clientId: scope.activeClientId, archived: archived && scope.isTeam });
  const data = roadmap.data;
  const isNarrow = useMediaQuery("(max-width: 899px)");

  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [zoom, setZoom] = useState<Zoom>("weeks");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState<Target>(null);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [rules, setRules] = useState(false);
  const [recent, setRecent] = useState(false);
  const [proofFor, setProofFor] = useState<{ check: CheckModel; status: Status } | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const today = data?.today ?? "";
  const people = useMemo(() => data?.people ?? [], [data]);
  const visible = useMemo(() => (data && today ? applyFilters(data.projects, filters, today) : []), [data, filters, today]);
  const ownerNames = useMemo(() => {
    const names = new Set<string>();
    for (const p of data?.projects ?? []) for (const m of p.milestones) for (const c of m.checks) if (c.ownerName) names.add(c.ownerName);
    return [...names].sort();
  }, [data]);

  const expanded = useCallback((key: string) => !collapsed.has(key), [collapsed]);
  const toggle = useCallback((key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);
  const expandAll = () => setCollapsed(new Set());
  const collapseAll = () => {
    const keys = new Set<string>();
    for (const p of data?.projects ?? []) {
      keys.add(`p-${p.id}`);
      for (const m of p.milestones) keys.add(`m-${m.id}`);
    }
    setCollapsed(keys);
  };

  // Rows in on-screen order, for J/K and Enter.
  const rowKeys = useMemo(() => {
    const keys: string[] = [];
    for (const p of visible) {
      keys.push(`p-${p.id}`);
      if (!collapsed.has(`p-${p.id}`)) {
        for (const m of p.milestones) {
          keys.push(`m-${m.id}`);
          if (!collapsed.has(`m-${m.id}`)) for (const c of m.checks) keys.push(`k-${c.id}`);
        }
      }
    }
    return keys;
  }, [visible, collapsed]);

  const openKey = useCallback((key: string) => {
    const [t, id] = key.split("-") as [string, string];
    const type = t === "p" ? "project" : t === "m" ? "milestone" : "check";
    setTarget({ type, id: Number(id) });
  }, []);

  // Keyboard: / search, t today, [ ] zoom, j k move, Enter open, e edit, Esc close.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target as HTMLElement).isContentEditable) {
        if (e.key === "Escape") (e.target as HTMLElement).blur();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      switch (e.key) {
        case "/":
          e.preventDefault();
          searchRef.current?.focus();
          break;
        case "t":
          goToday();
          break;
        case "[":
          setZoom((z) => (z === "days" ? "days" : z === "weeks" ? "days" : "weeks"));
          break;
        case "]":
          setZoom((z) => (z === "months" ? "months" : z === "weeks" ? "months" : "weeks"));
          break;
        case "j":
        case "k": {
          if (rowKeys.length === 0) break;
          const i = focusedKey ? rowKeys.indexOf(focusedKey) : -1;
          const next = e.key === "j" ? Math.min(i + 1, rowKeys.length - 1) : Math.max(i - 1, 0);
          setFocusedKey(rowKeys[next] ?? null);
          document.querySelector(`[data-row="${rowKeys[next]}"]`)?.scrollIntoView({ block: "nearest" });
          break;
        }
        case "Enter":
          if (focusedKey) openKey(focusedKey);
          break;
        case "e":
          if (focusedKey) openKey(focusedKey);
          break;
        case "Escape":
          setFocusedKey(null);
          break;
        case "?":
          window.dispatchEvent(new Event("roadmap:shortcuts"));
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // goToday is stable enough; the rest are read on each keypress.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowKeys, focusedKey, openKey]);

  function goToday() {
    const el = scrollRef.current;
    if (!el || !data) return;
    const start = addDaysStart(data);
    const ppd = zoom === "days" ? 34 : zoom === "weeks" ? 12 : 4;
    el.scrollTo({ left: Math.max(0, daysBetween(start, data.today) * ppd - el.clientWidth / 3 + 400), behavior: "smooth" });
  }

  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<Target>).detail;
      if (detail) setTarget(detail);
    };
    const onToday = () => goToday();
    const onRecent = () => setRecent(true);
    window.addEventListener("roadmap:open", onOpen);
    window.addEventListener("roadmap:today", onToday);
    window.addEventListener("roadmap:recent", onRecent);
    return () => {
      window.removeEventListener("roadmap:open", onOpen);
      window.removeEventListener("roadmap:today", onToday);
      window.removeEventListener("roadmap:recent", onRecent);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, zoom]);

  // Gantt actions. Done without proof opens the proof prompt first.
  function onStatus(check: CheckModel, status: Status) {
    if (status === "done" && !canMarkDone({ proofUrl: check.proofUrl, proofNote: check.proofNote }).ok) {
      setProofFor({ check, status });
      return;
    }
    void actions.setStatus(check, status).catch(() => {});
  }
  function onOwner(check: CheckModel, ownerId: number | null) {
    const name = people.find((p) => p.id === ownerId)?.name ?? null;
    void actions
      .changeCheck(check, { ownerId, ownerName: name }, { ownerId }, "Owner changed", { ownerId: check.ownerId ?? null }, { ownerId: check.ownerId ?? null, ownerName: check.ownerName })
      .catch(() => {});
  }
  function onText(check: CheckModel, text: string) {
    void actions.changeCheck(check, { text }, { text }, "Saved", { text: check.text }, { text: check.text }).catch(() => {});
  }

  if (!scope.isTeam && !scope.activeClientId) {
    return <p className="p-6 text-sm text-ink-2">Your account is not linked to a client. Ask the team to link it.</p>;
  }

  const teamNeedsClient = scope.isTeam && scope.view === "client" && scope.activeClientId === null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title={data?.client?.name ?? (scope.view === "client" ? "Roadmap" : "All clients")} health={data?.health}>
        {/* Tiles: click to filter. The selected tile gets a brand underline. */}
        <div className="no-print -mx-4 mt-4 flex gap-2 overflow-x-auto px-4" role="group" aria-label="Filter by">
          {TILES.filter((t) => !t.teamOnly || scope.isTeam).map((t) => {
            const selected = filters.tile === t.id;
            const count = data ? t.count(data) : null;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={selected}
                title={t.hint}
                onClick={() => setFilters((f) => ({ ...f, tile: selected ? null : t.id }))}
                className={cn(
                  "relative min-w-[150px] flex-1 rounded-card border bg-surface px-4 py-3 text-left transition-shadow duration-150 hover:shadow-elevated",
                  selected ? "border-brand ring-1 ring-brand/30" : "border-line",
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-ink-2">{t.label}</span>
                  <span className={cn("grid size-7 place-items-center rounded-input", t.tone)} aria-hidden="true">
                    <t.Icon size={15} />
                  </span>
                </span>
                <span className="mt-1 block text-kpi font-semibold tabular tracking-tight">{count ?? <Skeleton className="inline-block h-6 w-8" />}</span>
              </button>
            );
          })}
        </div>

        {/* Project chips: click to filter. The selected chip is filled. */}
        <div className="no-print -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-3" role="group" aria-label="Projects">
          {(data?.projects ?? []).filter((p) => !p.archived).map((p) => (
            <ProjectChip key={p.id} p={p} selected={filters.projectId === p.id} onClick={() => setFilters((f) => ({ ...f, projectId: f.projectId === p.id ? null : p.id }))} />
          ))}
        </div>
      </PageHeader>

      {/* Toolbar */}
      <div className="no-print flex flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-2">
        <input
          id="roadmap-search"
          ref={searchRef}
          type="search"
          aria-label="Search checks, notes and owners"
          placeholder="Search checks, notes, owners ( / )"
          value={filters.q}
          onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
          className="h-8 w-56 rounded-input border border-line bg-canvas px-3 text-sm placeholder:text-muted"
        />
        {scope.isTeam && (
          <select aria-label="Owner" value={filters.owner ?? ""} onChange={(e) => setFilters((f) => ({ ...f, owner: e.target.value || null }))} className="h-8 rounded-input border border-line bg-canvas px-2 text-sm">
            <option value="">Everyone</option>
            {ownerNames.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        )}
        {!isNarrow && <Segmented label="Zoom" value={zoom} onChange={setZoom} options={[{ value: "days", label: "Days" }, { value: "weeks", label: "Weeks" }, { value: "months", label: "Months" }]} />}
        <Button size="sm" onClick={goToday}>Today</Button>
        <Button size="sm" variant={filters.atRiskOnly ? "primary" : "secondary"} aria-pressed={filters.atRiskOnly} onClick={() => setFilters((f) => ({ ...f, atRiskOnly: !f.atRiskOnly }))}>At risk</Button>
        <Button size="sm" onClick={() => setRules(true)}>Rules</Button>
        <Button size="sm" onClick={() => setRecent(true)}>Recent changes</Button>
        {scope.isTeam && (
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} className="size-4 accent-brand" />
            Archived
          </label>
        )}
        <div className="ml-auto flex gap-1">
          <Button size="sm" variant="ghost" onClick={expandAll}>Expand all</Button>
          <Button size="sm" variant="ghost" onClick={collapseAll}>Collapse</Button>
        </div>
        {(filters.tile || filters.projectId || filters.q || filters.owner || filters.atRiskOnly) && (
          <Button size="sm" variant="ghost" onClick={() => setFilters(EMPTY)}>Clear filters</Button>
        )}
      </div>

      {/* Body */}
      {teamNeedsClient ? (
        <p className="p-6 text-sm text-ink-2">Choose a client to see its Client View. Client View shows exactly what that client sees.</p>
      ) : !data ? (
        <div className="flex flex-col gap-2 p-4" aria-busy="true">
          {Array.from({ length: 7 }, (_, i) => <Skeleton key={i} className="h-[52px] w-full" />)}
        </div>
      ) : isNarrow ? (
        <Agenda projects={visible} today={data.today} onOpen={setTarget} />
      ) : (
        <Gantt
          projects={visible}
          zoom={zoom}
          today={data.today}
          isTeam={scope.isTeam && scope.view === "team"}
          expanded={new Set(visible.flatMap((p) => [`p-${p.id}`, ...p.milestones.map((m) => `m-${m.id}`)]).filter(expanded))}
          toggle={toggle}
          focusedKey={focusedKey}
          onOpen={(type, id) => setTarget({ type, id })}
          onStatus={onStatus}
          onOwner={onOwner}
          onText={onText}
          people={people}
          setScrollRef={(el) => (scrollRef.current = el)}
          todayTick={0}
        />
      )}

      <DetailSheet
        target={target}
        onClose={() => setTarget(null)}
        model={data}
        view={scope.view}
        isTeam={scope.isTeam}
        people={people}
        onOpen={setTarget}
      />
      <RulesDialog open={rules} onClose={() => setRules(false)} />
      <RecentSheet open={recent} onClose={() => setRecent(false)} view={scope.view} clientId={scope.activeClientId} />
      <ProofDialog
        check={proofFor?.check ?? null}
        onCancel={() => setProofFor(null)}
        onConfirm={(proof) => {
          const p = proofFor;
          setProofFor(null);
          if (p) void actions.changeCheck(p.check, { status: "done" }, { status: "done", ...proof }, "Marked Done", { status: p.check.status }, { status: p.check.status }).catch(() => {});
        }}
      />
      <span className="sr-only" aria-live="polite">{data ? `${plural(visible.length, "project")} shown` : ""}</span>
    </div>
  );
}

function addDaysStart(data: RoadmapModel): string {
  // The Gantt starts 7 days before the earliest date. Recreated here so "Today" can scroll to it.
  let min = data.today;
  for (const p of data.projects) for (const m of p.milestones) {
    for (const d of [m.startDate, m.ourDate, m.clientDate]) if (d && d < min) min = d;
    for (const c of m.checks) if (c.effectiveDue && c.effectiveDue < min) min = c.effectiveDue;
  }
  const [y, mo, d] = min.split("-").map(Number) as [number, number, number];
  const shifted = new Date(Date.UTC(y, mo - 1, d - 7));
  return shifted.toISOString().slice(0, 10);
}

function ProjectChip({ p, selected, onClick }: { p: ProjectModel; selected: boolean; onClick: () => void }) {
  const hex = projectHex(p.colour);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn("flex shrink-0 items-center gap-2 rounded-input border px-2.5 py-1.5 text-left text-sm", selected ? "border-transparent text-brand-ink" : "border-line bg-surface hover:bg-raised")}
      style={{ borderLeft: `3px solid ${hex}`, ...(selected ? { background: hex, color: "rgb(var(--canvas-rgb))" } : {}) }}
    >
      <span className="font-semibold tracking-wide tabular text-2xs font-bold">{p.code}</span>
      <span className="max-w-[160px] truncate">{p.name}</span>
      <span className="h-1.5 w-12 overflow-hidden rounded-full bg-ink/15"><span className="block h-full bg-done" style={{ width: pct(p.progress.ratio) }} /></span>
      <span className="text-xs tabular opacity-80">{p.progress.done}/{p.progress.total}</span>
    </button>
  );
}
