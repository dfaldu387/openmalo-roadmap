// Create and edit forms for clients, people, milestones, tasks and links.
// Each form validates in the browser, shows problems in words, and sends the same
// write actions the rest of the app uses. The server repeats every check.
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { requiresDateReason, PROJECT_COLOURS } from "@roadmap/shared";
import { Copy, RefreshCw, Trash2 } from "lucide-react";
import { useSave } from "../lib/save";
import { useRoadmap, usePeople } from "../lib/api";
import { generateTemporaryPassword } from "../lib/passwords";
import {
  hasErrors,
  validateClient,
  validateTask,
  validateUser,
  type ClientForm,
  type Errors,
  type TaskForm,
  type UserForm,
} from "../lib/validation";
import { CLIENT_STATUS_LABEL, PRIORITY_LABEL, type ClientRecord, type ClientStatus, type LinkModel, type PersonListItem, type TaskItem, type TaskPriority, type Status, type MilestoneModel } from "../lib/types";
import { Button, Dialog, DatePicker, Field, Input, Select, Textarea } from "./ui";
import { ConfirmDialog } from "./kit";
import { STATUS_ORDER, STATUS } from "../lib/format";
import { PROJECT_HEX } from "./Gantt";
import { cn } from "../lib/cn";
import { projectHex } from "../lib/colours";

const inputError = (e: string | undefined) => (e ? "border-risk" : "");

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

export function ClientFormDialog({
  open,
  onClose,
  client,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  client?: ClientRecord | null;
  onSaved?: (id: number) => void;
}) {
  const editing = !!client;
  const save = useSave();
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<ClientForm>(() => toClientForm(client));
  const [errors, setErrors] = useState<Errors<ClientForm>>({});
  const [slugTouched, setSlugTouched] = useState(editing);

  // Reset when the dialog opens for a different client.
  const key = `${open}-${client?.id ?? "new"}`;
  const [lastKey, setLastKey] = useState(key);
  if (key !== lastKey) {
    setLastKey(key);
    setForm(toClientForm(client));
    setErrors({});
    setSlugTouched(editing);
  }

  const set = <K extends keyof ClientForm>(k: K, v: ClientForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found = validateClient(form);
    setErrors(found);
    if (hasErrors(found)) return;
    setBusy(true);
    try {
      if (editing && client) {
        const changes = diffClient(client, form);
        if (Object.keys(changes).length === 0) {
          onClose();
          return;
        }
        await save({ action: "update", type: "client", id: client.id, data: changes }, "Client saved");
        onClose();
      } else {
        const res = await save({ action: "create", type: "client", data: compactClient(form) }, "Client added");
        onClose();
        if (res.id) onSaved?.(res.id);
      }
    } catch {
      // The toast already said why.
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} title={editing ? "Edit client" : "Add client"} onClose={onClose} width="max-w-2xl">
      <form onSubmit={submit} noValidate className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto pr-1">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Company name" error={errors.name}>
            <Input
              value={form.name}
              className={inputError(errors.name)}
              onChange={(e) => {
                const name = e.target.value;
                set("name", name);
                if (!slugTouched && !editing) set("slug", slugFromName(name));
              }}
              autoFocus
            />
          </Field>
          <Field label="Short name (used in links)" error={errors.slug} hint="Lowercase letters, numbers and hyphens. It cannot be changed once people rely on it.">
            <Input
              value={form.slug}
              className={inputError(errors.slug)}
              onChange={(e) => {
                setSlugTouched(true);
                set("slug", e.target.value.toLowerCase());
              }}
            />
          </Field>
          <Field label="Status">
            <Select value={form.status} onChange={(e) => set("status", e.target.value)} aria-label="Client status">
              {(Object.keys(CLIENT_STATUS_LABEL) as ClientStatus[]).map((s) => (
                <option key={s} value={s}>{CLIENT_STATUS_LABEL[s]}</option>
              ))}
            </Select>
          </Field>
          <Field label="Logo link (optional)" error={errors.logoUrl} hint="Shown instead of initials when set.">
            <Input value={form.logoUrl} className={inputError(errors.logoUrl)} onChange={(e) => set("logoUrl", e.target.value)} placeholder="https://" />
          </Field>
          <Field label="Primary contact name">
            <Input value={form.contactName} onChange={(e) => set("contactName", e.target.value)} />
          </Field>
          <Field label="Contact email" error={errors.contactEmail}>
            <Input type="email" value={form.contactEmail} className={inputError(errors.contactEmail)} onChange={(e) => set("contactEmail", e.target.value)} />
          </Field>
          <Field label="Contact phone" error={errors.contactPhone}>
            <Input value={form.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} />
          </Field>
          <Field label="Website" error={errors.website}>
            <Input value={form.website} className={inputError(errors.website)} onChange={(e) => set("website", e.target.value)} placeholder="https://" />
          </Field>
        </div>
        <Field label="Company description">
          <Textarea value={form.description} onChange={(e) => set("description", e.target.value)} rows={3} />
        </Field>
        <Field label="Internal notes" hint="Only the team can see these. Clients never see them.">
          <Textarea value={form.internalNotes} onChange={(e) => set("internalNotes", e.target.value)} rows={3} />
        </Field>
        <div className="sticky bottom-0 -mx-1 flex justify-end gap-2 border-t border-line bg-surface px-1 pt-3">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : editing ? "Save changes" : "Add client"}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function toClientForm(c?: ClientRecord | null): ClientForm {
  return {
    name: c?.name ?? "",
    slug: c?.slug ?? "",
    status: c?.status ?? "active",
    contactName: c?.contactName ?? "",
    contactEmail: c?.contactEmail ?? "",
    contactPhone: c?.contactPhone ?? "",
    website: c?.website ?? "",
    logoUrl: c?.logoUrl ?? "",
    description: c?.description ?? "",
    internalNotes: c?.internalNotes ?? "",
  };
}

function slugFromName(name: string) {
  return name.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

function compactClient(f: ClientForm): Record<string, unknown> {
  const out: Record<string, unknown> = { name: f.name.trim(), slug: f.slug.trim(), status: f.status };
  const optional: Array<keyof ClientForm> = ["contactName", "contactEmail", "contactPhone", "website", "logoUrl", "description", "internalNotes"];
  for (const k of optional) if (f[k].trim()) out[k] = f[k].trim();
  return out;
}

function diffClient(c: ClientRecord, f: ClientForm): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const map: Array<[keyof ClientForm, keyof ClientRecord]> = [
    ["name", "name"], ["slug", "slug"], ["status", "status"], ["contactName", "contactName"], ["contactEmail", "contactEmail"],
    ["contactPhone", "contactPhone"], ["website", "website"], ["logoUrl", "logoUrl"], ["description", "description"], ["internalNotes", "internalNotes"],
  ];
  for (const [formKey, recordKey] of map) {
    const next = f[formKey].trim();
    const before = (c[recordKey] as string | null) ?? "";
    if (next !== before) out[formKey] = next;
  }
  return out;
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

export function PersonFormDialog({
  open,
  onClose,
  person,
  clients,
  presetClientId,
}: {
  open: boolean;
  onClose: () => void;
  person?: PersonListItem | null;
  clients: Array<{ id: number; name: string }>;
  /** Opens as a client login for this client, e.g. from the client's own page. */
  presetClientId?: number | null;
}) {
  const editing = !!person;
  const save = useSave();
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ name: string; email: string; password: string } | null>(null);
  const [form, setForm] = useState<UserForm>(() => toUserForm(person, presetClientId));
  const [errors, setErrors] = useState<Errors<UserForm>>({});
  const key = `${open}-${person?.id ?? "new"}`;
  const [lastKey, setLastKey] = useState(key);
  if (key !== lastKey) {
    setLastKey(key);
    setForm(toUserForm(person, presetClientId));
    setErrors({});
    setCreated(null);
  }
  const set = <K extends keyof UserForm>(k: K, v: UserForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found = validateUser(form, editing ? "edit" : "create");
    setErrors(found);
    if (hasErrors(found)) return;
    setBusy(true);
    try {
      if (editing && person) {
        const data: Record<string, unknown> = {};
        if (form.name.trim() !== person.name) data.name = form.name.trim();
        if (form.role !== person.role) data.role = form.role;
        const clientId = form.role === "client" ? Number(form.clientId) : null;
        if (clientId !== person.clientId) data.clientId = clientId;
        if (Object.keys(data).length === 0) return onClose();
        await save({ action: "update", type: "user", id: person.id, data }, "Person saved");
        onClose();
      } else {
        const data: Record<string, unknown> = {
          name: form.name.trim(),
          email: form.email.trim().toLowerCase(),
          role: form.role,
          temporaryPassword: form.temporaryPassword,
        };
        if (form.role === "client") data.clientId = Number(form.clientId);
        await save({ action: "create", type: "user", data }, "Person added. Share the temporary password once.");
        setCreated({ name: data.name as string, email: data.email as string, password: form.temporaryPassword });
      }
    } catch {
      // The toast already said why.
    } finally {
      setBusy(false);
    }
  }

  if (created) {
    return (
      <Dialog open={open} title="Temporary password" onClose={onClose}>
        <div className="flex flex-col gap-4 text-sm">
          <p>
            {created.name} signs in as <span className="font-semibold">{created.email}</span> with this temporary password. They must choose a new one at first sign-in.
          </p>
          <code className="select-all break-all rounded-input border border-line bg-raised px-3 py-2 font-mono text-base">{created.password}</code>
          <p className="text-ink-2">It is not stored in plain text and cannot be shown again. Copy it now and pass it on securely.</p>
          <div className="flex justify-end gap-2">
            <Button onClick={() => void navigator.clipboard?.writeText(created.password)}><Copy size={14} /> Copy</Button>
            <Button variant="primary" onClick={onClose}>Done</Button>
          </div>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} title={editing ? "Edit person" : "Add person"} onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label="Full name" error={errors.name}>
          <Input value={form.name} className={inputError(errors.name)} onChange={(e) => set("name", e.target.value)} autoFocus />
        </Field>
        {!editing && (
          <Field label="Email (used to sign in)" error={errors.email}>
            <Input type="email" value={form.email} className={inputError(errors.email)} onChange={(e) => set("email", e.target.value)} />
          </Field>
        )}
        <Field label="Access" hint="Managers and team members work on the roadmap. Admins also manage clients and people. Client logins see one client only.">
          <Select value={form.role} onChange={(e) => set("role", e.target.value as UserForm["role"])} aria-label="Access">
            <option value="team">Team member</option>
            <option value="manager">Manager</option>
            <option value="admin">Admin</option>
            <option value="client">Client login</option>
          </Select>
        </Field>
        {form.role === "client" && (
          <Field label="Client" error={errors.clientId}>
            <Select value={form.clientId} onChange={(e) => set("clientId", e.target.value)} aria-label="Client">
              <option value="">Choose a client</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
          </Field>
        )}
        {!editing && (
          <Field label="Temporary password" error={errors.temporaryPassword} hint="They must change it when they first sign in.">
            <div className="flex gap-2">
              <Input
                value={form.temporaryPassword}
                className={cn("font-mono", inputError(errors.temporaryPassword))}
                onChange={(e) => set("temporaryPassword", e.target.value)}
                aria-label="Temporary password"
              />
              <Button onClick={() => set("temporaryPassword", generateTemporaryPassword(16))}>
                <RefreshCw size={14} /> Generate
              </Button>
            </div>
          </Field>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : editing ? "Save changes" : "Add person"}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function toUserForm(p?: PersonListItem | null, presetClientId?: number | null): UserForm {
  const preset = !p && presetClientId ? presetClientId : null;
  return {
    name: p?.name ?? "",
    email: p?.email ?? "",
    role: p?.role ?? (preset ? "client" : "team"),
    clientId: p?.clientId ? String(p.clientId) : preset ? String(preset) : "",
    temporaryPassword: generateTemporaryPassword(16),
  };
}

// ---------------------------------------------------------------------------
// Milestone
// ---------------------------------------------------------------------------

export function MilestoneFormDialog({
  open,
  onClose,
  projectId,
  milestone,
}: {
  open: boolean;
  onClose: () => void;
  projectId: number;
  milestone?: MilestoneModel | null;
}) {
  const editing = !!milestone;
  const save = useSave();
  const people = usePeople({ status: "active" });
  const team = (people.data?.items ?? []).filter((p) => p.role !== "client" && p.active);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const init = {
    name: milestone?.name ?? "",
    description: milestone?.description ?? "",
    startDate: milestone?.startDate ?? null,
    ourDate: milestone?.ourDate ?? null,
    clientDate: milestone?.clientDate ?? null,
    warningKind: (milestone?.warningKind ?? "none") as "none" | "fixed_date" | "risk",
    warningText: milestone?.warningText ?? "",
    ownerId: (milestone as (MilestoneModel & { ownerId?: number | null }) | null)?.ownerId ?? null,
    reason: "",
  };
  const [f, setF] = useState(init);
  const key = `${open}-${milestone?.id ?? "new"}`;
  const [lastKey, setLastKey] = useState(key);
  if (key !== lastKey) {
    setLastKey(key);
    setF(init);
    setError(null);
  }
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const movedDates = editing && milestone
    ? (["startDate", "ourDate", "clientDate"] as const).filter((k) => requiresDateReason(milestone[k], f[k]))
    : [];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) return setError("Enter a name for this milestone.");
    if (f.startDate && f.ourDate && f.startDate > f.ourDate) return setError("Start date must be on or before our target date.");
    if (f.warningKind === "risk" && !f.warningText.trim()) return setError("Say what the risk is, so the client understands it.");
    if (movedDates.length > 0 && !f.reason.trim()) return setError("Add a one-line reason for moving this date.");
    setError(null);
    const data = {
      name: f.name.trim(),
      description: f.description.trim() || null,
      startDate: f.startDate,
      ourDate: f.ourDate,
      clientDate: f.clientDate,
      warningKind: f.warningKind,
      warningText: f.warningKind === "risk" ? f.warningText.trim() : null,
      ownerId: f.ownerId,
    };
    setBusy(true);
    try {
      if (editing && milestone) {
        await save({ action: "update", type: "milestone", id: milestone.id, reason: f.reason.trim() || undefined, data }, "Milestone saved");
      } else {
        await save({ action: "create", type: "milestone", data: { projectId, ...data } }, "Milestone added");
      }
      onClose();
    } catch {
      // Toast explained it.
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} title={editing ? "Edit milestone" : "Add milestone"} onClose={onClose} width="max-w-2xl">
      <form onSubmit={submit} noValidate className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto pr-1">
        <Field label="Milestone name">
          <Input value={f.name} onChange={(e) => set("name", e.target.value)} autoFocus />
        </Field>
        <Field label="Description">
          <Textarea rows={2} value={f.description} onChange={(e) => set("description", e.target.value)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <DatePicker label="Start date" value={f.startDate} onChange={(v) => set("startDate", v)} />
          <DatePicker label="Our target" value={f.ourDate} onChange={(v) => set("ourDate", v)} />
          <DatePicker label="Client target" value={f.clientDate} onChange={(v) => set("clientDate", v)} />
        </div>
        {movedDates.length > 0 && (
          <Field label="Reason for moving the date" hint="Required because a set date is changing.">
            <Input value={f.reason} onChange={(e) => set("reason", e.target.value)} />
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Owner">
            <Select value={f.ownerId ?? ""} onChange={(e) => set("ownerId", e.target.value ? Number(e.target.value) : null)} aria-label="Milestone owner">
              <option value="">No owner</option>
              {team.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Warning">
            <Select value={f.warningKind} onChange={(e) => set("warningKind", e.target.value as typeof f.warningKind)} aria-label="Warning">
              <option value="none">None</option>
              <option value="fixed_date">Fixed date</option>
              <option value="risk">Risk</option>
            </Select>
          </Field>
        </div>
        {f.warningKind !== "none" && (
          <Field label="Warning text" hint={f.warningKind === "risk" ? "Required for a risk." : "Optional note for the warning."}>
            <Input value={f.warningText} onChange={(e) => set("warningText", e.target.value)} />
          </Field>
        )}
        {error && <p role="alert" className="text-sm text-risk">{error}</p>}
        <div className="sticky bottom-0 -mx-1 flex justify-end gap-2 border-t border-line bg-surface px-1 pt-3">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : editing ? "Save changes" : "Add milestone"}</Button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Task
// ---------------------------------------------------------------------------

export function TaskFormDialog({
  open,
  onClose,
  task,
  defaultMilestoneId,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  task?: TaskItem | null;
  defaultMilestoneId?: number | null;
  onSaved?: (id: number) => void;
}) {
  const editing = !!task;
  const save = useSave();
  const roadmap = useRoadmap({ view: "team", clientId: null });
  const people = usePeople({ status: "active" });
  const team = (people.data?.items ?? []).filter((p) => p.role !== "client" && p.active);
  const milestones = useMemo(
    () =>
      (roadmap.data?.projects ?? [])
        .filter((p) => p.code !== "REQ" && !p.archived)
        .flatMap((p) => p.milestones.filter((m) => !m.archived).map((m) => ({ id: m.id, label: `${p.code} · ${m.name}`, client: p.clientName }))),
    [roadmap.data],
  );
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Errors<TaskForm>>({});
  const init: TaskForm & { reason: string } = {
    milestoneId: task?.milestoneId ? String(task.milestoneId) : defaultMilestoneId ? String(defaultMilestoneId) : "",
    text: task?.text ?? "",
    status: task?.status ?? "not_started",
    priority: task?.priority ?? "normal",
    ownerId: task?.ownerId ? String(task.ownerId) : "",
    startDate: task?.startDate ?? null,
    dueDate: task?.dueDate ?? null,
    windowDays: task?.windowDays ? String(task.windowDays) : "",
    proofUrl: task?.proofUrl ?? "",
    proofNote: task?.proofNote ?? "",
    reason: "",
  };
  const [f, setF] = useState(init);
  const key = `${open}-${task?.id ?? "new"}-${defaultMilestoneId ?? ""}`;
  const [lastKey, setLastKey] = useState(key);
  if (key !== lastKey) {
    setLastKey(key);
    setF(init);
    setErrors({});
  }
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const dueMoved = editing && task ? requiresDateReason(task.dueDate, f.dueDate) : false;
  const startMoved = editing && task ? requiresDateReason(task.startDate, f.startDate) : false;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found = validateTask(
      { milestoneId: f.milestoneId, text: f.text, status: f.status, priority: f.priority, ownerId: f.ownerId, startDate: f.startDate, dueDate: f.dueDate, windowDays: f.windowDays, proofUrl: f.proofUrl, proofNote: f.proofNote },
      task?.flags.done ?? false,
    );
    if (dueMoved || startMoved) {
      if (!f.reason.trim()) found.dueDate = "Add a one-line reason for moving this date.";
    }
    setErrors(found);
    if (hasErrors(found)) return;

    const data: Record<string, unknown> = {
      text: f.text.trim(),
      status: f.status,
      priority: f.priority,
      ownerId: f.ownerId ? Number(f.ownerId) : null,
      startDate: f.startDate,
      dueDate: f.dueDate,
      windowDays: f.windowDays ? Number(f.windowDays) : null,
      proofUrl: f.proofUrl.trim() || null,
      proofNote: f.proofNote.trim() || null,
    };
    setBusy(true);
    try {
      if (editing && task) {
        const changes: Record<string, unknown> = {};
        for (const k of Object.keys(data)) {
          const before = (task as unknown as Record<string, unknown>)[k === "ownerId" ? "ownerId" : k];
          if (JSON.stringify(before ?? null) !== JSON.stringify(data[k] ?? null)) changes[k] = data[k];
        }
        if (Object.keys(changes).length === 0) return onClose();
        await save({ action: "update", type: "check", id: task.id, reason: f.reason.trim() || undefined, data: changes }, "Task saved");
        onClose();
      } else {
        const res = await save({ action: "create", type: "check", data: { milestoneId: Number(f.milestoneId), ...data } }, "Task added");
        onClose();
        if (res.id) onSaved?.(res.id);
      }
    } catch {
      // Toast explained it.
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} title={editing ? "Edit task" : "New task"} onClose={onClose} width="max-w-2xl">
      <form onSubmit={submit} noValidate className="flex max-h-[72vh] flex-col gap-4 overflow-y-auto pr-1">
        <Field label="Task title" error={errors.text}>
          <Input value={f.text} className={inputError(errors.text)} onChange={(e) => set("text", e.target.value)} autoFocus />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Milestone" error={errors.milestoneId}>
            <Select value={f.milestoneId} onChange={(e) => set("milestoneId", e.target.value)} aria-label="Milestone" disabled={editing}>
              <option value="">Choose a milestone</option>
              {milestones.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </Select>
          </Field>
          <Field label="Owner">
            <Select value={f.ownerId} onChange={(e) => set("ownerId", e.target.value)} aria-label="Owner">
              <option value="">Unassigned</option>
              {team.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Status">
            <Select value={f.status} onChange={(e) => set("status", e.target.value)} aria-label="Status">
              {STATUS_ORDER.map((s: Status) => (
                <option key={s} value={s}>{STATUS[s].label}</option>
              ))}
            </Select>
          </Field>
          <Field label="Priority">
            <Select value={f.priority} onChange={(e) => set("priority", e.target.value)} aria-label="Priority">
              {(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((p) => (
                <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
              ))}
            </Select>
          </Field>
          <DatePicker label="Start date" value={f.startDate} onChange={(v) => set("startDate", v)} />
          <DatePicker label="Due date" value={f.dueDate} onChange={(v) => set("dueDate", v)} />
          <Field label="Time window (clean days needed before due)" error={errors.windowDays}>
            <Input value={f.windowDays} inputMode="numeric" onChange={(e) => set("windowDays", e.target.value)} placeholder="Optional" />
          </Field>
        </div>
        {(dueMoved || startMoved) && (
          <Field label="Reason for moving the date" hint="Required because a set date is changing." error={errors.dueDate}>
            <Input value={f.reason} onChange={(e) => set("reason", e.target.value)} />
          </Field>
        )}
        <Field label="Proof link (needed to mark Done)" error={errors.proofUrl}>
          <Input value={f.proofUrl} className={inputError(errors.proofUrl)} onChange={(e) => set("proofUrl", e.target.value)} placeholder="https://" />
        </Field>
        <Field label="Or a short written report" error={errors.proofNote}>
          <Textarea rows={2} value={f.proofNote} onChange={(e) => set("proofNote", e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : editing ? "Save changes" : "Add task"}</Button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

export function LinksEditor({
  parentType,
  parentId,
  links,
  canEdit,
}: {
  parentType: "project" | "milestone" | "check" | "release";
  parentId: number;
  links: LinkModel[];
  canEdit: boolean;
}) {
  const save = useSave();
  const [kind, setKind] = useState<LinkModel["kind"]>("spec");
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<LinkModel | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!/^https?:\/\//i.test(url.trim())) return setError("Use a web address that starts with https://");
    setError(null);
    try {
      await save({ action: "link.add", data: { parentType, parentId, kind, url: url.trim(), label: label.trim() || undefined } }, "Link added");
      setUrl("");
      setLabel("");
    } catch {
      // Toast explained it.
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {links.length === 0 ? (
        <p className="text-sm text-ink-2">No links yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-input border border-line">
          {links.map((l) => (
            <li key={l.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="w-16 shrink-0 text-xs font-semibold uppercase text-ink-2">{l.kind}</span>
              <a href={l.url} target="_blank" rel="noreferrer noopener" className="min-w-0 flex-1 truncate text-brand underline-offset-2 hover:underline">
                {l.label ?? l.url}
              </a>
              {canEdit && (
                <Button size="icon" variant="ghost" aria-label={`Remove link ${l.label ?? l.url}`} onClick={() => setRemoving(l)}>
                  <Trash2 size={14} />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <form onSubmit={add} noValidate className="grid gap-2 sm:grid-cols-[120px_1fr_1fr_auto]">
          <Select value={kind} onChange={(e) => setKind(e.target.value as LinkModel["kind"])} aria-label="Link type">
            <option value="spec">Spec</option>
            <option value="repo">Repo</option>
            <option value="call">Call notes</option>
            <option value="report">Report</option>
            <option value="live">Live site</option>
            <option value="other">Other</option>
          </Select>
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" aria-label="Link address" />
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label (optional)" aria-label="Link label" />
          <Button type="submit" variant="secondary">Add link</Button>
          {error && <p role="alert" className="text-sm text-risk sm:col-span-4">{error}</p>}
        </form>
      )}
      <ConfirmDialog
        open={removing !== null}
        title="Remove this link?"
        body="The link is taken off this item. The change is recorded in its history."
        confirmLabel="Remove link"
        tone="danger"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          const l = removing;
          setRemoving(null);
          if (l) void save({ action: "link.remove", id: l.id }, "Link removed").catch(() => {});
        }}
      />
    </div>
  );
}

/**
 * Project colour: the curated presets, or any colour from the picker or as a hex value.
 * The value is a preset name or a #rrggbb string; the server accepts both.
 */
export function ColourSwatches({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const isPreset = (PROJECT_COLOURS as readonly string[]).includes(value);
  const current = projectHex(value).toLowerCase();
  const [hexDraft, setHexDraft] = useState(isPreset ? current : value);
  const [hexError, setHexError] = useState<string | null>(null);

  // Keep the hex box in step when the colour changes from the picker or a preset.
  useEffect(() => {
    setHexDraft(isPreset ? current : value);
    setHexError(null);
  }, [value, isPreset, current]);

  function applyHex(raw: string) {
    setHexDraft(raw);
    const v = raw.trim();
    if (v === "") return setHexError(null);
    if (!/^#[0-9a-fA-F]{6}$/.test(v)) return setHexError("Use six digits, like #3b82f6.");
    setHexError(null);
    onChange(v.toLowerCase());
  }

  return (
    <div className="flex flex-col gap-3">
      <div role="radiogroup" aria-label="Project colour" className="flex flex-wrap items-center gap-2">
        {PROJECT_COLOURS.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={value === c}
            aria-label={c}
            title={c}
            onClick={() => onChange(c)}
            className={cn("size-7 rounded-full border-2 transition-transform hover:scale-110", value === c ? "border-ink" : "border-transparent")}
            style={{ background: projectHex(c) }}
          />
        ))}
        <span className="mx-1 h-6 w-px bg-line" aria-hidden="true" />
        <label
          title="Pick any colour"
          className={cn("relative grid size-7 cursor-pointer place-items-center overflow-hidden rounded-full border-2 transition-transform hover:scale-110", !isPreset ? "border-ink" : "border-line-strong")}
          style={{ background: current }}
        >
          <span className="sr-only">Custom colour</span>
          <input
            type="color"
            value={current}
            onChange={(e) => onChange(e.target.value.toLowerCase())}
            aria-label="Custom colour picker"
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          />
        </label>
      </div>
      <div className="flex items-start gap-3">
        <div className="w-36">
          <Input
            value={hexDraft}
            onChange={(e) => applyHex(e.target.value)}
            placeholder="#3b82f6"
            aria-label="Hex colour"
            aria-invalid={hexError ? true : undefined}
            maxLength={7}
            className={cn("font-mono uppercase", inputError(hexError ?? undefined))}
          />
        </div>
        <p className={cn("pt-2 text-xs", hexError ? "text-risk" : "text-ink-2")}>{hexError ?? "Pick a colour, or type a hex value."}</p>
      </div>
    </div>
  );
}
