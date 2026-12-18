import { useEffect, useMemo, useState, type ReactNode } from "react";
import { canMarkDone, requiresDateReason, PROJECT_COLOURS } from "@roadmap/shared";
import { useHistory } from "../lib/api";
import { useActions } from "../lib/actions";
import { fmtDate, pct, REASON_LABEL, STATUS, STATUS_ORDER, StatusIcon } from "../lib/format";
import type { CheckModel, MilestoneModel, ProjectModel, RoadmapModel, Status } from "../lib/types";
import { Button, Badge, DatePicker, Field, Input, Select, Sheet, Textarea } from "./ui";
import { ProofDialog, ReasonDialog, NewItemDialog } from "./Dialogs";
import { PROJECT_HEX } from "./Gantt";
import { cn } from "../lib/cn";
import { ColourSwatches } from "./Forms";

export type Target = { type: "project" | "milestone" | "check"; id: number } | null;

interface Props {
  target: Target;
  onClose: () => void;
  model: RoadmapModel | undefined;
  view: "team" | "client";
  isTeam: boolean;
  people: Array<{ id: number; name: string }>;
  onOpen: (t: Target) => void;
}

export function DetailSheet({ target, onClose, model, view, isTeam, people, onOpen }: Props) {
  const found = useMemo(() => findTarget(model, target), [model, target]);
  const canEdit = isTeam && view === "team";
  const title = found ? titleFor(found) : "Loading…";

  return (
    <Sheet open={target !== null} onClose={onClose} title={title} fullscreen={false}>
      {!found && target && <p className="text-sm text-ink-2">This item is no longer in the roadmap. It may have been archived.</p>}
      {found?.kind === "check" && <CheckForm key={`c${found.check.id}`} check={found.check} milestone={found.milestone} canEdit={canEdit} isTeam={isTeam} people={people} />}
      {found?.kind === "milestone" && <MilestoneForm key={`m${found.milestone.id}`} milestone={found.milestone} project={found.project} canEdit={canEdit} onOpen={onOpen} />}
      {found?.kind === "project" && <ProjectForm key={`p${found.project.id}`} project={found.project} canEdit={canEdit} onOpen={onOpen} />}
    </Sheet>
  );
}

type Found =
  | { kind: "check"; check: CheckModel; milestone: MilestoneModel; project: ProjectModel }
  | { kind: "milestone"; milestone: MilestoneModel; project: ProjectModel }
  | { kind: "project"; project: ProjectModel };

function findTarget(model: RoadmapModel | undefined, t: Target): Found | null {
  if (!model || !t) return null;
  for (const project of model.projects) {
    if (t.type === "project" && project.id === t.id) return { kind: "project", project };
    for (const milestone of project.milestones) {
      if (t.type === "milestone" && milestone.id === t.id) return { kind: "milestone", milestone, project };
      for (const check of milestone.checks) {
        if (t.type === "check" && check.id === t.id) return { kind: "check", check, milestone, project };
      }
    }
  }
  return null;
}

function titleFor(f: Found): string {
  if (f.kind === "project") return `${f.project.code} · ${f.project.name}`;
  if (f.kind === "milestone") return f.milestone.name;
  return f.check.text;
}

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-b border-line py-5 first:pt-0 last:border-0">
      <h3 className="card-title">{title}</h3>
      {children}
    </section>
  );
}

function ReadOnly({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs font-semibold text-ink-2">{label}</span>
      <span className="text-sm text-ink">{value || <span className="text-muted">Not set</span>}</span>
    </div>
  );
}

function History({ type, id, view }: { type: "project" | "milestone" | "check"; id: number; view: "team" | "client" }) {
  const h = useHistory({ type, id, view });
  if (h.isPending) return <p className="text-sm text-ink-2">Loading history…</p>;
  if (!h.data || h.data.events.length === 0) return <p className="text-sm text-ink-2">No changes recorded yet.</p>;
  return (
    <ol className="flex flex-col gap-2 text-sm">
      {h.data.events.slice(0, 50).map((e, i) => (
        <li key={i} className="border-l-2 border-line pl-3">
          <span className="text-ink">
            {e.field ?? (e.action === "created" ? "Added" : e.action === "archived" ? "Archived" : e.action === "restored" ? "Restored" : e.action)}
            {e.oldValue !== null && e.newValue !== null ? `: ${e.oldValue} → ${e.newValue}` : e.newValue ? `: ${e.newValue}` : ""}
          </span>
          {e.reason && <span className="block text-ink-2">Reason: {e.reason}</span>}
          <span className="block text-xs text-muted">{e.actor ? `${e.actor} · ` : ""}{fmtDate(e.at.slice(0, 10))}</span>
        </li>
      ))}
    </ol>
  );
}

function LinksEditor({ parentType, parentId, links, canEdit }: { parentType: "project" | "milestone" | "check"; parentId: number; links: Array<{ id: number; kind: string; url: string; label: string | null }>; canEdit: boolean }) {
  const { send } = useActions();
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<"call" | "spec" | "report" | "live" | "other" | "repo">("other");
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-3">
      {links.length === 0 && <p className="text-sm text-ink-2">No links yet.</p>}
      <ul className="flex flex-col gap-1">
        {links.map((l) => (
          <li key={l.id} className="flex items-center justify-between gap-2 text-sm">
            <a href={l.url} target="_blank" rel="noreferrer" className="truncate text-brand underline-offset-2 hover:underline">
              {l.label ?? l.url}
            </a>
            {canEdit && (
              <Button size="sm" variant="ghost" onClick={() => void send({ action: "link.remove", id: l.id }, "Link removed").catch(() => {})}>
                Remove
              </Button>
            )}
          </li>
        ))}
      </ul>
      {canEdit && (
        <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
          <Field label="Link" error={error}>
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
          </Field>
          <Field label="Label">
            <Input value={label} onChange={(e) => setLabel(e.target.value)} />
          </Field>
          <Button
            onClick={async () => {
              if (!/^https:\/\//i.test(url.trim())) return setError("Use a link that starts with https://");
              setError(null);
              try {
                await send({ action: "link.add", data: { parentType, parentId, kind, url: url.trim(), label: label.trim() || undefined } }, "Link added");
                setUrl("");
                setLabel("");
              } catch {
                /* the toast already said why */
              }
            }}
          >
            Add link
          </Button>
          <Select aria-label="Link kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="col-span-3">
            <option value="other">Other</option>
            <option value="call">Call notes</option>
            <option value="spec">Spec</option>
            <option value="report">Report</option>
            <option value="live">Live site</option>
            <option value="repo">Code repository (team only)</option>
          </Select>
        </div>
      )}
    </div>
  );
}

/** Saves a diff of draft against the original. Date moves ask for a reason; Done asks for proof first. */
function useCommit(args: { type: "project" | "milestone" | "check"; id: number; original: Record<string, unknown>; draft: Record<string, unknown>; dateKeys: string[]; doneCheck?: boolean }) {
  const { send } = useActions();
  const [pending, setPending] = useState<null | { kind: "reason" } | { kind: "proof" }>(null);
  const [saving, setSaving] = useState(false);

  const changed = Object.keys(args.draft).filter((k) => JSON.stringify(args.draft[k] ?? null) !== JSON.stringify(args.original[k] ?? null));
  const movedDates = changed.filter((k) => args.dateKeys.includes(k) && requiresDateReason(args.original[k] as string | null, args.draft[k] as string | null));

  /** Sends the changed fields. `extra` carries values that are not yet in the draft, such as proof. */
  async function run(reason?: string, extra?: Record<string, unknown>) {
    setSaving(true);
    try {
      const data: Record<string, unknown> = {};
      for (const k of changed) data[k] = args.draft[k] ?? null;
      Object.assign(data, extra ?? {});
      await send({ action: "update", type: args.type, id: args.id, data, ...(reason ? { reason } : {}) }, "Saved");
    } catch {
      /* the toast already explained */
    } finally {
      setSaving(false);
      setPending(null);
    }
  }

  function save() {
    if (changed.length === 0) return;
    if (args.doneCheck && args.draft.status === "done") {
      const proof = canMarkDone({ proofUrl: (args.draft.proofUrl as string) ?? null, proofNote: (args.draft.proofNote as string) ?? null });
      if (!proof.ok) return setPending({ kind: "proof" });
    }
    if (movedDates.length > 0) return setPending({ kind: "reason" });
    void run();
  }

  return { save, pending, setPending, run, saving, dirty: changed.length > 0, movedDates };
}

// ---------------------------------------------------------------------------
// Check
// ---------------------------------------------------------------------------
function CheckForm({ check, milestone, canEdit, isTeam, people }: { check: CheckModel; milestone: MilestoneModel; canEdit: boolean; isTeam: boolean; people: Array<{ id: number; name: string }> }) {
  const { archive } = useActions();
  const original = useMemo(
    () => ({
      text: check.text,
      status: check.status,
      ownerId: check.ownerId ?? null,
      dueDate: check.dueDate,
      freeToPick: check.freeToPick ?? false,
      windowDays: check.windowDays,
      currentState: check.currentState,
      noteForClient: check.noteForClient,
      noteInternal: check.noteInternal ?? null,
      proofUrl: check.proofUrl,
      proofNote: check.proofNote,
      sourceLabel: check.sourceLabel ?? null,
      sourceFolder: check.sourceFolder ?? null,
    }),
    [check],
  );
  const [draft, setDraft] = useState<Record<string, unknown>>(original);
  useEffect(() => setDraft(original), [original]);
  const set = (k: string, v: unknown) => setDraft((d) => ({ ...d, [k]: v }));
  const commit = useCommit({ type: "check", id: check.id, original, draft, dateKeys: ["dueDate"], doneCheck: true });
  const meta = STATUS[check.status];

  return (
    <div className="flex flex-col">
      <Section title="Status">
        {canEdit ? (
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Status">
            {STATUS_ORDER.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={draft.status === s}
                onClick={() => set("status", s as Status)}
                className={cn(
                  "flex items-center gap-2 rounded-input border px-2.5 py-2 text-left text-sm",
                  draft.status === s ? "border-brand bg-brand/10 font-semibold" : "border-line hover:bg-raised",
                )}
              >
                <StatusIcon status={s} />
                {STATUS[s].label}
              </button>
            ))}
          </div>
        ) : (
          <p className="flex items-center gap-2 text-sm"><meta.Icon size={14} className={meta.colour} /> {meta.label}</p>
        )}
        {check.status === "needs_client" && check.statusSince && <p className="text-sm text-ink-2">Waiting since {fmtDate(check.statusSince)}</p>}
        {check.flags.reasons.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {check.flags.reasons.map((r) => (
              <Badge key={r} tone="risk">{REASON_LABEL[r] ?? r}</Badge>
            ))}
          </div>
        )}
      </Section>

      <Section title="The check">
        {canEdit ? (
          <Field label="What needs doing">
            <Textarea rows={2} value={String(draft.text ?? "")} onChange={(e) => set("text", e.target.value)} />
          </Field>
        ) : (
          <ReadOnly label="What needs doing" value={check.text} />
        )}
        <div className="grid grid-cols-2 gap-4">
          {canEdit && isTeam ? (
            <Field label="Owner">
              <Select value={draft.ownerId === null ? "" : String(draft.ownerId)} onChange={(e) => set("ownerId", e.target.value === "" ? null : Number(e.target.value))} className="w-full">
                <option value="">Nobody</option>
                {people.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </Select>
            </Field>
          ) : (
            <ReadOnly label="Owner" value={check.ownerName ?? "Nobody yet"} />
          )}
          {canEdit ? (
            <Field label="Due date" hint={`Leave empty to use the milestone's our date (${fmtDate(milestone.ourDate)}).`}>
              <DatePicker label="due date" value={(draft.dueDate as string | null) ?? null} onChange={(v) => set("dueDate", v)} />
            </Field>
          ) : (
            <ReadOnly label="Due" value={check.effectiveDue ? fmtDate(check.effectiveDue) : null} />
          )}
        </div>
        {canEdit && isTeam && (
          <div className="grid grid-cols-2 gap-4">
            <Field label="Time window (clean days)" hint="Empty if none is needed.">
              <Input type="number" min={1} max={365} value={draft.windowDays === null || draft.windowDays === undefined ? "" : String(draft.windowDays)} onChange={(e) => set("windowDays", e.target.value === "" ? null : Number(e.target.value))} />
            </Field>
            <label className="flex items-center gap-2 pt-6 text-sm">
              <input type="checkbox" checked={!!draft.freeToPick} onChange={(e) => set("freeToPick", e.target.checked)} className="size-4 accent-brand" />
              Free to pick up
            </label>
          </div>
        )}
        {canEdit ? (
          <Field label="Current state">
            <Input value={String(draft.currentState ?? "")} onChange={(e) => set("currentState", e.target.value)} />
          </Field>
        ) : (
          <ReadOnly label="Current state" value={check.currentState} />
        )}
      </Section>

      <Section title="Notes">
        {canEdit ? (
          <Field label="Note for the client" hint="Visible to the client.">
            <Textarea rows={2} value={String(draft.noteForClient ?? "")} onChange={(e) => set("noteForClient", e.target.value)} />
          </Field>
        ) : (
          <ReadOnly label="Note for you" value={check.noteForClient} />
        )}
        {isTeam && canEdit && (
          <Field label="Team note" hint="Never shown to the client.">
            <Textarea rows={2} value={String(draft.noteInternal ?? "")} onChange={(e) => set("noteInternal", e.target.value)} />
          </Field>
        )}
        {isTeam && !canEdit && <ReadOnly label="Team note" value={check.noteInternal} />}
      </Section>

      <Section title="Proof">
        {canEdit ? (
          <div className="flex flex-col gap-3">
            <Field label="Link to proof" hint="Required before a check can be Done.">
              <Input value={String(draft.proofUrl ?? "")} onChange={(e) => set("proofUrl", e.target.value)} placeholder="https://" />
            </Field>
            <Field label="Or a short report">
              <Textarea rows={2} value={String(draft.proofNote ?? "")} onChange={(e) => set("proofNote", e.target.value)} />
            </Field>
          </div>
        ) : (
          <div className="flex flex-col gap-2 text-sm">
            {check.proofUrl ? <a href={check.proofUrl} target="_blank" rel="noreferrer" className="text-brand underline-offset-2 hover:underline">View proof</a> : null}
            {check.proofNote && <p>{check.proofNote}</p>}
            {!check.proofUrl && !check.proofNote && <p className="text-ink-2">No proof yet.</p>}
          </div>
        )}
      </Section>

      {isTeam && (
        <Section title="Source">
          {canEdit ? (
            <div className="grid grid-cols-2 gap-4">
              <Field label="Where it came from"><Input value={String(draft.sourceLabel ?? "")} onChange={(e) => set("sourceLabel", e.target.value)} /></Field>
              <Field label="Folder"><Input value={String(draft.sourceFolder ?? "")} onChange={(e) => set("sourceFolder", e.target.value)} /></Field>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4">
              <ReadOnly label="Where it came from" value={check.sourceLabel} />
              <ReadOnly label="Folder" value={check.sourceFolder} />
            </div>
          )}
        </Section>
      )}

      <Section title="Links">
        <LinksEditor parentType="check" parentId={check.id} links={check.links} canEdit={canEdit} />
      </Section>

      {canEdit && (
        <div className="sticky bottom-0 -mx-5 flex items-center justify-between gap-3 border-t border-line bg-surface px-5 py-3">
          <span className="text-xs text-ink-2">{commit.dirty ? "Unsaved changes" : "Everything is saved"}</span>
          <div className="flex gap-2">
            <Button variant="danger" onClick={() => void archive("check", check.id, "Check")}>Archive</Button>
            <Button variant="primary" disabled={!commit.dirty || commit.saving} onClick={commit.save}>Save changes</Button>
          </div>
        </div>
      )}

      <Section title="History">
        <History type="check" id={check.id} view={isTeam ? "team" : "client"} />
      </Section>

      <ProofDialog
        check={commit.pending?.kind === "proof" ? check : null}
        onCancel={() => commit.setPending(null)}
        onConfirm={(proof) => {
          commit.setPending(null);
          void commit.run(undefined, proof);
        }}
      />
      <ReasonDialog
        open={commit.pending?.kind === "reason"}
        title={`Moving ${commit.movedDates.map((k) => (k === "dueDate" ? "the due date" : k)).join(" and ")} from ${fmtDate(original.dueDate as string | null)} to ${fmtDate(draft.dueDate as string | null)}.`}
        onCancel={() => commit.setPending(null)}
        onConfirm={(reason) => void commit.run(reason)}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Milestone
// ---------------------------------------------------------------------------
function MilestoneForm({ milestone, project, canEdit, onOpen }: { milestone: MilestoneModel; project: ProjectModel; canEdit: boolean; onOpen: (t: Target) => void }) {
  const { archive } = useActions();
  const [adding, setAdding] = useState(false);
  const original = useMemo(
    () => ({
      name: milestone.name,
      description: milestone.description,
      startDate: milestone.startDate,
      ourDate: milestone.ourDate,
      clientDate: milestone.clientDate,
      warningKind: milestone.warningKind,
      warningText: milestone.warningText,
    }),
    [milestone],
  );
  const [draft, setDraft] = useState<Record<string, unknown>>(original);
  useEffect(() => setDraft(original), [original]);
  const set = (k: string, v: unknown) => setDraft((d) => ({ ...d, [k]: v }));
  const commit = useCommit({ type: "milestone", id: milestone.id, original, draft, dateKeys: ["startDate", "ourDate", "clientDate"] });

  return (
    <div className="flex flex-col">
      <Section title="Progress">
        <div className="flex items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-done transition-[width] duration-300" style={{ width: pct(milestone.progress.ratio) }} /></div>
          <span className="text-sm tabular">{milestone.progress.done} of {milestone.progress.total} · {pct(milestone.progress.ratio)}</span>
        </div>
        {milestone.flags.reasons.length > 0 && (
          <div className="flex flex-wrap gap-2">{milestone.flags.reasons.map((r) => <Badge key={r} tone="risk">{REASON_LABEL[r] ?? r}</Badge>)}</div>
        )}
      </Section>

      <Section title="Milestone">
        {canEdit ? (
          <>
            <Field label="Name"><Input value={String(draft.name ?? "")} onChange={(e) => set("name", e.target.value)} /></Field>
            <Field label="What it proves when accepted"><Textarea rows={2} value={String(draft.description ?? "")} onChange={(e) => set("description", e.target.value)} /></Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Start"><DatePicker label="start date" value={(draft.startDate as string | null) ?? null} onChange={(v) => set("startDate", v)} /></Field>
              <Field label="Our date"><DatePicker label="our date" value={(draft.ourDate as string | null) ?? null} onChange={(v) => set("ourDate", v)} /></Field>
              <Field label="Client date"><DatePicker label="client date" value={(draft.clientDate as string | null) ?? null} onChange={(v) => set("clientDate", v)} /></Field>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Warning">
                <Select value={String(draft.warningKind)} onChange={(e) => set("warningKind", e.target.value)} className="w-full">
                  <option value="none">None</option>
                  <option value="fixed_date">Fixed date</option>
                  <option value="risk">Risk</option>
                </Select>
              </Field>
              {draft.warningKind !== "none" && (
                <Field label="Warning text"><Input value={String(draft.warningText ?? "")} onChange={(e) => set("warningText", e.target.value)} /></Field>
              )}
            </div>
          </>
        ) : (
          <div className="grid grid-cols-3 gap-3">
            <ReadOnly label="Start" value={fmtDate(milestone.startDate)} />
            <ReadOnly label="Our date" value={fmtDate(milestone.ourDate)} />
            <ReadOnly label="Client date" value={fmtDate(milestone.clientDate)} />
            {milestone.description && <div className="col-span-3"><ReadOnly label="What it proves" value={milestone.description} /></div>}
            {milestone.warningKind !== "none" && <div className="col-span-3"><ReadOnly label="Warning" value={milestone.warningText ?? "Fixed date"} /></div>}
          </div>
        )}
      </Section>

      <Section title="Checks">
        <ul className="flex flex-col gap-1">
          {milestone.checks.map((c) => {
            const Meta = STATUS[c.status];
            return (
              <li key={c.id}>
                <button type="button" onClick={() => onOpen({ type: "check", id: c.id })} className="flex w-full items-center gap-2 rounded-input px-2 py-1.5 text-left text-sm hover:bg-raised">
                  <Meta.Icon size={14} className={Meta.colour} />
                  <span className="flex-1 truncate">{c.text}</span>
                  <span className="text-xs text-ink-2">{Meta.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {canEdit && <Button size="sm" onClick={() => setAdding(true)}>Add check</Button>}
        <NewItemDialog kind="check" open={adding} parentId={milestone.id} onClose={() => setAdding(false)} />
      </Section>

      <Section title="Links">
        <LinksEditor parentType="milestone" parentId={milestone.id} links={milestone.links} canEdit={canEdit} />
      </Section>

      {canEdit && (
        <div className="sticky bottom-0 -mx-5 flex items-center justify-between gap-3 border-t border-line bg-surface px-5 py-3">
          <span className="text-xs text-ink-2">{commit.dirty ? "Unsaved changes" : "Everything is saved"}</span>
          <div className="flex gap-2">
            <Button variant="danger" onClick={() => void archive("milestone", milestone.id, "Milestone")}>Archive</Button>
            <Button variant="primary" disabled={!commit.dirty || commit.saving} onClick={commit.save}>Save changes</Button>
          </div>
        </div>
      )}

      <Section title="History">
        <History type="milestone" id={milestone.id} view={canEdit ? "team" : "client"} />
      </Section>

      <ReasonDialog
        open={commit.pending?.kind === "reason"}
        title={`Moving a date that already had a value in ${milestone.name}.`}
        onCancel={() => commit.setPending(null)}
        onConfirm={(reason) => void commit.run(reason)}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Project
// ---------------------------------------------------------------------------
function ProjectForm({ project, canEdit, onOpen }: { project: ProjectModel; canEdit: boolean; onOpen: (t: Target) => void }) {
  const { archive } = useActions();
  const [adding, setAdding] = useState(false);
  const original = useMemo(
    () => ({ code: project.code, name: project.name, subtitle: project.subtitle, colour: project.colour, description: project.description, scope: project.scope }),
    [project],
  );
  const [draft, setDraft] = useState<Record<string, unknown>>(original);
  useEffect(() => setDraft(original), [original]);
  const set = (k: string, v: unknown) => setDraft((d) => ({ ...d, [k]: v }));
  const commit = useCommit({ type: "project", id: project.id, original, draft, dateKeys: [] });

  return (
    <div className="flex flex-col">
      <Section title="Progress">
        <div className="flex items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-done transition-[width] duration-300" style={{ width: pct(project.progress.ratio) }} /></div>
          <span className="text-sm tabular">{project.progress.done}/{project.progress.total} · {pct(project.progress.ratio)}</span>
        </div>
      </Section>

      <Section title="Project">
        {canEdit ? (
          <>
            <div className="grid grid-cols-[120px_1fr] gap-4">
              <Field label="Code"><Input maxLength={6} value={String(draft.code ?? "")} onChange={(e) => set("code", e.target.value.toUpperCase())} /></Field>
              <Field label="Name"><Input value={String(draft.name ?? "")} onChange={(e) => set("name", e.target.value)} /></Field>
            </div>
            <Field label="Subtitle"><Input value={String(draft.subtitle ?? "")} onChange={(e) => set("subtitle", e.target.value)} /></Field>
            <Field label="Colour">
              <ColourSwatches value={String(draft.colour ?? "")} onChange={(c) => set("colour", c)} />
            </Field>
            <Field label="Description"><Textarea rows={2} value={String(draft.description ?? "")} onChange={(e) => set("description", e.target.value)} /></Field>
            <Field label="Scope"><Textarea rows={3} value={String(draft.scope ?? "")} onChange={(e) => set("scope", e.target.value)} /></Field>
          </>
        ) : (
          <>
            <ReadOnly label="Subtitle" value={project.subtitle} />
            <ReadOnly label="Description" value={project.description} />
            <ReadOnly label="Scope" value={project.scope} />
          </>
        )}
      </Section>

      <Section title="Milestones">
        <ul className="flex flex-col gap-1">
          {project.milestones.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => onOpen({ type: "milestone", id: m.id })} className="flex w-full items-center gap-2 rounded-input px-2 py-1.5 text-left text-sm hover:bg-raised">
                <span className="flex-1 truncate">{m.name}</span>
                <span className="text-xs tabular text-ink-2">{m.progress.done} of {m.progress.total}</span>
                <span className="text-xs text-ink-2">{fmtDate(m.ourDate)}</span>
              </button>
            </li>
          ))}
        </ul>
        {canEdit && <Button size="sm" onClick={() => setAdding(true)}>Add milestone</Button>}
        <NewItemDialog kind="milestone" open={adding} parentId={project.id} onClose={() => setAdding(false)} />
      </Section>

      <Section title="Links">
        <LinksEditor parentType="project" parentId={project.id} links={project.links} canEdit={canEdit} />
      </Section>

      {canEdit && (
        <div className="sticky bottom-0 -mx-5 flex items-center justify-between gap-3 border-t border-line bg-surface px-5 py-3">
          <span className="text-xs text-ink-2">{commit.dirty ? "Unsaved changes" : "Everything is saved"}</span>
          <div className="flex gap-2">
            <Button variant="danger" onClick={() => void archive("project", project.id, "Project")}>Archive</Button>
            <Button variant="primary" disabled={!commit.dirty || commit.saving} onClick={commit.save}>Save changes</Button>
          </div>
        </div>
      )}

      <Section title="History">
        <History type="project" id={project.id} view={canEdit ? "team" : "client"} />
      </Section>
    </div>
  );
}
