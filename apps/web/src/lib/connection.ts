import { useSyncExternalStore } from "react";

// Quiet connection status for the footer: "Live" or "Reconnecting".
type State = "live" | "reconnecting";
let current: State = "live";
const listeners = new Set<() => void>();

export function setConnection(next: State) {
  if (next === current) return;
  current = next;
  listeners.forEach((l) => l());
}

export function useConnection(): State {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}
