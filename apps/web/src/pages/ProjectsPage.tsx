// Projects across every client the viewer can see: list, grid and timeline, with filters and sorting.
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FolderPlus, LayoutGrid, List, GanttChart } from "lucide-react";
import { useRoadmap } from "../lib/api";
import { useScope } from "../lib/scope";
import { addDaysIso } from "../lib/dates";
import { fmtDate } from "../lib/format";
import { PROJECT_HEX } from "../components/Gantt";
import { ProjectWizard } from "../components/ProjectWizard";
import { EmptyState, ErrorState, PageTitle, ProgressBar } from "../components/kit";
import { Badge, Button, Select, Skeleton } from "../components/ui";
import { cn } from "../lib/cn";
import type { ProjectModel } from "../lib/types";
import { projectHex } from "../lib/colours";

type Layout = "list" | "grid" | "timeline";
type Health = "" | "risk" | "ontrack" | "complete";
type Sort = "name" | "ourDate" | "progress" | "client";

const LAYOUTS: Array<{ value: Layout; label: string; Icon: typeof List }> = [
  { value: "list", label: "List", Icon: List },
  { value: "grid", label: "Grid", Icon: LayoutGrid },
  { value: "timeline", label: "Timeline", Icon: GanttChart },
];

function isComplete(p: ProjectModel) {
  return p.progress.total > 0 && p.progress.done === p.progress.total;
}

export function ProjectsPage() {
  const scope = useScope();
  const [params, setParams] = useSearchParams();
  const layout = (params.get("layout") as Layout) || "list";
  const setLayout = (l: Layout) => setParams((p) => { const n = new URLSearchParams(p); n.set("layout", l); return n; }, { replace: true });
  const [health, setHealth] = useState<Health>("");
  const [sort, setSort] = useState<Sort>("name");
  const [showArchived, setShowArchived] = useState(false);
  const [creating, setCreating] = useState(() => params.get("new") === "1");
  useEffect(() => {
    if (params.get("new") === "1") setParams((p) => { const n = new URLSearchParams(p); n.delete("new"); return n; }, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const roadmap = useRoadmap({ view: scope.view, clientId: scope.activeClientId, archived: showArchived });
  const all = roadmap.data?.projects ?? [];
  const projects = useMemo(() => {
    const filtered = all.filter((p) => p.code !== "REQ").filter((p) => {
      if (health === "risk") return p.flags.atRisk;
      if (health === "ontrack") return !p.flags.atRisk && !isComplete(p) && !p.archived;
      if (health === "complete") return isComplete(p);
      return true;
    });
    const byName = (a: ProjectModel, b: ProjectModel) => a.name.localeCompare(b.name);
    return [...filtered].sort((a, b) => {
      if (sort === "progress") return b.progress.ratio - a.progress.ratio || byName(a, b);
      if (sort === "ourDate") return (a.ourDate ?? "9999").localeCompare(b.ourDate ?? "9999") || byName(a, b);
      if (sort === "client") return a.clientName.localeCompare(b.clientName) || byName(a, b);
      return byName(a, b);
    });
  }, [all, health, sort]);

  const canCreate = scope.isTeam;
  const filtered = health !== "" || showArchived;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageTitle
        title="Projects"
        tone="sky"
        subtitle={roadmap.data ? `${projects.length} ${projects.length === 1 ? "project" : "projects"}${scope.activeClientId ? "" : " across all clients"}` : undefined}
        actions={
          canCreate ? (
            <Button variant="primary" onClick={() => setCreating(true)}>
              <FolderPlus size={15} /> New project
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-2">
        <div role="radiogroup" aria-label="Layout" className="flex rounded-input border border-line p-0.5">
          {LAYOUTS.map(({ value, label, Icon }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={layout === value}
              onClick={() => setLayout(value)}
              className={cn("flex items-center gap-1.5 rounded-[4px] px-2.5 py-1 text-xs font-semibold", layout === value ? "bg-raised text-ink" : "text-ink-2 hover:text-ink")}
            >
              <Icon size={13} aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
        <Select aria-label="Health" value={health} onChange={(e) => setHealth(e.target.value as Health)}>
          <option value="">All projects</option>
          <option value="risk">At risk</option>
          <option value="ontrack">On track</option>
          <option value="complete">Complete</option>
        </Select>
        <Select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="name">Name</option>
          <option value="ourDate">Our target date</option>
          <option value="progress">Progress</option>
          {!scope.activeClientId && <option value="client">Client</option>}
        </Select>
        {scope.isTeam && (
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <input type="checkbox" className="size-4 accent-brand" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
            Show archived
          </label>
        )}
        {filtered && <Button size="sm" variant="ghost" onClick={() => { setHealth(""); setShowArchived(false); }}>Clear filters</Button>}
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {roadmap.isError && <ErrorState message={(roadmap.error as Error).message} onRetry={() => void roadmap.refetch()} />}
        {!roadmap.data && !roadmap.isError && <div className="flex flex-col gap-2" aria-busy="true">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>}

        {roadmap.data && projects.length === 0 && (
          <EmptyState
            title={filtered ? "No projects match these filters" : "No projects yet"}
            body={filtered ? "Try a different filter." : "A project belongs to a client and holds milestones and tasks. Start with the first one."}
            action={canCreate && !filtered ? <Button variant="primary" onClick={() => setCreating(true)}>New project</Button> : undefined}
          />
        )}

        {projects.length > 0 && layout === "list" && (
          <div className="overflow-x-auto rounded-card border border-line bg-surface">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="border-b border-line text-xs font-semibold text-ink-2">
                <tr>
                  <th scope="col" className="px-4 py-2.5">Project</th>
                  <th scope="col" className="px-3 py-2.5">Client</th>
                  <th scope="col" className="px-3 py-2.5">Manager</th>
                  <th scope="col" className="px-3 py-2.5">Our target</th>
                  <th scope="col" className="px-3 py-2.5">Client target</th>
                  <th scope="col" className="w-44 px-3 py-2.5">Progress</th>
                  <th scope="col" className="px-3 py-2.5">Health</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {projects.map((p) => (
                  <tr key={p.id} className="hover:bg-raised">
                    <td className="px-4 py-2.5">
                      <Link to={`/projects/${p.id}`} className="flex items-center gap-2 font-semibold hover:text-brand">
                        <span className="size-2.5 shrink-0 rounded-full" style={{ background: projectHex(p.colour) }} aria-hidden="true" />
                        <span className="font-semibold tracking-wide tabular text-xs text-ink-2">{p.code}</span> {p.name}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5 text-ink-2">{p.clientName}</td>
                    <td className="px-3 py-2.5 text-ink-2">{p.projectManagerName ?? "Not set"}</td>
                    <td className="px-3 py-2.5 tabular">{p.ourDate ? fmtDate(p.ourDate) : "Not set"}</td>
                    <td className="px-3 py-2.5 tabular">{p.clientDate ? fmtDate(p.clientDate) : "Not set"}</td>
                    <td className="px-3 py-2.5"><ProgressBar ratio={p.progress.ratio} label={`${p.name} progress`} /></td>
                    <td className="px-3 py-2.5"><Health p={p} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {projects.length > 0 && layout === "grid" && (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {projects.map((p) => (
              <li key={p.id}>
                <Link to={`/projects/${p.id}`} className="flex h-full flex-col gap-3 rounded-card border border-line bg-surface p-4 hover:border-brand">
                  <div className="flex items-start gap-3">
                    <span className="mt-1 size-3 shrink-0 rounded-full" style={{ background: projectHex(p.colour) }} aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{p.name}</p>
                      <p className="truncate text-xs text-ink-2">{p.code} · {p.clientName}</p>
                    </div>
                    <Health p={p} />
                  </div>
                  <ProgressBar ratio={p.progress.ratio} label={`${p.name} progress`} />
                  <p className="text-xs text-ink-2">
                    Manager: {p.projectManagerName ?? "not set"} · Our target {p.ourDate ? fmtDate(p.ourDate) : "not set"}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}

        {projects.length > 0 && layout === "timeline" && <ProjectTimeline projects={projects} />}
      </div>

      {canCreate && <ProjectWizard open={creating} onClose={() => setCreating(false)} clientId={scope.activeClientId} />}
    </div>
  );
}

function Health({ p }: { p: ProjectModel }) {
  if (p.archived) return <Badge tone="blocked">Archived</Badge>;
  if (isComplete(p)) return <Badge tone="done">Complete</Badge>;
  if (p.flags.atRisk) return <Badge tone="risk">At risk</Badge>;
  return <Badge tone="neutral">On track</Badge>;
}

function ProjectTimeline({ projects }: { projects: ProjectModel[] }) {
  const dated = projects.filter((p) => p.startDate || p.ourDate || p.clientDate);
  const undated = projects.length - dated.length;
  if (dated.length === 0) {
    return <EmptyState title="No project has dates yet" body="Add a start date and target dates to a project and it appears on this timeline." />;
  }
  const starts = dated.map((p) => p.startDate ?? p.ourDate ?? p.clientDate!).sort();
  const ends = dated.map((p) => p.clientDate ?? p.ourDate ?? p.startDate!).sort();
  const rangeStart = addDaysIso(starts[0]!, -7);
  const rangeEnd = addDaysIso(ends[ends.length - 1]!, 7);
  const total = Math.max(1, (Date.parse(rangeEnd) - Date.parse(rangeStart)) / 86_400_000);
  const pos = (iso: string) => (Date.parse(iso) - Date.parse(rangeStart)) / 86_400_000 / total;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto rounded-card border border-line bg-surface">
        <div className="min-w-[820px]">
          <div className="grid grid-cols-[240px_1fr] border-b border-line px-3 py-2 text-xs font-semibold text-ink-2">
            <span>Project</span>
            <span className="flex justify-between"><span>{fmtDate(rangeStart)}</span><span>{fmtDate(rangeEnd)}</span></span>
          </div>
          {dated.map((p) => {
            const s = p.startDate ?? p.ourDate ?? p.clientDate!;
            const e = p.clientDate ?? p.ourDate ?? p.startDate!;
            const left = pos(s);
            const width = Math.max(pos(addDaysIso(e, 1)) - left, 0.01);
            const colour = projectHex(p.colour);
            return (
              <div key={p.id} className="relative grid grid-cols-[240px_1fr] items-center border-b border-line">
                <Link to={`/projects/${p.id}`} className="truncate px-3 py-2.5 text-sm font-medium hover:text-brand">
                  <span className="font-semibold tracking-wide tabular text-2xs text-ink-2">{p.code}</span> {p.name}
                </Link>
                <div className="relative h-9">
                  {today >= rangeStart && today <= rangeEnd && (
                    <div className="absolute top-0 h-full w-px bg-brand/60" style={{ left: `${pos(today) * 100}%` }} aria-hidden="true" />
                  )}
                  <Link
                    to={`/projects/${p.id}`}
                    aria-label={`${p.name}: ${fmtDate(s)} to ${fmtDate(e)}`}
                    className="absolute top-2 h-5 rounded-full opacity-90 hover:opacity-100"
                    style={{ left: `${left * 100}%`, width: `${width * 100}%`, background: colour }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {undated > 0 && <p className="text-xs text-ink-2">{undated} project{undated === 1 ? " has" : "s have"} no dates yet and {undated === 1 ? "is" : "are"} not on this timeline.</p>}
    </div>
  );
}
