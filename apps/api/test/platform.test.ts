import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import {
  ADMIN,
  CLIENT,
  DEV_PASSWORD,
  getRoadmap,
  ORIGIN,
  resetDatabase,
  signIn,
  TEAM,
  write,
} from "./helpers.js";

const app = createApp();
const NEW_PASSWORD = "Brand-New-Passphrase-2026";
const TEMP_PASSWORD = "Temporary-Passphrase-2026";

beforeAll(() => {
  resetDatabase();
});

async function meOf(agent: Awaited<ReturnType<typeof signIn>>) {
  return (await agent.get("/api/auth/me")).body as { id: number; name: string; role: string; clientId: number | null };
}

/** The first project and milestone of a client, from the team roadmap. */
async function firstProject(team: Awaited<ReturnType<typeof signIn>>, clientId: number) {
  const body = await getRoadmap(team, `?view=team&clientId=${clientId}`);
  const project = body.projects[0]!;
  return { project, milestone: project.milestones[0]! };
}

async function clientIdByName(agent: Awaited<ReturnType<typeof signIn>>, q: string) {
  const res = await agent.get(`/api/clients?q=${encodeURIComponent(q)}`);
  return res.body.items[0] as { id: number; name: string };
}

describe("client management", () => {
  it("lets only an admin create a client, and records the creation", async () => {
    const team = await signIn(app, TEAM);
    const refused = await write(team, {
      action: "create",
      type: "client",
      data: { name: "Zeta Test Ltd", slug: "zeta-test" },
    });
    expect(refused.status).toBe(403);

    const admin = await signIn(app, ADMIN);
    const created = await write(admin, {
      action: "create",
      type: "client",
      data: { name: "Zeta Test Ltd", slug: "zeta-test", contactEmail: "Ops@Zeta-Test.com", status: "prospect" },
    });
    expect(created.status).toBe(200);
    const id = created.body.id as number;

    const detail = await team.get(`/api/clients/${id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.client.name).toBe("Zeta Test Ltd");
    expect(detail.body.client.contactEmail).toBe("ops@zeta-test.com");
    expect(detail.body.activity.some((a: { action: string }) => a.action === "created")).toBe(true);
  });

  it("refuses a duplicate short name and a bad email with plain messages", async () => {
    const admin = await signIn(app, ADMIN);
    const dup = await write(admin, { action: "create", type: "client", data: { name: "Again", slug: "zeta-test" } });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toMatch(/short name/);

    const bad = await write(admin, {
      action: "create",
      type: "client",
      data: { name: "Bad Email Ltd", slug: "bad-email", contactEmail: "not-an-email" },
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/valid email/);
  });

  it("archives and restores a client without touching its projects", async () => {
    const admin = await signIn(app, ADMIN);
    const zeta = await clientIdByName(admin, "zeta");
    expect(zeta.name).toBe("Zeta Test Ltd");

    const archived = await write(admin, { action: "archive", type: "client", id: zeta.id });
    expect(archived.status).toBe(200);
    expect((await admin.get(`/api/clients/${zeta.id}`)).body.client.archived).toBe(true);
    const archivedList = await admin.get("/api/clients?archived=1");
    expect(archivedList.body.items.map((c: { id: number }) => c.id)).toContain(zeta.id);

    const restored = await write(admin, { action: "restore", type: "client", id: zeta.id });
    expect(restored.status).toBe(200);
    expect((await admin.get(`/api/clients/${zeta.id}`)).body.client.archived).toBe(false);
  });

  it("refuses every client-management read and write to a client user", async () => {
    const client = await signIn(app, CLIENT);
    const me = await meOf(client);
    expect((await client.get("/api/clients")).status).toBe(403);
    expect((await client.get(`/api/clients/${me.clientId}`)).status).toBe(403);
    expect((await client.get("/api/users")).status).toBe(403);
    expect((await client.get("/api/tasks")).status).toBe(403);
    const res = await write(client, { action: "create", type: "client", data: { name: "Sneaky", slug: "sneaky" } });
    expect(res.status).toBe(403);
  });
});

describe("people and access", () => {
  it("lets only an admin add people, and requires a client link for client logins", async () => {
    const team = await signIn(app, TEAM);
    const refused = await write(team, {
      action: "create",
      type: "user",
      data: { name: "Nope", email: "nope@roadmap.test", role: "team", temporaryPassword: TEMP_PASSWORD },
    });
    expect(refused.status).toBe(403);

    const admin = await signIn(app, ADMIN);
    const noLink = await write(admin, {
      action: "create",
      type: "user",
      data: { name: "Client Without Link", email: "nolink@acme.test", role: "client", temporaryPassword: TEMP_PASSWORD },
    });
    expect(noLink.status).toBe(400);
    expect(noLink.body.error).toMatch(/linked to a client/);
  });

  it("forces a new password after an admin sets a temporary one, then allows the roadmap", async () => {
    const admin = await signIn(app, ADMIN);
    const created = await write(admin, {
      action: "create",
      type: "user",
      data: { name: "New Starter", email: "starter@roadmap.test", role: "team", temporaryPassword: TEMP_PASSWORD },
    });
    expect(created.status).toBe(200);

    const starter = request.agent(app);
    const login = await starter
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: "starter@roadmap.test", password: TEMP_PASSWORD });
    expect(login.status).toBe(200);
    expect((await starter.get("/api/auth/me")).body.mustChangePassword).toBe(true);
    expect((await starter.get("/api/roadmap?view=team")).status).toBe(403);

    const change = await starter
      .post("/api/auth/password")
      .set("Origin", ORIGIN)
      .send({ currentPassword: TEMP_PASSWORD, newPassword: NEW_PASSWORD });
    expect(change.status).toBe(200);
    expect((await starter.get("/api/roadmap?view=team")).status).toBe(200);
  });

  it("ends a person's other sessions when an admin resets their password", async () => {
    const admin = await signIn(app, ADMIN);
    const starterId = (await admin.get("/api/users?q=starter")).body.items[0].id as number;

    const session = request.agent(app);
    await session.post("/api/auth/login").set("Origin", ORIGIN).send({ email: "starter@roadmap.test", password: NEW_PASSWORD });
    expect((await session.get("/api/auth/me")).status).toBe(200);

    const reset = await write(admin, {
      action: "user.reset_password",
      type: "user",
      id: starterId,
      data: { temporaryPassword: TEMP_PASSWORD },
    });
    expect(reset.status).toBe(200);
    expect((await session.get("/api/auth/me")).status).toBe(401);
  });

  it("never lets the last admin lose access, and never lets an admin switch off their own account", async () => {
    const admin = await signIn(app, ADMIN);
    const me = await meOf(admin);
    const demote = await write(admin, { action: "update", type: "user", id: me.id, data: { role: "team" } });
    expect(demote.status).toBe(403);
    const off = await write(admin, { action: "archive", type: "user", id: me.id });
    expect(off.status).toBe(403);
  });

  it("links a client login to its client, and that person sees only that client", async () => {
    const admin = await signIn(app, ADMIN);
    const acme = await clientIdByName(admin, "acme");
    const created = await write(admin, {
      action: "create",
      type: "user",
      data: { name: "Acme Contact", email: "contact@acme.test", role: "client", clientId: acme.id, temporaryPassword: TEMP_PASSWORD },
    });
    expect(created.status).toBe(200);

    const contact = request.agent(app);
    await contact.post("/api/auth/login").set("Origin", ORIGIN).send({ email: "contact@acme.test", password: TEMP_PASSWORD });
    await contact
      .post("/api/auth/password")
      .set("Origin", ORIGIN)
      .send({ currentPassword: TEMP_PASSWORD, newPassword: NEW_PASSWORD });
    const roadmap = await contact.get("/api/roadmap");
    expect(roadmap.status).toBe(200);
    expect(roadmap.body.client.id).toBe(acme.id);
    expect(roadmap.body.people).toBeUndefined();
    expect(roadmap.body.clients).toBeUndefined();
  });
});

describe("projects, team and dates", () => {
  it("records the project manager and team, and shows them to the team only", async () => {
    const admin = await signIn(app, ADMIN);
    const team = await signIn(app, TEAM);
    const teamUser = await meOf(team);
    const acme = await clientIdByName(admin, "acme");
    const { project } = await firstProject(admin, acme.id);

    const pm = await write(admin, {
      action: "update",
      type: "project",
      id: project.id,
      data: { projectManagerId: teamUser.id, startDate: "2026-01-05", ourDate: "2026-12-01" },
    });
    expect(pm.status).toBe(200);
    const members = await write(admin, { action: "members.set", id: project.id, data: { userIds: [teamUser.id] } });
    expect(members.status).toBe(200);

    const teamView = await getRoadmap(team, `?view=team&clientId=${acme.id}`);
    const updated = teamView.projects.find((p) => p.id === project.id) as unknown as {
      projectManagerName: string | null;
      members: Array<{ id: number }>;
      startDate: string | null;
    };
    expect(updated.projectManagerName).toBe(teamUser.name);
    expect(updated.members.map((m) => m.id)).toEqual([teamUser.id]);
    expect(updated.startDate).toBe("2026-01-05");

    const client = await signIn(app, CLIENT);
    const clientView = (await client.get("/api/roadmap")).body;
    const seen = clientView.projects.find((p: { id: number }) => p.id === project.id);
    expect(seen).toBeDefined();
    expect(seen.members).toBeUndefined();
    expect(seen.projectManagerName).toBeUndefined();
  });

  it("refuses a start date after the target date, and a client user as project manager", async () => {
    const admin = await signIn(app, ADMIN);
    const acme = await clientIdByName(admin, "acme");
    const { project } = await firstProject(admin, acme.id);
    const late = await write(admin, {
      action: "update",
      type: "project",
      id: project.id,
      reason: "Client asked for a later launch",
      data: { startDate: "2027-06-01", ourDate: "2027-01-01" },
    });
    expect(late.status).toBe(400);
    expect(late.body.error).toMatch(/Start date/);

    const clientUser = await signIn(app, CLIENT);
    const clientUserId = (await meOf(clientUser)).id;
    const asClient = await write(admin, {
      action: "update",
      type: "project",
      id: project.id,
      data: { projectManagerId: clientUserId },
    });
    expect(asClient.status).toBe(400);
    expect(asClient.body.error).toMatch(/active/);
  });

  it("records who completed a task and when, and rejects a start date after the due date", async () => {
    const team = await signIn(app, TEAM);
    const teamName = (await meOf(team)).name;
    const acme = await clientIdByName(team, "acme");
    const { milestone } = await firstProject(team, acme.id);

    const bad = await write(team, {
      action: "create",
      type: "check",
      data: { milestoneId: milestone.id, text: "Backwards dates", startDate: "2026-05-10", dueDate: "2026-05-01" },
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/Start date/);

    const created = await write(team, {
      action: "create",
      type: "check",
      data: {
        milestoneId: milestone.id,
        text: "Priority task",
        priority: "urgent",
        startDate: "2026-05-01",
        dueDate: "2026-05-10",
      },
    });
    expect(created.status).toBe(200);
    const id = created.body.id as number;

    const done = await write(team, {
      action: "update",
      type: "check",
      id,
      data: { status: "done", proofUrl: "https://example.com/proof" },
    });
    expect(done.status).toBe(200);

    const task = await team.get(`/api/tasks/${id}`);
    expect(task.status).toBe(200);
    expect(task.body.task.priority).toBe("urgent");
    expect(task.body.task.doneBy).toBe(teamName);
    expect(task.body.task.doneDate).not.toBeNull();
    expect(task.body.history.some((h: { field: string | null }) => h.field === "Status")).toBe(true);
  });

  it("only lets a team member own a task", async () => {
    const team = await signIn(app, TEAM);
    const acme = await clientIdByName(team, "acme");
    const { milestone } = await firstProject(team, acme.id);
    const client = await signIn(app, CLIENT);
    const clientUserId = (await meOf(client)).id;
    const res = await write(team, {
      action: "create",
      type: "check",
      data: { milestoneId: milestone.id, text: "Owned by a client", ownerId: clientUserId },
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Owner/);
  });
});

describe("tasks, workload and search", () => {
  it("filters tasks for the team, including unassigned and overdue", async () => {
    const team = await signIn(app, TEAM);
    const acme = await clientIdByName(team, "acme");
    const { milestone } = await firstProject(team, acme.id);
    await write(team, {
      action: "create",
      type: "check",
      data: { milestoneId: milestone.id, text: "Unassigned overdue", dueDate: "2020-01-01" },
    });

    const unassigned = await team.get("/api/tasks?owner=unassigned");
    expect(unassigned.status).toBe(200);
    expect(unassigned.body.tasks.every((t: { ownerId: number | null }) => t.ownerId === null)).toBe(true);
    expect(unassigned.body.tasks.some((t: { text: string }) => t.text === "Unassigned overdue")).toBe(true);

    const overdue = await team.get("/api/tasks?due=overdue");
    expect(overdue.body.tasks.every((t: { flags: { late: boolean } }) => t.flags.late)).toBe(true);
    const openOverdue = overdue.body.tasks.filter((t: { flags: { done: boolean } }) => !t.flags.done).length;
    expect(overdue.body.counts.overdue).toBe(openOverdue);
  });

  it("searches only inside the viewer's own client", async () => {
    const admin = await signIn(app, ADMIN);
    const acme = await clientIdByName(admin, "acme");
    const zeta = await clientIdByName(admin, "zeta");
    const made = await write(admin, {
      action: "create",
      type: "project",
      data: { clientId: zeta.id, code: "ZS", name: "Zeta Secret Launch", colour: "rose" },
    });
    expect(made.status).toBe(200);

    const phrase = encodeURIComponent("Secret Launch");
    const teamFind = await admin.get(`/api/search?q=${phrase}`);
    expect(teamFind.body.results.some((r: { label: string }) => r.label.includes("Secret Launch"))).toBe(true);

    const client = await signIn(app, CLIENT);
    const clientFind = await client.get(`/api/search?q=${phrase}`);
    expect(clientFind.status).toBe(200);
    expect(clientFind.body.results.length).toBe(0);

    const own = await client.get(`/api/search?q=${encodeURIComponent("Unassigned overdue")}`);
    expect(own.body.results.length).toBeGreaterThan(0);
    expect(own.body.results.every((r: { clientId: number }) => r.clientId === acme.id)).toBe(true);
  });

  it("refuses a one-letter search", async () => {
    const team = await signIn(app, TEAM);
    const res = await team.get("/api/search?q=a");
    expect(res.status).toBe(400);
  });

  it("lists people for the team without exposing password data", async () => {
    const team = await signIn(app, TEAM);
    const res = await team.get("/api/users");
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThan(2);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain("password_hash");
    expect(text).not.toContain(DEV_PASSWORD);
  });
});
