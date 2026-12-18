// One project: overview, timeline, milestones, tasks, team, links, releases and activity.
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowUp, Archive, ArchiveRestore, Pencil, Plus } from "lucide-react";
import { requiresDateReason } from "@roadmap/shared";
import { useHistory, usePeople, useReleases, useRoadmap, useWrite } from "../lib/api";
import { useScope } from "../lib/scope";
import { useSave } from "../lib/save";
import { fmtDate, pct } from "../lib/format";
import { addDaysIso } from "../lib/dates";
import { PROJECT_HEX } from "../components/Gantt";
import { ColourSwatches, LinksEditor, MilestoneFormDialog, TaskFormDialog } from "../components/Forms";
import { ActivityList, ConfirmDialog, EmptyState, ErrorState, Initials, KeyValue, PageTitle, ProgressBar, Section, StatCard, StatusBadge, Tabs } from "../components/kit";
import { Badge, Button, DatePicker, Dialog, Field, Input, Select, Skeleton, Textarea } from "../components/ui";
import { hasErrors, validateProject, type Errors, type ProjectForm } from "../lib/validation";
import type { CheckModel, MilestoneModel, ProjectModel } from "../lib/types";
import { cn } from "../lib/cn";
import { projectHex } from "../lib/colours";
import { UploadsTab } from "../components/Uploads";

type TabKey = "overview" | "timeline" | "milestones" | "tasks" | "team" | "uploads" | "links" | "releases" | "activity";
const TABS: TabKey[] = ["overview", "timeline", "milestones", "tasks", "team", "uploads", "links", "releases", "activity"];

export function ProjectDetailPage() {
  const scope = useScope();
  const { id: rawId } = useParams();
  const id = Number(rawId);
  const [params, setParams] = useSearchParams();
  const tabParam = (params.get("tab") ?? "overview") as TabKey;
  const tab: TabKey = TABS.includes(tabParam) ? tabParam : "overview";
  const setTab = (t: TabKey) => setParams((p) => { const n = new URLSearchParams(p); n.set("tab", t); return n; }, { replace: true });

  // Archived projects are included so they can be restored from here.
  const roadmap = useRoadmap({ view: scope.view, clientId: null, archived: true });
  const project = roadmap.data?.projects.find((p) => p.id === id) ?? null;
  const releases = useReleases({ view: scope.view, projectId: id });
  const history = useHistory(Number.isFinite(id) ? { type: "project", id, view: scope.view } : null);
  const people = usePeople({ status: "active" });
  const team = (people.data?.items ?? []).filter((p) => p.role !== "client" && p.active);
  const save = useSave();
  const write = useWrite();

  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<null | "archive" | "restore">(null);
  const [addingMilestone, setAddingMilestone] = useState(false);
  const [editingMilestone, setEditingMilestone] = useState<MilestoneModel | null>(null);
  const [addingTaskTo, setAddingTaskTo] = useState<number | null>(null);
  const [archivingMilestone, setArchivingMilestone] = useState<MilestoneModel | null>(null);

  if (!Number.isFinite(id)) return <p className="p-6 text-sm text-ink-2">That project was not found.</p>;
  if (roadmap.isError) {
    return (
      <div className="p-6">
        <ErrorState message={(roadmap.error as Error).message} onRetry={() => void roadmap.refetch()} />
        <p className="mt-4 text-sm"><Link to="/projects" className="text-brand hover:underline">Back to projects</Link></p>
      </div>
    );
  }
  if (!roadmap.data) return <div className="flex flex-col gap-3 p-6" aria-busy="true"><Skeleton className="h-16 w-1/2" /><Skeleton className="h-40 w-full" /></div>;
  if (!project) {
    return (
      <div className="p-6">
        <EmptyState title="This project is not available" body="It may have been removed, or it belongs to a client you cannot see." action={<Link to="/projects" className="text-sm font-semibold text-brand hover:underline">Back to projects</Link>} />
      </div>
    );
  }

  const milestones = [...project.milestones].sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.id - b.id);
  const activeMilestones = milestones.filter((m) => !m.archived);
  const allChecks: Array<CheckModel & { milestoneName: string; milestoneId: number }> = milestones.flatMap((m) =>
    m.checks.filter((c) => !c.archived).map((c) => ({ ...c, milestoneName: m.name, milestoneId: m.id })),
  );
  const colour = projectHex(project.colour);
  const complete = project.progress.total > 0 && project.progress.done === project.progress.total;
  const canEdit = scope.isTeam;

  async function moveMilestone(index: number, dir: -1 | 1) {
    const a = activeMilestones[index];
    const b = activeMilestones[index + dir];
    if (!a || !b) return;
    try {
      const pa = a.position ?? index;
      const pb = b.position ?? index + dir;
      await save({ action: "update", type: "milestone", id: a.id, data: { position: pb } }, "Milestone moved");
      await save({ action: "update", type: "milestone", id: b.id, data: { position: pa } }, "Milestone moved");
    } catch {
      // Toast explained it.
    }
  }

  async function archiveToggle() {
    const archive = confirm === "archive";
    setConfirm(null);
    try {
      await save({ action: archive ? "archive" : "restore", type: "project", id }, archive ? "Project archived" : "Project restored");
    } catch {
      // Toast explained it.
    }
  }

  async function archiveMilestone() {
    const m = archivingMilestone;
    setArchivingMilestone(null);
    if (!m) return;
    try {
      await save({ action: m.archived ? "restore" : "archive", type: "milestone", id: m.id }, m.archived ? "Milestone restored" : "Milestone archived");
    } catch {
      // Toast explained it.
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <nav aria-label="Breadcrumb" className="no-print px-4 pt-3 text-xs text-ink-2 sm:px-6">
        <Link to="/projects" className="hover:text-brand">Projects</Link>
        <span aria-hidden="true"> / </span>
        <span>{project.clientName}</span>
      </nav>
      <PageTitle
        title={`${project.code} · ${project.name}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span className="size-2.5 rounded-full" style={{ background: colour }} aria-hidden="true" />
            <span>{project.clientName}</span>
            {project.archived && <Badge tone="blocked">Archived</Badge>}
            {complete && <Badge tone="done">Complete</Badge>}
            {project.flags.atRisk && !complete && <Badge tone="risk">At risk</Badge>}
          </span>
        }
        actions={
          canEdit ? (
            <>
              <Button onClick={() => setEditing(true)} disabled={project.archived}><Pencil size={14} /> Edit</Button>
              {project.archived ? (
                <Button onClick={() => setConfirm("restore")}><ArchiveRestore size={14} /> Restore</Button>
              ) : (
                <Button variant="danger" onClick={() => setConfirm("archive")}><Archive size={14} /> Archive</Button>
              )}
            </>
          ) : undefined
        }
      />

      <div className="flex-1 overflow-y-auto px-4 pb-10 pt-3 sm:px-6">
        <Tabs
          label="Project sections"
          value={tab}
          onChange={setTab}
          items={[
            { value: "overview", label: "Overview" },
            { value: "timeline", label: "Timeline" },
            { value: "milestones", label: "Milestones", count: activeMilestones.length },
            { value: "tasks", label: "Tasks", count: allChecks.length },
            { value: "team", label: "Team", count: project.members?.length ?? 0 },
            ...(scope.isTeam ? [{ value: "uploads" as const, label: "Uploads" }] : []),
            { value: "links", label: "Files & links", count: project.links.length },
            { value: "releases", label: "Releases", count: releases.data?.releases.length },
            { value: "activity", label: "Activity" },
          ]}
        />

        <div className="mt-5">
          {tab === "overview" && (
            <div className="flex flex-col gap-5">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <StatCard label="Progress" value={pct(project.progress.ratio)} hint={`${project.progress.done} of ${project.progress.total} tasks done`} tone="done" />
                <StatCard label="Milestones" value={activeMilestones.length} hint={`${activeMilestones.filter((m) => m.flags.atRisk).length} at risk`} tone={activeMilestones.some((m) => m.flags.atRisk) ? "risk" : "neutral"} />
                <StatCard label="Open tasks" value={allChecks.filter((c) => c.status !== "done").length} />
                <StatCard label="Our target" value={project.ourDate ? fmtDate(project.ourDate) : "Not set"} hint={project.clientDate ? `Client target ${fmtDate(project.clientDate)}` : "No client target"} tone={project.flags.atRisk ? "risk" : "neutral"} />
              </div>
              <div className="grid gap-5 lg:grid-cols-2">
                <Section title="Details">
                  <KeyValue
                    items={[
                      { label: "Client", value: project.clientName },
                      { label: "Project manager", value: project.projectManagerName ?? "Not set" },
                      { label: "Start", value: project.startDate ? fmtDate(project.startDate) : "Not set" },
                      { label: "Our target", value: project.ourDate ? fmtDate(project.ourDate) : "Not set" },
                      { label: "Client target", value: project.clientDate ? fmtDate(project.clientDate) : "Not set" },
                      { label: "Team", value: project.members && project.members.length > 0 ? project.members.map((m) => m.name).join(", ") : "No one yet" },
                    ]}
                  />
                </Section>
                <Section title="Description and scope">
                  <div className="flex flex-col gap-3 text-sm">
                    <p className="whitespace-pre-wrap">{project.description ?? <span className="text-ink-2">No description yet.</span>}</p>
                    {project.scope && (
                      <div>
                        <p className="text-xs font-semibold text-ink-2">Scope</p>
                        <p className="whitespace-pre-wrap">{project.scope}</p>
                      </div>
                    )}
                  </div>
                </Section>
              </div>
              <Section title="Milestones at a glance">
                {activeMilestones.length === 0 ? (
                  <p className="text-sm text-ink-2">No milestones yet. Add one on the Milestones tab.</p>
                ) : (
                  <ul className="flex flex-col gap-3">
                    {activeMilestones.map((m) => (
                      <li key={m.id} className="grid gap-2 sm:grid-cols-[1fr_200px] sm:items-center">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">{m.name}</p>
                          <p className="text-xs text-ink-2">{m.ourDate ? `Our target ${fmtDate(m.ourDate)}` : "No target date"}{m.flags.overdue ? " · late" : ""}</p>
                        </div>
                        <ProgressBar ratio={m.progress.ratio} label={`${m.name} progress`} />
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            </div>
          )}

          {tab === "timeline" && <ProjectTimelineTab project={project} milestones={activeMilestones} colour={colour} />}

          {tab === "milestones" && (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-ink-2">Milestones run in this order. Move them up or down to change it.</p>
                {canEdit && (
                  <Button variant="primary" onClick={() => setAddingMilestone(true)} disabled={project.archived}><Plus size={14} /> Add milestone</Button>
                )}
              </div>
              {milestones.length === 0 && <EmptyState title="No milestones yet" body="A milestone groups the tasks for one stage of the project. Add the first one." action={canEdit ? <Button variant="primary" onClick={() => setAddingMilestone(true)}>Add milestone</Button> : undefined} />}
              <ol className="flex flex-col gap-3">
                {milestones.map((m) => {
                  const activeIndex = activeMilestones.findIndex((x) => x.id === m.id);
                  return (
                    <li key={m.id} className={cn("rounded-card border border-line bg-surface p-4", m.archived && "opacity-60")}>
                      <div className="flex flex-wrap items-start gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold">
                            {m.name} {m.archived && <Badge tone="blocked">Archived</Badge>}
                          </p>
                          {m.description && <p className="mt-0.5 text-sm text-ink-2">{m.description}</p>}
                          <p className="mt-1 text-xs text-ink-2">
                            {m.ownerName ? `Owner ${m.ownerName}` : "No owner"} · Start {m.startDate ? fmtDate(m.startDate) : "not set"} · Our target {m.ourDate ? fmtDate(m.ourDate) : "not set"} · Client target {m.clientDate ? fmtDate(m.clientDate) : "not set"}
                          </p>
                          {m.warningKind !== "none" && m.warningText && (
                            <p className={cn("mt-1 text-xs", m.warningKind === "risk" ? "text-risk" : "text-blocked")}>{m.warningKind === "risk" ? "Risk" : "Fixed date"}: {m.warningText}</p>
                          )}
                        </div>
                        <div className="w-44"><ProgressBar ratio={m.progress.ratio} label={`${m.name} progress`} /></div>
                        {canEdit && (
                          <div className="flex items-center gap-1">
                            {!m.archived && (
                              <>
                                <Button size="icon" variant="ghost" aria-label={`Move ${m.name} up`} disabled={activeIndex <= 0} onClick={() => void moveMilestone(activeIndex, -1)}><ArrowUp size={14} /></Button>
                                <Button size="icon" variant="ghost" aria-label={`Move ${m.name} down`} disabled={activeIndex < 0 || activeIndex >= activeMilestones.length - 1} onClick={() => void moveMilestone(activeIndex, 1)}><ArrowDown size={14} /></Button>
                                <Button size="sm" onClick={() => setEditingMilestone(m)}>Edit</Button>
                                <Button size="sm" onClick={() => setAddingTaskTo(m.id)}><Plus size={13} /> Task</Button>
                              </>
                            )}
                            <Button size="sm" variant={m.archived ? "secondary" : "ghost"} onClick={() => setArchivingMilestone(m)}>{m.archived ? "Restore" : "Archive"}</Button>
                          </div>
                        )}
                      </div>
                      {m.checks.filter((c) => !c.archived).length > 0 && (
                        <ul className="mt-3 flex flex-col divide-y divide-line border-t border-line">
                          {m.checks.filter((c) => !c.archived).map((c) => (
                            <li key={c.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                              <StatusBadge status={c.status} />
                              <Link to={`/tasks?open=${c.id}`} className="min-w-0 flex-1 truncate hover:text-brand">{c.text}</Link>
                              <span className="text-xs text-ink-2">{c.ownerName ?? "Unassigned"}</span>
                              {c.effectiveDue && <span className="text-xs tabular text-ink-2">{fmtDate(c.effectiveDue)}</span>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          {tab === "tasks" && (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-ink-2">Every task in this project, grouped by milestone. Open one to edit it.</p>
                <Link to={`/tasks?project=${project.id}`} className="text-sm font-semibold text-brand hover:underline">Open in Tasks</Link>
              </div>
              {milestones.length === 0 ? (
                <EmptyState title="No milestones yet" body="Tasks sit under a milestone. Add a milestone first." />
              ) : (
                milestones.map((m) => (
                  <Section
                    key={m.id}
                    title={`${m.name}${m.archived ? " (archived)" : ""}`}
                    action={canEdit && !m.archived ? <Button size="sm" onClick={() => setAddingTaskTo(m.id)}><Plus size={13} /> Add task</Button> : undefined}
                  >
                    {m.checks.filter((c) => !c.archived).length === 0 ? (
                      <p className="text-sm text-ink-2">No tasks yet.</p>
                    ) : (
                      <ul className="flex flex-col divide-y divide-line">
                        {m.checks.filter((c) => !c.archived).map((c) => (
                          <li key={c.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                            <Link to={`/tasks?open=${c.id}`} className="min-w-0 flex-1 truncate font-medium hover:text-brand">{c.text}</Link>
                            <StatusBadge status={c.status} />
                            <span className="text-xs text-ink-2">{c.ownerName ?? "Unassigned"}</span>
                            {c.effectiveDue && <span className={cn("text-xs tabular", c.daysLeft !== null && c.daysLeft < 0 ? "font-semibold text-risk" : "text-ink-2")}>{fmtDate(c.effectiveDue)}</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </Section>
                ))
              )}
            </div>
          )}

          {tab === "team" && (
            <TeamTab project={project} team={team} canEdit={canEdit && !project.archived} />
          )}

          {tab === "uploads" && scope.isTeam && <UploadsTab project={project} canEdit={canEdit} />}

          {tab === "links" && (
            <Section title="Files and links">
              <LinksEditor parentType="project" parentId={project.id} links={project.links} canEdit={canEdit && !project.archived} />
            </Section>
          )}

          {tab === "releases" && (
            <div className="flex flex-col gap-3">
              {releases.isError && <ErrorState message={(releases.error as Error).message} />}
              {releases.data && releases.data.releases.length === 0 && <EmptyState title="Nothing has gone live yet" body="Releases for this project appear here once work goes live on staging or production." />}
              {releases.data && releases.data.releases.length > 0 && (
                <ul className="flex flex-col divide-y divide-line rounded-card border border-line bg-surface">
                  {releases.data.releases.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                      <span className="w-24 shrink-0 tabular text-ink-2">{fmtDate(r.releasedDate)}</span>
                      <span className="min-w-0 flex-1 font-medium">{r.title}</span>
                      <Badge tone={r.environment === "production" ? "done" : "neutral"}>{r.environment === "production" ? "Production" : "Staging"}</Badge>
                      {r.status !== "live" && <Badge tone="risk">{r.status === "partial" ? "Partly live" : "Rolled back"}</Badge>}
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-sm"><Link to="/releases" className="text-brand hover:underline">All releases</Link></p>
            </div>
          )}

          {tab === "activity" && (
            <Section title="What changed on this project">
              {history.isError ? <ErrorState message={(history.error as Error).message} /> : <ActivityList items={history.data?.events ?? []} />}
            </Section>
          )}
        </div>
      </div>

      {canEdit && (
        <>
          <ProjectEditDialog open={editing} onClose={() => setEditing(false)} project={project} />
          <MilestoneFormDialog open={addingMilestone} onClose={() => setAddingMilestone(false)} projectId={project.id} />
          <MilestoneFormDialog open={editingMilestone !== null} onClose={() => setEditingMilestone(null)} projectId={project.id} milestone={editingMilestone} />
          <TaskFormDialog open={addingTaskTo !== null} onClose={() => setAddingTaskTo(null)} defaultMilestoneId={addingTaskTo} />
        </>
      )}
      <ConfirmDialog
        open={confirm !== null}
        title={confirm === "archive" ? `Archive ${project.name}?` : `Restore ${project.name}?`}
        body={confirm === "archive" ? "The project is hidden from the roadmap. Its milestones, tasks, releases and history are kept and can be restored." : "The project and its tasks appear on the roadmap again."}
        confirmLabel={confirm === "archive" ? "Archive project" : "Restore project"}
        tone={confirm === "archive" ? "danger" : "primary"}
        busy={write.isPending}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void archiveToggle()}
      />
      <ConfirmDialog
        open={archivingMilestone !== null}
        title={archivingMilestone?.archived ? `Restore ${archivingMilestone.name}?` : `Archive ${archivingMilestone?.name ?? "this milestone"}?`}
        body={archivingMilestone?.archived ? "The milestone and its tasks return to the project." : "Its tasks are kept, but the milestone is hidden from the roadmap and counts drop out of progress."}
        confirmLabel={archivingMilestone?.archived ? "Restore milestone" : "Archive milestone"}
        tone={archivingMilestone?.archived ? "primary" : "danger"}
        onCancel={() => setArchivingMilestone(null)}
        onConfirm={() => void archiveMilestone()}
      />
    </div>
  );
}

function ProjectTimelineTab({ project, milestones, colour }: { project: ProjectModel; milestones: MilestoneModel[]; colour: string }) {
  const dates = [project.startDate, project.ourDate, project.clientDate, ...milestones.flatMap((m) => [m.startDate, m.ourDate, m.clientDate])].filter((d): d is string => !!d).sort();
  if (dates.length === 0) {
    return <EmptyState title="No dates yet" body="Add a start date and target dates to the project and its milestones. They appear here." />;
  }
  const rangeStart = addDaysIso(dates[0]!, -7);
  const rangeEnd = addDaysIso(dates[dates.length - 1]!, 7);
  const total = Math.max(1, (Date.parse(rangeEnd) - Date.parse(rangeStart)) / 86_400_000);
  const pos = (iso: string) => (Date.parse(iso) - Date.parse(rangeStart)) / 86_400_000 / total;
  const today = new Date().toISOString().slice(0, 10);
  const rows: Array<{ key: string; label: string; start: string | null; end: string | null; ours: string | null; client: string | null; colour: string }> = [
    { key: "project", label: project.name, start: project.startDate ?? null, end: project.clientDate ?? project.ourDate ?? null, ours: project.ourDate ?? null, client: project.clientDate ?? null, colour },
    ...milestones.map((m) => ({ key: `m${m.id}`, label: m.name, start: m.startDate, end: m.clientDate ?? m.ourDate, ours: m.ourDate, client: m.clientDate, colour: projectHex(null) })),
  ];
  return (
    <div className="overflow-x-auto rounded-card border border-line bg-surface">
      <div className="min-w-[760px]">
        <div className="grid grid-cols-[220px_1fr] border-b border-line px-3 py-2 text-xs font-semibold text-ink-2">
          <span>Item</span>
          <span className="flex justify-between"><span>{fmtDate(rangeStart)}</span><span>{fmtDate(rangeEnd)}</span></span>
        </div>
        {rows.map((r) => {
          const s = r.start ?? r.ours ?? r.client;
          const e = r.end ?? r.start;
          const hasBar = !!s && !!e;
          return (
            <div key={r.key} className="relative grid grid-cols-[220px_1fr] items-center border-b border-line">
              <span className="truncate px-3 py-2.5 text-sm">{r.label}</span>
              <div className="relative h-9">
                {today >= rangeStart && today <= rangeEnd && <div className="absolute top-0 h-full w-px bg-brand/60" style={{ left: `${pos(today) * 100}%` }} aria-hidden="true" />}
                {hasBar && (
                  <div
                    className="absolute top-2 h-5 rounded-full opacity-90"
                    style={{ left: `${pos(s!) * 100}%`, width: `${Math.max(pos(addDaysIso(e!, 1)) - pos(s!), 0.01) * 100}%`, background: r.colour }}
                    aria-label={`${r.label}: ${fmtDate(s!)} to ${fmtDate(e!)}`}
                    role="img"
                  />
                )}
                {r.ours && <span className="absolute top-0 h-full w-0.5 bg-ink/70" style={{ left: `${pos(r.ours) * 100}%` }} title={`Our target ${fmtDate(r.ours)}`} aria-hidden="true" />}
                {r.client && <span className="absolute top-0 h-full w-0.5 bg-needs" style={{ left: `${pos(r.client) * 100}%` }} title={`Client target ${fmtDate(r.client)}`} aria-hidden="true" />}
              </div>
            </div>
          );
        })}
        <p className="px-3 py-2 text-xs text-ink-2">Dark line: our target. Purple line: client target. Vertical blue line: today.</p>
      </div>
    </div>
  );
}

function TeamTab({ project, team, canEdit }: { project: ProjectModel; team: Array<{ id: number; name: string }>; canEdit: boolean }) {
  const save = useSave();
  const current = useMemo(() => new Set((project.members ?? []).map((m) => m.id)), [project.members]);
  const [picked, setPicked] = useState<Set<number>>(current);
  const [pm, setPm] = useState<string>(project.projectManagerId ? String(project.projectManagerId) : "");
  const [busy, setBusy] = useState(false);
  // Keep the form in step with the server after a save or a change elsewhere.
  useEffect(() => {
    setPicked(new Set(current));
    setPm(project.projectManagerId ? String(project.projectManagerId) : "");
  }, [current, project.projectManagerId]);

  const changed = (() => {
    if (picked.size !== current.size) return true;
    for (const id of picked) if (!current.has(id)) return true;
    return false;
  })();
  const pmChanged = (pm ? Number(pm) : null) !== (project.projectManagerId ?? null);

  async function saveTeam() {
    setBusy(true);
    try {
      if (changed) await save({ action: "members.set", id: project.id, data: { userIds: [...picked] } }, "Team saved");
      if (pmChanged) await save({ action: "update", type: "project", id: project.id, data: { projectManagerId: pm ? Number(pm) : null } }, "Project manager saved");
    } catch {
      // Toast explained it.
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_280px]">
      <Section title="People on this project">
        {team.length === 0 ? (
          <p className="text-sm text-ink-2">No team members yet. Add people under People first.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {team.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2.5">
                <Initials name={p.name} />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
                {p.id === Number(pm) && <Badge tone="brand">Project manager</Badge>}
                {canEdit ? (
                  <label className="flex items-center gap-2 text-sm text-ink-2">
                    <input
                      type="checkbox"
                      className="size-4 accent-brand"
                      checked={picked.has(p.id)}
                      onChange={() => setPicked((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })}
                    />
                    On project
                  </label>
                ) : (
                  picked.has(p.id) && <Badge tone="neutral">On project</Badge>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Project manager">
        <div className="flex flex-col gap-4">
          <Field label="Project manager">
            <Select value={pm} onChange={(e) => setPm(e.target.value)} disabled={!canEdit} aria-label="Project manager">
              <option value="">Not set</option>
              {team.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </Select>
          </Field>
          {canEdit && (
            <Button variant="primary" onClick={() => void saveTeam()} disabled={busy || (!changed && !pmChanged)}>
              {busy ? "Saving…" : "Save team"}
            </Button>
          )}
          <p className="text-xs text-ink-2">Only people on the project can be its project manager.</p>
        </div>
      </Section>
    </div>
  );
}

function ProjectEditDialog({ open, onClose, project }: { open: boolean; onClose: () => void; project: ProjectModel }) {
  const save = useSave();
  const people = usePeople({ status: "active" });
  const team = (people.data?.items ?? []).filter((p) => p.role !== "client" && p.active);
  const init = (): ProjectForm & { reason: string } => ({
    clientId: String(project.clientId),
    name: project.name,
    code: project.code,
    description: project.description ?? "",
    colour: project.colour,
    scope: project.scope ?? "",
    projectManagerId: project.projectManagerId ? String(project.projectManagerId) : "",
    startDate: project.startDate ?? null,
    ourDate: project.ourDate ?? null,
    clientDate: project.clientDate ?? null,
    reason: "",
  });
  const [f, setF] = useState(init);
  const [errors, setErrors] = useState<Errors<ProjectForm>>({});
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(`${open}-${project.id}`);
  const nowKey = `${open}-${project.id}`;
  if (key !== nowKey) {
    setKey(nowKey);
    setF(init());
    setErrors({});
  }
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const moved = (["startDate", "ourDate", "clientDate"] as const).some((k) => requiresDateReason(project[k] ?? null, f[k]));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found = validateProject(f);
    if (moved && !f.reason.trim()) found.ourDate = "Add a one-line reason for moving a date.";
    setErrors(found);
    if (hasErrors(found)) return;
    const data: Record<string, unknown> = {
      name: f.name.trim(),
      description: f.description.trim() || null,
      scope: f.scope.trim() || null,
      colour: f.colour,
      projectManagerId: f.projectManagerId ? Number(f.projectManagerId) : null,
      startDate: f.startDate,
      ourDate: f.ourDate,
      clientDate: f.clientDate,
    };
    const changes: Record<string, unknown> = {};
    for (const k of Object.keys(data)) {
      const before = (project as unknown as Record<string, unknown>)[k];
      const normalised = before === undefined ? null : before;
      if (JSON.stringify(normalised ?? null) !== JSON.stringify(data[k] ?? null)) changes[k] = data[k];
    }
    if (Object.keys(changes).length === 0) return onClose();
    setBusy(true);
    try {
      await save({ action: "update", type: "project", id: project.id, reason: f.reason.trim() || undefined, data: changes }, "Project saved");
      onClose();
    } catch {
      // Toast explained it.
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} title="Edit project" onClose={onClose} width="max-w-2xl">
      <form onSubmit={submit} noValidate className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto pr-1">
        <Field label="Project name" error={errors.name}>
          <Input value={f.name} onChange={(e) => set("name", e.target.value)} />
        </Field>
        <Field label="Description">
          <Textarea rows={2} value={f.description} onChange={(e) => set("description", e.target.value)} />
        </Field>
        <Field label="Scope">
          <Textarea rows={2} value={f.scope} onChange={(e) => set("scope", e.target.value)} />
        </Field>
        <Field label="Colour">
          <ColourSwatches value={f.colour} onChange={(c) => set("colour", c)} />
        </Field>
        <Field label="Project manager">
          <Select value={f.projectManagerId} onChange={(e) => set("projectManagerId", e.target.value)} aria-label="Project manager">
            <option value="">Not set</option>
            {team.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <DatePicker label="Start date" value={f.startDate} onChange={(v) => set("startDate", v)} />
          <DatePicker label="Our target" value={f.ourDate} onChange={(v) => set("ourDate", v)} />
          <DatePicker label="Client target" value={f.clientDate} onChange={(v) => set("clientDate", v)} />
        </div>
        {errors.ourDate && <p role="alert" className="text-sm text-risk">{errors.ourDate}</p>}
        {moved && (
          <Field label="Reason for moving the date" hint="Required because a set date is changing.">
            <Input value={f.reason} onChange={(e) => set("reason", e.target.value)} />
          </Field>
        )}
        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : "Save changes"}</Button>
        </div>
      </form>
    </Dialog>
  );
}
