import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useRoadmap } from "../lib/api";
import { useScope } from "../lib/scope";
import { pct } from "../lib/format";
import { STATUS, fmtDate } from "../lib/format";
import { PROJECT_HEX } from "../components/Gantt";
import type { ProjectModel } from "../lib/types";
import { Button } from "../components/ui";
import { projectHex } from "../lib/colours";

/** Full-screen presentation: overview, then one slide per project. Arrow keys move, Esc leaves. */
export function PresentPage() {
  const scope = useScope();
  const [params] = useSearchParams();
  const roadmap = useRoadmap({ view: scope.view, clientId: scope.activeClientId });
  const projects = (roadmap.data?.projects ?? []).filter((p) => !p.archived && p.code !== "REQ");
  const [index, setIndex] = useState(0); // 0 = overview, 1..n = project slides
  const total = projects.length;
  const exit = `/roadmap${params.get("client") ? `?client=${params.get("client")}` : ""}`;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") window.location.assign(exit);
      if (e.key === "ArrowRight" || e.key === " " || e.key === "PageDown") setIndex((i) => Math.min(i + 1, total));
      if (e.key === "ArrowLeft" || e.key === "PageUp") setIndex((i) => Math.max(i - 1, 0));
      if (e.key === "Home") setIndex(0);
      if (e.key === "End") setIndex(total);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [total, exit]);

  if (!roadmap.data) return <div className="grid min-h-screen place-items-center text-ink-2">Loading…</div>;

  const current: ProjectModel | null = index > 0 ? projects[index - 1] ?? null : null;
  return (
    <div className="flex min-h-screen flex-col bg-canvas p-6 sm:p-12">
      <div className="no-print mb-6 flex items-center justify-between text-sm text-ink-2">
        <span>{index === 0 ? "Overview" : `${index} of ${total}`} · Arrow keys to move · Esc to leave</span>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => setIndex((i) => Math.max(i - 1, 0))} disabled={index === 0}>Previous</Button>
          <Button size="sm" onClick={() => setIndex((i) => Math.min(i + 1, total))} disabled={index === total}>Next</Button>
          <Link to={exit} className="inline-flex h-8 items-center rounded-input border border-line px-3 text-sm hover:bg-raised">Exit</Link>
        </div>
      </div>

      {index === 0 && (
        <section className="flex flex-1 flex-col gap-8">
          <div>
            <p className="text-sm text-ink-2">{roadmap.data.client?.name ?? "All clients"}</p>
            <h1 className="display-title">Where things stand</h1>
            <p className="mt-2 text-md text-ink-2">{roadmap.data.health}</p>
          </div>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Overall" value={pct(roadmap.data.summary.checks.progress)} />
            <Stat label="Needs your input" value={String(roadmap.data.summary.needsClient.count)} />
            <Stat label="Due in 14 days" value={String(roadmap.data.summary.checks.dueSoon)} />
            <Stat label="Done this week" value={String(roadmap.data.summary.checks.doneThisWeek)} />
          </div>
          <ul className="grid gap-3 md:grid-cols-2">
            {projects.map((p, i) => (
              <li key={p.id}>
                <button type="button" onClick={() => setIndex(i + 1)} className="flex w-full items-center gap-4 rounded-card border border-line bg-surface p-4 text-left hover:bg-raised" style={{ borderLeft: `4px solid ${projectHex(p.colour)}` }}>
                  <span className="flex-1">
                    <span className="block font-semibold">{p.name}</span>
                    <span className="text-sm text-ink-2">{p.progress.done} of {p.progress.total} done</span>
                  </span>
                  <span className="text-kpi font-semibold tabular tracking-tight">{pct(p.progress.ratio)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {current && (
        <section className="flex flex-1 flex-col gap-6">
          <div>
            <p className="font-semibold tracking-wide tabular text-sm text-ink-2">{current.code}</p>
            <h1 className="display-title">{current.name}</h1>
            {current.subtitle && <p className="mt-1 text-md text-ink-2">{current.subtitle}</p>}
          </div>
          <div className="h-3 overflow-hidden rounded-full bg-raised"><div className="h-full bg-done" style={{ width: pct(current.progress.ratio) }} /></div>
          {current.milestones.map((m) => (
            <div key={m.id} className="rounded-card border border-line bg-surface p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="section-title">{m.name}</h2>
                <span className="text-sm text-ink-2">{m.clientDate ? `Client date ${fmtDate(m.clientDate)}` : ""}{m.ourDate ? ` · our date ${fmtDate(m.ourDate)}` : ""}</span>
              </div>
              <ul className="mt-3 grid gap-1.5">
                {m.checks.map((c) => {
                  const meta = STATUS[c.status];
                  return (
                    <li key={c.id} className="flex items-center gap-2 text-base">
                      <meta.Icon size={16} className={meta.colour} />
                      <span className="flex-1">{c.text}</span>
                      <span className="text-sm text-ink-2">{meta.label}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-card border border-line bg-surface p-5">
      <p className="text-sm text-ink-2">{label}</p>
      <p className="text-kpi font-semibold tabular tracking-tight">{value}</p>
    </div>
  );
}
