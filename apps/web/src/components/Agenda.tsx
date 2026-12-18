import { weekStartMonday } from "@roadmap/shared";
import { fmtDate, pct, STATUS } from "../lib/format";
import type { CheckModel, ProjectModel } from "../lib/types";
import type { Target } from "./DetailSheet";
import { PROJECT_HEX } from "./Gantt";
import { projectHex } from "../lib/colours";

/** Below 900px the Gantt becomes this agenda: grouped by week, project > milestone > check. */
export function Agenda({ projects, today, onOpen }: { projects: ProjectModel[]; today: string; onOpen: (t: Target) => void }) {
  // Group every visible check by the week of its due date. Undated checks go last.
  const groups = new Map<string, Array<{ project: ProjectModel; milestone: { id: number; name: string; progress: { done: number; total: number; ratio: number } }; check: CheckModel }>>();
  for (const project of projects) {
    for (const milestone of project.milestones) {
      for (const check of milestone.checks) {
        const key = check.effectiveDue ? weekStartMonday(check.effectiveDue) : "none";
        const list = groups.get(key) ?? [];
        list.push({ project, milestone, check });
        groups.set(key, list);
      }
    }
  }
  const keys = [...groups.keys()].sort((a, b) => (a === "none" ? 1 : b === "none" ? -1 : a.localeCompare(b)));

  if (keys.length === 0) {
    return <p className="p-6 text-sm text-ink-2">Nothing to show yet. Add a project or change the filters.</p>;
  }

  return (
    <div className="flex flex-col gap-6 overflow-y-auto p-4">
      {projects.map((p) => (
        <section key={p.id} className="flex flex-col gap-2 rounded-card border border-line bg-surface p-3" style={{ borderLeft: `4px solid ${projectHex(p.colour)}` }}>
          <button type="button" className="flex items-center justify-between gap-2 text-left" onClick={() => onOpen({ type: "project", id: p.id })}>
            <span className="font-semibold">{p.code} · {p.name}</span>
            <span className="text-xs tabular text-ink-2">{p.progress.done}/{p.progress.total} · {pct(p.progress.ratio)}</span>
          </button>
          {p.milestones.map((m) => (
            <div key={m.id} className="flex flex-col gap-1">
              <button type="button" className="flex items-center justify-between gap-2 text-left text-sm font-semibold" onClick={() => onOpen({ type: "milestone", id: m.id })}>
                <span className="truncate">{m.name}</span>
                <span className="text-xs tabular text-ink-2">{m.progress.done} of {m.progress.total}</span>
              </button>
              <div className="h-1.5 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-done" style={{ width: pct(m.progress.ratio) }} /></div>
              {m.flags.atRisk && <span className="text-xs font-semibold text-risk">At risk</span>}
            </div>
          ))}
        </section>
      ))}
      {keys.map((k) => (
        <section key={k} className="flex flex-col gap-2">
          <h3 className="group-title">{k === "none" ? "No due date" : `Week of ${fmtDate(k)}${k === weekStartMonday(today) ? " · this week" : ""}`}</h3>
          <ul className="flex flex-col gap-1">
            {groups.get(k)!.map(({ check, project, milestone }) => {
              const meta = STATUS[check.status];
              return (
                <li key={check.id}>
                  <button type="button" onClick={() => onOpen({ type: "check", id: check.id })} className="flex w-full items-start gap-3 rounded-input border border-line bg-surface px-3 py-2.5 text-left">
                    <meta.Icon size={15} className={`mt-0.5 shrink-0 ${meta.colour}`} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-semibold">{check.text}</span>
                      <span className="truncate text-xs text-ink-2">{project.code} · {milestone.name} · {meta.label}{check.ownerName ? ` · ${check.ownerName}` : ""}</span>
                    </span>
                    {check.effectiveDue && <span className="shrink-0 text-xs tabular text-ink-2">{fmtDate(check.effectiveDue)}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
