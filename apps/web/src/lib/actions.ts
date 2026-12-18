import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { ApiError, useWrite } from "./api";
import { useToast } from "./toast";
import type { CheckModel, RoadmapModel, Status } from "./types";

// Every change to the roadmap goes through here. Checks update optimistically:
// the screen changes at once, and reverts with a plain message if the server refuses.

type Patch = Partial<Pick<CheckModel, "status" | "text" | "ownerId" | "ownerName" | "dueDate">> & { text?: string };

function applyToChecks(model: RoadmapModel, checkId: number, patch: Patch): RoadmapModel {
  return {
    ...model,
    projects: model.projects.map((p) => ({
      ...p,
      milestones: p.milestones.map((m) => ({
        ...m,
        checks: m.checks.map((c) => (c.id === checkId ? { ...c, ...patch } : c)),
      })),
    })),
  };
}

export function useActions() {
  const qc = useQueryClient();
  const write = useWrite();
  const { toast } = useToast();

  /** Writes to the server. Shows a plain message on failure and rethrows so callers can stop. */
  async function send(body: Record<string, unknown>, okMessage: string, undo?: () => Promise<void>) {
    try {
      const result = await write.mutateAsync(body);
      toast({ message: okMessage, tone: "ok", undo });
      return result;
    } catch (err) {
      toast({ message: err instanceof ApiError ? err.message : "That didn't save. Try again.", tone: "error", ms: 7000 });
      throw err;
    }
  }

  /** Optimistic check update with rollback. Returns after the server answers. */
  async function changeCheck(check: CheckModel, patch: Patch, data: Record<string, unknown>, okMessage: string, undoData?: Record<string, unknown>, undoPatch?: Patch, reason?: string) {
    const snapshot = qc.getQueriesData<RoadmapModel>({ queryKey: ["roadmap"] });
    qc.setQueriesData<RoadmapModel>({ queryKey: ["roadmap"] }, (old) => (old ? applyToChecks(old, check.id, patch) : old));
    try {
      await write.mutateAsync({ action: "update", type: "check", id: check.id, data, ...(reason ? { reason } : {}) });
      const undo = undoData
        ? async () => {
            qc.setQueriesData<RoadmapModel>({ queryKey: ["roadmap"] }, (old) => (old ? applyToChecks(old, check.id, undoPatch ?? {}) : old));
            await write.mutateAsync({ action: "update", type: "check", id: check.id, data: undoData });
          }
        : undefined;
      toast({ message: okMessage, tone: "ok", undo });
    } catch (err) {
      for (const [key, data] of snapshot) qc.setQueryData(key as QueryKey, data);
      toast({ message: err instanceof ApiError ? err.message : "That didn't save, so it was reverted. Try again.", tone: "error", ms: 7000 });
      throw err;
    }
  }

  function setStatus(check: CheckModel, status: Status) {
    if (status === check.status) return Promise.resolve();
    const label = `Status set to ${statusWord(status)}`;
    return changeCheck(
      check,
      { status },
      { status },
      label,
      { status: check.status },
      { status: check.status },
    );
  }

  function archive(type: "project" | "milestone" | "check", id: number, label: string) {
    return send({ action: "archive", type, id }, `${label} archived`, async () => {
      await send({ action: "restore", type, id }, `${label} restored`);
    });
  }

  return { send, changeCheck, setStatus, archive, busy: write.isPending };
}

function statusWord(s: Status): string {
  return ({ not_started: "Not started", in_progress: "In progress", at_risk: "At risk", blocked: "Blocked", needs_client: "Needs client", done: "Done" } as const)[s];
}
