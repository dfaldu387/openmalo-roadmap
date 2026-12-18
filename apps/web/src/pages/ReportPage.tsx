import { useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Download, Printer, Copy, Check, FileText } from "lucide-react";
import { useRoadmap } from "../lib/api";
import { useScope } from "../lib/scope";
import { addDaysIso } from "../lib/dates";
import { fmtDate, pct, STATUS } from "../lib/format";
import type { CheckModel, ProjectModel, RoadmapModel } from "../lib/types";
import { Button, DatePicker, Field, Select } from "../components/ui";
import { PageTitle } from "../components/kit";
import { cn } from "../lib/cn";

type Preset = "week" | "lastWeek" | "last30" | "custom";
type DueWindow = 7 | 14 | 30;
type SectionKey = "projects" | "needsClient" | "done" | "due" | "risk" | "requests";

const PRESETS: Array<{ value: Preset; label: string }> = [
  { value: "week", label: "This week" },
  { value: "lastWeek", label: "Last week" },
  { value: "last30", label: "Last 30 days" },
  { value: "custom", label: "Custom range" },
];

const SECTIONS: Array<{ key: SectionKey; label: string }> = [
  { key: "projects", label: "Progress by project" },
  { key: "needsClient", label: "Waiting on the client" },
  { key: "done", label: "Finished in the period" },
  { key: "due", label: "Due soon" },
  { key: "risk", label: "At risk or overdue" },
  { key: "requests", label: "New client requests" },
];

interface Flat {
  c: CheckModel;
  project: ProjectModel;
  milestoneName: string;
}

/** Weekly report with a period, project filter and section choice. The same selection drives the preview, the copied text, and the CSV. */
export function ReportPage() {
  const scope = useScope();
  const [params] = useSearchParams();
  const roadmap = useRoadmap({ view: scope.view, clientId: scope.activeClientId });
  const data = roadmap.data;

  const [preset, setPreset] = useState<Preset>("week");
  const [customFrom, setCustomFrom] = useState<string | null>(null);
  const [customTo, setCustomTo] = useState<string | null>(null);
  const [projectIds, setProjectIds] = useState<number[] | null>(null); // null = all projects
  const [dueWindow, setDueWindow] = useState<DueWindow>(14);
  const [sections, setSections] = useState<Record<SectionKey, boolean>>({
    projects: true,
    needsClient: true,
    done: true,
    due: true,
    risk: true,
    requests: true,
  });
  const [copied, setCopied] = useState(false);

  const today = data?.today ?? "";

  const range = useMemo(() => {
    if (!today) return { from: "", to: "" };
    const day = new Date(`${today}T00:00:00Z`).getUTCDay() || 7;
    const monday = addDaysIso(today, -(day - 1));
    switch (preset) {
      case "week":
        return { from: monday, to: today };
      case "lastWeek":
        return { from: addDaysIso(monday, -7), to: addDaysIso(monday, -1) };
      case "last30":
        return { from: addDaysIso(today, -29), to: today };
      case "custom":
        return { from: customFrom ?? monday, to: customTo ?? today };
    }
  }, [preset, today, customFrom, customTo]);

  const model = useMemo(() => (data ? buildModel(data, range, projectIds, dueWindow) : null), [data, range, projectIds, dueWindow]);
  const text = useMemo(() => (data && model ? buildText(data, model, sections, range) : ""), [data, model, sections, range]);

  if (!data || !model) return <div className="p-6 text-sm text-ink-2">Loading the report…</div>;

  const rangeValid = range.from <= range.to;
  const periodLabel = `${fmtDate(range.from)} to ${fmtDate(range.to)}`;

  async function copy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function downloadCsv() {
    const rows = [["Project", "Milestone", "Task", "Status", "Owner", "Due", "Done on"]];
    for (const f of model!.allInScope) {
      rows.push([f.project.code, f.milestoneName, f.c.text, STATUS[f.c.status].label, f.c.ownerName ?? "", f.c.effectiveDue ?? "", f.c.doneDate ?? ""]);
    }
    const csv = rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `report-${range.from}-to-${range.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function toggleProject(id: number) {
    const all = data!.projects.filter((p) => !p.archived).map((p) => p.id);
    const current = projectIds ?? all;
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    setProjectIds(next.length === all.length ? null : next);
  }

  const activeProjects = data.projects.filter((p) => !p.archived);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageTitle
        tone="coral"
        title="Report"
        subtitle={`${data.client?.name ?? "All clients"} · ${periodLabel}`}
        actions={
          <>
            <Link to={`/roadmap${params.get("client") ? `?client=${params.get("client")}` : ""}`} className="self-center text-sm text-brand hover:underline">
              Back to roadmap
            </Link>
          </>
        }
      />

      <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto p-4 sm:p-6 lg:grid-cols-[300px_minmax(0,1fr)]">
        {/* Controls */}
        <aside className="no-print flex flex-col gap-5 rounded-card border border-line bg-surface p-5 lg:sticky lg:top-0 lg:self-start">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-semibold">Period</legend>
            <div className="grid grid-cols-2 gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  aria-pressed={preset === p.value}
                  onClick={() => setPreset(p.value)}
                  className={cn(
                    "h-9 rounded-input border px-2 text-xs font-semibold transition-colors",
                    preset === p.value ? "border-brand bg-brand-soft text-brand-dark" : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink",
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
            {preset === "custom" && (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Field label="From">
                  <DatePicker label="report from" value={range.from} onChange={(v) => setCustomFrom(v)} />
                </Field>
                <Field label="To">
                  <DatePicker label="report to" value={range.to} onChange={(v) => setCustomTo(v)} />
                </Field>
              </div>
            )}
            {!rangeValid && <p className="text-xs text-risk" role="alert">The start date is after the end date.</p>}
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-semibold">Due window</legend>
            <Select aria-label="Due within" value={String(dueWindow)} onChange={(e) => setDueWindow(Number(e.target.value) as DueWindow)} className="w-full">
              <option value="7">Next 7 days</option>
              <option value="14">Next 14 days</option>
              <option value="30">Next 30 days</option>
            </Select>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 flex w-full items-center justify-between text-sm font-semibold">
              Projects
              <button type="button" className="text-xs font-medium text-brand hover:underline" onClick={() => setProjectIds(null)}>
                Select all
              </button>
            </legend>
            <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto">
              {activeProjects.map((p) => {
                const checked = projectIds === null || projectIds.includes(p.id);
                return (
                  <li key={p.id}>
                    <label className="flex cursor-pointer items-center gap-2.5 rounded-input px-2 py-1.5 text-sm hover:bg-raised">
                      <input type="checkbox" checked={checked} onChange={() => toggleProject(p.id)} className="size-4 accent-[rgb(var(--brand-rgb))]" />
                      <span className="size-2.5 shrink-0 rounded-full" style={{ background: p.colour }} aria-hidden="true" />
                      <span className="truncate">{p.code} · {p.name}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>

          <fieldset className="flex flex-col gap-1">
            <legend className="mb-2 text-sm font-semibold">Sections in the report</legend>
            {SECTIONS.map((s) => (
              <label key={s.key} className="flex cursor-pointer items-center gap-2.5 rounded-input px-2 py-1.5 text-sm hover:bg-raised">
                <input
                  type="checkbox"
                  checked={sections[s.key]}
                  onChange={(e) => setSections((prev) => ({ ...prev, [s.key]: e.target.checked }))}
                  className="size-4 accent-[rgb(var(--brand-rgb))]"
                />
                {s.label}
              </label>
            ))}
          </fieldset>

          <div className="flex flex-col gap-2 border-t border-line pt-4">
            <Button variant="primary" onClick={() => window.print()} disabled={!rangeValid}>
              <Printer size={15} /> Print or save as PDF
            </Button>
            <Button onClick={copy} disabled={!rangeValid}>
              {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copied" : "Copy as text"}
            </Button>
            <Button onClick={downloadCsv} disabled={!rangeValid}>
              <Download size={15} /> Download tasks (CSV)
            </Button>
          </div>
        </aside>

        {/* Preview */}
        <div className="flex min-w-0 flex-col gap-4">
          <section aria-label="Summary" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Kpi label="Overall progress" value={pct(model.progress)} />
            <Kpi label="Finished in period" value={String(model.done.length)} />
            <Kpi label="Waiting on client" value={String(model.needsClient.length)} />
            <Kpi label="At risk or overdue" value={String(model.risk.length)} />
          </section>

          <article className="report flex flex-col gap-5 rounded-card border border-line bg-surface p-6 sm:p-8 print:border-0 print:p-0">
            <header className="flex flex-col gap-1 border-b border-line pb-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-2">Weekly report</p>
              <h2 className="page-title">{data.client?.name ?? "All clients"}</h2>
              <p className="text-sm text-ink-2">
                {periodLabel} · {model.projectCount} {model.projectCount === 1 ? "project" : "projects"} · {data.health}
              </p>
            </header>

            {sections.projects && (
              <Section title="Progress by project">
                {model.perProject.length === 0 ? (
                  <Empty text="No projects are selected." />
                ) : (
                  <ul className="flex flex-col gap-3">
                    {model.perProject.map((p) => (
                      <li key={p.id} className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-3 text-sm">
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="size-2.5 shrink-0 rounded-full" style={{ background: p.colour }} aria-hidden="true" />
                            <span className="truncate font-medium">{p.code} · {p.name}</span>
                          </span>
                          <span className="shrink-0 tabular text-ink-2">
                            {p.done} of {p.total} done · {pct(p.ratio)}
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-raised" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.ratio * 100)} aria-label={`${p.code} progress`}>
                          <div className="h-full rounded-full transition-[width] duration-300" style={{ width: pct(p.ratio), background: p.colour }} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            )}

            {sections.needsClient && (
              <Section title={`Waiting on the client (${model.needsClient.length})`}>
                <Rows empty="Nothing is waiting on the client." items={model.needsClient.map(({ c, project }) => ({
                  main: c.text,
                  meta: `${project.code} · waiting ${c.statusSince ? daysBetween(c.statusSince, today) : "?"} days`,
                }))} />
              </Section>
            )}

            {sections.done && (
              <Section title={`Finished in the period (${model.done.length})`}>
                <Rows empty="Nothing finished in this period." items={model.done.map(({ c, project }) => ({
                  main: c.text,
                  meta: `${project.code} · done ${fmtDate(c.doneDate!)}${c.proofUrl ? " · proof linked" : c.proofNote ? ` · ${c.proofNote}` : ""}`,
                }))} />
              </Section>
            )}

            {sections.due && (
              <Section title={`Due in the next ${dueWindow} days (${model.due.length})`}>
                <Rows empty={`Nothing due in the next ${dueWindow} days.`} items={model.due.map(({ c, project }) => ({
                  main: c.text,
                  meta: `${fmtDate(c.effectiveDue!)} · ${project.code} · ${STATUS[c.status].label}${c.ownerName ? ` · ${c.ownerName}` : ""}`,
                }))} />
              </Section>
            )}

            {sections.risk && (
              <Section title={`At risk or overdue (${model.risk.length})`}>
                <Rows empty="Nothing is at risk or overdue." items={model.risk.map(({ c, project }) => ({
                  main: c.text,
                  meta: `${project.code} · ${c.flags.reasons.join(", ") || (c.flags.late ? "overdue" : "at risk")}`,
                }))} />
              </Section>
            )}

            {sections.requests && (
              <Section title="New client requests">
                {(data.summary.newRequests ?? 0) > 0 ? (
                  <p className="text-sm">{data.summary.newRequests} new {data.summary.newRequests === 1 ? "request is" : "requests are"} waiting. See the Requests page to accept or decline them.</p>
                ) : (
                  <Empty text="No new requests." />
                )}
              </Section>
            )}
          </article>

          <details className="no-print rounded-card border border-line bg-surface p-4">
            <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
              <FileText size={15} /> Plain text version
            </summary>
            <textarea readOnly aria-label="Report as plain text" value={text} className="mt-3 h-64 w-full rounded-input border border-line bg-canvas p-3 font-mono text-xs" />
          </details>
        </div>
      </div>
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-card border border-line bg-surface p-4">
      <p className="text-xs font-medium text-ink-2">{label}</p>
      <p className="mt-1 text-kpi font-semibold tabular tracking-tight">{value}</p>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-t border-line pt-4">
      <h3 className="card-title">{title}</h3>
      {children}
    </section>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="text-sm text-ink-2">{text}</p>;
}

function Rows({ items, empty }: { items: Array<{ main: string; meta: string }>; empty: string }) {
  if (items.length === 0) return <Empty text={empty} />;
  return (
    <ul className="flex flex-col divide-y divide-line">
      {items.map((it, i) => (
        <li key={i} className="flex flex-col gap-0.5 py-2 text-sm">
          <span className="font-medium">{it.main}</span>
          <span className="text-xs text-ink-2">{it.meta}</span>
        </li>
      ))}
    </ul>
  );
}

interface Model {
  allInScope: Flat[];
  projectCount: number;
  progress: number;
  perProject: Array<{ id: number; code: string; name: string; colour: string; done: number; total: number; ratio: number }>;
  done: Flat[];
  needsClient: Flat[];
  due: Flat[];
  risk: Flat[];
}

function buildModel(data: RoadmapModel, range: { from: string; to: string }, projectIds: number[] | null, dueWindow: number): Model {
  const projects = data.projects.filter((p) => !p.archived && (projectIds === null || projectIds.includes(p.id)));
  const allInScope: Flat[] = projects.flatMap((project) =>
    project.milestones
      .filter((m) => !m.archived)
      .flatMap((m) => m.checks.filter((c) => !c.archived).map((c) => ({ c, project, milestoneName: m.name }))),
  );

  const perProject = projects.map((p) => {
    const checks = allInScope.filter((f) => f.project.id === p.id).map((f) => f.c);
    const done = checks.filter((c) => c.status === "done").length;
    return {
      id: p.id,
      code: p.code,
      name: p.name,
      colour: p.colour,
      done,
      total: checks.length,
      ratio: checks.length ? done / checks.length : 0,
    };
  });
  const total = perProject.reduce((n, p) => n + p.total, 0);
  const doneAll = perProject.reduce((n, p) => n + p.done, 0);

  const inRange = (d: string | null) => d !== null && d >= range.from && d <= range.to;
  return {
    allInScope,
    projectCount: projects.length,
    progress: total ? doneAll / total : 0,
    perProject,
    done: allInScope.filter((f) => f.c.status === "done" && inRange(f.c.doneDate)),
    needsClient: allInScope.filter((f) => f.c.status === "needs_client"),
    due: allInScope.filter((f) => f.c.status !== "done" && f.c.daysLeft !== null && f.c.daysLeft >= 0 && f.c.daysLeft <= dueWindow),
    risk: allInScope.filter((f) => f.c.status !== "done" && (f.c.flags.atRisk || f.c.flags.late)),
  };
}

function buildText(data: RoadmapModel, model: Model, sections: Record<SectionKey, boolean>, range: { from: string; to: string }): string {
  const lines: string[] = [];
  const add = (title: string, items: string[], empty: string) => {
    lines.push("", `${title}`);
    if (items.length === 0) lines.push(`  ${empty}`);
    for (const it of items) lines.push(`- ${it}`);
  };
  lines.push(`Weekly report · ${data.client?.name ?? "All clients"}`, `${fmtDate(range.from)} to ${fmtDate(range.to)}`, `Overall progress: ${pct(model.progress)}`);
  if (sections.projects) {
    add(
      "Progress by project",
      model.perProject.map((p) => `${p.code} ${p.name}: ${p.done} of ${p.total} done (${pct(p.ratio)})`),
      "No projects selected.",
    );
  }
  if (sections.needsClient) {
    add("Waiting on the client", model.needsClient.map(({ c, project }) => `${c.text} (${project.code})`), "Nothing is waiting on the client.");
  }
  if (sections.done) {
    add("Finished in the period", model.done.map(({ c, project }) => `${c.text} (${project.code}, ${fmtDate(c.doneDate!)})`), "Nothing finished in this period.");
  }
  if (sections.due) {
    add("Due soon", model.due.map(({ c, project }) => `${fmtDate(c.effectiveDue!)}: ${c.text} (${project.code})`), "Nothing due soon.");
  }
  if (sections.risk) {
    add("At risk or overdue", model.risk.map(({ c, project }) => `${c.text} (${project.code})`), "Nothing is at risk or overdue.");
  }
  if (sections.requests) {
    const n = data.summary.newRequests ?? 0;
    add("New client requests", n ? [`${n} waiting for review`] : [], "No new requests.");
  }
  return lines.join("\n");
}

function csvCell(v: string): string {
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function daysBetween(from: string, to: string): number {
  return Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86400000);
}
