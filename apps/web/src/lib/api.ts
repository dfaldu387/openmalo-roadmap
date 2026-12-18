import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AlertsResponse, UploadRow } from "./types";
import type {
  ActivityItem,
  ClientDetail,
  ClientListItem,
  HistoryEvent,
  Me,
  PersonDetail,
  PersonListItem,
  RecentChange,
  ReleaseModel,
  RequestModel,
  RoadmapModel,
  SearchResult,
  SessionInfo,
  TaskDetail,
  TasksResponse,
} from "./types";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

// Same-origin: the browser sends the session cookie and the Origin header itself.
async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection; this will retry automatically.");
  }
  const text = await res.text();
  let json: unknown = {};
  try {
    json = text ? (JSON.parse(text) as unknown) : {};
  } catch {
    json = {};
  }
  if (!res.ok) {
    const message = (json as { error?: string }).error ?? "Something went wrong. Try again.";
    throw new ApiError(res.status, message);
  }
  return json as T;
}

type QueryValue = string | number | boolean | undefined | null;
const q = (params: Record<string, QueryValue>) => {
  const entries = Object.entries(params).filter(
    (e): e is [string, string | number | boolean] => e[1] !== undefined && e[1] !== null && e[1] !== "",
  );
  return entries.length ? `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString()}` : "";
};

export interface ClientListParams {
  q?: string;
  status?: string;
  archived?: boolean;
  projects?: "any" | "none" | "with" | "multi";
  sort?: string;
  dir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
}

export interface TaskListParams {
  clientId?: number | null;
  projectId?: number | null;
  milestoneId?: number | null;
  owner?: string | null;
  status?: string | null;
  priority?: string | null;
  due?: string | null;
  archived?: boolean;
  q?: string;
}

export const api = {
  uploads: (projectId: number) => call<{ uploads: UploadRow[] }>("GET", `/api/uploads?projectId=${projectId}`),
  notifications: () => call<AlertsResponse>("GET", "/api/notifications"),
  login: (email: string, password: string) => call<{ ok: true }>("POST", "/api/auth/login", { email, password }),
  logout: () => call<{ ok: true }>("POST", "/api/auth/logout", {}),
  me: () => call<Me>("GET", "/api/auth/me"),
  updateProfile: (name: string) => call<{ ok: true }>("POST", "/api/auth/profile", { name }),
  changePassword: (currentPassword: string, newPassword: string) =>
    call<{ ok: true }>("POST", "/api/auth/password", { currentPassword, newPassword }),
  sessions: () => call<{ sessions: SessionInfo[] }>("GET", "/api/auth/sessions"),
  revokeOtherSessions: () => call<{ ok: true }>("POST", "/api/auth/sessions/revoke-others", {}),

  roadmap: (p: { view: "team" | "client"; clientId?: number | null; archived?: boolean }) =>
    call<RoadmapModel>(
      "GET",
      `/api/roadmap${q({ view: p.view, clientId: p.clientId ?? undefined, archived: p.archived ? "1" : undefined })}`,
    ),
  requests: (clientId?: number | null) =>
    call<{ view: string; newCount: number; requests: RequestModel[] }>("GET", `/api/roadmap/requests${q({ clientId: clientId ?? undefined })}`),
  releases: (p: { view: "team" | "client"; clientId?: number | null; projectId?: number | null; environment?: string | null; from?: string; to?: string }) =>
    call<{ view: string; releases: ReleaseModel[] }>(
      "GET",
      `/api/roadmap/releases${q({
        view: p.view,
        clientId: p.clientId ?? undefined,
        projectId: p.projectId ?? undefined,
        environment: p.environment ?? undefined,
        from: p.from,
        to: p.to,
      })}`,
    ),
  recent: (p: { view: "team" | "client"; clientId?: number | null }) =>
    call<{ changes: RecentChange[] }>("GET", `/api/roadmap/recent${q({ view: p.view, clientId: p.clientId ?? undefined })}`),
  history: (p: { type: "project" | "milestone" | "check" | "release"; id: number; view: "team" | "client" }) =>
    call<{ events: HistoryEvent[] }>("GET", `/api/roadmap/history${q(p)}`),
  write: (body: Record<string, unknown>) => call<{ ok: true; id: number | null }>("POST", "/api/roadmap", body),

  clients: (p: ClientListParams) =>
    call<{ items: ClientListItem[]; total: number; page: number; pageSize: number; today: string }>(
      "GET",
      `/api/clients${q({ ...p, archived: p.archived ? "1" : undefined })}`,
    ),
  client: (id: number) => call<ClientDetail>("GET", `/api/clients/${id}`),

  people: (p: { q?: string; role?: string; status?: string; clientId?: number | null }) =>
    call<{ items: PersonListItem[] }>("GET", `/api/users${q({ ...p, clientId: p.clientId ?? undefined })}`),
  person: (id: number) => call<PersonDetail>("GET", `/api/users/${id}`),

  tasks: (p: TaskListParams) =>
    call<TasksResponse>(
      "GET",
      `/api/tasks${q({
        clientId: p.clientId ?? undefined,
        projectId: p.projectId ?? undefined,
        milestoneId: p.milestoneId ?? undefined,
        owner: p.owner ?? undefined,
        status: p.status ?? undefined,
        priority: p.priority ?? undefined,
        due: p.due ?? undefined,
        archived: p.archived ? "1" : undefined,
        q: p.q,
      })}`,
    ),
  task: (id: number) => call<TaskDetail>("GET", `/api/tasks/${id}`),

  search: (text: string) => call<{ results: SearchResult[] }>("GET", `/api/search${q({ q: text })}`),
};

// ---------------------------------------------------------------------------
// Hooks. The roadmap polls every 20 seconds, so everyone sees changes.
// ---------------------------------------------------------------------------

export const POLL_MS = 20_000;

export function useNotifications(enabled: boolean) {
  // Refresh every minute so new alerts appear without a page reload.
  return useQuery({ queryKey: ["notifications"], queryFn: api.notifications, enabled, refetchInterval: 60_000, staleTime: 30_000 });
}

export function useUploads(projectId: number, enabled: boolean) {
  return useQuery({ queryKey: ["uploads", projectId], queryFn: () => api.uploads(projectId), enabled });
}

export function useMe() {
  return useQuery({ queryKey: ["me"], queryFn: api.me, retry: false, staleTime: 60_000 });
}

export function useRoadmap(p: { view: "team" | "client"; clientId?: number | null; archived?: boolean }) {
  return useQuery({
    queryKey: ["roadmap", p.view, p.clientId ?? null, !!p.archived],
    queryFn: () => api.roadmap(p),
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: false,
    placeholderData: (prev) => prev,
  });
}

export function useRequests(clientId?: number | null) {
  return useQuery({
    queryKey: ["requests", clientId ?? null],
    queryFn: () => api.requests(clientId),
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: false,
    placeholderData: (prev) => prev,
  });
}

export function useReleases(p: { view: "team" | "client"; clientId?: number | null; projectId?: number | null; environment?: string | null; from?: string; to?: string }) {
  return useQuery({
    queryKey: ["releases", p.view, p.clientId ?? null, p.projectId ?? null, p.environment ?? null, p.from ?? null, p.to ?? null],
    queryFn: () => api.releases(p),
    refetchInterval: POLL_MS,
    placeholderData: (prev) => prev,
  });
}

export function useRecent(p: { view: "team" | "client"; clientId?: number | null }, enabled: boolean) {
  return useQuery({ queryKey: ["recent", p.view, p.clientId ?? null], queryFn: () => api.recent(p), enabled });
}

export function useHistory(p: { type: "project" | "milestone" | "check" | "release"; id: number; view: "team" | "client" } | null) {
  return useQuery({
    queryKey: ["history", p?.type, p?.id, p?.view],
    queryFn: () => api.history(p!),
    enabled: p !== null,
  });
}

export function useClients(p: ClientListParams) {
  return useQuery({ queryKey: ["clients", "list", p], queryFn: () => api.clients(p), placeholderData: (prev) => prev });
}

export function useClient(id: number | null) {
  return useQuery({ queryKey: ["clients", "detail", id], queryFn: () => api.client(id!), enabled: id !== null });
}

export function usePeople(p: { q?: string; role?: string; status?: string; clientId?: number | null }) {
  return useQuery({ queryKey: ["people", "list", p], queryFn: () => api.people(p), placeholderData: (prev) => prev });
}

export function usePerson(id: number | null) {
  return useQuery({ queryKey: ["people", "detail", id], queryFn: () => api.person(id!), enabled: id !== null });
}

export function useTasks(p: TaskListParams) {
  return useQuery({ queryKey: ["tasks", "list", p], queryFn: () => api.tasks(p), refetchInterval: POLL_MS, placeholderData: (prev) => prev });
}

export function useTask(id: number | null) {
  return useQuery({ queryKey: ["tasks", "detail", id], queryFn: () => api.task(id!), enabled: id !== null });
}

export function useSearch(text: string) {
  return useQuery({
    queryKey: ["search", text],
    queryFn: () => api.search(text),
    enabled: text.trim().length >= 2,
    staleTime: 10_000,
  });
}

export function useSessions() {
  return useQuery({ queryKey: ["sessions"], queryFn: api.sessions });
}

export type { ActivityItem };

/** Any write refreshes everything that could have changed. */
export function useWrite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api.write(body),
    onSettled: () => {
      for (const key of ["roadmap", "requests", "releases", "recent", "history", "clients", "people", "tasks", "search", "me", "notifications", "uploads"]) {
        void qc.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}
