// Feature: rewa, Properties 3, 4 and 6 (task 2.5): status rules and roll-up.
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  EXIT,
  contractStatus,
  exitCodeFor,
  obligationStatus,
  rollUp,
  type ObligationFacts,
  type ObligationStatusRow,
  type Status,
} from "../../src/rewa/status.js";

const RANK: Record<Status, number> = { passed: 0, incomplete: 1, failed: 2 };

/** Independent reference function from design 5.5 / Requirement 5.4. */
function worst(statuses: readonly Status[]): Status {
  if (statuses.length === 0) return "incomplete";
  let out: Status = "passed";
  for (const s of statuses) if (RANK[s] > RANK[out]) out = s;
  return out;
}

function reference(rows: readonly ObligationStatusRow[]): Status {
  return worst(rows.filter((r) => r.criticality === "required").map((r) => r.status));
}

const statusArb = fc.constantFrom<Status>("passed", "failed", "incomplete");
const rowArb: fc.Arbitrary<ObligationStatusRow> = fc.record({
  id: fc.string({ maxLength: 8 }),
  criticality: fc.constantFrom<"required" | "optional">("required", "optional"),
  status: statusArb,
});
const rowsArb = fc.array(rowArb, { maxLength: 20 });

describe("Property 3: Status roll-up equals the reference function", () => {
  it("contractStatus and rollUp agree with the reference", () => {
    fc.assert(
      fc.property(rowsArb, (rows) => {
        expect(contractStatus(rows)).toBe(reference(rows));
        expect(rollUp(rows.map((r) => r.status))).toBe(worst(rows.map((r) => r.status)));
      }),
      { numRuns: 200 },
    );
  });

  it("an empty required set is incomplete and optional rows never change the status", () => {
    fc.assert(
      fc.property(rowsArb, rowsArb, (required, optional) => {
        const withOptional = [...required, ...optional.map((r) => ({ ...r, criticality: "optional" as const }))];
        expect(contractStatus(withOptional)).toBe(contractStatus(required));
      }),
      { numRuns: 200 },
    );
    expect(contractStatus([])).toBe("incomplete");
    expect(contractStatus([{ id: "OPT-1", criticality: "optional", status: "failed" }])).toBe("incomplete");
  });
});

describe("Property 4: Status is monotone", () => {
  it("turning a passed required row failed or incomplete never improves the roll-up", () => {
    fc.assert(
      fc.property(rowsArb, fc.nat(), fc.constantFrom<Status>("failed", "incomplete"), (rows, pick, worse) => {
        const candidates = rows
          .map((r, i) => ({ r, i }))
          .filter((x) => x.r.criticality === "required" && x.r.status === "passed");
        fc.pre(candidates.length > 0);
        const before = contractStatus(rows);
        const { i } = candidates[pick % candidates.length];
        const after = contractStatus(rows.map((r, j) => (j === i ? { ...r, status: worse } : r)));
        expect(RANK[after]).toBeGreaterThanOrEqual(RANK[before]);
        expect(after).not.toBe("passed");
      }),
      { numRuns: 200 },
    );
  });
});

describe("Property 6: Status to exit code mapping", () => {
  it("maps passed 0, failed 1 and incomplete 3, with usage 2 and invalid 4", () => {
    fc.assert(
      fc.property(statusArb, (s) => {
        expect(exitCodeFor(s)).toBe(s === "passed" ? 0 : s === "failed" ? 1 : 3);
        expect([2, 4]).not.toContain(exitCodeFor(s));
      }),
      { numRuns: 100 },
    );
    expect(EXIT).toEqual({ passed: 0, failed: 1, usage: 2, incomplete: 3, invalid: 4 });
    expect(new Set((["passed", "failed", "incomplete"] as Status[]).map(exitCodeFor)).size).toBe(3);
  });
});

describe("obligationStatus examples", () => {
  const ok: ObligationFacts = {
    oracle: true,
    ran: true,
    cases: 5,
    build: "ok",
    stub: false,
    failedCases: 0,
    targetNondeterminism: false,
    openCases: 0,
    unrecordable: 0,
  };

  it("missing oracle is incomplete missing-oracle", () => {
    expect(obligationStatus({ ...ok, oracle: false })).toEqual({ status: "incomplete", reasons: ["missing-oracle"] });
  });

  it("ran with zero cases is incomplete zero-cases", () => {
    expect(obligationStatus({ ...ok, cases: 0 })).toEqual({ status: "incomplete", reasons: ["zero-cases"] });
  });

  it("divergence and unrecordable together are failed with both reasons", () => {
    expect(obligationStatus({ ...ok, failedCases: 1, unrecordable: 2 })).toEqual({
      status: "failed",
      reasons: ["divergence", "unrecordable"],
    });
  });

  it("a failed build is failed build", () => {
    expect(obligationStatus({ ...ok, build: "failed" })).toEqual({ status: "failed", reasons: ["build"] });
  });

  it("open invocation cases are incomplete invocation", () => {
    expect(obligationStatus({ ...ok, openCases: 2, openClass: "invocation" })).toEqual({
      status: "incomplete",
      reasons: ["invocation"],
    });
  });

  it("all good is passed with no reasons", () => {
    expect(obligationStatus(ok)).toEqual({ status: "passed", reasons: [] });
  });
});
