import { useState } from "react";
import { useRequests, useRoadmap } from "../lib/api";
import { useScope } from "../lib/scope";
import { fmtDate } from "../lib/format";
import type { RequestModel } from "../lib/types";
import { PageHeader } from "../components/PageHeader";
import { AcceptDialog, DeclineDialog } from "../components/Dialogs";
import { Badge, Button, Skeleton } from "../components/ui";

export function RequestsPage() {
  const scope = useScope();
  const requests = useRequests(scope.activeClientId);
  const roadmap = useRoadmap({ view: scope.view, clientId: scope.activeClientId });
  const [accepting, setAccepting] = useState<RequestModel | null>(null);
  const [declining, setDeclining] = useState<RequestModel | null>(null);
  const isTeam = scope.isTeam && scope.view === "team";

  const milestones = (roadmap.data?.projects ?? [])
    .filter((p) => !p.archived && p.code !== "REQ")
    .flatMap((p) => p.milestones.filter((m) => !m.archived).map((m) => ({ id: m.id, label: `${p.code} · ${m.name}` })));

  const list = requests.data?.requests ?? [];
  const open = list.filter((r) => r.state === "new");
  const accepted = list.filter((r) => r.state === "accepted");
  const declined = list.filter((r) => r.state === "declined");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Requests" health={roadmap.data?.health} />
      <div className="flex-1 overflow-y-auto p-4">
        {!requests.data && <div className="flex flex-col gap-2">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>}
        {requests.data && list.length === 0 && (
          <p className="py-16 text-center text-sm text-ink-2">No requests. Use Request an item to ask for something new.</p>
        )}

        {open.length > 0 && (
          <Group title={`New (${open.length})`}>
            {open.map((r) => (
              <Card key={r.id} r={r}>
                {isTeam ? (
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" variant="primary" onClick={() => setAccepting(r)}>Accept</Button>
                    <Button size="sm" variant="danger" onClick={() => setDeclining(r)}>Decline</Button>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-ink-2">Waiting for the team to accept or decline.</p>
                )}
              </Card>
            ))}
          </Group>
        )}

        {accepted.length > 0 && (
          <Group title={`Accepted (${accepted.length})`}>
            {accepted.map((r) => (
              <Card key={r.id} r={r}>
                {r.accepted && (
                  <p className="mt-2 text-sm text-ink-2">
                    {r.accepted.milestone}
                    {r.accepted.owner ? ` · ${r.accepted.owner}` : ""}
                    {r.accepted.ourDate ? ` · our date ${fmtDate(r.accepted.ourDate)}` : ""}
                    {" · "}
                    {r.accepted.status === "done" ? <Badge tone="done">Done{r.accepted.doneDate ? ` ${fmtDate(r.accepted.doneDate)}` : ""}</Badge> : "In progress"}
                  </p>
                )}
              </Card>
            ))}
          </Group>
        )}

        {declined.length > 0 && (
          <Group title={`Declined (${declined.length})`}>
            {declined.map((r) => (
              <Card key={r.id} r={r}>
                {r.declineReason && <p className="mt-2 text-sm text-ink-2">Reason: {r.declineReason}</p>}
              </Card>
            ))}
          </Group>
        )}
      </div>

      <AcceptDialog
        open={accepting !== null}
        requestId={accepting?.id ?? null}
        requestWhat={accepting?.what ?? ""}
        milestones={milestones}
        people={roadmap.data?.people ?? []}
        onClose={() => setAccepting(null)}
      />
      <DeclineDialog requestId={declining?.id ?? null} requestWhat={declining?.what ?? ""} onClose={() => setDeclining(null)} />
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-6 flex flex-col gap-3">
      <h2 className="group-title">{title}</h2>
      {children}
    </section>
  );
}

function Card({ r, children }: { r: RequestModel; children?: React.ReactNode }) {
  return (
    <article className="rounded-card border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-semibold">{r.what}</p>
        <span className="text-xs text-ink-2">{fmtDate(r.submittedDate)}</span>
      </div>
      <p className="mt-1 text-xs text-ink-2">
        {r.askedBy ? `${r.askedBy}` : "A client"}
        {r.wantedProject ? ` · ${r.wantedProject}` : ""}
        {r.wantedBy ? ` · wanted by ${fmtDate(r.wantedBy)}` : ""}
        {r.priority && r.priority !== "normal" ? ` · ${r.priority} priority` : ""}
      </p>
      {r.details && <p className="mt-2 text-sm text-ink-2">{r.details}</p>}
      {children}
    </article>
  );
}
