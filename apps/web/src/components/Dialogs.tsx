import { useState, type FormEvent } from "react";
import { canMarkDone, PROJECT_COLOURS, RULES_TEXT, validateMoveReason, REQUEST_TEXT_MAX, MOVE_REASON_MAX } from "@roadmap/shared";
import { useRecent } from "../lib/api";
import { fmtDate, REASON_LABEL } from "../lib/format";
import type { CheckModel } from "../lib/types";
import { Button, Dialog, DatePicker, Field, Input, Select, Sheet, Textarea } from "./ui";
import { useActions } from "../lib/actions";
import { useToast } from "../lib/toast";
import { ApiError } from "../lib/api";
import { projectHex } from "../lib/colours";
import { ColourSwatches } from "./Forms";

/** Plain-language error shown under a form. */
function useFormError() {
  return useState<string | null>(null);
}

// ---------------------------------------------------------------------------
// "Why is this moving?" — one line, required when a set date changes.
// ---------------------------------------------------------------------------
export function ReasonDialog({ open, title, onCancel, onConfirm }: { open: boolean; title: string; onCancel: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useFormError();
  return (
    <Dialog open={open} onClose={onCancel} title="Why is this moving?" width="max-w-md">
      <p className="mb-3 text-sm text-ink-2">{title}</p>
      <Field label="One-line reason" error={error} hint={`Shown in the history. Up to ${MOVE_REASON_MAX} characters.`}>
        <Input autoFocus value={reason} maxLength={MOVE_REASON_MAX} onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} />
      </Field>
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="primary" onClick={submit}>Save date</Button>
      </div>
    </Dialog>
  );

  function submit() {
    const check = validateMoveReason(reason);
    if (!check.ok) return setError(check.message);
    setError(null);
    onConfirm(reason.trim());
  }
}

// ---------------------------------------------------------------------------
// Marking Done needs proof. A link or a short report, before the change is sent.
// ---------------------------------------------------------------------------
export function ProofDialog({ check, onCancel, onConfirm }: { check: CheckModel | null; onCancel: () => void; onConfirm: (proof: { proofUrl?: string; proofNote?: string }) => void }) {
  const [url, setUrl] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useFormError();
  return (
    <Dialog open={check !== null} onClose={onCancel} title="Add proof to mark this Done" width="max-w-md">
      <p className="mb-4 text-sm text-ink-2">{check?.text}</p>
      <div className="flex flex-col gap-4">
        <Field label="Link to proof" hint="A test report, a page, a ticket. Must start with https://">
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
        </Field>
        <Field label="Or write a short report">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
        </Field>
        {error && <p className="text-sm text-risk" role="alert">{error}</p>}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={onCancel}>Cancel</Button>
        <Button
          variant="primary"
          onClick={() => {
            const proof = { proofUrl: url.trim() || undefined, proofNote: note.trim() || undefined };
            const result = canMarkDone({ proofUrl: proof.proofUrl ?? null, proofNote: proof.proofNote ?? null });
            if (!result.ok) return setError(result.message);
            onConfirm(proof);
          }}
        >
          Mark Done
        </Button>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Create a project, milestone or check.
// ---------------------------------------------------------------------------
export function NewItemDialog({
  kind,
  open,
  parentId,
  onClose,
  onCreated,
  clientId,
}: {
  kind: "project" | "milestone" | "check";
  open: boolean;
  parentId: number | null;
  clientId?: number | null;
  onClose: () => void;
  onCreated?: (id: number) => void;
}) {
  const { send } = useActions();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [colour, setColour] = useState<string>("indigo");
  const [ourDate, setOurDate] = useState<string | null>(null);
  const [clientDate, setClientDate] = useState<string | null>(null);
  const [error, setError] = useFormError();
  const [busy, setBusy] = useState(false);
  const label = kind === "project" ? "Project" : kind === "milestone" ? "Milestone" : "Check";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError(`Give the ${label.toLowerCase()} a name.`);
    if (kind === "project" && !/^[A-Za-z]{1,6}$/.test(code.trim())) return setError("Code: use 1 to 6 letters, for example WEB.");
    if (parentId === null && kind !== "project") return setError(`Choose where this ${label.toLowerCase()} belongs first.`);
    setError(null);
    setBusy(true);
    const data: Record<string, unknown> =
      kind === "project"
        ? { clientId, code: code.trim().toUpperCase(), name: name.trim(), colour }
        : kind === "milestone"
          ? { projectId: parentId, name: name.trim(), ourDate, clientDate }
          : { milestoneId: parentId, text: name.trim() };
    try {
      const res = await send({ action: "create", type: kind, data }, `${label} added`);
      if (res) onCreated?.((res as unknown as { id: number }).id);
      setName("");
      setCode("");
      onClose();
    } catch (err) {
      if (err instanceof ApiError) setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={`New ${label.toLowerCase()}`}>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label={kind === "check" ? "What needs doing" : "Name"}>
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={kind === "check" ? 500 : 160} />
        </Field>
        {kind === "project" && (
          <>
            <Field label="Code" hint="Up to 6 letters. Shown on chips and bars.">
              <Input value={code} onChange={(e) => setCode(e.target.value)} maxLength={6} />
            </Field>
            <Field label="Colour">
              <ColourSwatches value={colour} onChange={setColour} />
            </Field>
          </>
        )}
        {kind === "milestone" && (
          <div className="grid grid-cols-2 gap-4">
            <Field label="Our date"><DatePicker label="our date" value={ourDate} onChange={setOurDate} /></Field>
            <Field label="Client date"><DatePicker label="client date" value={clientDate} onChange={setClientDate} /></Field>
          </div>
        )}
        {error && <p className="text-sm text-risk" role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>Add {label.toLowerCase()}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function swatch(name: string): string {
  return projectHex(name);
}

// ---------------------------------------------------------------------------
// Request an item (client, or team on a client's behalf).
// ---------------------------------------------------------------------------
export function RequestDialog({
  open,
  onClose,
  projects,
  clientId,
  askedBy,
}: {
  open: boolean;
  onClose: () => void;
  projects: Array<{ id: number; code: string; name: string }>;
  clientId: number | null;
  askedBy: string;
}) {
  const { send } = useActions();
  const [what, setWhat] = useState("");
  const [details, setDetails] = useState("");
  const [by, setBy] = useState(askedBy);
  const [projectId, setProjectId] = useState<number | "">(projects[0]?.id ?? "");
  const [wantedBy, setWantedBy] = useState<string | null>(null);
  const [priority, setPriority] = useState<"low" | "normal" | "high">("normal");
  const [error, setError] = useFormError();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!what.trim()) return setError("Say what you need, in a sentence.");
    if (projectId === "") return setError("Choose the project this is for.");
    setError(null);
    try {
      await send(
        {
          action: "request.create",
          data: { what: what.trim(), details: details.trim() || undefined, askedBy: by.trim() || undefined, projectId, wantedBy, priority, clientId: clientId ?? undefined },
        },
        "Request sent",
      );
      setWhat("");
      setDetails("");
      onClose();
    } catch (err) {
      if (err instanceof ApiError) setError(err.message);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Request an item">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="What do you need?" hint={`${what.length} of ${REQUEST_TEXT_MAX} characters`}>
          <Input autoFocus value={what} maxLength={REQUEST_TEXT_MAX} onChange={(e) => setWhat(e.target.value)} />
        </Field>
        <Field label="Details (optional)">
          <Textarea value={details} onChange={(e) => setDetails(e.target.value)} rows={3} />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Who is asking">
            <Input value={by} onChange={(e) => setBy(e.target.value)} />
          </Field>
          <Field label="Project">
            <Select value={projectId} onChange={(e) => setProjectId(e.target.value === "" ? "" : Number(e.target.value))} className="w-full">
              {projects.length === 0 && <option value="">No projects yet</option>}
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.code} · {p.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Wanted by">
            <DatePicker label="wanted by" value={wantedBy} onChange={setWantedBy} />
          </Field>
          <Field label="Priority">
            <Select value={priority} onChange={(e) => setPriority(e.target.value as "low" | "normal" | "high")} className="w-full">
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
            </Select>
          </Field>
        </div>
        {error && <p className="text-sm text-risk" role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary">Send request</Button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Accept a request into a real milestone, with an owner and our date.
// ---------------------------------------------------------------------------
export function AcceptDialog({
  open,
  requestId,
  requestWhat,
  milestones,
  people,
  onClose,
}: {
  open: boolean;
  requestId: number | null;
  requestWhat: string;
  milestones: Array<{ id: number; label: string }>;
  people: Array<{ id: number; name: string }>;
  onClose: () => void;
}) {
  const { send } = useActions();
  const [milestoneId, setMilestoneId] = useState<number | "">(milestones[0]?.id ?? "");
  const [ownerId, setOwnerId] = useState<number | "">("");
  const [dueDate, setDueDate] = useState<string | null>(null);
  const [error, setError] = useFormError();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (milestoneId === "") return setError("Choose the milestone it belongs to.");
    if (ownerId === "") return setError("Choose who will own it.");
    if (!dueDate) return setError("Set our date for it.");
    setError(null);
    try {
      await send({ action: "request.accept", id: requestId, data: { milestoneId, ownerId, dueDate } }, "Request accepted");
      onClose();
    } catch (err) {
      if (err instanceof ApiError) setError(err.message);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Accept request">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <p className="text-sm text-ink-2">{requestWhat}</p>
        <Field label="Milestone">
          <Select value={milestoneId} onChange={(e) => setMilestoneId(e.target.value === "" ? "" : Number(e.target.value))} className="w-full">
            {milestones.map((m) => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Owner">
            <Select value={ownerId} onChange={(e) => setOwnerId(e.target.value === "" ? "" : Number(e.target.value))} className="w-full">
              <option value="">Choose…</option>
              {people.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Our date">
            <DatePicker label="our date" value={dueDate} onChange={setDueDate} />
          </Field>
        </div>
        {error && <p className="text-sm text-risk" role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary">Accept</Button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Decline: the reason is read by the client, so it is required.
// ---------------------------------------------------------------------------
export function DeclineDialog({ requestId, requestWhat, onClose }: { requestId: number | null; requestWhat: string; onClose: () => void }) {
  const { send } = useActions();
  const [reason, setReason] = useState("");
  const [error, setError] = useFormError();
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!reason.trim()) return setError("Write a reason. The client will read it.");
    setError(null);
    try {
      await send({ action: "request.decline", id: requestId, data: { reason: reason.trim() } }, "Request declined");
      setReason("");
      onClose();
    } catch (err) {
      if (err instanceof ApiError) setError(err.message);
    }
  }
  return (
    <Dialog open={requestId !== null} onClose={onClose} title="Decline request">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <p className="text-sm text-ink-2">{requestWhat}</p>
        <Field label="Reason the client will see" error={error}>
          <Textarea autoFocus rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="danger">Decline</Button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Record a release (team only).
// ---------------------------------------------------------------------------
export function ReleaseDialog({
  open,
  onClose,
  clientId,
  projects,
}: {
  open: boolean;
  onClose: () => void;
  clientId: number;
  projects: Array<{ id: number; code: string; name: string }>;
}) {
  const { send } = useActions();
  const [title, setTitle] = useState("");
  const [type, setType] = useState<"feature" | "fix" | "data_fix">("feature");
  const [environment, setEnvironment] = useState<"staging" | "production">("staging");
  const [projectId, setProjectId] = useState<number | "">("");
  const [date, setDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [error, setError] = useFormError();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return setError("Name what went live.");
    setError(null);
    try {
      await send(
        {
          action: "release.create",
          data: {
            clientId,
            releasedAt: `${date}T12:00:00+00:00`,
            title: title.trim(),
            type,
            environment,
            projectId: projectId === "" ? null : projectId,
            status: "live",
          },
        },
        "Release recorded",
      );
      setTitle("");
      onClose();
    } catch (err) {
      if (err instanceof ApiError) setError(err.message);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Record a release">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="What went live">
          <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Type">
            <Select value={type} onChange={(e) => setType(e.target.value as typeof type)} className="w-full">
              <option value="feature">Feature</option>
              <option value="fix">Fix</option>
              <option value="data_fix">Data fix</option>
            </Select>
          </Field>
          <Field label="Environment">
            <Select value={environment} onChange={(e) => setEnvironment(e.target.value as typeof environment)} className="w-full">
              <option value="staging">Staging</option>
              <option value="production">Production</option>
            </Select>
          </Field>
          <Field label="Project">
            <Select value={projectId} onChange={(e) => setProjectId(e.target.value === "" ? "" : Number(e.target.value))} className="w-full">
              <option value="">None</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.code} · {p.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Date released">
            <DatePicker label="date released" value={date} onChange={(v) => setDate(v ?? date)} />
          </Field>
        </div>
        {error && <p className="text-sm text-risk" role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary">Record release</Button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Rules dialog: the same text the server's rules file produces.
// ---------------------------------------------------------------------------
export function RulesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="How risk and progress are worked out" width="max-w-2xl">
      <ul className="flex flex-col gap-3 text-sm text-ink-2">
        {RULES_TEXT.split("\n").map((line) => (
          <li key={line} className="leading-6">{line}</li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-ink-2">Risk is worked out by these fixed rules, never by feeling. Reasons: {Object.values(REASON_LABEL).slice(0, 3).join(", ")}, and more.</p>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Recent changes: a side sheet, newest first.
// ---------------------------------------------------------------------------
export function RecentSheet({ open, onClose, view, clientId }: { open: boolean; onClose: () => void; view: "team" | "client"; clientId: number | null }) {
  const recent = useRecent({ view, clientId }, open);
  return (
    <Sheet open={open} onClose={onClose} title="Recent changes">
      {recent.isPending && <p className="text-sm text-ink-2">Loading the latest changes…</p>}
      {recent.data && recent.data.changes.length === 0 && <p className="text-sm text-ink-2">No changes yet. Edits will show here as the team makes them.</p>}
      <ol className="flex flex-col gap-3">
        {recent.data?.changes.map((c, i) => (
          <li key={i} className="border-b border-line pb-3 text-sm">
            <p className="font-semibold">{c.label ?? "Item"}{c.projectCode ? ` · ${c.projectCode}` : ""}</p>
            <p className="text-ink-2">
              {c.action === "created" ? "Added" : c.action === "archived" ? "Archived" : c.action === "restored" ? "Restored" : c.action === "requested" ? "Request sent" : c.action === "accepted" ? "Request accepted" : c.action === "declined" ? "Request declined" : "Changed"}
              {c.field ? ` · ${c.field}` : ""}
              {c.oldValue && c.newValue ? `: ${c.oldValue} → ${c.newValue}` : c.newValue ? `: ${c.newValue}` : ""}
            </p>
            {c.reason && <p className="text-ink-2">Reason: {c.reason}</p>}
            <p className="mt-1 text-xs text-muted">{c.actor ? `${c.actor} · ` : ""}{fmtDate(c.at.slice(0, 10))}</p>
          </li>
        ))}
      </ol>
    </Sheet>
  );
}

