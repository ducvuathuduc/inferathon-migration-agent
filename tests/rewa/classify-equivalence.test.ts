// Feature: rewa, release-handoff 1A: a type symptom alone never establishes
// numeric equality. Divergences are built by the real Differ (compareCase).
import { describe, expect, it } from "vitest";
import type { Canonical } from "../../src/engine/canonical.js";
import { compareCase, type DifferOptions } from "../../src/engine/differ.js";
import type { Observation } from "../../src/engine/types.js";
import { classify } from "../../src/rewa/classify.js";

const OPTS: DifferOptions = { errorMap: [], policy: {}, messageMatching: false };
const int = (v: string): Canonical => ({ t: "int", v });
const float = (v: string): Canonical => ({ t: "float", v });
const str = (v: string): Canonical => ({ t: "str", v });
const list = (...v: Canonical[]): Canonical => ({ t: "list", v });
const set = (...v: Canonical[]): Canonical => ({ t: "set", v });
const map = (...v: [Canonical, Canonical][]): Canonical => ({ t: "map", v });
const ret = (value: Canonical, stdout = ""): Observation => ({ kind: "return", value, stdout, mutated: [] });

function contract(typeTagObservable: boolean, errorMap: "pair-default" | { source: string; target: string }[] = "pair-default") {
  return {
    exclude: [],
    policy: {
      id: "t",
      version: 1,
      setOn: "2026-12-11",
      numeric: { mode: "exact" as const, nanEqualsNan: true, signedZero: true, typeTagObservable },
      errorMap,
      messages: "ignore" as const,
      rationale: "test",
    },
  };
}

function judge(source: Observation, target: Observation, hidden = true, errorMap?: { source: string; target: string }[]) {
  const d = compareCase({ case: [int("0")], origin: "real", zone: "UTC", locale: "en-US", source, target }, OPTS);
  if (d === undefined) return "equal";
  const c = classify(d, contract(!hidden, errorMap), { id: "X-Y-001" });
  return `${c.cls}/${c.disposition}`;
}

describe("hidden numeric tags allow only equal numbers", () => {
  it.each([
    ["int 1 vs float 1", int("1"), float("1"), "wire-type/match"],
    ["int 1 vs float 99", int("1"), float("99"), "port-behavior/fail"],
    ["int 1 vs str", int("1"), str("1"), "port-behavior/fail"],
    ["bool vs str", { t: "bool", v: true } as Canonical, str("wrong result"), "port-behavior/fail"],
    ["int 2^53+1 vs float 2^53", int("9007199254740993"), float("9007199254740992"), "port-behavior/fail"],
    ["int 2^53 vs float 2^53", int("9007199254740992"), float("9007199254740992"), "wire-type/match"],
    ["int 10^21 vs float 1e21", int("1000000000000000000000"), float("1e+21"), "wire-type/match"],
    ["int 0 vs float -0 (signed zero)", int("0"), float("-0"), "port-behavior/fail"],
    ["float 0.5 vs int 0", float("0.5"), int("0"), "port-behavior/fail"],
    ["nested list, one equal tag swap and one unequal value", list(int("1"), int("2")), list(float("1"), float("3")), "port-behavior/fail"],
    ["nested list, tag swaps only", list(int("1"), list(int("2"))), list(float("1"), list(float("2"))), "wire-type/match"],
    ["set with tag swaps", set(int("1"), int("2")), set(float("2"), float("1")), "wire-type/match"],
    ["map value unequal", map([str("a"), int("1")]), map([str("a"), float("1.5")]), "port-behavior/fail"],
  ])("%s", (_name, s, t, want) => {
    expect(judge(ret(s), ret(t))).toBe(want);
  });

  it("an observable tag fails even when the numbers are equal", () => {
    expect(judge(ret(int("1")), ret(float("1")), false)).toBe("wire-type/fail");
  });

  it("a hidden tag does not hide a second difference in stdout", () => {
    expect(judge(ret(int("1"), "a"), ret(float("1"), "b"))).toBe("wire-type/fail");
  });

  it("a hidden tag does not hide a mutated argument", () => {
    const s: Observation = { kind: "return", value: int("1"), stdout: "", mutated: [{ position: 0, name: "x", value: list(int("1")) }] };
    const t: Observation = { kind: "return", value: float("1"), stdout: "", mutated: [{ position: 0, name: "x", value: list(int("2")) }] };
    const d = compareCase({ case: [list(int("0"))], origin: "real", zone: "UTC", locale: "en-US", source: s, target: t }, OPTS);
    expect(d?.fields).toContain("mutated[0]");
    expect(classify(d!, contract(false), { id: "X-Y-001" }).disposition).toBe("fail");
  });

  it("a mapped error class still fails when stdout differs", () => {
    const s: Observation = { kind: "throw", error: { kind: "IllegalMonthError", message: "m" }, stdout: "x", mutated: [] };
    const t: Observation = { kind: "throw", error: { kind: "ErrValue", message: "m" }, stdout: "y", mutated: [] };
    const rows = [{ source: "IllegalMonthError", target: "ErrValue" }];
    expect(judge(s, t, true, rows)).toBe("error-map/fail");
    expect(judge({ ...s, stdout: "" }, { ...t, stdout: "" }, true, rows)).toBe("error-map/match");
  });
});
