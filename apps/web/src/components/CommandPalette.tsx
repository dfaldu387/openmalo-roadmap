import { useMemo, useState, useEffect, useRef, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useRoadmap, useSearch } from "../lib/api";
import { useScope } from "../lib/scope";
import { Dialog, Input } from "./ui";
import { STATUS } from "../lib/format";

interface Item {
  id: string;
  label: string;
  hint: string;
  run: () => void;
}

/** Jump to any page, project, milestone, task, client or person, or start something new. Ctrl/Cmd+K opens it. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const scope = useScope();
  const navigate = useNavigate();
  const roadmap = useRoadmap({ view: scope.view, clientId: scope.activeClientId });
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const trimmed = query.trim();
  // Live search only once there is something worth searching for.
  const search = useSearch(open && trimmed.length >= 2 ? trimmed : "");

  const items = useMemo<Item[]>(() => {
    const go = (path: string) => () => {
      navigate(path);
      onClose();
    };
    const clientQ = scope.activeClientId ? `client=${scope.activeClientId}` : "";
    const withQ = (path: string, extra = "") => {
      const parts = [extra, clientQ].filter(Boolean).join("&");
      return parts ? `${path}?${parts}` : path;
    };
    const pages: Item[] = [
      { id: "g-roadmap", label: "Go to roadmap", hint: "Page", run: go(withQ("/roadmap")) },
      { id: "g-projects", label: "Go to projects", hint: "Page", run: go(withQ("/projects")) },
      { id: "g-tasks", label: "Go to tasks", hint: "Page", run: go(withQ("/tasks")) },
      { id: "g-releases", label: "Go to releases", hint: "Page", run: go(withQ("/releases")) },
      { id: "g-requests", label: "Go to requests", hint: "Page", run: go("/requests") },
      { id: "g-report", label: "Open weekly report", hint: "Page", run: go(withQ("/report")) },
      { id: "g-present", label: "Present this roadmap", hint: "Page", run: go(withQ("/present")) },
      ...(scope.isTeam
        ? [
            { id: "g-clients", label: "Go to clients", hint: "Page", run: go("/clients") },
            { id: "g-people", label: "Go to people", hint: "Page", run: go("/people") },
            { id: "n-client", label: "New client", hint: "Create", run: go("/clients?new=1") },
            { id: "n-project", label: "New project", hint: "Create", run: go(withQ("/projects", "new=1")) },
            { id: "n-task", label: "New task", hint: "Create", run: go(withQ("/tasks", "new=1")) },
          ]
        : []),
      { id: "g-settings", label: "Open settings", hint: "Page", run: go("/settings") },
      { id: "a-today", label: "Go to today", hint: "Action", run: () => { window.dispatchEvent(new Event("roadmap:today")); navigate("/roadmap"); onClose(); } },
    ];

    const clientItems: Item[] = (roadmap.data?.clients ?? []).map((c) => ({
      id: `c-${c.id}`,
      label: c.name,
      hint: "Client",
      run: () => { scope.setClientId(c.id); onClose(); },
    }));
    const projectItems: Item[] = [];
    const milestoneItems: Item[] = [];
    const checkItems: Item[] = [];
    for (const p of roadmap.data?.projects ?? []) {
      projectItems.push({ id: `p-${p.id}`, label: `${p.code} · ${p.name}`, hint: "Project", run: go(`/projects/${p.id}`) });
      for (const m of p.milestones) {
        milestoneItems.push({ id: `m-${m.id}`, label: m.name, hint: `Milestone · ${p.code}`, run: () => { window.dispatchEvent(new CustomEvent("roadmap:open", { detail: { type: "milestone", id: m.id } })); navigate("/roadmap"); onClose(); } });
        for (const c of m.checks) {
          checkItems.push({ id: `k-${c.id}`, label: c.text, hint: `${STATUS[c.status].label} · ${p.code}`, run: go(`/tasks?open=${c.id}`) });
        }
      }
    }

    const results: Item[] = (search.data?.results ?? []).map((r) => ({
      id: `s-${r.type}-${r.id}`,
      label: r.label,
      hint: `${r.sublabel ? `${r.sublabel} · ` : ""}${r.type}`,
      run: go(r.href),
    }));

    return [...results, ...pages, ...projectItems, ...milestoneItems, ...checkItems, ...clientItems];
  }, [roadmap.data, search.data, scope, navigate, onClose]);

  const q = trimmed.toLowerCase();
  const shown = (q ? items.filter((i) => i.id.startsWith("s-") || `${i.label} ${i.hint}`.toLowerCase().includes(q)) : items).slice(0, 40);

  function onKey(e: KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setIndex((i) => Math.min(i + 1, shown.length - 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setIndex((i) => Math.max(i - 1, 0)); }
    if (e.key === "Enter" && shown[index]) { e.preventDefault(); shown[index]!.run(); }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Search or run a command" width="max-w-xl">
      <Input
        ref={inputRef}
        placeholder="Search clients, projects, tasks, people, or type a command"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setIndex(0); }}
        onKeyDown={onKey}
        role="combobox"
        aria-expanded="true"
        aria-controls="palette-list"
        aria-activedescendant={shown[index] ? `pal-${shown[index]!.id}` : undefined}
      />
      {trimmed.length >= 2 && search.isFetching && <p className="mt-2 text-xs text-ink-2">Searching…</p>}
      <ul id="palette-list" role="listbox" className="mt-3 max-h-80 overflow-y-auto">
        {shown.length === 0 && <li className="px-2 py-6 text-center text-sm text-ink-2">Nothing matches “{query}”.</li>}
        {shown.map((item, i) => (
          <li key={item.id} id={`pal-${item.id}`} role="option" aria-selected={i === index}>
            <button type="button" onMouseEnter={() => setIndex(i)} onClick={item.run} className={`flex w-full items-center justify-between gap-3 rounded-input px-3 py-2 text-left text-sm ${i === index ? "bg-raised" : ""}`}>
              <span className="truncate">{item.label}</span>
              <span className="shrink-0 truncate text-xs text-ink-2">{item.hint}</span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
