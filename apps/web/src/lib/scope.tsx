import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import type { Me, RoadmapModel } from "./types";

// Which client and which view. Kept in the URL so a view can be shared as a link.
// A client user is always locked to their own company and to the Client View.
export interface Scope {
  me: Me;
  isTeam: boolean;
  /** null means "All Clients" (team only). */
  clientId: number | null;
  setClientId: (id: number | null) => void;
  view: "team" | "client";
  setView: (v: "team" | "client", fallbackClientId?: number) => void;
  /** The client the data is for. Always set in Client View. */
  activeClientId: number | null;
}

const ScopeContext = createContext<Scope | null>(null);

export function ScopeProvider({ me, children }: { me: Me; children: ReactNode }) {
  const [params, setParams] = useSearchParams();
  const isTeam = me.role !== "client";

  const rawClient = params.get("client");
  const urlClient = rawClient && /^\d+$/.test(rawClient) ? Number(rawClient) : null;
  const rawView = params.get("view");

  const clientId = isTeam ? urlClient : me.clientId;
  const view: "team" | "client" = isTeam ? (rawView === "client" ? "client" : "team") : "client";

  const update = useCallback(
    (mutate: (p: URLSearchParams) => void) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          mutate(next);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const setClientId = useCallback(
    (id: number | null) =>
      update((p) => {
        if (id === null) p.delete("client");
        else p.set("client", String(id));
      }),
    [update],
  );

  const setView = useCallback(
    (v: "team" | "client", fallbackClientId?: number) =>
      update((p) => {
        if (v === "team") p.delete("view");
        else p.set("view", "client");
        // Client View needs one client. Pick the first one if none is chosen yet.
        if (v === "client" && urlClient === null && fallbackClientId !== undefined) p.set("client", String(fallbackClientId));
      }),
    [update, urlClient],
  );

  const value = useMemo<Scope>(
    () => ({
      me,
      isTeam,
      clientId,
      setClientId,
      view,
      setView,
      activeClientId: view === "client" || clientId !== null ? clientId : null,
    }),
    [me, isTeam, clientId, setClientId, view, setView],
  );
  return <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>;
}

export function useScope(): Scope {
  const ctx = useContext(ScopeContext);
  if (!ctx) throw new Error("useScope must be used inside ScopeProvider");
  return ctx;
}

/** Projects and clients the viewer can pick from, for dropdowns. */
export function clientOptions(roadmap: RoadmapModel | undefined): Array<{ id: number; name: string }> {
  return roadmap?.clients ?? (roadmap?.client ? [roadmap.client] : []);
}
