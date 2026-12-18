import { describe, expect, it } from "vitest";
import request from "supertest";
import { parseEnv } from "../src/config/env.js";
import { createApp } from "../src/app.js";

const valid = {
  NODE_ENV: "development",
  WEB_ORIGIN: "http://localhost:5173",
  DATABASE_URL: "postgres://roadmap:x@localhost:5432/roadmap",
  SESSION_SECRET: "a".repeat(32),
  BUSINESS_TIME_ZONE: "Asia/Kolkata",
};

describe("TRUST_PROXY", () => {
  it("defaults to trusting no proxy", () => {
    expect(parseEnv(valid).TRUST_PROXY).toBe(false);
  });

  it("accepts true, false and a small hop count", () => {
    expect(parseEnv({ ...valid, TRUST_PROXY: "true" }).TRUST_PROXY).toBe(true);
    expect(parseEnv({ ...valid, TRUST_PROXY: "false" }).TRUST_PROXY).toBe(false);
    expect(parseEnv({ ...valid, TRUST_PROXY: "1" }).TRUST_PROXY).toBe(1);
  });

  it("rejects anything else and names the variable", () => {
    expect(() => parseEnv({ ...valid, TRUST_PROXY: "10.0.0.0/8" })).toThrow(/TRUST_PROXY/);
  });
});

describe("security headers", () => {
  it("sends the fixed set on every API response and hides the framework name", async () => {
    const res = await request(createApp()).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(res.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});
