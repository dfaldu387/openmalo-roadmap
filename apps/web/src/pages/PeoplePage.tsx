// People: everyone who can sign in. Admins add and change people; team members can see the list.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { KeyRound, Pencil, Plus, Power, Search, UserRound } from "lucide-react";
import { ApiError, useClients, usePeople, usePerson, useWrite } from "../lib/api";
import { useScope } from "../lib/scope";
import { useSave } from "../lib/save";
import { generateTemporaryPassword } from "../lib/passwords";
import { fmtDate } from "../lib/format";
import { PersonFormDialog } from "../components/Forms";
import { ActivityList, ConfirmDialog, EmptyState, ErrorState, Initials, KeyValue, PageTitle, RoleBadge, Section } from "../components/kit";
import { Badge, Button, Dialog, Field, Input, Select, Sheet, Skeleton } from "../components/ui";
import type { PersonListItem, Role } from "../lib/types";

type RoleFilter = "" | Role;

export function PeoplePage() {
  const scope = useScope();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [role, setRole] = useState<RoleFilter>("");
  const [status, setStatus] = useState<"" | "active" | "inactive">("");
  const [openId, setOpenId] = useState<number | null>(null);
  const [editing, setEditing] = useState<PersonListItem | null>(null);
  const [adding, setAdding] = useState(false);
  const [toggling, setToggling] = useState<PersonListItem | null>(null);
  const [resetting, setResetting] = useState<PersonListItem | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);

  const people = usePeople({ q: q || undefined, role: role || undefined, status: status || undefined });
  const clients = useClients({ pageSize: 100, sort: "name", dir: "asc" });
  const save = useSave();
  const write = useWrite();
  const clientOptions = (clients.data?.items ?? []).map((c) => ({ id: c.id, name: c.name }));

  if (!scope.isTeam) return <p className="p-6 text-sm text-ink-2">This page is for the team.</p>;

  const isAdmin = scope.me.role === "admin";
  const items = people.data?.items ?? [];

  async function toggleActive() {
    const p = toggling;
    if (!p) return;
    setToggling(null);
    try {
      await save({ action: p.active ? "archive" : "restore", type: "user", id: p.id }, p.active ? "Access turned off" : "Access turned on");
    } catch {
      // Toast explained it.
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageTitle
        title="People"
        tone="red"
        subtitle={people.data ? `${items.length} ${items.length === 1 ? "person" : "people"} shown` : undefined}
        actions={
          isAdmin ? (
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus size={15} /> Add person
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-2">
        <label className="relative">
          <span className="sr-only">Search people</span>
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-2" aria-hidden="true" />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Search by name or email"
            className="h-8 w-64 rounded-input border border-line bg-canvas pl-8 pr-3 text-sm placeholder:text-muted"
          />
        </label>
        <Select aria-label="Access" value={role} onChange={(e) => setRole(e.target.value as RoleFilter)}>
          <option value="">All access levels</option>
          <option value="admin">Admins</option>
          <option value="manager">Managers</option>
          <option value="team">Team members</option>
          <option value="client">Client logins</option>
        </Select>
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
          <option value="">Active and off</option>
          <option value="active">Active only</option>
          <option value="inactive">Off only</option>
        </Select>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {people.isError && <ErrorState message={(people.error as Error).message} onRetry={() => void people.refetch()} />}
        {!people.data && !people.isError && (
          <div className="flex flex-col gap-2" aria-busy="true">
            {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-14 w-full" />)}
          </div>
        )}
        {people.data && items.length === 0 && (
          <EmptyState
            title={q || role || status ? "No one matches these filters" : "No people yet"}
            body="Add team members and client logins here. Each new person gets a temporary password to change at first sign-in."
            action={isAdmin && !(q || role || status) ? <Button variant="primary" onClick={() => setAdding(true)}>Add person</Button> : undefined}
          />
        )}
        {items.length > 0 && (
          <div className="overflow-x-auto rounded-card border border-line bg-surface">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-line text-xs font-semibold text-ink-2">
                <tr>
                  <th scope="col" className="px-4 py-2.5">Person</th>
                  <th scope="col" className="px-3 py-2.5">Access</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Open tasks</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Projects</th>
                  <th scope="col" className="px-3 py-2.5">Last seen</th>
                  <th scope="col" className="px-3 py-2.5">Status</th>
                  {isAdmin && <th scope="col" className="px-3 py-2.5"><span className="sr-only">Actions</span></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {items.map((p) => (
                  <tr key={p.id} className="hover:bg-raised">
                    <td className="px-4 py-2.5">
                      <button type="button" onClick={() => setOpenId(p.id)} className="flex items-center gap-3 text-left">
                        <Initials name={p.name} />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold hover:text-brand">{p.name}</span>
                          <span className="block truncate text-xs text-ink-2">{p.email}{p.clientName ? ` · ${p.clientName}` : ""}</span>
                        </span>
                      </button>
                    </td>
                    <td className="px-3 py-2.5"><RoleBadge role={p.role} /></td>
                    <td className="px-3 py-2.5 text-right tabular">{p.openTasks}</td>
                    <td className="px-3 py-2.5 text-right tabular">{p.projectCount}</td>
                    <td className="px-3 py-2.5 text-ink-2 tabular">{p.lastSeenAt ? fmtDate(p.lastSeenAt.slice(0, 10)) : "Never"}</td>
                    <td className="px-3 py-2.5">
                      <span className="flex flex-wrap gap-1">
                        {p.active ? <Badge tone="done">Active</Badge> : <Badge tone="blocked">Off</Badge>}
                        {p.mustChangePassword && <Badge tone="neutral">Temporary password</Badge>}
                      </span>
                    </td>
                    {isAdmin && (
                      <td className="px-3 py-2.5">
                        <div className="flex justify-end gap-1">
                          <Button size="icon" variant="ghost" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p)}><Pencil size={14} /></Button>
                          <Button size="icon" variant="ghost" aria-label={`Set a temporary password for ${p.name}`} onClick={() => setResetting(p)} disabled={p.id === scope.me.id}><KeyRound size={14} /></Button>
                          <Button size="icon" variant="ghost" aria-label={p.active ? `Turn off access for ${p.name}` : `Turn on access for ${p.name}`} onClick={() => setToggling(p)} disabled={p.id === scope.me.id}><Power size={14} /></Button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {isAdmin && (
        <>
          <PersonFormDialog open={adding} onClose={() => setAdding(false)} clients={clientOptions} />
          <PersonFormDialog open={editing !== null} onClose={() => setEditing(null)} person={editing} clients={clientOptions} />
          <ResetPasswordDialog person={resetting} onClose={() => setResetting(null)} />
        </>
      )}
      <ConfirmDialog
        open={toggling !== null}
        title={toggling?.active ? `Turn off access for ${toggling.name}?` : `Turn on access for ${toggling?.name ?? ""}?`}
        body={
          toggling?.active
            ? "They are signed out straight away and cannot sign in until access is turned back on. Their history and tasks are kept."
            : "They can sign in again with their existing password."
        }
        confirmLabel={toggling?.active ? "Turn off access" : "Turn on access"}
        tone={toggling?.active ? "danger" : "primary"}
        busy={write.isPending}
        onCancel={() => setToggling(null)}
        onConfirm={() => void toggleActive()}
      />
      <PersonSheet id={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}

function ResetPasswordDialog({ person, onClose }: { person: PersonListItem | null; onClose: () => void }) {
  const save = useSave();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [lastKey, setLastKey] = useState<number | null>(null);
  if ((person?.id ?? null) !== lastKey) {
    setLastKey(person?.id ?? null);
    setPassword(generateTemporaryPassword(16));
    setError(null);
    setDone(false);
  }
  if (!person) return null;

  async function submit() {
    if (password.length < 12) return setError("Use at least 12 characters.");
    setBusy(true);
    setError(null);
    try {
      await save({ action: "user.reset_password", type: "user", id: person!.id, data: { temporaryPassword: password } }, "Temporary password set");
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The password was not set. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open title={done ? "Temporary password set" : `Set a temporary password for ${person.name}`} onClose={onClose}>
      {done ? (
        <div className="flex flex-col gap-4 text-sm">
          <p>All of {person.name}'s sessions have been signed out. They must choose a new password at their next sign-in. Share this once, securely:</p>
          <code className="select-all break-all rounded-input border border-line bg-raised px-3 py-2 font-mono text-base">{password}</code>
          <div className="flex justify-end"><Button variant="primary" onClick={onClose}>Done</Button></div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-ink-2">Their current sessions end straight away. They must choose their own password the next time they sign in.</p>
          <Field label="Temporary password" error={error}>
            <div className="flex gap-2">
              <Input value={password} onChange={(e) => setPassword(e.target.value)} className="font-mono" aria-label="Temporary password" />
              <Button onClick={() => setPassword(generateTemporaryPassword(16))}>Generate</Button>
            </div>
          </Field>
          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="danger" onClick={() => void submit()} disabled={busy}>{busy ? "Setting…" : "Set temporary password"}</Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function PersonSheet({ id, onClose }: { id: number | null; onClose: () => void }) {
  const detail = usePerson(id);
  const d = detail.data;
  return (
    <Sheet open={id !== null} onClose={onClose} title={d?.user.name ?? "Person"}>
      {detail.isError && <ErrorState message={(detail.error as Error).message} />}
      {!d && !detail.isError && <Skeleton className="h-40 w-full" />}
      {d && (
        <div className="flex flex-col gap-5 text-sm">
          <div className="flex items-center gap-3">
            <UserRound size={18} className="text-ink-2" aria-hidden="true" />
            <RoleBadge role={d.user.role} />
            {!d.user.active && <Badge tone="blocked">Off</Badge>}
          </div>
          <KeyValue
            items={[
              { label: "Email", value: d.user.email },
              { label: "Client", value: d.user.clientName ?? "Team (all clients)" },
              { label: "Last seen", value: d.user.lastSeenAt ? fmtDate(d.user.lastSeenAt.slice(0, 10)) : "Never" },
              { label: "Tasks done", value: d.doneTaskCount },
            ]}
          />
          <Section title={`Projects (${d.projects.length})`}>
            {d.projects.length === 0 ? (
              <p className="text-ink-2">Not on any project yet.</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {d.projects.map((p) => (
                  <li key={p.id}>
                    <Link to={`/projects/${p.id}`} className="hover:text-brand">
                      <span className="font-semibold tracking-wide tabular text-xs text-ink-2">{p.code}</span> {p.name} <span className="text-ink-2">· {p.clientName}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title={`Open tasks (${d.openTasks.length})`}>
            {d.openTasks.length === 0 ? (
              <p className="text-ink-2">Nothing open.</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {d.openTasks.slice(0, 12).map((t) => (
                  <li key={t.id}>
                    <Link to={`/tasks?open=${t.id}`} className="hover:text-brand">{t.text}</Link>
                    <span className="block text-xs text-ink-2">{t.projectCode} · {t.dueDate ? `due ${fmtDate(t.dueDate)}` : "no due date"}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Recent activity">
            <ActivityList items={d.activity.slice(0, 15)} />
          </Section>
        </div>
      )}
    </Sheet>
  );
}
