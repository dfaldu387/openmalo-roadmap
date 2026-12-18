import { useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { FileText, Monitor, Plus, Send } from "lucide-react";
import { useScope } from "../lib/scope";
import { useRequests, useRoadmap } from "../lib/api";
import { Button } from "./ui";
import { RequestDialog, NewItemDialog } from "./Dialogs";

/** Shared header: title, health line, buttons and the three tabs. Used by every roadmap tab. */
export function PageHeader({ title, health, children }: { title: string; health?: string; children?: ReactNode }) {
  const scope = useScope();
  const location = useLocation();
  const requests = useRequests(scope.activeClientId);
  const [requestOpen, setRequestOpen] = useState(false);
  const [projectOpen, setProjectOpen] = useState(false);
  const roadmap = useRoadmap({ view: scope.view, clientId: scope.activeClientId });
  const projects = (roadmap.data?.projects ?? []).filter((p) => !p.archived).map((p) => ({ id: p.id, code: p.code, name: p.name }));
  const clientQuery = scope.activeClientId ? `?client=${scope.activeClientId}` : "";
  const clientView = scope.view === "client";
  const newCount = requests.data?.newCount ?? 0;

  const tabs = [
    { to: "/roadmap", label: "Timeline" },
    { to: "/releases", label: "Releases" },
    { to: "/requests", label: `Requests (${newCount})` },
  ];

  return (
    <div className="no-print border-b border-line bg-surface px-4 pt-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="page-title truncate">{title}</h1>
          {health && <p className="mt-0.5 text-sm text-ink-2">{health}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setRequestOpen(true)}>
            <Send size={15} /> Request an item
          </Button>
          {scope.isTeam && !clientView && (
            <Button variant="secondary" onClick={() => setProjectOpen(true)}>
              <Plus size={15} /> New project
            </Button>
          )}
          <Link to={`/present${clientQuery}`} className="inline-flex h-9 items-center gap-2 rounded-input border border-line bg-surface px-3.5 text-sm font-semibold hover:bg-raised">
            <Monitor size={15} /> Present
          </Link>
          <Link to={`/report${clientQuery}`} className="inline-flex h-9 items-center gap-2 rounded-input border border-line bg-surface px-3.5 text-sm font-semibold hover:bg-raised">
            <FileText size={15} /> Weekly report
          </Link>
        </div>
      </div>
      <nav aria-label="Sections" className="-mb-px mt-3 flex gap-5 overflow-x-auto">
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={`${t.to}${location.search}`}
            className={({ isActive }) =>
              `whitespace-nowrap border-b-2 pb-2.5 text-sm font-semibold ${isActive ? "border-brand text-ink" : "border-transparent text-ink-2 hover:text-ink"}`
            }
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
      {children}

      <RequestDialog
        open={requestOpen}
        onClose={() => setRequestOpen(false)}
        projects={projects}
        clientId={scope.activeClientId}
        askedBy={scope.me.name}
      />
      <NewItemDialog kind="project" open={projectOpen} parentId={null} clientId={scope.activeClientId} onClose={() => setProjectOpen(false)} />
    </div>
  );
}
