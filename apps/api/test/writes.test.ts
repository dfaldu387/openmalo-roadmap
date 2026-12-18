import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { CLIENT, findCheck, getRoadmap, ORIGIN, resetDatabase, signIn, TEAM, write } from "./helpers.js";

const app = createApp();

beforeAll(() => {
  resetDatabase();
});

async function teamUserId(team: Awaited<ReturnType<typeof signIn>>) {
  return (await team.get("/api/auth/me")).body.id as number;
}

async function findMilestoneId(team: Awaited<ReturnType<typeof signIn>>, name: string, clientId = 1) {
  const body = await getRoadmap(team, `?view=team&clientId=${clientId}`);
  for (const p of body.projects) {
    const m = p.milestones.find((x) => x.name === name);
    if (m) return m.id;
  }
  throw new Error(`no milestone "${name}"`);
}

describe("the same-origin check", () => {
  it("refuses a write from another site", async () => {
    const team = await signIn(app, TEAM);
    const res = await team
      .post("/api/roadmap")
      .set("Origin", "https://evil.example")
      .send({ action: "archive", type: "check", id: 1 });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("That request came from a different site, so it was refused.");
  });
});

describe("Done needs proof", () => {
  it("refuses Done without a link or report, with a plain message", async () => {
    const team = await signIn(app, TEAM);
    const check = findCheck(await getRoadmap(team), "Mobile navigation reviewed").check;
    const res = await write(team, { action: "update", type: "check", id: check.id, data: { status: "done" } });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Add a link or a short report as proof before marking this check Done.");
  });

  it("accepts Done once a written report is attached, and records every changed field", async () => {
    const team = await signIn(app, TEAM);
    const check = findCheck(await getRoadmap(team), "Mobile navigation reviewed").check;
    const res = await write(team, {
      action: "update",
      type: "check",
      id: check.id,
      data: { status: "done", proofNote: "Tested on both devices, screenshots in the shared folder." },
    });
    expect(res.status).toBe(200);

    const history = await team.get(`/api/roadmap/history?type=check&id=${check.id}&view=team`);
    const fields = history.body.events.map((e: { field: string }) => e.field);
    expect(fields).toEqual(expect.arrayContaining(["Status", "Proof"]));
  });
});

describe("moving a set date needs a reason", () => {
  it("refuses to move a date that already has a value without a reason", async () => {
    const team = await signIn(app, TEAM);
    const milestoneId = await findMilestoneId(team, "Design approved");
    const res = await write(team, { action: "update", type: "milestone", id: milestoneId, data: { ourDate: "2026-12-22" } });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Add a one-line reason for moving this date.");
  });

  it("refuses a reason that spans more than one line", async () => {
    const team = await signIn(app, TEAM);
    const milestoneId = await findMilestoneId(team, "Design approved");
    const res = await write(team, {
      action: "update",
      type: "milestone",
      id: milestoneId,
      reason: "first line\nsecond line",
      data: { ourDate: "2026-12-22" },
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("The reason must fit on one line.");
  });

  it("moves the date with a reason, and keeps the reason in history", async () => {
    const team = await signIn(app, TEAM);
    const milestoneId = await findMilestoneId(team, "Design approved");
    const res = await write(team, {
      action: "update",
      type: "milestone",
      id: milestoneId,
      reason: "Client asked for an extra review round.",
      data: { ourDate: "2026-12-22" },
    });
    expect(res.status).toBe(200);

    const history = await team.get(`/api/roadmap/history?type=milestone&id=${milestoneId}&view=team`);
    const moved = history.body.events.find((e: { field: string }) => e.field === "Our date");
    expect(moved).toMatchObject({
      oldValue: "2026-12-18",
      newValue: "2026-12-22",
      reason: "Client asked for an extra review round.",
    });
  });

  it("sets a date for the first time without a reason", async () => {
    const team = await signIn(app, TEAM);
    const check = findCheck(await getRoadmap(team), "Mobile navigation reviewed").check;
    expect(check.dueDate).toBeNull();
    const res = await write(team, { action: "update", type: "check", id: check.id, data: { dueDate: "2026-12-16" } });
    expect(res.status).toBe(200);
  });
});

describe("requests", () => {
  it("lets a client send a request, and it changes no tile except the new-requests count", async () => {
    const team = await signIn(app, TEAM);
    const client = await signIn(app, CLIENT);
    const before = await getRoadmap(team, "?view=team&clientId=1");
    const webId = before.projects.find((p) => p.code === "WEB")!.id;

    const res = await write(client, {
      action: "request.create",
      data: { what: "Add a pricing page", details: "A simple three-tier page.", projectId: webId, priority: "high" },
    });
    expect(res.status).toBe(200);

    const after = await getRoadmap(team, "?view=team&clientId=1");
    expect(after.summary.checks).toEqual(before.summary.checks);
    expect(after.summary.projects).toEqual(before.summary.projects);
    expect(after.summary.newRequests).toBe(before.summary.newRequests + 1);
  });

  it("shows the new request to the client with its state", async () => {
    const client = await signIn(app, CLIENT);
    const res = await client.get("/api/roadmap/requests");
    const mine = res.body.requests.find((r: { what: string }) => r.what === "Add a pricing page");
    expect(mine).toMatchObject({ state: "new", askedBy: "Chris Client", wantedProject: "WEB · Website relaunch" });
  });

  it("refuses a request aimed at another client's project", async () => {
    const team = await signIn(app, TEAM);
    const client = await signIn(app, CLIENT);
    const dataProject = (await getRoadmap(team, "?view=team&clientId=2")).projects[0]!.id;
    const res = await write(client, { action: "request.create", data: { what: "Sneak in", projectId: dataProject } });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Pick one of this client's projects for the request.");
  });

  it("refuses a client accepting a request", async () => {
    const client = await signIn(app, CLIENT);
    const reqs = await client.get("/api/roadmap/requests");
    const id = reqs.body.requests.find((r: { what: string }) => r.what === "Add a pricing page").id;
    const res = await write(client, { action: "request.accept", id, data: {} });
    expect(res.status).toBe(403);
  });

  it("refuses to decline without a reason the client can read", async () => {
    const team = await signIn(app, TEAM);
    const reqs = await team.get("/api/roadmap/requests?clientId=1");
    const id = reqs.body.requests.find((r: { what: string }) => r.what === "Add a case study page").id;
    const res = await write(team, { action: "request.decline", id, data: {} });
    expect(res.status).toBe(400);
  });

  it("declines with a reason, which the client can read", async () => {
    const team = await signIn(app, TEAM);
    const client = await signIn(app, CLIENT);
    const reqs = await team.get("/api/roadmap/requests?clientId=1");
    const id = reqs.body.requests.find((r: { what: string }) => r.what === "Add a case study page").id;
    const res = await write(team, {
      action: "request.decline",
      id,
      data: { reason: "Not in scope for this launch. We can plan it for phase two." },
    });
    expect(res.status).toBe(200);

    const clientView = await client.get("/api/roadmap/requests");
    const declined = clientView.body.requests.find((r: { what: string }) => r.what === "Add a case study page");
    expect(declined).toMatchObject({ state: "declined", declineReason: "Not in scope for this launch. We can plan it for phase two." });
  });

  it("accepts a request into a real milestone with an owner and our date, and it then counts", async () => {
    const team = await signIn(app, TEAM);
    const ownerId = await teamUserId(team);
    const milestoneId = await findMilestoneId(team, "Design approved");
    const reqs = await team.get("/api/roadmap/requests?clientId=1");
    const id = reqs.body.requests.find((r: { what: string }) => r.what === "Add a pricing page").id;
    const before = await getRoadmap(team, "?view=team&clientId=1");

    const res = await write(team, {
      action: "request.accept",
      id,
      data: { milestoneId, ownerId, dueDate: "2027-01-10" },
    });
    expect(res.status).toBe(200);

    const after = await getRoadmap(team, "?view=team&clientId=1");
    expect(after.summary.checks.total).toBe(before.summary.checks.total + 1);
    const placed = findCheck(after, "Add a pricing page");
    expect(placed.milestone.id).toBe(milestoneId);
    expect(placed.check).toMatchObject({ requestState: "accepted", ownerName: "Tom Team", dueDate: "2027-01-10" });
  });

  it("refuses to accept a request twice", async () => {
    const team = await signIn(app, TEAM);
    const ownerId = await teamUserId(team);
    const milestoneId = await findMilestoneId(team, "Design approved");
    const reqs = await team.get("/api/roadmap/requests?clientId=1");
    const id = reqs.body.requests.find((r: { what: string }) => r.what === "Add a pricing page").id;
    const res = await write(team, { action: "request.accept", id, data: { milestoneId, ownerId, dueDate: "2027-01-10" } });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/already accepted/);
  });
});

describe("validation and scope", () => {
  it("rejects an unknown field, so nothing is silently dropped", async () => {
    const team = await signIn(app, TEAM);
    const check = findCheck(await getRoadmap(team), "Final brand copy received").check;
    const res = await write(team, { action: "update", type: "check", id: check.id, data: { nonsense: 1 } });
    expect(res.status).toBe(400);
  });

  it("rejects a status outside the six allowed values", async () => {
    const team = await signIn(app, TEAM);
    const check = findCheck(await getRoadmap(team), "Final brand copy received").check;
    const res = await write(team, { action: "update", type: "check", id: check.id, data: { status: "maybe" } });
    expect(res.status).toBe(400);
  });

  it("refuses an owner who is not a team member", async () => {
    const team = await signIn(app, TEAM);
    const client = await signIn(app, CLIENT);
    const clientUserId = (await client.get("/api/auth/me")).body.id as number;
    const check = findCheck(await getRoadmap(team), "Final brand copy received").check;
    const res = await write(team, { action: "update", type: "check", id: check.id, data: { ownerId: clientUserId } });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Owner: pick a team member who is still active.");
  });

  it("refuses moving a check into another client's milestone", async () => {
    const team = await signIn(app, TEAM);
    const check = findCheck(await getRoadmap(team), "Final brand copy received").check;
    const bluebirdMilestone = await findMilestoneId(team, "Source systems mapped", 2);
    const res = await write(team, { action: "check.move", id: check.id, data: { milestoneId: bluebirdMilestone } });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("A check can only move within its own client's roadmap.");
  });

  it("moves a check within the same client", async () => {
    const team = await signIn(app, TEAM);
    const check = findCheck(await getRoadmap(team), "Final brand copy received").check;
    const launch = await findMilestoneId(team, "Launch to production");
    const res = await write(team, { action: "check.move", id: check.id, data: { milestoneId: launch } });
    expect(res.status).toBe(200);
    expect(findCheck(await getRoadmap(team), "Final brand copy received").milestone.id).toBe(launch);
  });

  it("refuses a link that is not https", async () => {
    const team = await signIn(app, TEAM);
    const check = findCheck(await getRoadmap(team), "Production DNS access").check;
    const res = await write(team, {
      action: "link.add",
      data: { parentType: "check", parentId: check.id, kind: "other", url: "javascript:alert(1)" },
    });
    expect(res.status).toBe(400);
  });

  it("archives and restores a check", async () => {
    const team = await signIn(app, TEAM);
    const check = findCheck(await getRoadmap(team), "Production DNS access").check;
    expect((await write(team, { action: "archive", type: "check", id: check.id })).status).toBe(200);
    expect(JSON.stringify(await getRoadmap(team, "?view=team"))).not.toContain('"Production DNS access"');
    expect((await write(team, { action: "restore", type: "check", id: check.id })).status).toBe(200);
  });

  it("answers an unknown action with a plain 400", async () => {
    const team = await signIn(app, TEAM);
    const res = await write(team, { action: "explode" });
    expect(res.status).toBe(400);
  });
});

describe("releases", () => {
  it("lets the team record a release, and hides who released it from the client", async () => {
    const team = await signIn(app, TEAM);
    const client = await signIn(app, CLIENT);
    const webId = (await getRoadmap(team, "?view=team&clientId=1")).projects.find((p) => p.code === "WEB")!.id;

    const res = await write(team, {
      action: "release.create",
      data: {
        clientId: 1,
        releasedAt: "2026-12-13T10:00:00+05:30",
        title: "Pricing page",
        type: "feature",
        environment: "production",
        projectId: webId,
        status: "live",
      },
    });
    expect(res.status).toBe(200);

    const teamList = await team.get("/api/roadmap/releases?view=team&clientId=1");
    expect(teamList.body.releases.map((r: { title: string }) => r.title)).toContain("Pricing page");
    const clientList = await client.get("/api/roadmap/releases");
    const shown = clientList.body.releases.find((r: { title: string }) => r.title === "Pricing page");
    expect(shown).toBeDefined();
    expect(shown).not.toHaveProperty("releasedBy");
  });

  it("refuses a release that points at another client's project", async () => {
    const team = await signIn(app, TEAM);
    const bluebirdProject = (await getRoadmap(team, "?view=team&clientId=2")).projects[0]!.id;
    const res = await write(team, {
      action: "release.create",
      data: {
        clientId: 1,
        releasedAt: "2026-12-13T10:00:00+05:30",
        title: "Wrong project",
        type: "fix",
        environment: "staging",
        projectId: bluebirdProject,
      },
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("That project belongs to a different client.");
  });

  it("refuses a client recording a release", async () => {
    const client = await signIn(app, CLIENT);
    const res = await write(client, {
      action: "release.create",
      data: { clientId: 1, releasedAt: "2026-12-13T10:00:00+05:30", title: "Mine", type: "fix", environment: "staging" },
    });
    expect(res.status).toBe(403);
  });
});

describe("the write endpoint answers plainly", () => {
  it("returns JSON for a malformed body, not a stack trace", async () => {
    const team = await signIn(app, TEAM);
    const res = await team.post("/api/roadmap").set("Origin", ORIGIN).set("Content-Type", "application/json").send("{bad");
    expect(res.status).toBe(400);
    expect(res.headers["content-type"]).toMatch(/json/);
  });

  it("keeps the endpoint reachable through supertest with no session", async () => {
    const res = await request(app).post("/api/roadmap").set("Origin", ORIGIN).send({ action: "archive" });
    expect(res.status).toBe(401);
  });
});

describe("recent changes", () => {
  it("shows a team-note change to the team, and hides it from the client", async () => {
    const team = await signIn(app, TEAM);
    const client = await signIn(app, CLIENT);
    const check = findCheck(await getRoadmap(team), "Load test on staging").check;
    // Load test on staging belongs to Bluebird (client 2), so use an Acme check instead.
    const acme = findCheck(await getRoadmap(team), "Production DNS access").check;
    expect(check).toBeDefined();
    const res = await write(team, { action: "update", type: "check", id: acme.id, data: { noteInternal: "Chase DNS on Monday." } });
    expect(res.status).toBe(200);

    const teamRecent = await team.get("/api/roadmap/recent?view=team&clientId=1");
    expect(JSON.stringify(teamRecent.body)).toContain("Team note");
    const clientRecent = await client.get("/api/roadmap/recent");
    const clientText = JSON.stringify(clientRecent.body);
    expect(clientText).not.toContain("Team note");
    expect(clientText).not.toContain("Chase DNS on Monday.");
    expect(clientText).not.toContain('"actor"');
  });
});
