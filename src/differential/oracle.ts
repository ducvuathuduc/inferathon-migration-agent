/**
 * Differential oracle — plan item 9 (pilot, isValid only).
 *
 * A record-replay oracle: run the TypeScript original and the Go port on
 * the SAME inputs and compare outputs exactly. The TS side is the
 * transpiled date-fns source (typescript compiler API, already a
 * dependency); the Go side is a throwaway harness that imports the ported
 * package from a completed run's output directory. Neither side is edited:
 * a mismatch is REPORTED, never papered over, and the Go output is never
 * hand-fixed (cut list).
 *
 * Input values are JSON with three special encodings (JSON has no Date
 * or NaN):
 *   {"$date": "<ISO string>"}  → JS new Date(iso) / Go time.Parse
 *   {"$invalidDate": true}     → JS new Date(NaN) / Go time.Time{} (zero)
 *   {"$nan": true}             → JS NaN / Go math.NaN()
 * Everything else passes through as plain JSON.
 *
 * Scope: isValid only. Generalising to other functions needs a per-type
 * value mapping (options objects, locales, intervals) — the pattern is
 * here, the coverage is not claimed.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as ts from "typescript";

export type InputValue = unknown;

export interface OracleMismatch {
  index: number;
  input: InputValue;
  tsResult: unknown;
  goResult: unknown;
}

export interface OracleResult {
  functionName: string;
  runId: string;
  inputs: number;
  matches: number;
  mismatches: OracleMismatch[];
}

/** Default isValid input set (12 values). The date string is the known
 *  gap: TS parses date strings, the Go port returns false for them. */
export const ISVALID_DEFAULT_INPUTS: InputValue[] = [
  { $date: "2020-01-01T00:00:00.000Z" },
  { $invalidDate: true },
  0,
  1609459200000,
  { $nan: true },
  "2020-01-01",
  "not a date",
  null,
  true,
  {},
  [],
  8640000000000000,
];

/** Copy the reachable import graph of one function to a temp dir, stripping
 *  the `.ts` extension from relative import specifiers (date-fns writes
 *  `from "../toDate/index.ts"`, which the compiler rejects at emit time
 *  without allowImportingTsExtensions — and that flag forbids emit).
 *  Returns the copied entry path. */
function copyReachable(sourceRoot: string, entry: string, outRoot: string): string {
  const seen = new Set<string>();
  const queue = [entry];
  const specRe = /(from\s+["'])(\.{1,2}\/[^"']+)\.ts(["'])/g;
  const sideRe = /(import\s+["'])(\.{1,2}\/[^"']+)\.ts(["'])/g;
  while (queue.length > 0) {
    const file = queue.shift()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const rel = file.slice(sourceRoot.length + 1);
    const dest = join(outRoot, rel);
    const content = readFileSync(file, "utf-8");
    const rewritten = content.replace(specRe, "$1$2$3").replace(sideRe, "$1$2$3");
    const dir = dest.slice(0, dest.lastIndexOf("/"));
    execFileSync("mkdir", ["-p", dir]);
    writeFileSync(dest, rewritten);
    // Follow relative imports (with or without the .ts extension).
    const importRe = /(?:from\s+["']|import\s+["'])(\.{1,2}\/[^"']+)["']/g;
    let m: RegExpExecArray | null;
    const base = file.slice(0, file.lastIndexOf("/"));
    while ((m = importRe.exec(content)) !== null) {
      const spec = m[1];
      const target = join(base, spec.endsWith(".ts") ? spec : `${spec}.ts`);
      if (existsSync(target) && !seen.has(target)) queue.push(target);
      // Extensionless directory imports (e.g. "../toDate") resolve to index.ts.
      const indexTarget = join(base, spec, "index.ts");
      if (!existsSync(target) && existsSync(indexTarget) && !seen.has(indexTarget)) queue.push(indexTarget);
    }
  }
  return join(outRoot, entry.slice(sourceRoot.length + 1));
}

/** Transpile the reachable TS graph for one function to CommonJS. Returns
 *  the output dir (caller cleans it up). */
export function transpileFunction(sourceRoot: string, functionName: string, outDir: string): string {
  const entry = join(sourceRoot, functionName, "index.ts");
  if (!existsSync(entry)) throw new Error(`no TS source at ${entry}`);
  const srcCopy = join(outDir, "src");
  const copiedEntry = copyReachable(sourceRoot, entry, srcCopy);
  const program = ts.createProgram([copiedEntry], {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    moduleResolution: ts.ModuleResolutionKind.NodeJs,
    esModuleInterop: true,
    skipLibCheck: true,
    outDir: join(outDir, "js"),
    declaration: false,
    sourceMap: false,
  });
  const diagnostics = ts.getPreEmitDiagnostics(program).filter((d) => d.category === ts.DiagnosticCategory.Error);
  if (diagnostics.length > 0) {
    throw new Error(`TS transpile errors: ${diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, " ")).join("; ")}`);
  }
  program.emit();
  return join(outDir, "js");
}

const TS_RUNNER = `
const fs = require("node:fs");
const [transpiledDir, fnName, inputsFile] = process.argv.slice(2);
const mod = require(transpiledDir + "/" + fnName + "/index.js");
const fn = mod[fnName];
if (typeof fn !== "function") { console.error("no export " + fnName); process.exit(2); }
function mapValue(v) {
  if (v !== null && typeof v === "object" && !Array.isArray(v)) {
    if ("$date" in v) return new Date(v.$date);
    if ("$invalidDate" in v) return new Date(NaN);
    if ("$nan" in v) return NaN;
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = mapValue(x);
    return o;
  }
  if (Array.isArray(v)) return v.map(mapValue);
  return v;
}
const inputs = JSON.parse(fs.readFileSync(inputsFile, "utf-8"));
const results = inputs.map((input) => {
  try { return { ok: true, value: fn(mapValue(input)) }; }
  catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; }
});
process.stdout.write(JSON.stringify(results));
`;

const GO_HARNESS_MAIN = `
package main

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"time"

	datefns "datefns-port"
)

func mapValue(v any) any {
	switch x := v.(type) {
	case map[string]any:
		if s, ok := x["$date"]; ok {
			t, err := time.Parse(time.RFC3339Nano, s.(string))
			if err != nil {
				return time.Time{}
			}
			return t
		}
		if _, ok := x["$invalidDate"]; ok {
			return time.Time{}
		}
		if _, ok := x["$nan"]; ok {
			return math.NaN()
		}
		m := map[string]any{}
		for k, y := range x {
			m[k] = mapValue(y)
		}
		return m
	case []any:
		out := make([]any, len(x))
		for i, y := range x {
			out[i] = mapValue(y)
		}
		return out
	default:
		return v
	}
}

func main() {
	data, err := os.ReadFile(os.Args[1])
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	var inputs []any
	if err := json.Unmarshal(data, &inputs); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	results := make([]any, len(inputs))
	for i, input := range inputs {
		results[i] = datefns.IsValid(mapValue(input))
	}
	out, _ := json.Marshal(results)
	fmt.Print(string(out))
}
`;

interface TsOutcome {
  ok: boolean;
  value?: unknown;
  error?: string;
}

/** Run the differential oracle for isValid against one completed run. */
export function runDifferentialIsValid(opts: {
  sourceRoot: string;
  runOutputDir: string;
  runId: string;
  goBin: string;
  inputs?: InputValue[];
}): OracleResult {
  const inputs = opts.inputs ?? ISVALID_DEFAULT_INPUTS;
  const work = mkdtempSync(join(tmpdir(), "diff-oracle-"));
  try {
    const transpiled = join(work, "ts");
    transpileFunction(opts.sourceRoot, "isValid", transpiled);
    const inputsFile = join(work, "inputs.json");
    writeFileSync(inputsFile, JSON.stringify(inputs));
    writeFileSync(join(work, "runner.cjs"), TS_RUNNER);
    const tsRaw = execFileSync(process.execPath, [join(work, "runner.cjs"), transpiled, "isValid", inputsFile], { encoding: "utf-8", timeout: 60_000 });
    const tsResults = JSON.parse(tsRaw) as TsOutcome[];

    const harnessDir = join(work, "go-harness");
    execFileSync("mkdir", ["-p", harnessDir]);
    writeFileSync(join(harnessDir, "main.go"), GO_HARNESS_MAIN);
    writeFileSync(
      join(harnessDir, "go.mod"),
      `module oracle\n\ngo 1.23\n\nrequire datefns-port v0.0.0\n\nreplace datefns-port => ${opts.runOutputDir}\n`,
    );
    const goRaw = execFileSync(opts.goBin, ["run", "."], { cwd: harnessDir, encoding: "utf-8", timeout: 120_000, env: { ...process.env, GOFLAGS: "-mod=mod", GOPROXY: "off" } });
    // go run prints the JSON then a newline; parse the JSON array.
    const goResults = JSON.parse(goRaw.trim()) as unknown[];

    if (tsResults.length !== goResults.length) {
      throw new Error(`result count mismatch: TS ${tsResults.length} vs Go ${goResults.length}`);
    }
    const mismatches: OracleMismatch[] = [];
    for (let i = 0; i < inputs.length; i++) {
      const tsValue = tsResults[i].ok ? tsResults[i].value : { $error: tsResults[i].error };
      if (JSON.stringify(tsValue) !== JSON.stringify(goResults[i])) {
        mismatches.push({ index: i, input: inputs[i], tsResult: tsValue, goResult: goResults[i] });
      }
    }
    return { functionName: "isValid", runId: opts.runId, inputs: inputs.length, matches: inputs.length - mismatches.length, mismatches };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
