// Divergence classification (design 5.7; task 2.2; Requirements 7.1 to 7.4).
//
// Every Differ divergence gets exactly one symptom class. The class is a
// symptom, not a diagnosed cause. `disposition` then says what the Contract
// and Policy make of it: a match, an exclusion, a failure or an open gap.

import type { Canonical } from "../engine/canonical.js";
import type { Divergence } from "../engine/types.js";
import type { Contract, Exclusion, Obligation } from "./contract.js";

export const CLASSES = ["invocation", "wire-type", "error-map", "port-behavior", "out-of-contract", "oracle"] as const;
export type DivergenceClass = (typeof CLASSES)[number];

/** What a classified case means for the Obligation's Status (design 5.5). */
export type Disposition = "match" | "excluded" | "fail" | "open";

export interface Classified {
  cls: DivergenceClass;
  disposition: Disposition;
  /** The exclusion rule, for `out-of-contract`. */
  rule?: string;
}

function tagOf(v: Canonical | undefined): string | undefined {
  return v !== null && typeof v === "object" && "t" in v ? String((v as { t: unknown }).t) : undefined;
}

/** The first exclusion rule of the Contract that matches the Case, for this Obligation. */
export function matchExclusion(contract: Pick<Contract, "exclude">, obligationId: string, args: readonly Canonical[]): Exclusion | undefined {
  return contract.exclude.find((e) => {
    if (e.obligations !== undefined && !e.obligations.includes(obligationId)) return false;
    const a = args[e.predicate.arg];
    if (tagOf(a) !== e.predicate.t) return false;
    if (e.predicate.v === undefined) return true;
    return JSON.stringify((a as { v?: unknown }).v) === JSON.stringify(e.predicate.v);
  });
}

/** Classifies one divergence under the Contract's Policy. Total and exclusive (Property 13). */
export function classify(d: Divergence, contract: Pick<Contract, "exclude" | "policy">, obligation: Pick<Obligation, "id">): Classified {
  const ex = matchExclusion(contract, obligation.id, d.case);
  if (ex !== undefined) return { cls: "out-of-contract", disposition: "excluded", rule: ex.rule };
  if (d.source.kind === "missing") return { cls: "oracle", disposition: "open" };
  if (d.kind === "unrepresentable" || d.target.kind === "missing") return { cls: "invocation", disposition: "open" };
  if (d.kind === "type") {
    // Same value under the numeric Policy, different tag (Requirements 7.3, 7.4).
    return { cls: "wire-type", disposition: contract.policy.numeric.typeTagObservable ? "fail" : "match" };
  }
  if ((d.kind === "unmapped error" || d.kind === "error kind") && d.source.kind === "throw" && d.target.kind === "throw") {
    const rows = contract.policy.errorMap;
    if (Array.isArray(rows)) {
      const sk = d.detail?.error?.sourceKind;
      const tk = d.detail?.error?.targetKind;
      if (rows.some((r) => r.source === sk && r.target === tk)) return { cls: "error-map", disposition: "match" };
    }
    return { cls: "error-map", disposition: "fail" };
  }
  if (d.kind === "error message" && contract.policy.messages === "ignore") return { cls: "port-behavior", disposition: "match" };
  return { cls: "port-behavior", disposition: "fail" };
}

/**
 * Root-cause group key (Requirement 4.7): Obligation, observation field,
 * source outcome kind, target outcome kind, error class pair. A key names a
 * symptom; it does not count independent causes.
 */
export function groupKey(obligationId: string, d: Divergence): string {
  const field = d.fields.length === 0 ? d.kind : d.fields.join("+");
  const err = d.detail?.error === undefined ? "-" : `${d.detail.error.sourceKind}>${d.detail.error.targetKind}`;
  return `${obligationId}|${field}|${d.source.kind}|${d.target.kind}|${err}`;
}
