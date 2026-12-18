// Create project: four steps, a review, then the project opens. Each step is
// checked before the next one shows. Nothing is saved until Create.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRoadmap, usePeople } from "../lib/api";
import { useSave } from "../lib/save";
import { codeFrom, hasErrors, validateProject, type Errors, type ProjectForm } from "../lib/validation";
import { Button, DatePicker, Dialog, Field, Input, Select, Textarea } from "./ui";
import { ColourSwatches } from "./Forms";
import { cn } from "../lib/cn";
import { Badge } from "./ui";

const STEPS = ["Basics", "Planning", "Team", "Review"] as const;

const EMPTY: ProjectForm & { milestones: string; firstTasks: string; members: number[] } = {
  clientId: "",
  name: "",
  code: "",
  description: "",
  colour: "indigo",
  scope: "",
  projectManagerId: "",
  startDate: null,
  ourDate: null,
  clientDate: null,
  milestones: "",
  firstTasks: "",
  members: [],
};

export function ProjectWizard({ open, onClose, clientId }: { open: boolean; onClose: () => void; clientId?: number | null }) {
  const navigate = useNavigate();
  const save = useSave();
  const roadmap = useRoadmap({ view: "team", clientId: null });
  const people = usePeople({ status: "active" });
  const team = (people.data?.items ?? []).filter((p) => p.role !== "client" && p.active);
  const clients = roadmap.data?.clients ?? [];

  const [step, setStep] = useState(0);
  const [form, setForm] = useState({ ...EMPTY, clientId: clientId ? String(clientId) : "" });
  const [errors, setErrors] = useState<Errors<ProjectForm>>({});
  const [busy, setBusy] = useState(false);
  const [codeTouched, setCodeTouched] = useState(false);
  const [openKey, setOpenKey] = useState(`${open}-${clientId ?? ""}`);
  const key = `${open}-${clientId ?? ""}`;
  if (key !== openKey) {
    setOpenKey(key);
    setStep(0);
    setForm({ ...EMPTY, clientId: clientId ? String(clientId) : "" });
    setErrors({});
    setCodeTouched(false);
  }

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  function next() {
    const stepErrors: Errors<ProjectForm> = validateProject(form);
    const relevant: Record<number, Array<keyof ProjectForm>> = {
      0: ["clientId", "name", "code"],
      1: ["startDate", "ourDate", "clientDate"],
      2: [],
      3: [],
    };
    const blocking = Object.fromEntries(Object.entries(stepErrors).filter(([k]) => relevant[step]?.includes(k as keyof ProjectForm)));
    setErrors(blocking);
    if (hasErrors(blocking)) return;
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  }

  async function create() {
    const milestones = form.milestones.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 12);
    const firstTasks = form.firstTasks.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 20);
    setBusy(true);
    let projectId: number | null = null;
    try {
      const created = await save(
        {
          action: "create",
          type: "project",
          data: {
            clientId: Number(form.clientId),
            code: form.code,
            name: form.name.trim(),
            colour: form.colour,
            description: form.description.trim() || null,
            scope: form.scope.trim() || null,
            projectManagerId: form.projectManagerId ? Number(form.projectManagerId) : null,
            startDate: form.startDate,
            ourDate: form.ourDate,
            clientDate: form.clientDate,
          },
        },
        "Project created",
      );
      projectId = created.id;
      if (!projectId) throw new Error("no id");

      if (form.members.length > 0) {
        await save({ action: "members.set", id: projectId, data: { userIds: form.members } }, "Team set");
      }
      const milestoneIds: number[] = [];
      for (const name of milestones) {
        const m = await save({ action: "create", type: "milestone", data: { projectId, name, position: milestoneIds.length } }, "Milestone added");
        if (m.id) milestoneIds.push(m.id);
      }
      if (firstTasks.length > 0 && milestoneIds[0]) {
        for (const text of firstTasks) {
          await save({ action: "create", type: "check", data: { milestoneId: milestoneIds[0], text, priority: "normal" } }, "Task added");
        }
      }
      onClose();
      navigate(`/projects/${projectId}`);
    } catch {
      // The toast said what went wrong. If the project itself was saved, open it so the rest can be finished there.
      if (projectId) {
        onClose();
        navigate(`/projects/${projectId}`);
      }
    } finally {
      setBusy(false);
    }
  }

  const clientName = clients.find((c) => String(c.id) === form.clientId)?.name ?? "";
  const pm = team.find((p) => String(p.id) === form.projectManagerId)?.name ?? "No project manager";
  const milestoneCount = form.milestones.split("\n").filter((s) => s.trim()).length;
  const taskCount = form.firstTasks.split("\n").filter((s) => s.trim()).length;

  return (
    <Dialog open={open} title="New project" onClose={onClose} width="max-w-2xl">
      <ol className="mb-5 flex gap-2" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className="flex flex-1 flex-col gap-1">
            <span className={cn("h-1 rounded-full", i <= step ? "bg-brand" : "bg-raised")} aria-hidden="true" />
            <span className={cn("text-xs font-semibold", i === step ? "text-ink" : "text-ink-2")} aria-current={i === step ? "step" : undefined}>
              {i + 1}. {s}
            </span>
          </li>
        ))}
      </ol>

      <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto pr-1">
        {step === 0 && (
          <>
            <Field label="Client" error={errors.clientId}>
              <Select value={form.clientId} onChange={(e) => set("clientId", e.target.value)} aria-label="Client" disabled={!!clientId}>
                <option value="">Choose a client</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Project name" error={errors.name}>
              <Input
                value={form.name}
                autoFocus
                onChange={(e) => {
                  const name = e.target.value;
                  setForm((f) => ({ ...f, name, code: codeTouched ? f.code : codeFrom(name) }));
                }}
              />
            </Field>
            <Field label="Project code" error={errors.code} hint="Up to 6 capital letters. Shown on every task.">
              <Input
                value={form.code}
                maxLength={6}
                onChange={(e) => {
                  setCodeTouched(true);
                  set("code", e.target.value.toUpperCase());
                }}
                className="w-32 font-semibold tracking-wide tabular"
              />
            </Field>
            <Field label="Description">
              <Textarea rows={2} value={form.description} onChange={(e) => set("description", e.target.value)} />
            </Field>
            <Field label="Scope">
              <Textarea rows={2} value={form.scope} onChange={(e) => set("scope", e.target.value)} />
            </Field>
            <Field label="Colour">
              <ColourSwatches value={form.colour} onChange={(c) => set("colour", c)} />
            </Field>
            <Field label="Project manager">
              <Select value={form.projectManagerId} onChange={(e) => set("projectManagerId", e.target.value)} aria-label="Project manager">
                <option value="">No project manager yet</option>
                {team.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </Select>
            </Field>
          </>
        )}

        {step === 1 && (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              <DatePicker label="Start date" value={form.startDate} onChange={(v) => set("startDate", v)} />
              <DatePicker label="Our target completion" value={form.ourDate} onChange={(v) => set("ourDate", v)} />
              <DatePicker label="Client target completion" value={form.clientDate} onChange={(v) => set("clientDate", v)} />
            </div>
            {errors.startDate && <p role="alert" className="text-sm text-risk">{errors.startDate}</p>}
            <Field label="First milestones" hint="One per line. You can add more later. Up to 12.">
              <Textarea rows={4} value={form.milestones} onChange={(e) => set("milestones", e.target.value)} placeholder={"Discovery\nBuild\nLaunch"} />
            </Field>
            <Field label="First tasks" hint="One per line. They go under the first milestone. Up to 20.">
              <Textarea rows={4} value={form.firstTasks} onChange={(e) => set("firstTasks", e.target.value)} placeholder={"Gather requirements\nAgree the scope"} />
            </Field>
          </>
        )}

        {step === 2 && (
          <Field label="Who works on this project" hint="Team members only. You can change this later on the project's Team tab.">
            <ul className="flex max-h-72 flex-col divide-y divide-line overflow-y-auto rounded-input border border-line">
              {team.map((p) => {
                const checked = form.members.includes(p.id);
                return (
                  <li key={p.id}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-raised">
                      <input
                        type="checkbox"
                        className="size-4 accent-brand"
                        checked={checked}
                        onChange={() =>
                          set("members", checked ? form.members.filter((id) => id !== p.id) : [...form.members, p.id])
                        }
                      />
                      <span className="flex-1">{p.name}</span>
                      {String(p.id) === form.projectManagerId && <Badge tone="brand">Project manager</Badge>}
                    </label>
                  </li>
                );
              })}
              {team.length === 0 && <li className="px-3 py-2 text-sm text-ink-2">No team members yet. An admin adds them under People.</li>}
            </ul>
          </Field>
        )}

        {step === 3 && (
          <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-3 text-sm">
            <dt className="text-ink-2">Client</dt><dd>{clientName || "—"}</dd>
            <dt className="text-ink-2">Project</dt><dd>{form.code && <span className="mr-2 font-semibold tracking-wide tabular">{form.code}</span>}{form.name || "—"}</dd>
            <dt className="text-ink-2">Project manager</dt><dd>{pm}</dd>
            <dt className="text-ink-2">Team</dt><dd>{form.members.length ? team.filter((p) => form.members.includes(p.id)).map((p) => p.name).join(", ") : "No one yet"}</dd>
            <dt className="text-ink-2">Dates</dt><dd>{[form.startDate && `Start ${form.startDate}`, form.ourDate && `Our target ${form.ourDate}`, form.clientDate && `Client target ${form.clientDate}`].filter(Boolean).join(" · ") || "No dates yet"}</dd>
            <dt className="text-ink-2">Starts with</dt><dd>{milestoneCount} milestone{milestoneCount === 1 ? "" : "s"}, {taskCount} task{taskCount === 1 ? "" : "s"}</dd>
          </dl>
        )}
      </div>

      <div className="mt-6 flex items-center justify-between gap-2 border-t border-line pt-4">
        <Button onClick={() => (step === 0 ? onClose() : setStep((s) => s - 1))} disabled={busy}>
          {step === 0 ? "Cancel" : (<><ChevronLeft size={14} /> Back</>)}
        </Button>
        {step < STEPS.length - 1 ? (
          <Button variant="primary" onClick={next}>
            Next <ChevronRight size={14} />
          </Button>
        ) : (
          <Button variant="primary" onClick={() => void create()} disabled={busy}>
            {busy ? "Creating…" : "Create project"}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
