// Divergence classification (design 5.7; task 2.2; Requirements 7.1 to 7.4).
//
// Every Differ divergence gets exactly one symptom class. The class is a
// symptom, not a diagnosed cause. `disposition` then says what the Contract
// and Policy make of it: a match, an exclusion, a failure or an open gap.
//
// A divergence lists every compared field that differs (`d.fields`). It is a
// match only when the Policy excuses each of those fields:
//   value, mutated[i]  when numeric tags are not observable and the two values
//                      are equal after rewriting each integral binary64 float
//                      as the same exact integer (a type symptom alone proves
//                      nothing: "wrong result" against `true` is a type
//                      difference too). -0 stays a float, so signed zero holds.
//   error kind         when a Contract error-map row joins the two classes.
//   error message      when the Policy ignores messages.
// outcome and stdout are never excused.

import type { Canonical } from "../engine/canonical.js";
import { parseFloatText } from "../engine/canonical.js";
import { diffValues } from "../engine/numeric-policy.js";
import type { Divergence, Observation } from "../engine/types.js";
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

/** Rewrites every integral, finite, non-negative-zero float as the exact int it holds; nothing else changes. */
export function eraseNumericTags(c: Canonical): Canonical {
  switch (c.t) {
    case "float": {
      const x = parseFloatText(c.v);
      if (x === undefined || !Number.isFinite(x) || !Number.isInteger(x) || Object.is(x, -0)) return c;
      return { t: "int", v: BigInt(x).toString() };
    }
    case "list":
      return { t: "list", v: c.v.map(eraseNumericTags) };
    case "set":
      return { t: "set", v: c.v.map(eraseNumericTags) };
    case "map":
      return { t: "map", v: c.v.map(([k, v]): [Canonical, Canonical] => [eraseNumericTags(k), eraseNumericTags(v)]) };
    default:
      return c;
  }
}

/** Equal under the exact numeric Policy once int/float tags are erased. */
export function equalIgnoringNumericTag(s: Canonical, t: Canonical): boolean {
  return diffValues(eraseNumericTags(s), eraseNumericTags(t), {}, "value") === undefined;
}

function mutatedValue(o: Divergence["source"], position: number): Canonical | undefined {
  return o.kind === "missing" ? undefined : (o as Observation).mutated.find((m) => m.position === position)?.value;
}

/** Classifies one divergence under the Contract's Policy. Total and exclusive (Property 13). */
export function classify(d: Divergence, contract: Pick<Contract, "exclude" | "policy">, obligation: Pick<Obligation, "id">): Classified {
  const ex = matchExclusion(contract, obligation.id, d.case);
  if (ex !== undefined) return { cls: "out-of-contract", disposition: "excluded", rule: ex.rule };
  if (d.source.kind === "missing") return { cls: "oracle", disposition: "open" };
  if (d.kind === "unrepresentable" || d.target.kind === "missing") return { cls: "invocation", disposition: "open" };

  const hidden = !contract.policy.numeric.typeTagObservable;
  const rows = Array.isArray(contract.policy.errorMap) ? contract.policy.errorMap : [];
  let tagOnly = false;
  const excused = (field: string): boolean => {
    if (field === "value") {
      if (d.source.kind !== "return" || d.target.kind !== "return") return false;
      const eq = equalIgnoringNumericTag(d.source.value, d.target.value);
      if (eq) tagOnly = true;
      return eq && hidden;
    }
    const m = /^mutated\[(\d+)\]$/.exec(field);
    if (m !== null) {
      const s = mutatedValue(d.source, Number(m[1]));
      const t = mutatedValue(d.target, Number(m[1]));
      const eq = s !== undefined && t !== undefined && equalIgnoringNumericTag(s, t);
      if (eq) tagOnly = true;
      return eq && hidden;
    }
    if (field === "error kind") {
      const sk = d.detail?.error?.sourceKind;
      const tk = d.detail?.error?.targetKind;
      return d.source.kind === "throw" && d.target.kind === "throw" && rows.some((r) => r.source === sk && r.target === tk);
    }
    if (field === "error message") return contract.policy.messages === "ignore";
    return false;
  };
  const allExcused = d.fields.length > 0 && d.fields.map(excused).every(Boolean);
  const disposition: Disposition = allExcused ? "match" : "fail";

  if (d.kind === "unmapped error" || d.kind === "error kind") return { cls: "error-map", disposition };
  // A tag-only symptom: the numbers are equal and only their tags differ.
  if ((d.kind === "type" || d.kind === "mutation") && tagOnly) return { cls: "wire-type", disposition };
  return { cls: "port-behavior", disposition: allExcused && d.kind === "error message" ? "match" : "fail" };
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
