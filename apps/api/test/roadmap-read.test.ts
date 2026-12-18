import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { CLIENT, findCheck, getRoadmap, ORIGIN, resetDatabase, signIn, TEAM, write } from "./helpers.js";

const app = createApp();
const INTERNAL_NOTE = "Test on the older Android device first.";

beforeAll(() => {
  resetDatabase();
});

describe("team view", () => {
  it("shows every client's projects with team-only fields", async () => {
    const team = await signIn(app, TEAM);
    const body = await getRoadmap(team, "?view=team");
    expect(body.view).toBe("team");
    const codes = body.projects.map((p) => p.code).sort();
    expect(codes).toEqual(["DATA", "WEB"]);
    expect(findCheck(body, "Mobile navigation reviewed").check.noteInternal).toBe(INTERNAL_NOTE);
  });

  it("never shows the hidden REQ project in the timeline", async () => {
    const team = await signIn(app, TEAM);
    const body = await getRoadmap(team, "?view=team");
    expect(body.projects.map((p) => p.code)).not.toContain("REQ");
  });

  it("returns the health line from the rules", async () => {
    const team = await signIn(app, TEAM);
    const body = await getRoadmap(team, "?view=team&clientId=1");
    expect(body.health).toMatch(/projects? on track, \d+ at risk, \d+ waiting on Acme Demo Co$/);
  });

  it("refuses a Client View preview without choosing a client", async () => {
    const team = await signIn(app, TEAM);
    const res = await team.get("/api/roadmap?view=client");
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Choose a client to preview its Client View.");
  });
});

describe("Client View", () => {
  it("shows only the client's own projects, and no REQ project", async () => {
    const client = await signIn(app, CLIENT);
    const body = await getRoadmap(client);
    expect(body.view).toBe("client");
    expect(body.projects.map((p) => p.code)).toEqual(["WEB"]);
  });

  it("contains no team notes, team-only keys or internal source fields", async () => {
    const client = await signIn(app, CLIENT);
    const res = await client.get("/api/roadmap");
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(INTERNAL_NOTE);
    for (const key of ["noteInternal", "createdBy", "updatedBy", "ownerId", "freeToPick", "sourceFolder", "sourceLabel", "free"]) {
      expect(text, `key ${key} leaked`).not.toContain(`"${key}"`);
    }
  });

  it("still shows the note written for the client", async () => {
    const client = await signIn(app, CLIENT);
    const body = await getRoadmap(client);
    expect(findCheck(body, "Production DNS access").check.noteForClient).toBe(
      "We need DNS access for the production domain to go live on time.",
    );
  });

  it("drops the free-to-pick tile and the team's free count", async () => {
    const client = await signIn(app, CLIENT);
    const body = await getRoadmap(client);
    expect(body.summary.checks).not.toHaveProperty("free");
  });

  it("hides every repo link", async () => {
    const team = await signIn(app, TEAM);
    const teamAgent = team;
    const check = findCheck(await getRoadmap(teamAgent), "Homepage layout signed off").check;
    const linkRes = await write(teamAgent, {
      action: "link.add",
      data: { parentType: "check", parentId: check.id, kind: "repo", url: "https://git.example.test/acme/site", label: "site repo" },
    });
    expect(linkRes.status).toBe(200);

    const client = await signIn(app, CLIENT);
    const clientText = JSON.stringify(await getRoadmap(client));
    expect(clientText).not.toContain("git.example.test");
    const teamText = JSON.stringify(await getRoadmap(team));
    expect(teamText).toContain("git.example.test");
  });

  it("does not show archived items", async () => {
    const team = await signIn(app, TEAM);
    const check = findCheck(await getRoadmap(team), "Legacy table inventory").check;
    expect((await write(team, { action: "archive", type: "check", id: check.id })).status).toBe(200);

    const client = await signIn(app, CLIENT);
    const bodyClient = await getRoadmap(client);
    expect(bodyClient.projects.length).toBe(1);

    const teamArchived = await getRoadmap(team, "?view=team&archived=1");
    expect(JSON.stringify(teamArchived)).toContain("Legacy table inventory");
    expect((await write(team, { action: "restore", type: "check", id: check.id })).status).toBe(200);
  });
});

describe("client isolation", () => {
  it("refuses a client who asks for another client's roadmap", async () => {
    const client = await signIn(app, CLIENT);
    const res = await client.get("/api/roadmap?clientId=2");
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("You can only see your own company's roadmap.");
  });

  it("returns 404 for another client's check in history, so existence is not revealed", async () => {
    const team = await signIn(app, TEAM);
    const other = findCheck(await getRoadmap(team, "?view=team&clientId=2"), "Load test on staging").check;
    const client = await signIn(app, CLIENT);
    const res = await client.get(`/api/roadmap/history?type=check&id=${other.id}`);
    expect(res.status).toBe(404);
  });

  it("refuses a client's attempt to change another client's check, and leaves it unchanged", async () => {
    const team = await signIn(app, TEAM);
    const other = findCheck(await getRoadmap(team, "?view=team&clientId=2"), "Load test on staging").check;
    const client = await signIn(app, CLIENT);
    // Client users cannot write to the roadmap at all, so this is refused before any scope lookup.
    const res = await write(client, { action: "update", type: "check", id: other.id, data: { text: "hacked" } });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Only the team can change the roadmap. Clients can send requests.");
    const teamLook = findCheck(await getRoadmap(team, "?view=team&clientId=2"), "Load test on staging").check;
    expect(teamLook.text).toBe("Load test on staging");
  });

  it("keeps a client's releases and requests to that client", async () => {
    const client = await signIn(app, CLIENT);
    const releases = await client.get("/api/roadmap/releases");
    expect(releases.status).toBe(200);
    expect(releases.body.releases.every((r: { clientId: number }) => r.clientId === 1)).toBe(true);

    const requests = await client.get("/api/roadmap/requests");
    expect(requests.status).toBe(200);
    expect(requests.body.requests.every((r: { clientId: number }) => r.clientId === 1)).toBe(true);
  });
});

describe("requests and releases reads", () => {
  it("lists the seeded new request with its state and asker", async () => {
    const team = await signIn(app, TEAM);
    const res = await team.get("/api/roadmap/requests?clientId=1");
    expect(res.status).toBe(200);
    expect(res.body.newCount).toBe(1);
    expect(res.body.requests[0]).toMatchObject({ what: "Add a case study page", state: "new", askedBy: "Chris Client" });
  });

  it("returns a release with its environment and date, for the team", async () => {
    const team = await signIn(app, TEAM);
    const res = await team.get("/api/roadmap/releases?view=team&clientId=1");
    expect(res.body.releases[0]).toMatchObject({ environment: "staging", releasedDate: "2026-12-12", title: "Homepage design preview" });
  });
});
