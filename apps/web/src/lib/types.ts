// Shapes the API returns. Team-only fields are optional because the server omits
// them in Client View. The UI must treat "missing" as "not for you", never as "empty".

export type Status = "not_started" | "in_progress" | "at_risk" | "blocked" | "needs_client" | "done";

export interface Flags {
  atRisk: boolean;
  late: boolean;
  windowShort: boolean;
  blocked: boolean;
  needsClient: boolean;
  done: boolean;
  reasons: string[];
}

export interface LinkModel {
  id: number;
  kind: "repo" | "call" | "spec" | "report" | "live" | "other";
  url: string;
  label: string | null;
}

export interface CheckModel {
  id: number;
  text: string;
  status: Status;
  ownerName: string | null;
  dueDate: string | null;
  effectiveDue: string | null;
  daysLeft: number | null;
  windowDays: number | null;
  currentState: string | null;
  noteForClient: string | null;
  proofUrl: string | null;
  proofNote: string | null;
  statusSince: string | null;
  doneDate: string | null;
  archived: boolean;
  requestState: "new" | "accepted" | "declined" | null;
  flags: Flags;
  links: LinkModel[];
  // Team only
  ownerId?: number | null;
  freeToPick?: boolean;
  free?: boolean;
  noteInternal?: string | null;
  sourceLabel?: string | null;
  sourceFolder?: string | null;
  sourceAt?: string | null;
  createdBy?: string | null;
  updatedBy?: string | null;
  updatedAt?: string;
  priority?: TaskPriority;
  startDate?: string | null;
  doneBy?: string | null;
}

export interface Progress {
  done: number;
  total: number;
  ratio: number;
}

export interface MilestoneModel {
  id: number;
  position?: number;
  ownerId?: number | null;
  ownerName?: string | null;
  name: string;
  description: string | null;
  startDate: string | null;
  ourDate: string | null;
  clientDate: string | null;
  warningKind: "none" | "fixed_date" | "risk";
  warningText: string | null;
  archived: boolean;
  progress: Progress;
  flags: { atRisk: boolean; gap: boolean; gapDays: number; overdue: boolean; reasons: string[] };
  links: LinkModel[];
  checks: CheckModel[];
}

export interface ProjectModel {
  id: number;
  startDate?: string | null;
  ourDate?: string | null;
  clientDate?: string | null;
  projectManagerId?: number | null;
  projectManagerName?: string | null;
  members?: Array<{ id: number; name: string }>;
  clientId: number;
  clientName: string;
  code: string;
  name: string;
  subtitle: string | null;
  colour: string;
  description: string | null;
  scope: string | null;
  archived: boolean;
  progress: Progress;
  flags: { atRisk: boolean; atRiskMilestones: number };
  links: LinkModel[];
  milestones: MilestoneModel[];
}

export interface Summary {
  projects: { total: number; atRisk: number; onTrack: number };
  checks: {
    total: number;
    done: number;
    progress: number;
    atRisk: number;
    dueSoon: number;
    free?: number;
    doneThisWeek: number;
    needsClient: number;
  };
  needsClient: { count: number; longestWaitDays: number; escalated: number };
  newRequests: number;
  perProject: Array<{ projectId: number; code: string; done: number; total: number; atRisk: boolean }>;
}

export interface RoadmapModel {
  view: "team" | "client";
  today: string;
  timeZone: string;
  client: { id: number; name: string } | null;
  clients?: Array<{ id: number; name: string }>;
  people?: Array<{ id: number; name: string; role: string }>;
  health: string;
  summary: Summary;
  projects: ProjectModel[];
  viewer: { id: number; name: string; role: Role };
}

export interface Me {
  id: number;
  name: string;
  email: string;
  role: Role;
  clientId: number | null;
  clientName: string | null;
  mustChangePassword?: boolean;
}

export interface RequestModel {
  id: number;
  clientId: number;
  what: string;
  details: string | null;
  askedBy: string | null;
  wantedBy: string | null;
  priority: string | null;
  wantedProject: string | null;
  state: "new" | "accepted" | "declined";
  declineReason: string | null;
  submittedDate: string;
  accepted: { milestone: string; owner: string | null; ourDate: string | null; status: string; doneDate: string | null } | null;
}

export interface ReleaseModel {
  id: number;
  clientId: number;
  releasedDate: string;
  finishedAt: string | null;
  title: string;
  type: "feature" | "fix" | "data_fix";
  environment: "staging" | "production";
  projectCode: string | null;
  projectName: string | null;
  checkText?: string | null;
  status: "live" | "partial" | "rolled_back";
  note: string | null;
  releasedBy?: string[];
}

export interface HistoryEvent {
  at: string;
  action: string;
  field: string | null;
  oldValue: string | null;
  newValue: string | null;
  reason: string | null;
  actor?: string;
}

export interface RecentChange {
  at: string;
  action: string;
  field: string | null;
  oldValue: string | null;
  newValue: string | null;
  reason: string | null;
  parentType: string;
  projectCode: string | null;
  label: string | null;
  actor?: string;
}

// ---------------------------------------------------------------------------
// Platform shapes: clients, people, tasks, search, sessions
// ---------------------------------------------------------------------------

export type ClientStatus = "active" | "prospect" | "on_hold";
export const CLIENT_STATUS_LABEL: Record<ClientStatus, string> = {
  active: "Active",
  prospect: "Prospect",
  on_hold: "On hold",
};

export interface ClientStats {
  projectCount: number;
  activeProjects: number;
  completedProjects: number;
  atRiskProjects: number;
  milestones: number;
  progress: Progress;
  outstandingTasks: number;
  completedTasks: number;
}

export interface ClientListItem extends ClientStats {
  id: number;
  name: string;
  slug: string;
  status: ClientStatus;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  logoUrl: string | null;
  archived: boolean;
  createdAt: string;
  userCount: number;
}

export interface ClientRecord {
  id: number;
  name: string;
  slug: string;
  status: ClientStatus;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  website: string | null;
  logoUrl: string | null;
  description: string | null;
  internalNotes: string | null;
  archived: boolean;
  createdAt: string;
}

export interface ClientDetail {
  client: ClientRecord;
  today: string;
  stats: ClientStats;
  projects: Array<{
    id: number;
    code: string;
    name: string;
    colour: string;
    archived: boolean;
    startDate: string | null;
    ourDate: string | null;
    clientDate: string | null;
    projectManagerName: string | null;
    progress: Progress;
    atRisk: boolean;
    completed: boolean;
  }>;
  contacts: Array<{ id: number; name: string; email: string; active: boolean; mustChangePassword: boolean; lastSeenAt: string | null }>;
  deadlines: Array<{ id: number; text: string; status: Status; dueDate: string | null; daysLeft: number | null; ownerName: string | null; projectCode: string; projectName: string; milestoneName: string }>;
  activity: ActivityItem[];
  requests: { new: number; accepted: number; declined: number };
  releaseCount: number;
}

export interface ActivityItem {
  at: string;
  action: string;
  parentType?: string;
  field: string | null;
  oldValue: string | null;
  newValue: string | null;
  reason: string | null;
  actor?: string;
}

export type Role = "admin" | "manager" | "team" | "client";

export type AlertSeverity = "high" | "medium" | "info";
export interface Alert {
  key: string;
  kind: "overdue" | "due_soon" | "blocked" | "waiting_client" | "project_risk" | "new_requests" | "needs_you" | "done";
  severity: AlertSeverity;
  title: string;
  detail: string;
  href: string;
  read: boolean;
}
export interface UploadDraft {
  id: number;
  text: string;
  ownerId: number | null;
  dueDate: string | null;
  confidence: "explicit" | "suggested";
  source: string;
}
export interface UploadRow {
  id: number;
  kind: "call" | "message" | "notes";
  title: string;
  content: string;
  drafts: UploadDraft[];
  processed_at: string | null;
  created_at: string;
  created_by_name: string | null;
}
export interface AlertsResponse {
  alerts: Alert[];
  unread: number;
}

export interface PersonListItem {
  id: number;
  name: string;
  email: string;
  role: Role;
  clientId: number | null;
  clientName: string | null;
  active: boolean;
  mustChangePassword: boolean;
  lastSeenAt: string | null;
  lastActivityAt: string | null;
  openTasks: number;
  doneTasks: number;
  projectCount: number;
}

export interface PersonDetail {
  user: {
    id: number;
    name: string;
    email: string;
    role: Role;
    clientId: number | null;
    clientName: string | null;
    active: boolean;
    mustChangePassword: boolean;
    createdAt: string;
    lastSeenAt: string | null;
  };
  today: string;
  openTasks: TaskItem[];
  doneTaskCount: number;
  projects: Array<{ id: number; code: string; name: string; clientName: string; role: string }>;
  activity: ActivityItem[];
}

export type TaskPriority = "low" | "normal" | "high" | "urgent";
export const PRIORITY_LABEL: Record<TaskPriority, string> = { low: "Low", normal: "Normal", high: "High", urgent: "Urgent" };

export interface TaskItem {
  id: number;
  text: string;
  status: Status;
  priority: TaskPriority;
  startDate: string | null;
  dueDate: string | null;
  effectiveDue: string | null;
  daysLeft: number | null;
  ownerId: number | null;
  ownerName: string | null;
  free: boolean;
  freeToPick: boolean;
  windowDays: number | null;
  clientId: number | null;
  clientName: string | null;
  projectId: number | null;
  projectCode: string | null;
  projectName: string | null;
  milestoneId: number | null;
  milestoneName: string | null;
  noteInternal: string | null;
  noteForClient: string | null;
  proofUrl: string | null;
  proofNote: string | null;
  doneDate: string | null;
  doneBy: string | null;
  archived: boolean;
  flags: Flags & { reasons: string[] };
  updatedAt: string;
}

export interface TasksResponse {
  today: string;
  tasks: TaskItem[];
  counts: {
    total: number;
    open: number;
    overdue: number;
    atRisk: number;
    dueSoon: number;
    unassigned: number;
    doneThisWeek: number;
    byStatus: Record<Status, number>;
  };
  workload: Array<{ ownerId: number | null; ownerName: string; open: number; overdue: number }>;
}

export interface TaskDetail {
  task: TaskItem;
  links: LinkModel[];
  history: ActivityItem[];
}

export interface SearchResult {
  type: "client" | "project" | "milestone" | "task" | "release" | "request";
  id: number;
  label: string;
  sublabel: string;
  clientId: number;
  href: string;
}

export interface SessionInfo {
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  current: boolean;
}
