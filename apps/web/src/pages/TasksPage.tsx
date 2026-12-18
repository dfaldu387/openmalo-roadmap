// Tasks across every project the viewer can see: list, board, calendar and timeline,
// with quick views for mine, unassigned and overdue, and a panel for each task.
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CalendarDays, ChevronLeft, ChevronRight, Columns3, GanttChart, List, Plus } from "lucide-react";
import { useRoadmap, useTask, useTasks, useWrite } from "../lib/api";
import { useScope } from "../lib/scope";
import { useSave } from "../lib/save";
import { addDaysIso, monthGrid, monthLabel } from "../lib/dates";
import { groupByStatus, tasksOnDate, sortForWork } from "../lib/taskView";
import { fmtDate, STATUS, STATUS_ORDER } from "../lib/format";
import { PRIORITY_LABEL, type Status, type TaskItem, type TaskPriority } from "../lib/types";
import { LinksEditor, TaskFormDialog } from "../components/Forms";
import { ActivityList, EmptyState, ErrorState, KeyValue, PageTitle, PriorityBadge, Section, StatusBadge, Tabs } from "../components/kit";
import { Button, Select, Sheet, Skeleton } from "../components/ui";
import { cn } from "../lib/cn";

type View = "list" | "board" | "calendar" | "timeline";
type Quick = "all" | "mine" | "unassigned" | "overdue";

const VIEWS: Array<{ value: View; label: string; Icon: typeof List }> = [
  { value: "list", label: "List", Icon: List },
  { value: "board", label: "Board", Icon: Columns3 },
  { value: "calendar", label: "Calendar", Icon: CalendarDays },
  { value: "timeline", label: "Timeline", Icon: GanttChart },
];

export function TasksPage() {
  const scope = useScope();
  const [params, setParams] = useSearchParams();
  const view = (params.get("view") as View) || "list";
  const quick = (params.get("quick") as Quick) || "all";
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [projectId, setProjectId] = useState(() => params.get("project") ?? "");
  const [text, setText] = useState("");
  const [creating, setCreating] = useState(() => params.get("new") === "1");
  useEffect(() => {
    if (params.get("new") === "1") setParams((p) => { const n = new URLSearchParams(p); n.delete("new"); return n; }, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [editing, setEditing] = useState<TaskItem | null>(null);
  const [openId, setOpenId] = useState<number | null>(() => (params.get("open") ? Number(params.get("open")) : null));
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() };
  });

  const setView = (v: View) => setParams((p) => { const n = new URLSearchParams(p); n.set("view", v); return n; }, { replace: true });
  const setQuick = (q: Quick) => setParams((p) => { const n = new URLSearchParams(p); if (q === "all") n.delete("quick"); else n.set("quick", q); return n; }, { replace: true });

  const owner = quick === "mine" ? "me" : quick === "unassigned" ? "unassigned" : null;
  const due = quick === "overdue" ? "overdue" : null;
  const tasks = useTasks({
    clientId: scope.activeClientId,
    projectId: projectId ? Number(projectId) : null,
    owner: owner ?? undefined,
    due: due ?? undefined,
    status: status || undefined,
    priority: priority || undefined,
    q: text.trim() || undefined,
  });
  const roadmap = useRoadmap({ view: scope.view, clientId: scope.activeClientId });
  const projects = (roadmap.data?.projects ?? []).filter((p) => !p.archived && p.code !== "REQ");

  const items = useMemo(() => sortForWork(tasks.data?.tasks ?? []), [tasks.data]);
  const save = useSave();
  const write = useWrite();

  async function setStatusOf(t: TaskItem, next: Status) {
    if (next === t.status) return;
    try {
      await save({ action: "update", type: "check", id: t.id, data: { status: next } }, "Status updated");
    } catch {
      // Toast explained it.
    }
  }

  const quickTabs = [
    { value: "all" as Quick, label: "All tasks" },
    { value: "mine" as Quick, label: "My tasks" },
    { value: "unassigned" as Quick, label: "Unassigned", count: tasks.data?.counts.unassigned },
    { value: "overdue" as Quick, label: "Overdue", count: tasks.data?.counts.overdue },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageTitle
        title="Tasks"
        tone="green"
        subtitle={tasks.data ? `${tasks.data.counts.open} open · ${tasks.data.counts.overdue} overdue · ${tasks.data.counts.doneThisWeek} done this week` : undefined}
        actions={
          scope.isTeam ? (
            <Button variant="primary" onClick={() => setCreating(true)} disabled={projects.length === 0}>
              <Plus size={15} /> New task
            </Button>
          ) : undefined
        }
      />

      <div className="border-b border-line bg-surface px-4">
        <div className="pt-2">
          <Tabs label="Quick views" value={quick} onChange={setQuick} items={quickTabs} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-2">
        <div role="radiogroup" aria-label="Layout" className="flex rounded-input border border-line p-0.5">
          {VIEWS.map(({ value, label, Icon }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={view === value}
              onClick={() => setView(value)}
              className={cn("flex items-center gap-1.5 rounded-[4px] px-2.5 py-1 text-xs font-semibold", view === value ? "bg-raised text-ink" : "text-ink-2 hover:text-ink")}
            >
              <Icon size={13} aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
        <input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Search task text"
          aria-label="Search tasks"
          className="h-8 w-56 rounded-input border border-line bg-canvas px-3 text-sm placeholder:text-muted"
        />
        <Select aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">All projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.code} · {p.name}</option>
          ))}
        </Select>
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option>
          {STATUS_ORDER.map((s) => (
            <option key={s} value={s}>{STATUS[s].label}</option>
          ))}
        </Select>
        <Select aria-label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="">Any priority</option>
          {(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((p) => (
            <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
          ))}
        </Select>
      </div>

      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col overflow-y-auto p-4">
          {tasks.isError && <ErrorState message={(tasks.error as Error).message} onRetry={() => void tasks.refetch()} />}
          {!tasks.data && !tasks.isError && <div className="flex flex-col gap-2" aria-busy="true">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>}

          {tasks.data && items.length === 0 && (
            <EmptyState
              title={quick === "all" && !text && !status && !priority && !projectId ? "No tasks yet" : "No tasks match these filters"}
              body="Tasks belong to a milestone. Open a project to add a milestone, then add its tasks here or on the project."
              action={projects.length > 0 && scope.isTeam ? <Button variant="primary" onClick={() => setCreating(true)}>New task</Button> : undefined}
            />
          )}

          {tasks.data && items.length > 0 && view === "list" && (
            <div className="overflow-x-auto rounded-card border border-line bg-surface">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-line text-xs font-semibold text-ink-2">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">Task</th>
                    <th scope="col" className="px-3 py-2.5">Project</th>
                    <th scope="col" className="px-3 py-2.5">Owner</th>
                    <th scope="col" className="px-3 py-2.5">Due</th>
                    <th scope="col" className="px-3 py-2.5">Priority</th>
                    <th scope="col" className="px-3 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {items.map((t) => (
                    <tr key={t.id} className="cursor-pointer hover:bg-raised" onClick={() => setOpenId(t.id)}>
                      <td className="px-4 py-2.5">
                        <button type="button" onClick={(e) => { e.stopPropagation(); setOpenId(t.id); }} className="text-left font-medium hover:text-brand">{t.text}</button>
                        {t.flags.reasons[0] && <span className="block text-xs text-risk">{t.flags.reasons[0]}</span>}
                      </td>
                      <td className="px-3 py-2.5 text-ink-2">{t.projectCode} · {t.milestoneName}</td>
                      <td className="px-3 py-2.5">{t.ownerName ?? <span className="text-ink-2">Unassigned</span>}</td>
                      <td className="px-3 py-2.5 tabular"><DueLabel task={t} /></td>
                      <td className="px-3 py-2.5"><PriorityBadge priority={t.priority} /></td>
                      <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                        {scope.isTeam ? (
                          <Select value={t.status} onChange={(e) => void setStatusOf(t, e.target.value as Status)} aria-label={`Status of ${t.text}`} className="h-7 text-xs">
                            {STATUS_ORDER.map((s) => (
                              <option key={s} value={s}>{STATUS[s].label}</option>
                            ))}
                          </Select>
                        ) : (
                          <StatusBadge status={t.status} />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tasks.data && items.length > 0 && view === "board" && (
            <BoardView tasks={items} onOpen={setOpenId} onStatus={(t, s) => void setStatusOf(t, s)} canEdit={scope.isTeam} />
          )}

          {tasks.data && items.length > 0 && view === "calendar" && (
            <CalendarView
              tasks={items}
              year={calendarMonth.y}
              month={calendarMonth.m}
              onMonth={(y, m) => setCalendarMonth({ y, m })}
              onOpen={setOpenId}
            />
          )}

          {tasks.data && items.length > 0 && view === "timeline" && <TimelineView tasks={items} onOpen={setOpenId} today={tasks.data.today} />}
        </div>

        <aside className="hidden w-64 shrink-0 flex-col gap-3 overflow-y-auto border-l border-line bg-surface p-4 xl:flex" aria-label="Workload">
          <h2 className="group-title">Workload</h2>
          {(tasks.data?.workload ?? []).length === 0 && <p className="text-sm text-ink-2">Nothing open right now.</p>}
          <ul className="flex flex-col gap-2">
            {(tasks.data?.workload ?? []).map((w) => (
              <li key={String(w.ownerId)} className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate">{w.ownerName}</span>
                <span className="shrink-0 tabular text-ink-2">
                  {w.open} open{w.overdue > 0 && <span className="ml-1 font-semibold text-risk">· {w.overdue} late</span>}
                </span>
              </li>
            ))}
          </ul>
        </aside>
      </div>

      {scope.isTeam && (
        <TaskFormDialog open={creating} onClose={() => setCreating(false)} onSaved={(id) => setOpenId(id)} />
      )}
      {scope.isTeam && (
        <TaskFormDialog open={editing !== null} onClose={() => setEditing(null)} task={editing} />
      )}
      <TaskPanel
        id={openId}
        canEdit={scope.isTeam}
        onClose={() => setOpenId(null)}
        onEdit={(t) => setEditing(t)}
        onStatus={async (t, s) => {
          await setStatusOf(t, s);
        }}
        busy={write.isPending}
      />
    </div>
  );
}

function DueLabel({ task }: { task: TaskItem }) {
  if (!task.effectiveDue) return <span className="text-ink-2">No date</span>;
  if (task.daysLeft !== null && task.daysLeft < 0) return <span className="font-semibold text-risk">{fmtDate(task.effectiveDue)} · {-task.daysLeft}d late</span>;
  return <span>{fmtDate(task.effectiveDue)}</span>;
}

function BoardView({ tasks, onOpen, onStatus, canEdit }: { tasks: TaskItem[]; onOpen: (id: number) => void; onStatus: (t: TaskItem, s: Status) => void; canEdit: boolean }) {
  const groups = groupByStatus(tasks);
  return (
    <div className="grid gap-3 overflow-x-auto md:grid-cols-3 xl:grid-cols-6">
      {STATUS_ORDER.map((s) => (
        <section key={s} aria-labelledby={`col-${s}`} className="flex min-w-[200px] flex-col gap-2 rounded-card bg-raised/60 p-2">
          <h2 id={`col-${s}`} className="flex items-center justify-between px-1 pt-1 text-xs font-semibold text-ink-2">
            <StatusBadge status={s} />
            <span className="tabular">{groups[s].length}</span>
          </h2>
          {groups[s].length === 0 && <p className="px-1 py-3 text-xs text-ink-2">None</p>}
          {groups[s].map((t) => (
            <article key={t.id} className="flex flex-col gap-2 rounded-input border border-line bg-surface p-3">
              <button type="button" onClick={() => onOpen(t.id)} className="text-left text-sm font-medium hover:text-brand">{t.text}</button>
              <span className="text-xs text-ink-2">{t.projectCode} · {t.ownerName ?? "Unassigned"}</span>
              <div className="flex items-center justify-between gap-2 text-xs"><DueLabel task={t} /><PriorityBadge priority={t.priority} /></div>
              {canEdit && (
                <Select aria-label={`Move ${t.text}`} value={t.status} onChange={(e) => onStatus(t, e.target.value as Status)} className="h-7 text-xs">
                  {STATUS_ORDER.map((x) => (
                    <option key={x} value={x}>{STATUS[x].label}</option>
                  ))}
                </Select>
              )}
            </article>
          ))}
        </section>
      ))}
    </div>
  );
}

function CalendarView({ tasks, year, month, onMonth, onOpen }: { tasks: TaskItem[]; year: number; month: number; onMonth: (y: number, m: number) => void; onOpen: (id: number) => void }) {
  const cells = monthGrid(year, month);
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const prev = () => (month === 0 ? onMonth(year - 1, 11) : onMonth(year, month - 1));
  const next = () => (month === 11 ? onMonth(year + 1, 0) : onMonth(year, month + 1));
  const label = monthLabel(year, month);
  const dated = tasks.filter((t) => t.effectiveDue);
  return (
    <section aria-label="Calendar" className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Button size="icon" variant="ghost" aria-label="Previous month" onClick={prev}><ChevronLeft size={16} /></Button>
        <h2 className="card-title min-w-[160px]">{label}</h2>
        <Button size="icon" variant="ghost" aria-label="Next month" onClick={next}><ChevronRight size={16} /></Button>
        <Button size="sm" variant="ghost" onClick={() => { const d = new Date(); onMonth(d.getFullYear(), d.getMonth()); }}>Today</Button>
        <span className="ml-auto text-xs text-ink-2">{dated.length} with a due date</span>
      </div>
      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-card border border-line bg-line text-xs" role="grid" aria-label={label}>
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <div key={d} role="columnheader" className="bg-surface px-2 py-1.5 font-semibold text-ink-2">{d}</div>
        ))}
        {cells.map((iso) => {
          const inMonth = Number(iso.slice(5, 7)) === month + 1;
          const isToday = iso === todayIso;
          const dayTasks = tasksOnDate(tasks, iso);
          return (
            <div key={iso} role="gridcell" className={cn("flex min-h-[112px] flex-col gap-1 bg-surface p-1.5", !inMonth && "bg-canvas text-muted")}>
              <div className="flex items-center justify-between">
                <span
                  className={cn(
                    "grid size-6 place-items-center rounded-full text-xs tabular",
                    isToday ? "bg-brand font-semibold text-brand-ink" : inMonth ? "font-medium text-ink" : "text-muted",
                  )}
                  aria-current={isToday ? "date" : undefined}
                >
                  {Number(iso.slice(8, 10))}
                </span>
                {dayTasks.length > 0 && <span className="text-2xs text-ink-2">{dayTasks.length}</span>}
              </div>
              <ul className="flex flex-col gap-1">
                {dayTasks.slice(0, 3).map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => onOpen(t.id)}
                      title={`${t.projectCode ?? ""} · ${t.text}`}
                      className="flex w-full items-center gap-1.5 rounded-input bg-raised px-1.5 py-1 text-left text-xs text-ink hover:bg-brand-soft"
                    >
                      <span className={cn("size-1.5 shrink-0 rounded-full bg-current", STATUS[t.status].colour)} aria-hidden="true" />
                      <span className="truncate">{t.text}</span>
                    </button>
                  </li>
                ))}
                {dayTasks.length > 3 && (
                  <li className="px-1.5 text-2xs font-medium text-ink-2">+{dayTasks.length - 3} more</li>
                )}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function TimelineView({ tasks, onOpen, today }: { tasks: TaskItem[]; onOpen: (id: number) => void; today: string }) {
  const [offset, setOffset] = useState(0);
  const start = addDaysIso(today, -14 + offset * 28);
  const span = 56;
  const days = Array.from({ length: span }, (_, i) => addDaysIso(start, i));
  const pos = (iso: string) => {
    const idx = (Date.parse(iso) - Date.parse(start)) / 86_400_000;
    return Math.min(Math.max(idx / span, 0), 1);
  };
  const dated = tasks.filter((t) => t.startDate || t.effectiveDue);
  const undated = tasks.filter((t) => !t.startDate && !t.effectiveDue);
  const todayX = pos(today);
  return (
    <section aria-label="Timeline" className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Button size="sm" variant="ghost" onClick={() => setOffset((o) => o - 1)}><ChevronLeft size={14} /> Earlier</Button>
        <Button size="sm" variant="ghost" onClick={() => setOffset(0)}>Today</Button>
        <Button size="sm" variant="ghost" onClick={() => setOffset((o) => o + 1)}>Later <ChevronRight size={14} /></Button>
        <span className="ml-auto text-xs text-ink-2">{fmtDate(start)} – {fmtDate(days[span - 1]!)}</span>
      </div>
      <div className="overflow-x-auto rounded-card border border-line bg-surface">
        <div className="min-w-[900px]">
          <div className="relative grid grid-cols-[260px_1fr] border-b border-line text-2xs text-ink-2">
            <div className="px-3 py-2 font-semibold">Task</div>
            <div className="relative h-8">
              {days.filter((_, i) => i % 7 === 0).map((d) => (
                <span key={d} className="absolute top-2 -translate-x-0 tabular" style={{ left: `${pos(d) * 100}%` }}>{fmtDate(d)}</span>
              ))}
            </div>
          </div>
          {dated.map((t) => {
            const s = t.startDate ?? t.effectiveDue!;
            const e = t.effectiveDue ?? t.startDate!;
            const left = pos(s);
            const right = pos(addDaysIso(e, 1));
            return (
              <div key={t.id} className="relative grid grid-cols-[260px_1fr] items-center border-b border-line">
                <button type="button" onClick={() => onOpen(t.id)} className="truncate px-3 py-2 text-left text-sm hover:text-brand">
                  <span className="font-semibold tracking-wide tabular text-2xs text-ink-2">{t.projectCode}</span> {t.text}
                </button>
                <div className="relative h-9">
                  <div className="absolute top-0 h-full w-px bg-brand/60" style={{ left: `${todayX * 100}%` }} aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => onOpen(t.id)}
                    aria-label={`${t.text}: ${fmtDate(s)} to ${fmtDate(e)}`}
                    className={cn("absolute top-2 h-5 rounded-full", t.status === "done" ? "bg-done/70" : t.daysLeft !== null && t.daysLeft < 0 ? "bg-risk/70" : "bg-progress/70")}
                    style={{ left: `${left * 100}%`, width: `${Math.max(right - left, 0.01) * 100}%` }}
                  />
                </div>
              </div>
            );
          })}
          {dated.length === 0 && <p className="p-4 text-sm text-ink-2">No task in this window has a date. Use Earlier or Later to move the window.</p>}
        </div>
      </div>
      {undated.length > 0 && <p className="text-xs text-ink-2">{undated.length} task{undated.length === 1 ? " has" : "s have"} no dates and {undated.length === 1 ? "is" : "are"} not shown here.</p>}
    </section>
  );
}

function TaskPanel({
  id,
  canEdit,
  onClose,
  onEdit,
  onStatus,
  busy,
}: {
  id: number | null;
  canEdit: boolean;
  onClose: () => void;
  onEdit: (t: TaskItem) => void;
  onStatus: (t: TaskItem, s: Status) => Promise<void>;
  busy: boolean;
}) {
  const detail = useTask(id);
  const d = detail.data;
  return (
    <Sheet open={id !== null} onClose={onClose} title={d?.task.text ?? "Task"}>
      {detail.isError && <ErrorState message={(detail.error as Error).message} />}
      {!d && !detail.isError && <Skeleton className="h-40 w-full" />}
      {d && (
        <div className="flex flex-col gap-5 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`/projects/${d.task.projectId}`} className="font-semibold tracking-wide tabular text-xs text-ink-2 hover:text-brand">{d.task.projectCode}</Link>
            <span className="text-ink-2">{d.task.milestoneName}</span>
          </div>
          {d.task.flags.reasons.length > 0 && (
            <ul className="flex flex-col gap-1 rounded-input border border-risk/40 bg-risk/10 p-3 text-xs">
              {d.task.flags.reasons.map((r) => <li key={r}>{r}</li>)}
            </ul>
          )}
          <KeyValue
            items={[
              { label: "Status", value: <StatusBadge status={d.task.status} /> },
              { label: "Priority", value: PRIORITY_LABEL[d.task.priority] },
              { label: "Owner", value: d.task.ownerName ?? "Unassigned" },
              { label: "Start", value: d.task.startDate ? fmtDate(d.task.startDate) : "Not set" },
              { label: "Due", value: d.task.dueDate ? fmtDate(d.task.dueDate) : "Not set" },
              { label: "Done", value: d.task.doneDate ? `${fmtDate(d.task.doneDate)}${d.task.doneBy ? ` by ${d.task.doneBy}` : ""}` : "Not yet" },
              { label: "Proof", value: d.task.proofUrl ? <a href={d.task.proofUrl} target="_blank" rel="noreferrer noopener" className="text-brand hover:underline">Open proof</a> : d.task.proofNote ?? "None yet" },
            ]}
          />
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <Select aria-label="Change status" value={d.task.status} onChange={(e) => void onStatus(d.task, e.target.value as Status)} disabled={busy}>
                {STATUS_ORDER.map((s) => (
                  <option key={s} value={s}>{STATUS[s].label}</option>
                ))}
              </Select>
              <Button onClick={() => onEdit(d.task)}>Edit task</Button>
            </div>
          )}
          <Section title="Links">
            <LinksEditor parentType="check" parentId={d.task.id} links={d.links} canEdit={canEdit} />
          </Section>
          <Section title="History">
            <ActivityList items={d.history} />
          </Section>
        </div>
      )}
    </Sheet>
  );
}
