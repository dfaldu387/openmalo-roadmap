import { describe, expect, it } from "vitest";
import { isProjectColour } from "../src/index.js";

describe("isProjectColour", () => {
  it("accepts the curated names and six-digit hex values", () => {
    expect(isProjectColour("indigo")).toBe(true);
    expect(isProjectColour("#3b82f6")).toBe(true);
    expect(isProjectColour("#3B82F6")).toBe(true);
  });

  it("rejects anything else", () => {
    expect(isProjectColour("#fff")).toBe(false); // short hex
    expect(isProjectColour("#3b82f6; background:red")).toBe(false);
    expect(isProjectColour("purple")).toBe(false);
    expect(isProjectColour("")).toBe(false);
  });
});
