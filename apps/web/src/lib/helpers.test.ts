import { describe, expect, it } from "vitest";
import { addDaysIso, monthGrid } from "./dates";
import { generateTemporaryPassword } from "./passwords";
import { codeFrom, hasErrors, slugify, validateClient, validatePasswordChange, validateProject, validateTask, validateUser } from "./validation";
import { groupByStatus, sortForWork } from "./taskView";
import type { TaskItem } from "./types";

const clientBase = { name: "Acme", slug: "acme", status: "active", contactName: "", contactEmail: "", contactPhone: "", website: "", logoUrl: "", description: "", internalNotes: "" };

describe("client validation", () => {
  it("accepts a minimal client", () => {
    expect(hasErrors(validateClient(clientBase))).toBe(false);
  });
  it("requires a name and a valid short name", () => {
    const e = validateClient({ ...clientBase, name: "  ", slug: "Bad Slug" });
    expect(e.name).toMatch(/company name/);
    expect(e.slug).toMatch(/lowercase/);
  });
  it("checks optional contact details only when they are filled in", () => {
    expect(validateClient({ ...clientBase, contactEmail: "not-an-email" }).contactEmail).toMatch(/valid email/);
    expect(validateClient({ ...clientBase, website: "acme.com" }).website).toMatch(/https/);
    expect(hasErrors(validateClient({ ...clientBase, contactEmail: "", website: "" }))).toBe(false);
  });
});

describe("person validation", () => {
  const base = { name: "Sam", email: "sam@example.com", role: "team" as const, clientId: "", temporaryPassword: "Long-Enough-Pass1" };
  it("requires a client link for client logins only", () => {
    expect(validateUser({ ...base, role: "client" }, "create").clientId).toMatch(/linked to a client/);
    expect(validateUser({ ...base, role: "team", clientId: "3" }, "create").clientId).toMatch(/Only client logins/);
    expect(hasErrors(validateUser({ ...base, role: "client", clientId: "3" }, "create"))).toBe(false);
  });
  it("requires a temporary password of 12 characters when creating", () => {
    expect(validateUser({ ...base, temporaryPassword: "short" }, "create").temporaryPassword).toBeTruthy();
    expect(hasErrors(validateUser({ ...base, temporaryPassword: "" }, "edit"))).toBe(false);
  });
});

describe("password change validation", () => {
  it("needs a new password that differs from the current one, and a matching confirmation", () => {
    expect(validatePasswordChange({ currentPassword: "old-password-1", newPassword: "short", confirm: "short" }).newPassword).toBeTruthy();
    expect(validatePasswordChange({ currentPassword: "same-password-1", newPassword: "same-password-1", confirm: "same-password-1" }).newPassword).toMatch(/different/);
    expect(validatePasswordChange({ currentPassword: "old-password-1", newPassword: "New-Password-123", confirm: "New-Password-124" }).confirm).toMatch(/do not match/);
  });
});

describe("project validation", () => {
  const base = { clientId: "1", name: "Web", code: "WEB", description: "", colour: "indigo", scope: "", projectManagerId: "", startDate: null, ourDate: null, clientDate: null };
  it("checks the code and the date order", () => {
    expect(validateProject({ ...base, code: "web1" }).code).toMatch(/capital letters/);
    expect(validateProject({ ...base, startDate: "2026-06-01", ourDate: "2026-05-01" }).startDate).toMatch(/on or before/);
    expect(hasErrors(validateProject({ ...base, ourDate: "2026-05-01", clientDate: "2026-04-01" }))).toBe(false);
  });
});

describe("task validation", () => {
  const base = { milestoneId: "4", text: "Build it", status: "in_progress", priority: "normal", ownerId: "", startDate: null, dueDate: null, windowDays: "", proofUrl: "", proofNote: "" };
  it("needs proof before a task becomes Done", () => {
    expect(validateTask({ ...base, status: "done" }, false).proofNote).toMatch(/proof/);
    expect(hasErrors(validateTask({ ...base, status: "done", proofUrl: "https://example.com/x" }, false))).toBe(false);
  });
  it("rejects a start date after the due date", () => {
    expect(validateTask({ ...base, startDate: "2026-05-10", dueDate: "2026-05-01" }, false).startDate).toMatch(/due date/);
  });
});

describe("small helpers", () => {
  it("makes a short name and a project code", () => {
    expect(slugify("  Café Nord & Co. ")).toBe("cafe-nord-co");
    expect(codeFrom("Web Shop 2")).toBe("WEBSHO");
  });
  it("builds a 42-day month grid that starts on a Monday", () => {
    const cells = monthGrid(2026, 12);
    expect(cells).toHaveLength(42);
    expect(new Date(`${cells[0]}T00:00:00Z`).getUTCDay()).toBe(1);
    expect(cells).toContain("2026-12-31");
    expect(addDaysIso("2026-12-31", 1)).toBe("2027-01-01");
  });
  it("generates a password with every character class and the requested length", () => {
    const p = generateTemporaryPassword(16);
    expect(p).toHaveLength(16);
    expect(/[A-Z]/.test(p) && /[a-z]/.test(p) && /[0-9]/.test(p) && /[!@#$%^&*\-_=+]/.test(p)).toBe(true);
    expect(generateTemporaryPassword(16)).not.toBe(p);
  });
});

function task(p: Partial<TaskItem> & { id: number; status: TaskItem["status"] }): TaskItem {
  return {
    text: "t", priority: "normal", startDate: null, dueDate: null, effectiveDue: null, daysLeft: null,
    ownerId: null, ownerName: null, free: false, freeToPick: false, windowDays: null, clientId: 1, clientName: "A",
    projectId: 1, projectCode: "P", projectName: "P", milestoneId: 1, milestoneName: "M", noteInternal: null,
    noteForClient: null, proofUrl: null, proofNote: null, doneDate: null, doneBy: null, archived: false,
    flags: { atRisk: false, late: false, windowShort: false, blocked: false, needsClient: false, done: p.status === "done", reasons: [] },
    updatedAt: "2026-01-01", ...p,
  } as TaskItem;
}

describe("task grouping", () => {
  it("puts every task in exactly one board column", () => {
    const grouped = groupByStatus([task({ id: 1, status: "done" }), task({ id: 2, status: "blocked" }), task({ id: 3, status: "blocked" })]);
    expect(grouped.blocked).toHaveLength(2);
    expect(grouped.done).toHaveLength(1);
    expect(grouped.not_started).toHaveLength(0);
  });
  it("sorts overdue work first, then by due date, and done work last", () => {
    const sorted = sortForWork([
      task({ id: 1, status: "in_progress", effectiveDue: "2026-06-10" }),
      task({ id: 2, status: "done", effectiveDue: "2026-01-01" }),
      task({ id: 3, status: "in_progress", effectiveDue: "2026-06-01", flags: { atRisk: false, late: true, windowShort: false, blocked: false, needsClient: false, done: false, reasons: ["late"] } }),
      task({ id: 4, status: "in_progress", effectiveDue: "2026-06-05" }),
    ]);
    expect(sorted.map((t) => t.id)).toEqual([3, 4, 1, 2]);
  });
});
