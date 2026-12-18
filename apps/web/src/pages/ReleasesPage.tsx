// Releases: what went live, where and when. Filter by client, project, environment and date.
import { useState, type FormEvent } from "react";
import { useRoadmap, useReleases, useWrite } from "../lib/api";
import { useScope } from "../lib/scope";
import { useSave } from "../lib/save";
import { fmtDate } from "../lib/format";
import type { ReleaseModel } from "../lib/types";
import { ReleaseDialog } from "../components/Dialogs";
import { EmptyState, ErrorState, PageTitle } from "../components/kit";
import { Badge, Button, Dialog, Field, Select, Skeleton, Textarea } from "../components/ui";

export function ReleasesPage() {
  const scope = useScope();
  const [projectId, setProjectId] = useState("");
  const [environment, setEnvironment] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [recording, setRecording] = useState(false);
  const [editing, setEditing] = useState<ReleaseModel | null>(null);

  const releases = useReleases({
    view: scope.view,
    clientId: scope.activeClientId,
    projectId: projectId ? Number(projectId) : null,
    environment: environment || null,
    from: from || undefined,
    to: to || undefined,
  });
  const roadmap = useRoadmap({ view: scope.view, clientId: scope.activeClientId });
  const projects = (roadmap.data?.projects ?? []).filter((p) => !p.archived && p.code !== "REQ");
  const list = releases.data?.releases ?? [];
  const filtered = Boolean(projectId || environment || from || to);

  const canRecord = scope.isTeam && scope.view === "team" && scope.activeClientId !== null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageTitle
        title="Releases"
        tone="coral"
        subtitle={releases.data ? `${list.length} shown${scope.activeClientId ? "" : " across all clients"}` : undefined}
        actions={
          canRecord ? (
            <Button variant="primary" onClick={() => setRecording(true)}>Record a release</Button>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-2">
        <Select aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">All projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.code} · {p.name}</option>
          ))}
        </Select>
        <Select aria-label="Environment" value={environment} onChange={(e) => setEnvironment(e.target.value)}>
          <option value="">Staging and production</option>
          <option value="production">Production only</option>
          <option value="staging">Staging only</option>
        </Select>
        <label className="flex items-center gap-2 text-sm text-ink-2">
          From
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-8 rounded-input border border-line bg-canvas px-2 text-sm" />
        </label>
        <label className="flex items-center gap-2 text-sm text-ink-2">
          To
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-8 rounded-input border border-line bg-canvas px-2 text-sm" />
        </label>
        {filtered && (
          <Button size="sm" variant="ghost" onClick={() => { setProjectId(""); setEnvironment(""); setFrom(""); setTo(""); }}>Clear filters</Button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {releases.isError && <ErrorState message={(releases.error as Error).message} onRetry={() => void releases.refetch()} />}
        {!releases.data && !releases.isError && <div className="flex flex-col gap-2" aria-busy="true">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>}
        {releases.data && list.length === 0 && (
          <EmptyState
            title={filtered ? "No releases match these filters" : "Nothing has gone live yet"}
            body={filtered ? "Try a wider date range or clear the filters." : "Releases appear here when work goes live on staging or production."}
            action={canRecord && !filtered ? <Button variant="primary" onClick={() => setRecording(true)}>Record a release</Button> : undefined}
          />
        )}
        {list.length > 0 && (
          <ol className="flex flex-col divide-y divide-line rounded-card border border-line bg-surface">
            {list.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start gap-x-6 gap-y-2 px-4 py-4">
                <span className="w-24 shrink-0 text-sm tabular text-ink-2">{fmtDate(r.releasedDate)}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{r.title}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-2">
                    <Badge tone={r.environment === "production" ? "done" : "brand"}>{r.environment === "production" ? "Production" : "Staging"}</Badge>
                    <Badge>{r.type === "feature" ? "Feature" : r.type === "fix" ? "Fix" : "Data fix"}</Badge>
                    {r.projectCode && <span className="font-semibold tracking-wide tabular">{r.projectCode}</span>}
                    {r.status !== "live" && <Badge tone="risk">{r.status === "partial" ? "Partly live" : "Rolled back"}</Badge>}
                    {r.checkText && <span>· {r.checkText}</span>}
                    {r.releasedBy && r.releasedBy.length > 0 && <span>· by {r.releasedBy.join(", ")}</span>}
                  </div>
                  {r.note && <p className="mt-2 text-sm text-ink-2">{r.note}</p>}
                </div>
                {scope.isTeam && scope.view === "team" && (
                  <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>Edit</Button>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>

      {canRecord && scope.activeClientId !== null && (
        <ReleaseDialog
          open={recording}
          onClose={() => setRecording(false)}
          clientId={scope.activeClientId}
          projects={projects.map((p) => ({ id: p.id, code: p.code, name: p.name }))}
        />
      )}
      {editing && <ReleaseEditDialog release={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ReleaseEditDialog({ release, onClose }: { release: ReleaseModel; onClose: () => void }) {
  const save = useSave();
  const write = useWrite();
  const [status, setStatus] = useState<ReleaseModel["status"]>(release.status);
  const [note, setNote] = useState(release.note ?? "");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const data: Record<string, unknown> = {};
    if (status !== release.status) data.status = status;
    if (note.trim() !== (release.note ?? "")) data.note = note.trim() || null;
    if (Object.keys(data).length === 0) return onClose();
    setError(null);
    try {
      await save({ action: "release.update", type: "release", id: release.id, data }, "Release updated");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The release was not updated.");
    }
  }

  return (
    <Dialog open title="Edit release" onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <p className="text-sm font-semibold">{release.title}</p>
        <Field label="What is live now">
          <Select value={status} onChange={(e) => setStatus(e.target.value as ReleaseModel["status"])} aria-label="Status">
            <option value="live">Live</option>
            <option value="partial">Partly live</option>
            <option value="rolled_back">Rolled back</option>
          </Select>
        </Field>
        <Field label="Note">
          <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {error && <p role="alert" className="text-sm text-risk">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={write.isPending}>Save release</Button>
        </div>
      </form>
    </Dialog>
  );
}
