import { describe, expect, it } from "vitest";
import {
  canMarkDone,
  checkFlags,
  countsTowardRoadmap,
  effectiveDue,
  healthSummary,
  milestoneFlags,
  needsClientTone,
  needsClientWaitDays,
  projectFlags,
  progress,
  requiresDateReason,
  RULES_TEXT,
  summarize,
  validateMoveReason,
  type CheckInput,
  type MilestoneInput,
  type ProjectInput,
} from "../src/index.js";

const TODAY = "2026-12-14";

function check(overrides: Partial<CheckInput> = {}): CheckInput {
  return {
    id: 1,
    text: "A check",
    status: "in_progress",
    ownerId: 10,
    dueDate: null,
    freeToPick: false,
    windowDays: null,
    statusSinceDate: "2026-12-01",
    doneDate: null,
    proofUrl: null,
    proofNote: null,
    archived: false,
    requestState: null,
    ...overrides,
  };
}

function milestone(overrides: Partial<MilestoneInput> = {}): MilestoneInput {
  return {
    id: 100,
    name: "Milestone",
    ourDate: "2026-12-31",
    clientDate: "2026-12-31",
    warningKind: "none",
    warningText: null,
    archived: false,
    ...overrides,
  };
}

const flags = (c: CheckInput, m: MilestoneInput = milestone()) => checkFlags(c, m, TODAY);

describe("effectiveDue", () => {
  it("uses the check's own due date when it has one", () => {
    expect(effectiveDue({ dueDate: "2026-12-20" }, { ourDate: "2026-12-31" })).toBe("2026-12-20");
  });

  it("falls back to the milestone's our date", () => {
    expect(effectiveDue({ dueDate: null }, { ourDate: "2026-12-31" })).toBe("2026-12-31");
  });

  it("is null when neither date is set", () => {
    expect(effectiveDue({ dueDate: null }, { ourDate: null })).toBeNull();
  });
});

describe("checkFlags: at risk", () => {
  it("marks a check marked At risk as at risk", () => {
    const f = flags(check({ status: "at_risk" }));
    expect(f.atRisk).toBe(true);
    expect(f.reasons).toEqual(["marked_at_risk"]);
  });

  it("marks a blocked check as at risk", () => {
    const f = flags(check({ status: "blocked" }));
    expect(f.atRisk).toBe(true);
    expect(f.reasons).toEqual(["blocked"]);
  });

  it("marks a check late when its due date has passed and it is not done", () => {
    const f = flags(check({ dueDate: "2026-12-13" }));
    expect(f.late).toBe(true);
    expect(f.atRisk).toBe(true);
    expect(f.daysLeft).toBe(-1);
  });

  it("is not late on its due date itself", () => {
    const f = flags(check({ dueDate: TODAY }));
    expect(f.late).toBe(false);
    expect(f.atRisk).toBe(false);
  });

  it("is never late or at risk once done", () => {
    const f = flags(check({ status: "done", dueDate: "2026-12-01", proofUrl: "https://x.test/p" }));
    expect(f.late).toBe(false);
    expect(f.atRisk).toBe(false);
  });

  it("is at risk when a time window is longer than the days left", () => {
    // Due in 2 days, needs 3 clean days: short.
    const f = flags(check({ dueDate: "2026-12-16", windowDays: 3 }));
    expect(f.windowShort).toBe(true);
    expect(f.atRisk).toBe(true);
    expect(f.reasons).toEqual(["window_short"]);
  });

  it("is fine when exactly enough clean days remain", () => {
    const f = flags(check({ dueDate: "2026-12-17", windowDays: 3 }));
    expect(f.windowShort).toBe(false);
    expect(f.atRisk).toBe(false);
  });

  it("uses the milestone's our date for the window when the check has no due date", () => {
    const f = flags(check({ windowDays: 5 }), milestone({ ourDate: "2026-12-16" }));
    expect(f.windowShort).toBe(true);
  });
});

describe("needs client", () => {
  it("is never our risk, even when its date has passed", () => {
    const f = flags(check({ status: "needs_client", dueDate: "2026-12-01" }));
    expect(f.late).toBe(true);
    expect(f.atRisk).toBe(false);
    expect(f.reasons).toEqual([]);
  });

  it("reports how many days it has waited", () => {
    const c = check({ status: "needs_client", statusSinceDate: "2026-12-04" });
    expect(needsClientWaitDays(c, TODAY)).toBe(10);
    expect(needsClientWaitDays(check({ status: "in_progress" }), TODAY)).toBe(0);
  });

  it("escalates its tint only after 7 days", () => {
    expect(needsClientTone(7)).toBe("normal");
    expect(needsClientTone(8)).toBe("escalated");
  });
});

describe("free", () => {
  it("is free when nobody is on it", () => {
    expect(flags(check({ ownerId: null })).free).toBe(true);
  });

  it("is free when marked free to pick up, even with an owner", () => {
    expect(flags(check({ ownerId: 10, freeToPick: true })).free).toBe(true);
  });

  it("is not free when someone owns it", () => {
    expect(flags(check({ ownerId: 10, freeToPick: false })).free).toBe(false);
  });

  it("is never free once done", () => {
    expect(flags(check({ status: "done", ownerId: null, proofNote: "ok" })).free).toBe(false);
  });
});

describe("progress", () => {
  it("is done checks over all counted checks, excluding archived and open requests", () => {
    const checks = [
      check({ id: 1, status: "done", proofNote: "ok" }),
      check({ id: 2, status: "done", proofNote: "ok" }),
      check({ id: 3, status: "in_progress" }),
      check({ id: 4, status: "not_started" }),
      check({ id: 5, status: "done", proofNote: "ok", archived: true }),
      check({ id: 6, status: "not_started", requestState: "new" }),
      check({ id: 7, status: "not_started", requestState: "declined", archived: true }),
    ];
    expect(progress(checks)).toEqual({ done: 2, total: 4, ratio: 0.5 });
  });

  it("is zero, not NaN, with no checks", () => {
    expect(progress([])).toEqual({ done: 0, total: 0, ratio: 0 });
  });

  it("counts an accepted request like any other check", () => {
    expect(countsTowardRoadmap(check({ requestState: "accepted" }))).toBe(true);
    expect(countsTowardRoadmap(check({ requestState: "new" }))).toBe(false);
    expect(countsTowardRoadmap(check({ requestState: "declined" }))).toBe(false);
  });
});

describe("milestoneFlags", () => {
  it("is at risk when any check is at risk", () => {
    const f = milestoneFlags(milestone(), [check({ status: "blocked" })], TODAY);
    expect(f.atRisk).toBe(true);
    expect(f.reasons).toContain("check_at_risk");
  });

  it("is at risk when our date is after the client's date, and reports the gap", () => {
    const f = milestoneFlags(
      milestone({ ourDate: "2027-01-22", clientDate: "2027-01-15" }),
      [],
      TODAY,
    );
    expect(f.gap).toBe(true);
    expect(f.gapDays).toBe(7);
    expect(f.atRisk).toBe(true);
  });

  it("has no gap when our date equals the client's", () => {
    const f = milestoneFlags(milestone({ ourDate: "2026-12-31", clientDate: "2026-12-31" }), [], TODAY);
    expect(f.gap).toBe(false);
    expect(f.atRisk).toBe(false);
  });

  it("is overdue when our date has passed while checks are still open", () => {
    const m = milestone({ ourDate: "2026-12-10", clientDate: "2026-12-10" });
    const f = milestoneFlags(m, [check({ status: "in_progress" })], TODAY);
    expect(f.overdue).toBe(true);
    expect(f.atRisk).toBe(true);
  });

  it("is not overdue when every check is done", () => {
    const m = milestone({ ourDate: "2026-12-10", clientDate: "2026-12-10" });
    const f = milestoneFlags(m, [check({ status: "done", proofNote: "ok" })], TODAY);
    expect(f.overdue).toBe(false);
    expect(f.atRisk).toBe(false);
  });

  it("is not overdue when only needs-client checks are open", () => {
    const m = milestone({ ourDate: "2026-12-10", clientDate: "2026-12-10" });
    const f = milestoneFlags(m, [check({ status: "needs_client" })], TODAY);
    expect(f.overdue).toBe(false);
    expect(f.atRisk).toBe(false);
  });
});

describe("projectFlags", () => {
  it("is at risk when any milestone is, and not otherwise", () => {
    const healthy = { milestone: milestone(), checks: [check({ status: "in_progress" })] };
    const risky = { milestone: milestone(), checks: [check({ status: "at_risk" })] };
    expect(projectFlags([healthy], TODAY).atRisk).toBe(false);
    const both = projectFlags([healthy, risky], TODAY);
    expect(both.atRisk).toBe(true);
    expect(both.atRiskMilestones).toBe(1);
  });

  it("ignores archived milestones", () => {
    const archivedRisky = {
      milestone: milestone({ archived: true }),
      checks: [check({ status: "blocked" })],
    };
    expect(projectFlags([archivedRisky], TODAY).atRisk).toBe(false);
  });
});

function project(overrides: Partial<ProjectInput> & Pick<ProjectInput, "id">): ProjectInput {
  return {
    clientId: 1,
    code: "WEB",
    name: "Project",
    isSystem: false,
    archived: false,
    milestones: [],
    ...overrides,
  };
}

describe("summarize", () => {
  const onTrack = project({
    id: 1,
    code: "WEB",
    milestones: [
      {
        milestone: milestone(),
        checks: [
          check({ id: 1, status: "done", doneDate: "2026-12-14", proofNote: "ok" }),
          check({ id: 2, status: "in_progress", dueDate: "2026-12-20" }),
        ],
      },
    ],
  });

  const atRiskProject = project({
    id: 2,
    code: "DATA",
    milestones: [
      {
        milestone: milestone(),
        checks: [check({ id: 3, status: "blocked", ownerId: null })],
      },
    ],
  });

  it("counts projects on track and at risk", () => {
    const s = summarize([onTrack, atRiskProject], TODAY);
    expect(s.projects).toEqual({ total: 2, atRisk: 1, onTrack: 1 });
  });

  it("counts due-soon, free, done-this-week and needs-client", () => {
    const s = summarize(
      [
        onTrack,
        atRiskProject,
        project({
          id: 3,
          code: "OPS",
          milestones: [
            {
              milestone: milestone(),
              checks: [
                check({ id: 4, status: "needs_client", statusSinceDate: "2026-12-01" }),
                check({ id: 5, status: "done", doneDate: "2026-12-07", proofNote: "old" }),
              ],
            },
          ],
        }),
      ],
      TODAY,
    );
    // Due soon: only check 2 (due 12/20, six days out). Check 3's our date is 17 days out.
    expect(s.checks.dueSoon).toBe(1);
    // Free: only check 3 (no owner). Checks 2 and 4 are owned; check 1 is done.
    expect(s.checks.free).toBe(1);
    // Done this week: check 1 (12/14). Check 5 was done 12/07, last week.
    expect(s.checks.doneThisWeek).toBe(1);
    // Check 4 has waited 13 days since 12/01, so it is escalated.
    expect(s.needsClient).toEqual({ count: 1, longestWaitDays: 13, escalated: 1 });
  });

  it("does not count a new or declined request toward any tile", () => {
    const base = summarize([onTrack, atRiskProject], TODAY);
    const requests = project({
      id: 9,
      code: "REQ",
      isSystem: true,
      milestones: [
        {
          milestone: milestone({ ourDate: "2026-12-01", clientDate: "2026-12-01" }),
          checks: [
            check({ id: 20, status: "blocked", requestState: "new", ownerId: null }),
            check({
              id: 21,
              status: "blocked",
              requestState: "declined",
              archived: true,
              ownerId: null,
            }),
          ],
        },
      ],
    });
    const withRequests = summarize([onTrack, atRiskProject, requests], TODAY);

    expect(withRequests.projects).toEqual(base.projects);
    expect(withRequests.checks).toEqual(base.checks);
    expect(withRequests.perProject).toEqual(base.perProject);
    expect(withRequests.newRequests).toBe(1);
  });

  it("keeps the hidden REQ project out of project counts", () => {
    const req = project({ id: 8, code: "REQ", isSystem: true });
    expect(summarize([onTrack, req], TODAY).projects.total).toBe(1);
  });

  it("counts an accepted request in the normal tiles", () => {
    const accepted = project({
      id: 10,
      code: "WEB",
      milestones: [
        {
          milestone: milestone(),
          checks: [check({ id: 30, status: "blocked", requestState: "accepted", ownerId: 10 })],
        },
      ],
    });
    expect(summarize([accepted], TODAY).checks.atRisk).toBe(1);
  });
});

describe("healthSummary", () => {
  it("reads as the spec's one-line summary, with singular and plural forms", () => {
    const three = project({
      id: 1,
      milestones: [{ milestone: milestone(), checks: [check({ status: "needs_client" })] }],
    });
    const risky = project({
      id: 2,
      milestones: [{ milestone: milestone(), checks: [check({ status: "blocked" })] }],
    });
    const extra = [1, 2, 3].map((id) => project({ id: 10 + id }));
    const s = summarize([three, risky, ...extra], TODAY);
    expect(healthSummary(s, "Acme Demo Co")).toBe(
      "4 projects on track, 1 at risk, 1 waiting on Acme Demo Co",
    );

    const one = summarize([project({ id: 50 })], TODAY);
    expect(healthSummary(one, "Acme")).toBe("1 project on track, 0 at risk, 0 waiting on Acme");
  });
});

describe("canMarkDone", () => {
  it("refuses Done without proof", () => {
    expect(canMarkDone({ proofUrl: null, proofNote: null }).ok).toBe(false);
    expect(canMarkDone({ proofUrl: "   ", proofNote: "" }).ok).toBe(false);
  });

  it("accepts a link or a written report as proof", () => {
    expect(canMarkDone({ proofUrl: "https://example.test/x", proofNote: null }).ok).toBe(true);
    expect(canMarkDone({ proofUrl: null, proofNote: "Report sent 12/09" }).ok).toBe(true);
  });
});

describe("requiresDateReason", () => {
  it("does not need a reason to set a date for the first time", () => {
    expect(requiresDateReason(null, "2026-12-20")).toBe(false);
  });

  it("needs a reason to move a date that had a value", () => {
    expect(requiresDateReason("2026-12-20", "2026-12-27")).toBe(true);
  });

  it("needs a reason to clear a date that had a value", () => {
    expect(requiresDateReason("2026-12-20", null)).toBe(true);
  });

  it("does not need a reason when the date is unchanged", () => {
    expect(requiresDateReason("2026-12-20", "2026-12-20")).toBe(false);
  });
});

describe("validateMoveReason", () => {
  it("refuses an empty reason", () => {
    expect(validateMoveReason("   ").ok).toBe(false);
    expect(validateMoveReason(null).ok).toBe(false);
  });

  it("refuses a reason that spans lines", () => {
    expect(validateMoveReason("first\nsecond").ok).toBe(false);
  });

  it("refuses a reason over 200 characters", () => {
    expect(validateMoveReason("x".repeat(201)).ok).toBe(false);
  });

  it("accepts a one-line reason", () => {
    expect(validateMoveReason("Client moved the launch to January.").ok).toBe(true);
  });
});

describe("RULES_TEXT", () => {
  it("states the constants it was built from", () => {
    expect(RULES_TEXT).toContain("within 14 days");
    expect(RULES_TEXT).toContain("after 7 days");
    expect(RULES_TEXT).toContain("200 characters");
  });
});
