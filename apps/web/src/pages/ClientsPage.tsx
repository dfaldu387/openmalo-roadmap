// Clients: every company, its projects and progress, with search, filters, sorting and paging.
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Plus, Search } from "lucide-react";
import { useClients } from "../lib/api";
import { useScope } from "../lib/scope";
import { plural } from "../lib/format";
import { CLIENT_STATUS_LABEL, type ClientStatus } from "../lib/types";
import { ClientFormDialog } from "../components/Forms";
import { ClientMark, ClientStatusBadge, EmptyState, ErrorState, Pagination, PageTitle, ProgressBar } from "../components/kit";
import { Button, Select, Skeleton } from "../components/ui";
import { cn } from "../lib/cn";

const PAGE_SIZE = 20;

export function ClientsPage() {
  const scope = useScope();
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [projects, setProjects] = useState<"any" | "none" | "with" | "multi">("any");
  const [archived, setArchived] = useState(false);
  const [sort, setSort] = useState("name");
  const [page, setPage] = useState(1);
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(() => params.get("new") === "1");
  useEffect(() => {
    if (params.get("new") === "1") setParams((p) => { const n = new URLSearchParams(p); n.delete("new"); return n; }, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Debounce search so typing does not fire a request for every letter.
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [text]);

  const list = useClients({
    q,
    status: status || undefined,
    archived,
    projects,
    sort,
    dir: sort === "name" ? "asc" : "desc",
    page,
    pageSize: PAGE_SIZE,
  });
  const data = list.data;

  if (!scope.isTeam) return <p className="p-6 text-sm text-ink-2">This page is for the team.</p>;

  const resetFilters = () => {
    setText("");
    setQ("");
    setStatus("");
    setProjects("any");
    setArchived(false);
    setSort("name");
    setPage(1);
  };
  const filtered = Boolean(q || status || projects !== "any" || archived);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageTitle
        title="Clients"
        tone="teal"
        subtitle={data ? `${plural(data.total, "client")}${archived ? " archived" : ""} · each has its own projects, people and releases` : undefined}
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus size={15} /> Add client
          </Button>
        }
      />

      <div className="no-print flex flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-2">
        <label className="relative">
          <span className="sr-only">Search clients</span>
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-2" aria-hidden="true" />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Search by name, short name or contact"
            className="h-8 w-72 rounded-input border border-line bg-canvas pl-8 pr-3 text-sm placeholder:text-muted"
          />
        </label>
        <Select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          {(Object.keys(CLIENT_STATUS_LABEL) as ClientStatus[]).map((s) => (
            <option key={s} value={s}>{CLIENT_STATUS_LABEL[s]}</option>
          ))}
        </Select>
        <Select aria-label="Projects" value={projects} onChange={(e) => { setProjects(e.target.value as typeof projects); setPage(1); }}>
          <option value="any">Any number of projects</option>
          <option value="none">No projects yet</option>
          <option value="with">At least 1 project</option>
          <option value="multi">3 or more projects</option>
        </Select>
        <Select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="name">Name</option>
          <option value="created">Date created</option>
          <option value="active">Active projects</option>
          <option value="atRisk">Projects at risk</option>
          <option value="progress">Progress</option>
          <option value="projects">Project count</option>
        </Select>
        <label className="flex items-center gap-2 text-sm text-ink-2">
          <input type="checkbox" className="size-4 accent-brand" checked={archived} onChange={(e) => { setArchived(e.target.checked); setPage(1); }} />
          Show archived
        </label>
        {filtered && (
          <Button size="sm" variant="ghost" onClick={resetFilters}>Clear filters</Button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {list.isError && <ErrorState message={(list.error as Error).message} onRetry={() => void list.refetch()} />}
        {!data && !list.isError && (
          <div className="flex flex-col gap-2" aria-busy="true">
            {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-14 w-full" />)}
          </div>
        )}
        {data && data.items.length === 0 && (
          <EmptyState
            title={filtered ? "No clients match these filters" : "No clients yet"}
            body={filtered ? "Try a different search or clear the filters." : "Add a client to start its roadmap. Each client has its own projects, people and releases."}
            action={filtered ? <Button onClick={resetFilters}>Clear filters</Button> : <Button variant="primary" onClick={() => setCreating(true)}><Plus size={15} /> Add client</Button>}
          />
        )}
        {data && data.items.length > 0 && (
          <div className="flex flex-col gap-3">
            <div className="overflow-x-auto rounded-card border border-line bg-surface">
              <table className="w-full min-w-[860px] text-left text-sm">
                <thead className="border-b border-line bg-raised/60 text-xs font-medium text-ink-2">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">Client</th>
                    <th scope="col" className="px-3 py-2.5">Primary contact</th>
                    <th scope="col" className="px-3 py-2.5 text-right">Active</th>
                    <th scope="col" className="px-3 py-2.5 text-right">Completed</th>
                    <th scope="col" className="px-3 py-2.5 text-right">At risk</th>
                    <th scope="col" className="w-48 px-3 py-2.5">Progress</th>
                    <th scope="col" className="px-3 py-2.5">Status</th>
                    <th scope="col" className="px-3 py-2.5">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.items.map((c) => (
                    <tr
                      key={c.id}
                      onClick={() => navigate(`/clients/${c.id}`)}
                      className="cursor-pointer hover:bg-raised focus-within:bg-raised"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <ClientMark name={c.name} logoUrl={c.logoUrl} size="sm" />
                          <div className="min-w-0">
                            <Link to={`/clients/${c.id}`} className="block truncate font-semibold text-ink hover:text-brand" onClick={(e) => e.stopPropagation()}>
                              {c.name}
                            </Link>
                            <span className="text-xs text-ink-2">{c.slug}{c.archived ? " · archived" : ""}</span>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="truncate">{c.contactName ?? <span className="text-ink-2">Not set</span>}</div>
                        <div className="truncate text-xs text-ink-2">{c.contactEmail ?? ""}</div>
                      </td>
                      <td className="px-3 py-3 text-right tabular">{c.activeProjects}</td>
                      <td className="px-3 py-3 text-right tabular">{c.completedProjects}</td>
                      <td className={cn("px-3 py-3 text-right tabular", c.atRiskProjects > 0 && "font-semibold text-risk")}>{c.atRiskProjects}</td>
                      <td className="px-3 py-3"><ProgressBar ratio={c.progress.ratio} label={`${c.name} progress`} /></td>
                      <td className="px-3 py-3"><ClientStatusBadge status={c.status} /></td>
                      <td className="px-3 py-3 text-ink-2 tabular">{new Date(c.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
            <p className="text-xs text-ink-2">Progress is done tasks over all counted tasks, using the same rules as the roadmap.</p>
          </div>
        )}
      </div>

      <ClientFormDialog
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={(id) => navigate(`/clients/${id}?tab=projects&next=new-project`)}
      />
    </div>
  );
}
