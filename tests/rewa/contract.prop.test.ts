// Feature: rewa, Properties 1 and 2 (task 2.4): canonical digest and schema errors.
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalDigest } from "../../src/rewa/canonical.js";
import { contractDigest, jsonPointer, parseContract } from "../../src/rewa/contract.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const EXAMPLE = join(ROOT, "examples/date-fns-isvalid/rewa.contract.json");

type Path = readonly (string | number)[];

function example(): unknown {
  return JSON.parse(readFileSync(EXAMPLE, "utf8"));
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Rebuilds every object with its keys in reverse order, recursively. */
function reverseKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (value !== null && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(obj).reverse().map((k) => [k, reverseKeys(obj[k])]));
  }
  return value;
}

function leafPaths(value: unknown, base: Path = []): Path[] {
  if (Array.isArray(value)) {
    return value.length === 0 ? [base] : value.flatMap((v, i) => leafPaths(v, [...base, i]));
  }
  if (value !== null && typeof value === "object") {
    const keys = Object.keys(value as Record<string, unknown>);
    return keys.length === 0
      ? [base]
      : keys.flatMap((k) => leafPaths((value as Record<string, unknown>)[k], [...base, k]));
  }
  return [base];
}

function getAt(value: unknown, path: Path): unknown {
  let cur = value;
  for (const p of path) cur = (cur as Record<string | number, unknown>)[p];
  return cur;
}

function setAt(value: unknown, path: Path, next: unknown): unknown {
  const copy = clone(value);
  if (path.length === 0) return clone(next);
  let cur = copy as Record<string | number, unknown>;
  for (const p of path.slice(0, -1)) cur = cur[p] as Record<string | number, unknown>;
  cur[path[path.length - 1]] = clone(next);
  return copy;
}

/** A different JSON value of the same kind, so the canonical form really changes. */
function changedLeaf(v: unknown): unknown {
  if (typeof v === "string") return `${v}~`;
  if (typeof v === "number") return v === 0 ? 1 : -v;
  if (typeof v === "boolean") return !v;
  if (v === null) return "changed";
  if (Array.isArray(v)) return ["changed"];
  if (typeof v === "object") return { changed: true };
  throw new Error(`not a leaf: ${JSON.stringify(v)}`);
}

describe("Property 1: Contract round trip and canonical digest", () => {
  it("is invariant under key order and whitespace for arbitrary JSON, and any leaf change changes it", () => {
    fc.assert(
      fc.property(fc.jsonValue(), fc.nat(), (value, pick) => {
        const digest = canonicalDigest(value);
        expect(canonicalDigest(reverseKeys(value))).toBe(digest);
        expect(canonicalDigest(JSON.parse(JSON.stringify(value, null, 2)))).toBe(digest);
        expect(canonicalDigest(JSON.parse(JSON.stringify(value, null, "\t")))).toBe(digest);
        expect(canonicalDigest(JSON.parse(JSON.stringify(value)))).toBe(digest);
        const paths = leafPaths(value);
        const path = paths[pick % paths.length];
        const mutated = setAt(value, path, changedLeaf(getAt(value, path)));
        expect(canonicalDigest(mutated), jsonPointer(path)).not.toBe(digest);
      }),
      { numRuns: 200 },
    );
  });

  it("changes for random leaf mutations of the example Contract", () => {
    const value = example();
    const digest = contractDigest(value);
    const paths = leafPaths(value);
    fc.assert(
      fc.property(fc.nat(), (pick) => {
        const path = paths[pick % paths.length];
        const mutated = setAt(value, path, changedLeaf(getAt(value, path)));
        expect(contractDigest(mutated), jsonPointer(path)).not.toBe(digest);
      }),
      { numRuns: 200 },
    );
  });
});

const WRONG: { path: (string | number)[]; value: unknown }[] = [
  { path: ["$schema"], value: 42 },
  { path: ["schema"], value: 42 },
  { path: ["id"], value: 42 },
  { path: ["version"], value: "one" },
  { path: ["job"], value: "move" },
  { path: ["owner"], value: "nobody" },
  { path: ["owner", "name"], value: 42 },
  { path: ["owner", "may"], value: "no" },
  { path: ["source", "repo"], value: 1 },
  { path: ["source", "commit"], value: "abc123" },
  { path: ["source", "language"], value: "rust" },
  { path: ["target", "language"], value: "rust" },
  { path: ["target", "toolchain", "min"], value: 1 },
  { path: ["replaceSource"], value: "yes" },
  { path: ["policy", "id"], value: 5 },
  { path: ["policy", "version"], value: 0 },
  { path: ["policy", "setOn"], value: "12/10/2026" },
  { path: ["policy", "numeric", "mode"], value: "fuzzy" },
  { path: ["policy", "numeric", "nanEqualsNan"], value: "yes" },
  { path: ["policy", "errorMap"], value: 5 },
  { path: ["policy", "messages"], value: "shout" },
  { path: ["policy", "rationale"], value: 5 },
  { path: ["env", "zones"], value: "UTC" },
  { path: ["env", "clock"], value: 5 },
  { path: ["env", "seed"], value: "1" },
  { path: ["obligations"], value: {} },
  { path: ["obligations", 0, "id"], value: 5 },
  { path: ["obligations", 0, "criticality"], value: "must" },
  { path: ["obligations", 0, "surface"], value: "api" },
  { path: ["obligations", 0, "entry"], value: 5 },
  { path: ["obligations", 0, "observe"], value: "outcome" },
  { path: ["obligations", 0, "oracle"], value: 3 },
  { path: ["obligations", 0, "oracle", "sha256"], value: "zz" },
  { path: ["obligations", 0, "check"], value: "run" },
  { path: ["exclude"], value: {} },
  { path: ["deltas"], value: {} },
  { path: ["candidateExcludes"], value: "x" },
];

describe("Property 2: Schema errors point at the mutation", () => {
  it("reports the JSON pointer of every wrong-typed field", () => {
    const value = example();
    fc.assert(
      fc.property(fc.constantFrom(...WRONG), ({ path, value: wrong }) => {
        const r = parseContract(setAt(value, path, wrong));
        expect(r.ok).toBe(false);
        if (r.ok) return;
        expect(r.issues.map((i) => i.pointer), jsonPointer(path)).toContain(jsonPointer(path));
      }),
      { numRuns: 200 },
    );
  });
});
