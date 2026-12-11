// Feature: rewa, task 4.3: the flat backend answers exactly like the Relate backend.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import type { Facts } from "../../src/rewa/graph/facts.js";
import { flatNext, normalizeRows, type NextItem } from "../../src/rewa/graph/next.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const CLI = join(ROOT, "dist", "rewa-cli.js");
const STORE = "examples/date-fns-isvalid/rewa.rl";
const FLAT = "examples/date-fns-isvalid/rewa.flat.json";
const FORMAT = "pkgs/core/src/format/index.ts#format";
const TIMEOUT = 120_000;

interface Answer {
  backend: "relate" | "flat";
  items: NextItem[];
  passed: string[];
  callerGap?: unknown;
}

function probe(): { ok: boolean; reason: string } {
  if (!existsSync(CLI)) return { ok: false, reason: `${CLI} is missing; run npm run build first` };
  if (!existsSync(join(ROOT, STORE)) || !existsSync(join(ROOT, FLAT))) {
    return { ok: false, reason: `${STORE} or ${FLAT} is missing; run the graph build of task 4.2` };
  }
  try {
    createRequire(import.meta.url).resolve("@relate/relate");
  } catch (e) {
    return { ok: false, reason: `@relate/relate is not installed: ${(e as Error).message.split("\n")[0]}` };
  }
  return { ok: true, reason: "" };
}

const pre = probe();
if (!pre.ok) console.warn(`graph-equivalence.test: skipping: ${pre.reason}`);

const BASE = mkdtempSync(join(tmpdir(), "rewa-graph-"));
afterAll(() => rmSync(BASE, { recursive: true, force: true }));

function next(backend: "relate" | "flat", caller: string, extra: string[] = []): Answer {
  const r = spawnSync(
    process.execPath,
    [CLI, "graph", "next", "--caller", caller, "--backend", backend, "--json", ...extra],
    { cwd: ROOT, encoding: "utf8", timeout: TIMEOUT },
  );
  if (r.error !== undefined) throw r.error;
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(r.stdout) as Answer;
}

function compare(caller: string, extra: string[] = []): Answer {
  const relate = next("relate", caller, extra);
  const flat = next("flat", caller, extra);
  expect(relate.backend).toBe("relate");
  expect(flat.backend).toBe("flat");
  expect(JSON.stringify(relate.items)).toBe(JSON.stringify(flat.items));
  expect(JSON.stringify(relate.passed)).toBe(JSON.stringify(flat.passed));
  expect(JSON.stringify(relate.callerGap)).toBe(JSON.stringify(flat.callerGap));
  return relate;
}

describe("Relate and flat backends answer byte-identically", () => {
  it.skipIf(!pre.ok)(
    "format ranks ISVALID-YEAR1-001 before FORMAT-THROW-001 on both backends",
    () => {
      const answer = compare("format");
      expect(answer.items[0]?.obligation).toBe("ISVALID-YEAR1-001");
      expect(answer.items[1]?.obligation).toBe("FORMAT-THROW-001");
    },
    TIMEOUT,
  );

  it.skipIf(!pre.ok)("lightFormat agrees", () => compare("lightFormat"), TIMEOUT);

  it.skipIf(!pre.ok)(
    "intlFormat answers through an inferred edge, so its items are unverified",
    () => {
      const answer = compare("intlFormat");
      expect(answer.items.length).toBeGreaterThan(0);
      for (const item of answer.items) expect(item.verified).toBe(false);
    },
    TIMEOUT,
  );

  it.skipIf(!pre.ok)(
    "formatISO answers only with --history",
    () => {
      const current = compare("formatISO");
      expect(current.items).toHaveLength(0);
      const history = compare("formatISO", ["--history"]);
      expect(history.items.length).toBeGreaterThan(0);
    },
    TIMEOUT,
  );

  it.skipIf(!pre.ok)("isValid agrees", () => compare("isValid"), TIMEOUT);

  it.skipIf(!pre.ok)(
    "--port legacy agrees on all three obligations",
    () => {
      const answer = compare("format", ["--port", "legacy"]);
      expect(answer.items.map((i) => i.obligation)).toEqual([
        "ISVALID-RANGE-001",
        "ISVALID-YEAR1-001",
        "FORMAT-THROW-001",
      ]);
    },
    TIMEOUT,
  );

  it.skipIf(!pre.ok)(
    "the store's CALLS edge format -> isValid is static at line 370",
    () => {
      const cypher =
        "MATCH (a:SourceUnit {id: 'pkgs/core/src/format/index.ts#format'})-[c:CALLS]->(b:SourceUnit {id: 'pkgs/core/src/isValid/index.ts#isValid'}) " +
        "RETURN c.kind AS kind, c.line AS line, c.current AS current, c.seeded AS seeded ORDER BY line";
      const r = spawnSync(process.execPath, [CLI, "graph", "query", "--cypher", cypher], {
        cwd: ROOT,
        encoding: "utf8",
        timeout: TIMEOUT,
      });
      if (r.error !== undefined) throw r.error;
      expect(r.status, r.stderr).toBe(0);
      expect(JSON.parse(r.stdout)).toEqual([{ kind: "static", line: 370, current: true, seeded: false }]);
    },
    TIMEOUT,
  );

  it.skipIf(!pre.ok)(
    "a second process reads the store with the same rows as flatNext",
    () => {
      const script = join(BASE, "reader.mjs");
      writeFileSync(
        script,
        [
          'import { createRequire } from "node:module";',
          'import { pathToFileURL } from "node:url";',
          "const require = createRequire(process.argv[2]);",
          'const { Database } = require("@relate/relate");',
          "const { NEXT_CYPHER, normalizeRows } = await import(pathToFileURL(process.argv[3]).href);",
          "const db = Database.open(process.argv[4], { readOnly: true });",
          "const conn = db.connect();",
          'const rows = conn.query(NEXT_CYPHER, { node: "pkgs/core/src/format/index.ts#format", history: false }).rows;',
          "conn.close();",
          "db.close();",
          "process.stdout.write(JSON.stringify(normalizeRows(rows)));",
          "",
        ].join("\n"),
      );
      const r = spawnSync(
        process.execPath,
        [script, join(ROOT, "package.json"), join(ROOT, "dist/rewa/graph/next.js"), join(ROOT, STORE)],
        { cwd: ROOT, encoding: "utf8", timeout: TIMEOUT },
      );
      if (r.error !== undefined) throw r.error;
      expect(r.status, r.stderr).toBe(0);
      const facts = JSON.parse(readFileSync(join(ROOT, FLAT), "utf8")) as Facts;
      const params = { node: FORMAT, history: false };
      expect(JSON.parse(r.stdout) as unknown).toEqual(normalizeRows(flatNext(facts, params)));
    },
    TIMEOUT,
  );

  it.skipIf(!pre.ok)(
    "a write query through graph query fails",
    () => {
      const r = spawnSync(process.execPath, [CLI, "graph", "query", "--cypher", "CREATE (:X)"], {
        cwd: ROOT,
        encoding: "utf8",
        timeout: TIMEOUT,
      });
      if (r.error !== undefined) throw r.error;
      expect(r.status).toBe(1);
    },
    TIMEOUT,
  );
});
