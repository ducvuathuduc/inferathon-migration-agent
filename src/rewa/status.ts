// Status rules and roll-up (design 5.5; task 2.2; Requirements 5.1 to 5.7).
//
// Three values. `incomplete` never rolls up to `passed`; an empty required
// set is `incomplete`. Within one Obligation a confirmed failure wins over
// missing observations, and both reasons are kept.

export type Status = "passed" | "failed" | "incomplete";

export type FailReason = "divergence" | "build" | "stub" | "nondeterminism" | "calls-source";
export type IncompleteReason =
  | "missing-oracle"
  | "not-run"
  | "zero-cases"
  | "oracle"
  | "invocation"
  | "unrecordable"
  | "toolchain"
  | "refused";
export type Reason = FailReason | IncompleteReason;

/** Facts one Obligation check produced, before any verdict. */
export interface ObligationFacts {
  oracle: boolean;
  ran: boolean;
  /** In-domain cases that ran (excluded cases are not counted). */
  cases: number;
  build: "ok" | "failed";
  stub: boolean;
  /** Cases whose disposition is `fail`. */
  failedCases: number;
  targetNondeterminism: boolean;
  /** Cases left open (invocation or oracle class). */
  openCases: number;
  /** Required inputs the source could not record, or entries not replayed. */
  unrecordable: number;
  /** A reason that stopped the check before it produced facts (toolchain, oracle digest, refused). */
  stopped?: IncompleteReason;
  /** Class of the open cases, when there are some. */
  openClass?: "invocation" | "oracle";
}

export interface ObligationVerdict {
  status: Status;
  /** Every reason that applies, the deciding one first. */
  reasons: Reason[];
}

/** Status of one Obligation from its facts (design 5.5). */
export function obligationStatus(f: ObligationFacts): ObligationVerdict {
  if (!f.oracle) return { status: "incomplete", reasons: ["missing-oracle"] };
  if (f.stopped !== undefined) return { status: "incomplete", reasons: [f.stopped] };
  if (!f.ran) return { status: "incomplete", reasons: ["not-run"] };
  const fails: FailReason[] = [];
  if (f.build === "failed") fails.push("build");
  if (f.stub) fails.push("stub");
  if (f.failedCases > 0) fails.push("divergence");
  if (f.targetNondeterminism) fails.push("nondeterminism");
  const gaps: IncompleteReason[] = [];
  if (f.cases === 0 && f.build === "ok") gaps.push("zero-cases");
  if (f.unrecordable > 0) gaps.push("unrecordable");
  if (f.openCases > 0) gaps.push(f.openClass ?? "invocation");
  if (fails.length > 0) return { status: "failed", reasons: [...fails, ...gaps] };
  if (gaps.length > 0) return { status: "incomplete", reasons: gaps };
  return { status: "passed", reasons: [] };
}

const RANK: Record<Status, number> = { passed: 0, incomplete: 1, failed: 2 };

/** Worst Status of a list, with failed > incomplete > passed. An empty list is `incomplete` (Requirement 5.4). */
export function rollUp(statuses: readonly Status[]): Status {
  if (statuses.length === 0) return "incomplete";
  return statuses.reduce<Status>((w, s) => (RANK[s] > RANK[w] ? s : w), "passed");
}

export interface ObligationStatusRow {
  id: string;
  criticality: "required" | "optional";
  status: Status;
}

/** Contract Status: roll-up over required Obligations only (Requirement 5.4, 5.5). */
export function contractStatus(rows: readonly ObligationStatusRow[]): Status {
  return rollUp(rows.filter((r) => r.criticality === "required").map((r) => r.status));
}

/**
 * Project Status (Requirement 5.6): the same rule over the required
 * Obligations of every Contract the owner pinned. A pinned Contract with no
 * result is `incomplete`, unless a confirmed failure already decides `failed`.
 */
export function projectStatus(pinned: readonly string[], results: ReadonlyMap<string, readonly ObligationStatusRow[]>): Status {
  if (pinned.length === 0) return "incomplete";
  const all: Status[] = [];
  for (const id of pinned) {
    const rows = results.get(id);
    if (rows === undefined) all.push("incomplete");
    else all.push(contractStatus(rows));
  }
  return rollUp(all);
}

/** Exit codes: passed 0, failed 1, usage 2, incomplete 3, invalid 4 (Requirements 3.4, 6.3). */
export const EXIT = { passed: 0, failed: 1, usage: 2, incomplete: 3, invalid: 4 } as const;

export function exitCodeFor(s: Status): 0 | 1 | 3 {
  return s === "passed" ? 0 : s === "failed" ? 1 : 3;
}
