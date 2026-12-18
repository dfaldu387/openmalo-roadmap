import { ApiError, useWrite } from "./api";
import { useToast } from "./toast";

/** One place that turns a write into a toast. Errors are shown in plain words and rethrown so the form can stay open. */
export function useSave() {
  const write = useWrite();
  const { toast } = useToast();
  return async function save(body: Record<string, unknown>, okMessage: string) {
    try {
      const result = await write.mutateAsync(body);
      toast({ message: okMessage, tone: "ok" });
      return result;
    } catch (err) {
      toast({ message: err instanceof ApiError ? err.message : "That didn't save. Try again.", tone: "error", ms: 7000 });
      throw err;
    }
  };
}

export function useBusy() {
  const write = useWrite();
  return write.isPending;
}
