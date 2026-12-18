// Form checks that run in the browser so people see problems before they submit.
// The server repeats every check; nothing here is a security boundary.

export type Errors<T> = Partial<Record<keyof T, string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const CODE_RE = /^[A-Z]{1,6}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const PASSWORD_MIN = 12;

export function isEmail(v: string): boolean {
  return EMAIL_RE.test(v.trim());
}

export function isWebLink(v: string): boolean {
  return /^https?:\/\//i.test(v.trim());
}

/** A URL-safe short name from a company name. The user can still edit it. */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Project codes are 1 to 6 capital letters, for example WEB. */
export function codeFrom(name: string): string {
  return name.replace(/[^a-zA-Z]/g, "").slice(0, 6).toUpperCase();
}

export interface ClientForm {
  name: string;
  slug: string;
  status: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  website: string;
  logoUrl: string;
  description: string;
  internalNotes: string;
}

export function validateClient(f: ClientForm): Errors<ClientForm> {
  const e: Errors<ClientForm> = {};
  if (!f.name.trim()) e.name = "Enter the company name.";
  else if (f.name.trim().length > 120) e.name = "Keep the company name under 120 characters.";
  if (!f.slug.trim()) e.slug = "Enter a short name, for example acme-co.";
  else if (!SLUG_RE.test(f.slug.trim())) e.slug = "Use lowercase letters and numbers, with single hyphens between words.";
  if (f.contactEmail.trim() && !isEmail(f.contactEmail)) e.contactEmail = "Enter a valid email address, for example name@company.com.";
  if (f.contactPhone.trim() && f.contactPhone.trim().length > 40) e.contactPhone = "Keep the phone number under 40 characters.";
  if (f.website.trim() && !isWebLink(f.website)) e.website = "Use a web address that starts with https://";
  if (f.logoUrl.trim() && !isWebLink(f.logoUrl)) e.logoUrl = "Use a web address that starts with https://";
  return e;
}

export interface UserForm {
  name: string;
  email: string;
  role: "admin" | "manager" | "team" | "client";
  clientId: string;
  temporaryPassword: string;
}

export function validateUser(f: UserForm, mode: "create" | "edit"): Errors<UserForm> {
  const e: Errors<UserForm> = {};
  if (!f.name.trim()) e.name = "Enter the person's name.";
  if (!isEmail(f.email)) e.email = "Enter a valid email address, for example name@company.com.";
  if (f.role === "client" && !f.clientId) e.clientId = "A client login must be linked to a client. Pick one.";
  if (f.role !== "client" && f.clientId) e.clientId = "Only client logins are linked to a client. Clear the client or choose Client.";
  if (mode === "create") {
    if (f.temporaryPassword.length < PASSWORD_MIN) e.temporaryPassword = `Use at least ${PASSWORD_MIN} characters, or generate one.`;
  }
  return e;
}

export function validatePasswordChange(
  f: { currentPassword: string; newPassword: string; confirm: string },
): Partial<Record<"currentPassword" | "newPassword" | "confirm", string>> {
  const e: Partial<Record<"currentPassword" | "newPassword" | "confirm", string>> = {};
  if (!f.currentPassword) e.currentPassword = "Enter your current password.";
  if (f.newPassword.length < PASSWORD_MIN) e.newPassword = `Use at least ${PASSWORD_MIN} characters.`;
  else if (f.newPassword === f.currentPassword) e.newPassword = "Choose a password that is different from the current one.";
  if (f.confirm !== f.newPassword) e.confirm = "The two passwords do not match.";
  return e;
}

export interface ProjectForm {
  clientId: string;
  name: string;
  code: string;
  description: string;
  colour: string;
  scope: string;
  projectManagerId: string;
  startDate: string | null;
  ourDate: string | null;
  clientDate: string | null;
}

export function validateProject(f: ProjectForm): Errors<ProjectForm> {
  const e: Errors<ProjectForm> = {};
  if (!f.clientId) e.clientId = "Choose the client this project is for.";
  if (!f.name.trim()) e.name = "Enter a project name.";
  if (!CODE_RE.test(f.code)) e.code = "Use 1 to 6 capital letters, for example WEB.";
  if (f.startDate && f.ourDate && f.startDate > f.ourDate) e.startDate = "Start date must be on or before our target date.";
  for (const [key, value] of [["startDate", f.startDate], ["ourDate", f.ourDate], ["clientDate", f.clientDate]] as const) {
    if (value && !DATE_RE.test(value)) e[key] = "Use a real date.";
  }
  return e;
}

export interface TaskForm {
  milestoneId: string;
  text: string;
  status: string;
  priority: string;
  ownerId: string;
  startDate: string | null;
  dueDate: string | null;
  windowDays: string;
  proofUrl: string;
  proofNote: string;
}

export function validateTask(f: TaskForm, currentStatusIsDone: boolean): Errors<TaskForm> {
  const e: Errors<TaskForm> = {};
  if (!f.milestoneId) e.milestoneId = "Choose the milestone this task belongs to.";
  if (!f.text.trim()) e.text = "Enter a task title.";
  else if (f.text.trim().length > 500) e.text = "Keep the title under 500 characters.";
  if (f.startDate && f.dueDate && f.startDate > f.dueDate) e.startDate = "Start date must be on or before the due date.";
  if (f.windowDays && !/^\d+$/.test(f.windowDays)) e.windowDays = "Enter a whole number of days.";
  if (f.proofUrl.trim() && !isWebLink(f.proofUrl)) e.proofUrl = "Use a web address that starts with https://";
  if (f.status === "done" && !f.proofUrl.trim() && !f.proofNote.trim() && !currentStatusIsDone) {
    e.proofNote = "Add a link or a short report as proof before marking this task Done.";
  }
  return e;
}

export function hasErrors<T>(e: Errors<T>): boolean {
  return Object.values(e).some((v) => typeof v === "string" && v.length > 0);
}
