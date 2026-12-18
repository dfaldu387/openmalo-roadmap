import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { CLIENT, DEV_PASSWORD, ORIGIN, resetDatabase, signIn, TEAM } from "./helpers.js";

const app = createApp();

beforeAll(() => {
  resetDatabase();
});

describe("sign in", () => {
  it("refuses a wrong password with a plain message and sets no cookie", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: TEAM, password: "wrong" });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe("That email and password do not match. Check them and try again.");
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("sets an httpOnly, same-site session cookie on success", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: TEAM, password: DEV_PASSWORD });
    expect(res.status).toBe(200);
    const cookie = String(res.headers["set-cookie"]?.[0] ?? "");
    expect(cookie).toMatch(/^rm_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it("accepts the email in any letter case", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: "TEAM@roadmap.test", password: DEV_PASSWORD });
    expect(res.status).toBe(200);
  });

  it("refuses a sign-in request from another site", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Origin", "https://evil.example")
      .send({ email: TEAM, password: DEV_PASSWORD });
    expect(res.status).toBe(403);
  });

  it("refuses a write with no Origin header at all", async () => {
    const res = await request(app).post("/api/auth/logout").send({});
    expect(res.status).toBe(403);
  });

  it("reports who is signed in, and the client name for a client user", async () => {
    const agent = await signIn(app, CLIENT);
    const me = await agent.get("/api/auth/me");
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ role: "client", clientName: "Acme Demo Co" });
    expect(me.body).not.toHaveProperty("passwordHash");
  });

  it("refuses requests without a session", async () => {
    const res = await request(app).get("/api/roadmap");
    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Sign in to continue.");
  });

  it("ends the session on logout", async () => {
    const agent = await signIn(app, TEAM);
    expect((await agent.get("/api/auth/me")).status).toBe(200);
    const out = await agent.post("/api/auth/logout").set("Origin", ORIGIN).send({});
    expect(out.status).toBe(200);
    expect((await agent.get("/api/auth/me")).status).toBe(401);
  });
});
