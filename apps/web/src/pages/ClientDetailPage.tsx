// One client: overview, projects, releases, requests, contacts, activity and internal notes.
// Everything here is scoped to the client in the URL and is team-only.
import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Archive, ArchiveRestore, FolderPlus, KeyRound, Pencil, UserPlus } from "lucide-react";
import { useClient, useReleases, useRequests, useWrite } from "../lib/api";
import { useScope } from "../lib/scope";
import { useSave } from "../lib/save";
import { fmtDate } from "../lib/format";
import { ClientFormDialog, PersonFormDialog } from "../components/Forms";
import { ProjectWizard } from "../components/ProjectWizard";
import { ActivityList, ClientMark, ClientStatusBadge, ConfirmDialog, EmptyState, ErrorState, KeyValue, PageTitle, ProgressBar, RoleBadge, Section, StatCard, Tabs } from "../components/kit";
import { Badge, Button, Skeleton } from "../components/ui";

type TabKey = "overview" | "projects" | "releases" | "requests" | "contacts" | "activity" | "notes";
const TABS: TabKey[] = ["overview", "projects", "releases", "requests", "contacts", "activity", "notes"];

export function ClientDetailPage() {
  const scope = useScope();
  const { id: rawId } = useParams();
  const id = Number(rawId);
  const [params, setParams] = useSearchParams();
  const tabParam = (params.get("tab") ?? "overview") as TabKey;
  const tab: TabKey = TABS.includes(tabParam) ? tabParam : "overview";
  const setTab = (t: TabKey) => setParams((p) => { const n = new URLSearchParams(p); n.set("tab", t); return n; }, { replace: true });

  const detail = useClient(Number.isFinite(id) ? id : null);
  const save = useSave();
  const write = useWrite();
  const [editing, setEditing] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);
  const [creatingLogin, setCreatingLogin] = useState(false);
  const [confirm, setConfirm] = useState<null | "archive" | "restore">(null);
  const releases = useReleases({ view: "team", clientId: Number.isFinite(id) ? id : null });
  const requests = useRequests(Number.isFinite(id) ? id : null);

  // "Add client" sends people here with ?next=new-project so the first project can start at once.
  useEffect(() => {
    if (params.get("next") === "new-project" && detail.data) {
      setCreatingProject(true);
      setParams((p) => { const n = new URLSearchParams(p); n.delete("next"); return n; }, { replace: true });
    }
  }, [params, detail.data, setParams]);

  if (!scope.isTeam) return <p className="p-6 text-sm text-ink-2">This page is for the team.</p>;
  if (!Number.isFinite(id)) return <p className="p-6 text-sm text-ink-2">That client was not found.</p>;

  if (detail.isError) {
    const message = (detail.error as Error).message;
    return (
      <div className="p-6">
        <ErrorState message={message} onRetry={() => void detail.refetch()} />
        <p className="mt-4 text-sm"><Link to="/clients" className="text-brand hover:underline">Back to clients</Link></p>
      </div>
    );
  }
  if (!detail.data) {
    return (
      <div className="flex flex-col gap-3 p-6" aria-busy="true">
        <Skeleton className="h-16 w-1/2" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  const { client, stats, projects, contacts, deadlines, activity, requests: reqCounts, releaseCount } = detail.data;
  const reqList = requests.data?.requests ?? [];
  const releaseList = releases.data?.releases ?? [];

  async function archiveToggle() {
    const archive = confirm === "archive";
    setConfirm(null);
    try {
      await save({ action: archive ? "archive" : "restore", type: "client", id }, archive ? "Client archived. Its projects are kept." : "Client restored");
    } catch {
      // Toast explained it.
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <PageTitle
        title={client.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-ink-2">{client.slug}</span>
            <ClientStatusBadge status={client.status} />
            {client.archived && <Badge tone="blocked">Archived</Badge>}
            <span className="text-ink-2">· Created {fmtDate(client.createdAt.slice(0, 10))}</span>
          </span>
        }
        actions={
          <>
            <ClientMark name={client.name} logoUrl={client.logoUrl} size="sm" />
            <Button onClick={() => setEditing(true)}><Pencil size={14} /> Edit</Button>
            <Button onClick={() => setCreatingProject(true)} disabled={client.archived}><FolderPlus size={14} /> New project</Button>
            <Button onClick={() => setCreatingLogin(true)}><UserPlus size={14} /> Add client login</Button>
            {client.archived ? (
              <Button onClick={() => setConfirm("restore")}><ArchiveRestore size={14} /> Restore</Button>
            ) : (
              <Button variant="danger" onClick={() => setConfirm("archive")}><Archive size={14} /> Archive</Button>
            )}
          </>
        }
      />

      <div className="flex-1 overflow-y-auto px-4 pb-10 pt-3 sm:px-6">
        <Tabs
          label="Client sections"
          value={tab}
          onChange={setTab}
          items={[
            { value: "overview", label: "Overview" },
            { value: "projects", label: "Projects", count: stats.projectCount },
            { value: "releases", label: "Releases", count: releaseCount },
            { value: "requests", label: "Requests", count: reqCounts.new },
            { value: "contacts", label: "Contacts / Users", count: contacts.length },
            { value: "activity", label: "Activity" },
            { value: "notes", label: "Internal notes" },
          ]}
        />

        <div className="mt-5" role="tabpanel">
          {tab === "overview" && (
            <div className="flex flex-col gap-5">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <StatCard label="Active projects" value={stats.activeProjects} />
                <StatCard label="Completed projects" value={stats.completedProjects} tone="done" />
                <StatCard label="Projects at risk" value={stats.atRiskProjects} tone={stats.atRiskProjects ? "risk" : "neutral"} />
                <StatCard label="Milestones" value={stats.milestones} />
                <StatCard label="Outstanding tasks" value={stats.outstandingTasks} />
                <StatCard label="Completed tasks" value={stats.completedTasks} tone="done" />
                <StatCard label="Requests waiting" value={reqCounts.new} tone={reqCounts.new ? "needs" : "neutral"} hint={`${reqCounts.accepted} accepted · ${reqCounts.declined} declined`} />
                <StatCard label="Overall progress" value={`${Math.round(stats.progress.ratio * 100)}%`} hint={`${stats.progress.done} of ${stats.progress.total} tasks`} />
              </div>
              <div className="grid gap-5 lg:grid-cols-2">
                <Section title="Upcoming deadlines" action={<span className="text-xs text-ink-2">Next 14 days, and late</span>}>
                  {deadlines.length === 0 ? (
                    <p className="text-sm text-ink-2">Nothing due in the next 14 days.</p>
                  ) : (
                    <ul className="flex flex-col divide-y divide-line">
                      {deadlines.map((d) => (
                        <li key={d.id} className="flex items-center gap-3 py-2 text-sm">
                          <div className="min-w-0 flex-1">
                            <Link to={`/tasks?open=${d.id}`} className="block truncate font-medium hover:text-brand">{d.text}</Link>
                            <span className="text-xs text-ink-2">{d.projectCode} · {d.milestoneName}{d.ownerName ? ` · ${d.ownerName}` : " · Unassigned"}</span>
                          </div>
                          <Badge tone={d.daysLeft !== null && d.daysLeft < 0 ? "risk" : "neutral"}>
                            {d.daysLeft === null ? "No date" : d.daysLeft < 0 ? `${-d.daysLeft} days late` : d.daysLeft === 0 ? "Due today" : `${d.daysLeft} days`}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                </Section>
                <Section title="Recent activity">
                  <ActivityList items={activity.slice(0, 8)} />
                </Section>
              </div>
              <Section title="Projects">
                <ProjectTable projects={projects} />
              </Section>
            </div>
          )}

          {tab === "projects" && (
            <div className="flex flex-col gap-4">
              <div className="flex justify-between gap-3">
                <p className="text-sm text-ink-2">Every project for {client.name}, including archived ones.</p>
                <Button variant="primary" onClick={() => setCreatingProject(true)} disabled={client.archived}><FolderPlus size={14} /> New project</Button>
              </div>
              {projects.length === 0 ? (
                <EmptyState title="No projects yet" body="Create the first project for this client. It opens straight away so you can add milestones and tasks." action={<Button variant="primary" onClick={() => setCreatingProject(true)}>New project</Button>} />
              ) : (
                <ProjectTable projects={projects} />
              )}
            </div>
          )}

          {tab === "releases" && (
            <div className="flex flex-col gap-3">
              {releases.isError && <ErrorState message={(releases.error as Error).message} />}
              {releaseList.length === 0 ? (
                <EmptyState title="Nothing has gone live yet" body="Releases recorded for this client appear here, with the environment and date." action={<Link to="/releases" className="text-sm font-semibold text-brand hover:underline">Open releases</Link>} />
              ) : (
                <ul className="flex flex-col divide-y divide-line rounded-card border border-line bg-surface">
                  {releaseList.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                      <span className="w-24 shrink-0 tabular text-ink-2">{fmtDate(r.releasedDate)}</span>
                      <span className="min-w-0 flex-1 font-medium">{r.title}</span>
                      <Badge tone={r.environment === "production" ? "done" : "neutral"}>{r.environment === "production" ? "Production" : "Staging"}</Badge>
                      {r.projectCode && <span className="font-semibold tracking-wide tabular text-xs text-ink-2">{r.projectCode}</span>}
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-sm"><Link to={`/releases?client=${id}`} className="text-brand hover:underline">Open the full release history</Link></p>
            </div>
          )}

          {tab === "requests" && (
            <div className="flex flex-col gap-3">
              {reqList.length === 0 ? (
                <EmptyState title="No requests yet" body="Requests from this client appear here. Accepting one turns it into a task." />
              ) : (
                <ul className="flex flex-col divide-y divide-line rounded-card border border-line bg-surface">
                  {reqList.map((r) => (
                    <li key={r.id} className="flex flex-col gap-1 px-4 py-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{r.what}</span>
                        <Badge tone={r.state === "new" ? "needs" : r.state === "accepted" ? "done" : "neutral"}>{r.state === "new" ? "New" : r.state === "accepted" ? "Accepted" : "Declined"}</Badge>
                      </div>
                      <span className="text-xs text-ink-2">Asked by {r.askedBy ?? "the client"} · {fmtDate(r.submittedDate)}{r.wantedProject ? ` · ${r.wantedProject}` : ""}</span>
                      {r.state === "declined" && r.declineReason && <span className="text-xs text-ink-2">Reason: {r.declineReason}</span>}
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-sm"><Link to="/requests" className="text-brand hover:underline">Work through the requests</Link></p>
            </div>
          )}

          {tab === "contacts" && (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-ink-2">People who sign in to see {client.name}'s roadmap. Each sees only this client.</p>
                <Button variant="primary" onClick={() => setCreatingLogin(true)}><KeyRound size={14} /> Add client login</Button>
              </div>
              {contacts.length === 0 ? (
                <EmptyState title="No client logins yet" body="Create a login so the client can see its roadmap and send requests." action={<Button variant="primary" onClick={() => setCreatingLogin(true)}>Add client login</Button>} />
              ) : (
                <ul className="flex flex-col divide-y divide-line rounded-card border border-line bg-surface">
                  {contacts.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                      <div className="min-w-0 flex-1">
                        <Link to={`/people?open=${c.id}`} className="font-medium hover:text-brand">{c.name}</Link>
                        <div className="truncate text-xs text-ink-2">{c.email}</div>
                      </div>
                      <RoleBadge role="client" />
                      {!c.active && <Badge tone="blocked">Off</Badge>}
                      {c.mustChangePassword && <Badge tone="neutral">Must change password</Badge>}
                      <span className="text-xs text-ink-2">{c.lastSeenAt ? `Last seen ${fmtDate(c.lastSeenAt.slice(0, 10))}` : "Never signed in"}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {tab === "activity" && (
            <Section title="Everything that changed for this client">
              <ActivityList items={activity} />
            </Section>
          )}

          {tab === "notes" && (
            <Section title="Internal notes" action={<Button size="sm" onClick={() => setEditing(true)}><Pencil size={13} /> Edit</Button>}>
              <div className="flex flex-col gap-4">
                <p className="text-sm text-ink-2">Only the team can see these. Clients never see them.</p>
                {client.internalNotes ? <p className="whitespace-pre-wrap text-sm">{client.internalNotes}</p> : <p className="text-sm text-ink-2">No notes yet.</p>}
                <KeyValue
                  items={[
                    { label: "Website", value: client.website ? <a href={client.website} target="_blank" rel="noreferrer noopener" className="text-brand hover:underline">{client.website}</a> : "Not set" },
                    { label: "Company description", value: client.description ?? "Not set" },
                    { label: "Primary contact", value: client.contactName ? `${client.contactName}${client.contactEmail ? ` · ${client.contactEmail}` : ""}${client.contactPhone ? ` · ${client.contactPhone}` : ""}` : "Not set" },
                  ]}
                />
              </div>
            </Section>
          )}
        </div>
      </div>

      <ClientFormDialog open={editing} onClose={() => setEditing(false)} client={client} />
      <PersonFormDialog open={creatingLogin} onClose={() => setCreatingLogin(false)} clients={[{ id, name: client.name }]} presetClientId={id} />
      <ProjectWizard open={creatingProject} onClose={() => setCreatingProject(false)} clientId={id} />
      <ConfirmDialog
        open={confirm !== null}
        title={confirm === "archive" ? `Archive ${client.name}?` : `Restore ${client.name}?`}
        body={
          confirm === "archive"
            ? "The client is hidden from the roadmap, and its people can no longer see it. Its projects, releases, requests and history are kept and can be restored."
            : "The client and its projects appear on the roadmap again, and its people can sign in to see them."
        }
        confirmLabel={confirm === "archive" ? "Archive client" : "Restore client"}
        tone={confirm === "archive" ? "danger" : "primary"}
        busy={write.isPending}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void archiveToggle()}
      />
    </div>
  );
}

type ProjectRow = { id: number; code: string; name: string; colour: string; archived: boolean; startDate: string | null; ourDate: string | null; clientDate: string | null; projectManagerName: string | null; progress: { done: number; total: number; ratio: number }; atRisk: boolean; completed: boolean };

function ProjectTable({ projects }: { projects: ProjectRow[] }) {
  if (projects.length === 0) return <p className="text-sm text-ink-2">No projects yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead className="text-xs font-semibold text-ink-2">
          <tr>
            <th scope="col" className="py-2 pr-3">Project</th>
            <th scope="col" className="py-2 pr-3">Manager</th>
            <th scope="col" className="py-2 pr-3">Our target</th>
            <th scope="col" className="py-2 pr-3">Client target</th>
            <th scope="col" className="w-40 py-2 pr-3">Progress</th>
            <th scope="col" className="py-2">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {projects.map((p) => (
            <tr key={p.id} className="hover:bg-raised">
              <td className="py-2.5 pr-3">
                <Link to={`/projects/${p.id}`} className="flex items-center gap-2 font-medium hover:text-brand">
                  <span className="font-semibold tracking-wide tabular text-xs text-ink-2">{p.code}</span> {p.name}
                </Link>
              </td>
              <td className="py-2.5 pr-3 text-ink-2">{p.projectManagerName ?? "Not set"}</td>
              <td className="py-2.5 pr-3 tabular">{p.ourDate ? fmtDate(p.ourDate) : "Not set"}</td>
              <td className="py-2.5 pr-3 tabular">{p.clientDate ? fmtDate(p.clientDate) : "Not set"}</td>
              <td className="py-2.5 pr-3"><ProgressBar ratio={p.progress.ratio} label={`${p.name} progress`} /></td>
              <td className="py-2.5">
                <span className="flex flex-wrap gap-1">
                  {p.archived && <Badge tone="blocked">Archived</Badge>}
                  {p.atRisk && <Badge tone="risk">At risk</Badge>}
                  {p.completed && <Badge tone="done">Complete</Badge>}
                  {!p.atRisk && !p.completed && !p.archived && <Badge tone="neutral">On track</Badge>}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
