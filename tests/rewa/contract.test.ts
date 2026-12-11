// Feature: rewa, Properties 1 and 2 (task 2.4): Contract parsing, digest and errors.
import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalDigest } from "../../src/rewa/canonical.js";
import { ContractError, contractDigest, jsonPointer, loadContract, parseContract } from "../../src/rewa/contract.js";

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

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("Contract parsing and digest", () => {
  it("parses the example Contract", () => {
    const value = example();
    const r = parseContract(value);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.contract.schema).toBe("rewa.contract/1");
    expect(r.contract.obligations).toHaveLength(3);
    expect(r.digest).toBe(contractDigest(value));
  });

  it("loads the example Contract from disk", () => {
    const loaded = loadContract(EXAMPLE);
    expect(loaded.contract.id).toBe("date-fns.isValid.ts-go");
    expect(loaded.digest).toBe(contractDigest(example()));
  });

  it("keeps the digest under key reordering and whitespace", () => {
    const value = example();
    const digest = contractDigest(value);
    expect(canonicalDigest(reverseKeys(value))).toBe(digest);
    expect(canonicalDigest(reverseKeys(reverseKeys(value)))).toBe(digest);
    expect(contractDigest(JSON.parse(JSON.stringify(value, null, 2)))).toBe(digest);
    expect(contractDigest(JSON.parse(JSON.stringify(value, null, "\t")))).toBe(digest);
    expect(contractDigest(JSON.parse(JSON.stringify(value)))).toBe(digest);
  });

  it("changes the digest for every single leaf change", () => {
    const value = example();
    const digest = contractDigest(value);
    const paths = leafPaths(value);
    expect(paths.length).toBeGreaterThan(20);
    for (const path of paths) {
      const mutated = setAt(value, path, changedLeaf(getAt(value, path)));
      expect(contractDigest(mutated), jsonPointer(path)).not.toBe(digest);
    }
  });

  const mutations: { name: string; path: (string | number)[]; value: unknown }[] = [
    { name: "a wrong schema literal", path: ["schema"], value: "rewa.contract/2" },
    { name: "a bad commit", path: ["source", "commit"], value: "abc123" },
    { name: "a duplicate obligation id", path: ["obligations", 1, "id"], value: "ISVALID-RANGE-001" },
    { name: "an oracle sha256 that is not hex", path: ["obligations", 0, "oracle", "sha256"], value: "not-hex" },
  ];

  for (const m of mutations) {
    it(`rejects ${m.name} at ${jsonPointer(m.path)}`, () => {
      const r = parseContract(setAt(example(), m.path, m.value));
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.issues.map((i) => i.pointer)).toContain(jsonPointer(m.path));
    });
  }

  it("rejects an unknown top-level key", () => {
    const r = parseContract(setAt(example(), ["foo"], 1));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues.some((i) => i.message.includes('"foo"'))).toBe(true);
  });

  it("points an unknown top-level key at /foo", () => {
    const r = parseContract(setAt(example(), ["foo"], 1));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues.map((i) => i.pointer)).toContain("/foo");
  });

  it("loads a non-JSON file as ContractError with exit code 2", () => {
    const dir = mkdtempSync(join(tmpdir(), "rewa-contract-"));
    dirs.push(dir);
    const file = join(dir, "bad.json");
    writeFileSync(file, "{ this is not json");
    let caught: unknown;
    try {
      loadContract(file);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ContractError);
    const err = caught as ContractError;
    expect(err.exitCode).toBe(2);
    expect(err.issues[0]?.pointer).toBe("");
  });
});
