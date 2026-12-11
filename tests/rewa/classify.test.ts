// Feature: rewa, Property 13 (task 2.5): divergence classification is total and exclusive.
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Canonical } from "../../src/engine/canonical.js";
import type { Divergence, DivergenceKind, ObservationView } from "../../src/engine/types.js";
import { CLASSES, classify, matchExclusion } from "../../src/rewa/classify.js";
import { parseContract, type Contract, type Exclusion } from "../../src/rewa/contract.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const EXAMPLE = join(ROOT, "examples/date-fns-isvalid/rewa.contract.json");

const parsed = parseContract(JSON.parse(readFileSync(EXAMPLE, "utf8")));
if (!parsed.ok) throw new Error("the example Contract must parse");
const base = parsed.contract;

const obligation = { id: "ISVALID-RANGE-001" };

function withTypeTag(observable: boolean): Contract {
  return {
    ...base,
    policy: { ...base.policy, numeric: { ...base.policy.numeric, typeTagObservable: observable } },
  };
}

function divergence(overrides: Partial<Divergence> = {}): Divergence {
  return {
    case: [],
    origin: "generated",
    zone: "UTC",
    locale: "en-US",
    kind: "value",
    fields: [],
    source: { kind: "return", value: { t: "int", v: "1" }, stdout: "", mutated: [] },
    target: { kind: "return", value: { t: "int", v: "1" }, stdout: "", mutated: [] },
    ...overrides,
  };
}

describe("classify examples", () => {
  it("numeric tag differences follow typeTagObservable", () => {
    // int 1 against float 1: equal numbers, different tags (as the Differ reports it).
    const tagOnly = (): Divergence =>
      divergence({ kind: "type", fields: ["value"], target: { kind: "return", value: { t: "float", v: "1" }, stdout: "", mutated: [] } });
    expect(classify(tagOnly(), withTypeTag(false), obligation)).toEqual({
      cls: "wire-type",
      disposition: "match",
    });
    expect(classify(tagOnly(), withTypeTag(true), obligation)).toEqual({
      cls: "wire-type",
      disposition: "fail",
    });
  });

  it("a missing target observation is an open invocation", () => {
    expect(
      classify(divergence({ target: { kind: "missing", reason: "input cannot be built" } }), base, obligation),
    ).toEqual({ cls: "invocation", disposition: "open" });
  });

  it("an excluded case is out-of-contract with its rule", () => {
    const exclude: Exclusion[] = [{ rule: "R1", predicate: { arg: 0, t: "str" }, reason: "typed Go int" }];
    const contract: Contract = { ...base, exclude };
    const d = divergence({ case: [{ t: "str", v: "x" }], kind: "value" });
    expect(matchExclusion(contract, obligation.id, d.case)?.rule).toBe("R1");
    expect(classify(d, contract, obligation)).toEqual({ cls: "out-of-contract", disposition: "excluded", rule: "R1" });
  });

  it("a plain value difference is a port-behavior failure", () => {
    expect(classify(divergence({ kind: "value" }), base, obligation)).toEqual({
      cls: "port-behavior",
      disposition: "fail",
    });
  });

  it("a mapped error pair is an error-map match", () => {
    const contract: Contract = {
      ...base,
      policy: { ...base.policy, errorMap: [{ source: "ValueError", target: "ErrValue" }] },
    };
    const d = divergence({
      kind: "unmapped error",
      fields: ["error kind"],
      source: { kind: "throw", error: { kind: "ValueError", message: "bad" }, stdout: "", mutated: [] },
      target: { kind: "throw", error: { kind: "ErrValue", message: "err" }, stdout: "", mutated: [] },
      detail: {
        error: {
          sourceKind: "ValueError",
          expectedTargetKind: "ErrValue",
          targetOutcome: "throw",
          targetKind: "ErrValue",
        },
      },
    });
    expect(classify(d, contract, obligation)).toEqual({ cls: "error-map", disposition: "match" });
  });
});

const canonicalArb: fc.Arbitrary<Canonical> = fc.oneof(
  fc.constant<Canonical>({ t: "null" }),
  fc.boolean().map((v): Canonical => ({ t: "bool", v })),
  fc.integer().map((v): Canonical => ({ t: "int", v: String(v) })),
  fc.string().map((v): Canonical => ({ t: "str", v })),
);

const observationArb: fc.Arbitrary<ObservationView> = fc.oneof(
  canonicalArb.map((value): ObservationView => ({ kind: "return", value, stdout: "", mutated: [] })),
  fc
    .record({ kind: fc.constantFrom("ValueError", "ErrValue", "X"), message: fc.string() })
    .map((error): ObservationView => ({ kind: "throw", error, stdout: "", mutated: [] })),
  fc.string().map((reason): ObservationView => ({ kind: "missing", reason })),
);

const kindArb = fc.constantFrom<DivergenceKind>(
  "value",
  "type",
  "overflow",
  "outcome",
  "unmapped error",
  "error kind",
  "error message",
  "mutation",
  "unrepresentable",
);

const divergenceArb: fc.Arbitrary<Divergence> = fc
  .record({
    case: fc.array(canonicalArb, { maxLength: 3 }),
    origin: fc.constantFrom<"real" | "generated">("real", "generated"),
    zone: fc.constant("UTC"),
    locale: fc.constant("en-US"),
    kind: kindArb,
    fields: fc.array(
      fc.constantFrom("outcome", "return.value", "return.type", "throw.class", "throw.message", "mutation"),
      { maxLength: 2 },
    ),
    source: observationArb,
    target: observationArb,
    detail: fc.option(
      fc.record({
        error: fc.record({
          sourceKind: fc.constantFrom("ValueError", "ErrValue", "none"),
          expectedTargetKind: fc.constantFrom("ValueError", "ErrValue", "none"),
          targetOutcome: fc.constantFrom("return", "throw", "missing"),
          targetKind: fc.constantFrom("ValueError", "ErrValue", "none"),
        }),
      }),
      { nil: undefined },
    ),
  })
  .map((d): Divergence => d);

const contracts: Contract[] = [
  base,
  withTypeTag(true),
  { ...base, policy: { ...base.policy, messages: "exact" } },
  { ...base, policy: { ...base.policy, errorMap: [{ source: "ValueError", target: "ErrValue" }] } },
  { ...base, exclude: [{ rule: "R1", predicate: { arg: 0, t: "str" }, reason: "test" }] },
];

describe("Property 13: Classification is total and exclusive", () => {
  it("returns exactly one class from CLASSES and one disposition", () => {
    fc.assert(
      fc.property(divergenceArb, fc.constantFrom(...contracts), (d, contract) => {
        const out = classify(d, contract, obligation);
        expect(CLASSES.includes(out.cls)).toBe(true);
        expect(["match", "excluded", "fail", "open"]).toContain(out.disposition);
        if (out.cls === "out-of-contract") {
          expect(out.disposition).toBe("excluded");
          expect(out.rule).toBeDefined();
        }
      }),
      { numRuns: 200 },
    );
  });
});
