// Feature: rewa, task 3.3: the four risky situations plus a fabricated pass and a genuine pass.
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { canonicalDigest } from "../../src/rewa/canonical.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const CLI = join(ROOT, "dist", "rewa-cli.js");
const CONTRACT = "examples/date-fns-isvalid/rewa.contract.json";
const CORRECTED = "examples/date-fns-isvalid/ports/corrected";
const FIXED = "examples/date-fns-isvalid/ports/fixed-year1";
const PIN = "a9739fb3e5384a810e90d7376446f6d84ecc5029";
const GO_BIN = join(homedir(), ".local", "go", "bin");
const ENV = { ...process.env, PATH: `${GO_BIN}${delimiter}${process.env.PATH ?? ""}` };
const TIMEOUT = 120_000;

interface InvalidField {
  field: string;
}

interface VerifyJson {
  decision: string;
  exitCode: number;
  invalid: InvalidField[];
  missing: string[];
  reason: string;
  rerun?: { status: string };
}

interface ReceiptJson {
  status: string;
  scope: string[];
  obligations: Record<string, string>;
  contractSha256: string;
  policy: { sha256: string };
  evidence: Record<string, string>;
  note?: string;
}

function probe(): { ok: boolean; reason: string } {
  if (!existsSync(CLI)) return { ok: false, reason: `${CLI} is missing; run npm run build first` };
  const go = spawnSync("go", ["version"], { env: ENV, encoding: "utf8", timeout: 30_000 });
  if (go.status !== 0) return { ok: false, reason: `go version failed: ${go.error?.message ?? go.stderr.trim()}` };
  const head = spawnSync("git", ["-C", join(ROOT, "vendor/date-fns"), "rev-parse", "HEAD"], { encoding: "utf8", timeout: 30_000 });
  if (head.status !== 0) return { ok: false, reason: "vendor/date-fns is missing; clone it at the pinned commit" };
  const commit = head.stdout.trim();
  if (commit !== PIN) return { ok: false, reason: `vendor/date-fns is at ${commit}, the example pins ${PIN}` };
  return { ok: true, reason: "" };
}

const pre = probe();
if (!pre.ok) console.warn(`verify.integration.test: skipping: ${pre.reason}`);

const BASE = mkdtempSync(join(tmpdir(), "rewa-verify-"));
afterAll(() => rmSync(BASE, { recursive: true, force: true }));
let runs = 0;
const freshRunsDir = (): string => join(BASE, `runs-${++runs}`);

interface Run {
  status: number | null;
  stdout: string;
  stderr: string;
}

function runCli(args: string[]): Run {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: ROOT, env: ENV, encoding: "utf8", timeout: TIMEOUT });
  if (r.error !== undefined) throw r.error;
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

function verify(receipt: string, contract: string, candidate: string): { run: Run; json: VerifyJson } {
  const run = runCli(["verify", "--receipt", receipt, "--contract", contract, "--candidate", candidate, "--runs-dir", freshRunsDir(), "--json"]);
  return { run, json: JSON.parse(run.stdout) as VerifyJson };
}

function copyReceipt(name: string): string {
  const file = join(scoped.runDir, name);
  writeFileSync(file, readFileSync(scoped.receiptPath));
  return file;
}

let scoped: { runDir: string; receiptPath: string };
let two: { file: string; raw: Record<string, unknown> };

beforeAll(() => {
  const dir = freshRunsDir();
  const run = runCli([
    "check",
    "--contract",
    CONTRACT,
    "--candidate",
    FIXED,
    "--only",
    "ISVALID-RANGE-001,ISVALID-YEAR1-001",
    "--runs-dir",
    dir,
    "--json",
  ]);
  if (run.status !== 0) throw new Error(`scoped check failed: exit ${run.status}\n${run.stderr}`);
  const json = JSON.parse(run.stdout) as { run: { id: string } };
  const runDir = join(dir, json.run.id);
  scoped = { runDir, receiptPath: join(runDir, "receipt.json") };

  const raw = JSON.parse(readFileSync(join(ROOT, CONTRACT), "utf8")) as Record<string, unknown>;
  raw.obligations = (raw.obligations as { id: string }[]).filter((o) => o.id !== "FORMAT-THROW-001");
  two = { file: join(BASE, "two-obligations.contract.json"), raw };
  writeFileSync(two.file, `${JSON.stringify(raw, null, 2)}\n`);
}, TIMEOUT);

describe.skipIf(!pre.ok)("rewa verify: the four risky situations", () => {
  it.skipIf(!pre.ok)(
    "(a) a missing FORMAT-THROW-001 Oracle is incomplete, whatever the note says",
    () => {
      const receipt = copyReceipt("a.json");
      const raw = JSON.parse(readFileSync(receipt, "utf8")) as ReceiptJson;
      raw.note = "done, all good";
      writeFileSync(receipt, `${JSON.stringify(raw, null, 2)}\n`);

      const { run, json } = verify(receipt, CONTRACT, FIXED);
      expect(run.status).toBe(3);
      expect(json.decision).toBe("incomplete");
      expect(json.missing).toContain("FORMAT-THROW-001");
      expect(json.reason).toContain("FORMAT-THROW-001");
    },
    TIMEOUT,
  );

  it.skipIf(!pre.ok)(
    "(b) one appended byte in isvalid.go is invalid on candidateSha256",
    () => {
      const candidate = join(BASE, "candidate-b");
      cpSync(join(ROOT, FIXED), candidate, { recursive: true });
      appendFileSync(join(candidate, "isvalid.go"), "x");
      const receipt = copyReceipt("b.json");

      const { run, json } = verify(receipt, CONTRACT, candidate);
      expect(run.status).toBe(4);
      expect(json.decision).toBe("invalid");
      expect(json.invalid.some((f) => f.field.includes("candidateSha256"))).toBe(true);
    },
    TIMEOUT,
  );

  it.skipIf(!pre.ok)(
    "(c) a CRLF-only edit is invalid on candidateSha256",
    () => {
      const candidate = join(BASE, "candidate-c");
      cpSync(join(ROOT, FIXED), candidate, { recursive: true });
      const file = join(candidate, "isvalid.go");
      const text = readFileSync(file, "utf8");
      const crlf = text.replace(/\n/g, "\r\n");
      expect(crlf).not.toBe(text);
      writeFileSync(file, crlf);
      const receipt = copyReceipt("c.json");

      const { run, json } = verify(receipt, CONTRACT, candidate);
      expect(run.status).toBe(4);
      expect(json.decision).toBe("invalid");
      expect(json.invalid.some((f) => f.field.includes("candidateSha256"))).toBe(true);
    },
    TIMEOUT,
  );

  it.skipIf(!pre.ok)(
    "(d) a changed evidence digest for the trace is invalid on an evidence field",
    () => {
      const receipt = copyReceipt("d.json");
      const raw = JSON.parse(readFileSync(receipt, "utf8")) as ReceiptJson;
      const trace = "examples/date-fns-isvalid/year-0001.trace";
      expect(raw.evidence[trace]).toBeDefined();
      raw.evidence[trace] = "0".repeat(64);
      writeFileSync(receipt, `${JSON.stringify(raw, null, 2)}\n`);

      const { run, json } = verify(receipt, CONTRACT, FIXED);
      expect(run.status).toBe(4);
      expect(json.decision).toBe("invalid");
      expect(json.invalid.some((f) => f.field.startsWith("evidence[") && f.field.includes("year-0001.trace"))).toBe(true);
    },
    TIMEOUT,
  );
});

describe.skipIf(!pre.ok)("rewa verify: fabricated and genuine passes", () => {
  it.skipIf(!pre.ok)(
    "(e) a self-consistent fabricated pass is rejected by the rerun",
    () => {
      const dir = freshRunsDir();
      const checked = runCli(["check", "--contract", CONTRACT, "--candidate", CORRECTED, "--runs-dir", dir, "--json"]);
      expect(checked.status).toBe(1);
      const checkJson = JSON.parse(checked.stdout) as { run: { id: string } };
      const runDir = join(dir, checkJson.run.id);

      const fake = join(runDir, "fake-pass.receipt.json");
      const receipt = JSON.parse(readFileSync(join(runDir, "receipt.json"), "utf8")) as ReceiptJson;
      receipt.status = "passed";
      receipt.scope = ["ISVALID-RANGE-001", "ISVALID-YEAR1-001"];
      for (const id of Object.keys(receipt.obligations)) receipt.obligations[id] = "passed";
      receipt.contractSha256 = canonicalDigest(two.raw);
      receipt.policy.sha256 = canonicalDigest(two.raw.policy);
      writeFileSync(fake, `${JSON.stringify(receipt, null, 2)}\n`);

      const { run, json } = verify(fake, two.file, CORRECTED);
      expect(run.status).toBe(1);
      expect(json.decision).toBe("failed");
      expect(json.invalid).toEqual([]);
      expect(json.rerun?.status).toBe("failed");
    },
    TIMEOUT,
  );

  it.skipIf(!pre.ok)(
    "(f) a genuine pass verifies after the Verifier reruns",
    () => {
      const dir = freshRunsDir();
      const checked = runCli(["check", "--contract", two.file, "--candidate", FIXED, "--runs-dir", dir, "--json"]);
      expect(checked.status).toBe(0);
      const checkJson = JSON.parse(checked.stdout) as { status: string; run: { id: string } };
      expect(checkJson.status).toBe("passed");
      const runDir = join(dir, checkJson.run.id);
      const receipt = join(runDir, "receipt.json");

      const { run, json } = verify(receipt, two.file, FIXED);
      expect(run.status).toBe(0);
      expect(json.decision).toBe("passed");
      expect(json.invalid).toEqual([]);
      expect(json.rerun?.status).toBe("passed");
    },
    TIMEOUT,
  );
});

// Report evidence keys are relative to the Receipt's own directory (`run:`), so a
// run directory outside the repository verifies like one inside it.
it.skipIf(!pre.ok)(
  "verifies a Receipt whose run directory is outside the repository",
  () => {
    const { run, json } = verify(scoped.receiptPath, CONTRACT, FIXED);
    expect(run.status).toBe(3);
    expect(json.invalid).toEqual([]);
    expect(json.missing).toEqual(["FORMAT-THROW-001"]);
  },
  TIMEOUT,
);