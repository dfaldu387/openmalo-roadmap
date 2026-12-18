import { useMemo, useState, type FormEvent } from "react";
import { FileUp, Pencil, Plus, Trash2 } from "lucide-react";
import { useSave } from "../lib/save";
import { useUploads } from "../lib/api";
import { fmtDate } from "../lib/format";
import type { MilestoneModel, ProjectModel, UploadDraft, UploadRow } from "../lib/types";
import { Badge, Button, Dialog, DatePicker, Field, Input, Select, Textarea } from "./ui";
import { ConfirmDialog, EmptyState } from "./kit";
import { cn } from "../lib/cn";

const KIND_LABEL: Record<UploadRow["kind"], string> = {
  call: "Call transcript",
  message: "Message thread",
  notes: "Notes",
};

const ACCEPTED = ".txt,.md,.vtt,.srt,.csv,.eml,.log";
const MAX_CHARS = 100_000;

interface Assignee {
  id: number;
  name: string;
}

/** Project team plus project manager: the only people a task from an upload can be given to. */
function assigneesOf(project: ProjectModel): Assignee[] {
  const map = new Map<number, string>();
  for (const m of project.members ?? []) map.set(m.id, m.name);
  if (project.projectManagerId && project.projectManagerName) map.set(project.projectManagerId, project.projectManagerName);
  return [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Project tab: uploaded transcripts and messages, and the tasks made from them. Team only. */
export function UploadsTab({ project, canEdit }: { project: ProjectModel; canEdit: boolean }) {
  const uploads = useUploads(project.id, true);
  const save = useSave();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<UploadRow | null>(null);
  const [deleting, setDeleting] = useState<UploadRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [reviewId, setReviewId] = useState<number | null>(null);
  const canChange = canEdit && !project.archived;

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await save({ action: "upload.delete", data: { uploadId: deleting.id } }, "Upload deleted");
      setDeleting(null);
    } catch {
      // The save helper already told the user what went wrong.
    } finally {
      setDeleteBusy(false);
    }
  }
  const rows = uploads.data?.uploads ?? [];
  const pending = rows.filter((u) => !u.processed_at).length;
  const review = rows.find((u) => u.id === reviewId) ?? null;

  return (
    <section aria-label="Uploads" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-2">
          {rows.length === 0 ? "No uploads yet." : `${rows.length} upload${rows.length === 1 ? "" : "s"} · ${pending} waiting for review`}
        </p>
        {canEdit && !project.archived && (
          <Button variant="primary" onClick={() => setAdding(true)}>
            <Plus size={15} /> New upload
          </Button>
        )}
      </div>

      {uploads.isLoading ? (
        <p className="text-sm text-ink-2">Loading uploads…</p>
      ) : rows.length === 0 ? (
        <EmptyState
          title="Turn a call or a message into tasks"
          body="Paste a call transcript, a message thread or notes. Action items are found for you, and you choose who gets each one before any task is created."
          Icon={FileUp}
          action={canEdit && !project.archived ? <Button variant="primary" onClick={() => setAdding(true)}>New upload</Button> : undefined}
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((u) => (
            <li key={u.id} className="flex items-stretch gap-2">
              <button
                type="button"
                onClick={() => setReviewId(u.id)}
                className="flex min-w-0 flex-1 items-center justify-between gap-4 rounded-card border border-line bg-surface p-4 text-left transition-shadow hover:shadow-elevated"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{u.title}</span>
                  <span className="block text-xs text-ink-2">
                    {KIND_LABEL[u.kind]} · {fmtDate(u.created_at.slice(0, 10))}
                    {u.created_by_name ? ` · ${u.created_by_name}` : ""}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-xs tabular text-ink-2">{u.drafts.length} found</span>
                  {u.processed_at ? <Badge tone="done">Tasks created</Badge> : <Badge tone="blocked">Review</Badge>}
                </span>
              </button>
              {canChange && (
                <div className="flex shrink-0 flex-col justify-center gap-1 rounded-card border border-line bg-surface p-1">
                  <button type="button" onClick={() => setEditing(u)} className="grid size-8 place-items-center rounded-input text-ink-2 hover:bg-raised hover:text-ink" aria-label={`Edit ${u.title}`} title="Edit">
                    <Pencil size={14} />
                  </button>
                  <button type="button" onClick={() => setDeleting(u)} className="grid size-8 place-items-center rounded-input text-ink-2 hover:bg-risk/10 hover:text-risk" aria-label={`Delete ${u.title}`} title="Delete">
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {adding && <UploadDialog project={project} onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); setReviewId(id); }} />}
      {editing && (
        <UploadDialog key={editing.id} project={project} editing={editing} onClose={() => setEditing(null)} onSaved={() => setEditing(null)} />
      )}
      <ConfirmDialog
        open={deleting !== null}
        title="Delete this upload?"
        body="The text and its suggested tasks are removed for good. Tasks already created from it stay on the Tasks tab."
        confirmLabel="Delete upload"
        tone="danger"
        busy={deleteBusy}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />
      {review && (
        <ReviewDialog key={review.id} upload={review} project={project} onClose={() => setReviewId(null)} />
      )}
    </section>
  );
}

function UploadDialog({ project, editing, onClose, onSaved }: { project: ProjectModel; editing?: UploadRow; onClose: () => void; onSaved: (id: number) => void }) {
  const save = useSave();
  const locked = editing?.processed_at != null; // text is part of the record once tasks exist
  const [kind, setKind] = useState<UploadRow["kind"]>(editing?.kind ?? "call");
  const [title, setTitle] = useState(editing?.title ?? "");
  const [content, setContent] = useState(editing?.content ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function readFile(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_CHARS) {
      setError("That file is too large. Keep it under about 100,000 characters.");
      return;
    }
    const text = await file.text();
    setContent(text);
    if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, ""));
    setError(null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return setError("Give the upload a title.");
    if (!content.trim()) return setError("Paste the text or choose a file.");
    if (content.length > MAX_CHARS) return setError("That's too long. Keep it under about 100,000 characters.");
    setError(null);
    setBusy(true);
    try {
      if (editing) {
        const changed = {
          uploadId: editing.id,
          title: title.trim(),
          kind,
          ...(locked || content === editing.content ? {} : { content }),
        };
        await save({ action: "upload.update", data: changed }, "Upload updated");
        onSaved(editing.id);
      } else {
        const result = (await save({ action: "upload.create", data: { projectId: project.id, kind, title: title.trim(), content } }, "Upload saved")) as { id: number | null };
        if (result.id) onSaved(result.id);
      }
    } catch {
      // The save helper already told the user what went wrong.
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open title={editing ? "Edit upload" : "New upload"} onClose={onClose} width="max-w-2xl">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
          <Field label="Type">
            <Select value={kind} onChange={(e) => setKind(e.target.value as UploadRow["kind"])} aria-label="Upload type" className="w-full">
              <option value="call">Call transcript</option>
              <option value="message">Message thread</option>
              <option value="notes">Notes</option>
            </Select>
          </Field>
          <Field label="Title">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Kickoff call, 15 Dec" autoFocus />
          </Field>
        </div>
        <Field label="Text" hint="Paste it, or choose a file (.txt, .md, .vtt, .srt, .csv, .eml, .log). Lines like “TODO: …”, “- [ ] …”, or “Priya: I'll …” become task drafts.">
          <Textarea value={content} onChange={(e) => setContent(e.target.value)} rows={10} className="font-sans" disabled={locked} />
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-brand hover:underline">
            <FileUp size={15} aria-hidden="true" /> Choose a file
            <input type="file" accept={ACCEPTED} className="sr-only" onChange={(e) => void readFile(e.target.files?.[0])} />
          </label>
          <span className={cn("text-xs tabular", content.length > MAX_CHARS ? "text-risk" : "text-ink-2")}>{content.length.toLocaleString()} characters</span>
        </div>
        {locked && <p className="rounded-input bg-blocked/10 px-3 py-2 text-xs text-blocked">Tasks were already made from this text, so only the title and type can change.</p>}
        {error && <p className="rounded-input bg-risk/10 px-3 py-2 text-sm text-risk" role="alert">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy} loading={busy}>
            {busy ? "Saving…" : editing ? "Save changes" : "Save and find tasks"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

interface ReviewRow {
  key: number;
  include: boolean;
  text: string;
  ownerId: number | null;
  dueDate: string | null;
  confidence: UploadDraft["confidence"];
  source: string;
}

function ReviewDialog({ upload, project, onClose }: { upload: UploadRow; project: ProjectModel; onClose: () => void }) {
  const save = useSave();
  const assignees = useMemo(() => assigneesOf(project), [project]);
  const milestones: MilestoneModel[] = useMemo(() => project.milestones.filter((m) => !m.archived), [project]);
  const [milestoneId, setMilestoneId] = useState<number | null>(milestones[0]?.id ?? null);
  const [rows, setRows] = useState<ReviewRow[]>(() =>
    upload.drafts.map((d) => ({
      key: d.id,
      include: d.confidence === "explicit",
      text: d.text,
      ownerId: d.ownerId && assignees.some((a) => a.id === d.ownerId) ? d.ownerId : null,
      dueDate: d.dueDate,
      confidence: d.confidence,
      source: d.source,
    })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = upload.processed_at !== null;
  const selected = rows.filter((r) => r.include);
  const valid = selected.length > 0 && milestoneId !== null && selected.every((r) => r.text.trim().length >= 3);

  const update = (key: number, patch: Partial<ReviewRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  async function create() {
    if (!valid || milestoneId === null) return setError("Pick a milestone, and make sure each task has a few words of text.");
    setError(null);
    setBusy(true);
    try {
      const items = selected.map((r) => ({ text: r.text.trim(), ownerId: r.ownerId, dueDate: r.dueDate }));
      await save({ action: "upload.tasks", data: { uploadId: upload.id, milestoneId, items } }, `Created ${items.length} task${items.length === 1 ? "" : "s"}`);
      onClose();
    } catch {
      // The save helper already told the user what went wrong.
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open title={upload.title} onClose={onClose} width="max-w-4xl">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-ink-2">
          {KIND_LABEL[upload.kind]}
          {upload.created_by_name ? ` · uploaded by ${upload.created_by_name}` : ""}. Nothing is created until you press the button.
        </p>

        {done ? (
          <p className="rounded-input bg-done/10 px-3 py-2 text-sm text-done">These notes already became tasks. Find them on the Tasks tab.</p>
        ) : upload.drafts.length === 0 ? (
          <EmptyState title="No action items found" body="Nothing in this text looked like a task. Add lines such as “TODO: …”, or “Name: I'll …” in a transcript." />
        ) : (
          <>
            <Field label="Milestone for the new tasks" error={milestones.length === 0 ? "This project has no active milestone. Add one first." : null}>
              <Select value={milestoneId ?? ""} onChange={(e) => setMilestoneId(e.target.value === "" ? null : Number(e.target.value))} aria-label="Milestone" className="w-full sm:w-80">
                {milestones.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </Select>
            </Field>

            <ul className="flex flex-col gap-2">
              {rows.map((r) => (
                <li key={r.key} className={cn("grid gap-3 rounded-card border border-line bg-surface p-3 lg:grid-cols-[auto_minmax(0,1fr)_170px_150px]", !r.include && "opacity-60")}>
                  <label className="flex items-start gap-2 pt-2 text-xs text-ink-2 lg:col-span-1">
                    <input type="checkbox" checked={r.include} onChange={(e) => update(r.key, { include: e.target.checked })} className="mt-0.5 size-4 accent-[rgb(var(--brand-rgb))]" aria-label={`Include: ${r.text}`} />
                  </label>
                  <div className="flex min-w-0 flex-col gap-1">
                    <Input value={r.text} onChange={(e) => update(r.key, { text: e.target.value })} aria-label="Task text" disabled={!r.include} />
                    <span className="flex items-center gap-2 text-xs text-ink-2">
                      <Badge tone={r.confidence === "explicit" ? "brand" : "neutral"}>{r.confidence === "explicit" ? "Action item" : "Suggested"}</Badge>
                      <span className="truncate" title={r.source}>From: “{r.source}”</span>
                    </span>
                  </div>
                  <Select value={r.ownerId ?? ""} onChange={(e) => update(r.key, { ownerId: e.target.value === "" ? null : Number(e.target.value) })} aria-label="Assign to" disabled={!r.include} className="w-full">
                    <option value="">Nobody yet</option>
                    {assignees.map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </Select>
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <DatePicker label={`Due date for ${r.text}`} value={r.dueDate} onChange={(v) => update(r.key, { dueDate: v })} disabled={!r.include} align="right" />
                    </div>
                    <button type="button" onClick={() => update(r.key, { include: false })} className="grid size-8 shrink-0 place-items-center rounded-input text-ink-2 hover:bg-raised hover:text-risk" aria-label={`Leave out: ${r.text}`} title="Leave this out">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>

            {assignees.length === 0 && (
              <p className="text-xs text-ink-2">This project has no team yet. Add people on the Team tab to assign tasks to them.</p>
            )}
          </>
        )}

        <details className="rounded-input border border-line p-3 text-sm">
          <summary className="cursor-pointer font-semibold">Source text</summary>
          <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap font-sans text-xs text-ink-2">{upload.content}</pre>
        </details>

        {error && <p className="rounded-input bg-risk/10 px-3 py-2 text-sm text-risk" role="alert">{error}</p>}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <span className="text-xs text-ink-2">{selected.length} of {rows.length} selected</span>
          <div className="flex gap-2">
            <Button onClick={onClose}>{done ? "Close" : "Cancel"}</Button>
            {!done && upload.drafts.length > 0 && (
              <Button variant="primary" disabled={!valid || busy || milestones.length === 0} loading={busy} onClick={() => void create()}>
                {busy ? "Creating…" : `Create ${selected.length} task${selected.length === 1 ? "" : "s"}`}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
