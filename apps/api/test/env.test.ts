import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/config/env.js";

const valid = {
  NODE_ENV: "development",
  API_PORT: "4000",
  WEB_ORIGIN: "http://localhost:5173",
  DATABASE_URL: "postgres://roadmap:x@localhost:5432/roadmap",
  SESSION_SECRET: "a".repeat(32),
  BUSINESS_TIME_ZONE: "Asia/Kolkata",
};

describe("parseEnv", () => {
  it("accepts a valid development config and applies defaults", () => {
    const env = parseEnv(valid);
    expect(env.API_PORT).toBe(4000);
    expect(env.DATABASE_SCHEMA).toBe("roadmap");
    expect(env.SESSION_COOKIE_SECURE).toBe(false);
  });

  it("names the variable when it is missing", () => {
    const { DATABASE_URL: _omit, ...rest } = valid;
    expect(() => parseEnv(rest)).toThrow(/DATABASE_URL/);
  });

  it("rejects a short session secret", () => {
    expect(() => parseEnv({ ...valid, SESSION_SECRET: "short" })).toThrow(/SESSION_SECRET/);
  });

  it("rejects an unknown time zone", () => {
    expect(() => parseEnv({ ...valid, BUSINESS_TIME_ZONE: "Mars/Olympus" })).toThrow(
      /BUSINESS_TIME_ZONE/,
    );
  });

  it("rejects an insecure cookie in production", () => {
    expect(() =>
      parseEnv({ ...valid, NODE_ENV: "production", SESSION_COOKIE_SECURE: "false" }),
    ).toThrow(/SESSION_COOKIE_SECURE must be true/);
  });

  it("rejects a schema name that is not a plain identifier", () => {
    expect(() => parseEnv({ ...valid, DATABASE_SCHEMA: "roadmap; drop" })).toThrow(
      /DATABASE_SCHEMA/,
    );
  });
});
