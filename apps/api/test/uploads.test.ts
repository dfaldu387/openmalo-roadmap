import { describe, expect, it } from "vitest";
import { extractDrafts, extractDue } from "../src/domain/uploads.js";

const members = [
  { id: 1, name: "Tom Team" },
  { id: 2, name: "Priya Shah" },
];
const TODAY = "2026-12-15"; // a Tuesday

describe("extractDrafts", () => {
  it("picks explicit action lines and checkboxes", () => {
    const drafts = extractDrafts(
      ["TODO: set up staging database", "- [ ] write the release notes", "Action item: review the API contract"].join("\n"),
      members,
      TODAY,
    );
    expect(drafts.map((d) => d.text)).toEqual([
      "set up staging database",
      "write the release notes",
      "review the API contract",
    ]);
    expect(drafts.every((d) => d.confidence === "explicit")).toBe(true);
  });

  it("assigns a speaker's own commitment to that speaker", () => {
    const [draft] = extractDrafts("Priya Shah: I'll send the new login screens by friday", members, TODAY);
    expect(draft).toMatchObject({ ownerId: 2, text: "send the new login screens by friday", dueDate: "2026-12-18" });
  });

  it("uses an @mention for the owner and removes it from the text", () => {
    const [draft] = extractDrafts("TODO: @Tom fix the import bug by 2026-12-20", members, TODAY);
    expect(draft).toMatchObject({ ownerId: 1, dueDate: "2026-12-20" });
    expect(draft!.text).not.toContain("@Tom");
  });

  it("marks sentences with a request as suggestions, not explicit actions", () => {
    const [draft] = extractDrafts("We need to add an export button for the client report.", members, TODAY);
    expect(draft!.confidence).toBe("suggested");
  });

  it("ignores small talk and removes duplicates", () => {
    const drafts = extractDrafts(["Thanks everyone, good call.", "TODO: send the invoice", "todo: send the invoice"].join("\n"), members, TODAY);
    expect(drafts.map((d) => d.text)).toEqual(["send the invoice"]);
  });

  it("does not assign people who are not on the project", () => {
    const [draft] = extractDrafts("TODO: @Sam check the dashboard", members, TODAY);
    expect(draft!.ownerId).toBeNull();
  });
});

describe("extractDue", () => {
  it("resolves today, tomorrow and the next weekday", () => {
    expect(extractDue("by today", TODAY)).toBe("2026-12-15");
    expect(extractDue("by tomorrow", TODAY)).toBe("2026-12-16");
    expect(extractDue("by tuesday", TODAY)).toBe("2026-12-22"); // same weekday means next week
    expect(extractDue("by 2027-01-05", TODAY)).toBe("2027-01-05");
    expect(extractDue("no date here", TODAY)).toBeNull();
  });
});

describe("transcript cleanup", () => {
  it("removes timestamps and speaker labels that are not team members", () => {
    const drafts = extractDrafts("[0:22] Them: TODO: confirm the Shopify account owner", members, TODAY);
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ text: "confirm the Shopify account owner", ownerId: null, confidence: "explicit" });
    expect(drafts[0]!.source).not.toMatch(/^\[/);
  });

  it("caps suggestions so a long call does not flood the review", () => {
    const line = "we need to review the data mapping for this part of the workflow";
    const transcript = Array.from({ length: 40 }, (_, i) => `[0:${String(i).padStart(2, "0")}] Them: ${line} ${i}`).join("\n");
    const drafts = extractDrafts(transcript, members, TODAY);
    expect(drafts.filter((d) => d.confidence === "suggested").length).toBeLessThanOrEqual(10);
  });
});
