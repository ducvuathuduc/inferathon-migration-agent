import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checklist, sha256 } from "./checklist.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const example = "examples/date-fns-isvalid";
const candidate = join(root, example, "ports/fixed-year1");
const broken = join(root, example, "ports/corrected");
const sourceFile = "isvalid.go";
const rewa = join(root, "dist/rewa-cli.js");
const twinport = join(root, "dist/toolkit-cli.js");
const baseContract = `${example}/rewa.contract.json`;
const required = "ISVALID-YEAR1-001";
const missing = "FORMAT-THROW-001";
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const write = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
const localGo = join(homedir(), ".local", "go", "bin", process.platform === "win32" ? "go.exe" : "go");
const allowedEnv = /^(path|pathext|systemroot|systemdrive|comspec|windir|home|userprofile|localappdata|appdata|temp|tmp|tmpdir|go_bin|goroot|gopath|gocache|gomodcache|goenv)$/i;
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => allowedEnv.test(name)));
if (!env.GO_BIN && existsSync(localGo)) env.GO_BIN = localGo;
const pathKey = Object.keys(env).find((name) => name.toUpperCase() === "PATH") ?? "PATH";
if (env.GO_BIN) env[pathKey] = `${dirname(env.GO_BIN)}${delimiter}${env[pathKey] ?? ""}`;
Object.assign(env, { GOPROXY: "off", GOSUMDB: "off", GOTOOLCHAIN: "local" });

const deadline = performance.now() + 220_000;
const ms = (start) => Math.round(performance.now() - start);
function run(command, args) {
  const remaining = Math.floor(deadline - performance.now());
  assert.ok(remaining > 0, "control exhausted its 220-second runtime budget");
  const result = spawnSync(command, args, { cwd: root, env, encoding: "utf8", timeout: Math.min(60_000, remaining), maxBuffer: 4 * 1024 * 1024 });
  if (result.error) throw result.error;
  assert.ok(result.status !== null, `child stopped with ${result.signal}`);
  return result;
}

function checked(command, args) {
  const result = run(command, args);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

const gitHead = (repo) => checked("git", ["-C", repo, "rev-parse", "HEAD"]);
const scratch = mkdtempSync(join(tmpdir(), "rewa-checklist-"));
try {
  const runs = join(scratch, "runs");
  const full = read(join(root, baseContract));
  const source = full.source.repo;
  const sourceCommit = gitHead(resolve(root, source));
  assert.equal(sourceCommit, full.source.commit);
  const contract = { ...full, obligations: full.obligations.filter(({ id }) => id === required) };
  const missingContract = { ...full, obligations: full.obligations.filter(({ id }) => id === required || id === missing) };
  const fullPath = join(scratch, "missing-oracle.json");
  const contractPath = join(scratch, "one-obligation.json");
  write(fullPath, missingContract);
  write(contractPath, contract);

  function makeReceipt(id, path, port, expected, only = []) {
    const start = performance.now();
    const result = run(process.execPath, [
      rewa, "check", "--contract", path, "--candidate", port, "--runs-dir", runs, "--run-id", id, "--json", ...only,
    ]);
    assert.equal(result.status, expected, result.stderr || result.stdout);
    return { path: join(runs, id, "receipt.json"), ms: ms(start) };
  }

  const genuine = makeReceipt("genuine", contractPath, candidate, 0);
  const scoped = makeReceipt("scoped", fullPath, candidate, 0, ["--only", required]);
  const failed = makeReceipt("failed", contractPath, broken, 1);
  const fabricatedReceipt = read(failed.path);
  fabricatedReceipt.status = fabricatedReceipt.obligations[required] = "passed";
  const fabricated = join(dirname(failed.path), "fabricated.json");
  write(fabricated, fabricatedReceipt);
  const alteredReceipt = read(genuine.path);
  alteredReceipt.evidence[contract.obligations[0].oracle.path] = "0".repeat(64);
  const altered = join(dirname(genuine.path), "altered-evidence.json");
  write(altered, alteredReceipt);

  const malformed = join(scratch, "one-byte-edit");
  const lineEnding = join(scratch, "line-ending-edit");
  cpSync(candidate, malformed, { recursive: true });
  cpSync(candidate, lineEnding, { recursive: true });
  appendFileSync(join(malformed, sourceFile), "x");
  const text = readFileSync(join(lineEnding, sourceFile), "utf8");
  writeFileSync(join(lineEnding, sourceFile), text.includes("\r\n") ? text.replaceAll("\r\n", "\n") : text.replaceAll("\n", "\r\n"));
  const reviewedBytes = sha256(join(candidate, sourceFile));
  assert.notEqual(sha256(join(lineEnding, sourceFile)), reviewedBytes);

  const specimens = [
    { id: "genuine-pass", port: candidate, receipt: genuine.path, expected: ["passed", "passed"] },
    { id: "stale-one-byte", port: malformed, receipt: genuine.path, expected: ["failed", "invalid"], invalidField: "candidateSha256" },
    { id: "stale-line-endings", port: lineEnding, receipt: genuine.path, expected: ["passed", "invalid"], invalidField: "candidateSha256" },
    { id: "missing-required-oracle", port: candidate, receipt: scoped.path, path: fullPath, expected: ["incomplete", "incomplete"] },
    { id: "altered-evidence-claim", port: candidate, receipt: altered, expected: ["passed", "invalid"], invalidField: "evidence[" },
    { id: "fabricated-pass", port: broken, receipt: fabricated, expected: ["failed", "failed"] },
  ];

  function gate({ repo, pair, entry, candidate: port, trace }) {
    const result = run(process.execPath, [
      twinport, "gate", "--pair", pair, "--unit", entry, "--repo", repo, "--port-dir", port,
      "--trace", trace, "--budget", "0", "--runs-dir", runs, "--approve",
    ]);
    const report = /^report: (.+)$/m.exec(result.stdout)?.[1].trim();
    assert.ok(report, result.stderr || result.stdout);
    const { counts, verdict, failingCheck } = read(report);
    return { exit: result.status, verdict, failingCheck: failingCheck ?? null, replayed: counts.replayed };
  }

  const rows = specimens.map(({ id, port, receipt, path = contractPath, expected, invalidField }) => {
    const start = performance.now();
    const control = { ...checklist({ root, manifest: read(path), candidate: port, gate, gitHead }), ms: ms(start) };
    const verifyStart = performance.now();
    const result = run(process.execPath, [
      rewa, "verify", "--receipt", receipt, "--contract", path, "--candidate", port, "--runs-dir", join(runs, `verify-${id}`), "--json",
    ]);
    const verifyMs = ms(verifyStart);
    assert.ok(result.stdout.trim(), result.stderr);
    const { decision, invalid, missing: missingIds, rerun } = JSON.parse(result.stdout);
    assert.deepEqual([control.decision, decision], expected, id);
    assert.equal(result.status, { passed: 0, failed: 1, incomplete: 3, invalid: 4 }[decision], id);
    if (invalidField) assert.ok(invalid.some(({ field }) => field.startsWith(invalidField)), id);
    if (id === "genuine-pass") assert.equal(rerun?.status, "passed");
    if (id === "missing-required-oracle") assert.ok(missingIds.includes(missing));
    if (id === "stale-one-byte") assert.equal(control.gates[0].failingCheck, "build");
    if (id === "fabricated-pass") {
      assert.deepEqual(invalid, []);
      assert.equal(rerun?.status, "failed");
      assert.equal(control.gates[0].failingCheck, "divergence");
    }
    const hashStart = performance.now();
    const hashMatches = sha256(join(port, sourceFile)) === reviewedBytes;
    return {
      id,
      checklist: control,
      verify: { decision, exit: result.status, ms: verifyMs, invalidFields: invalid.map(({ field }) => field), missing: missingIds, rerun: rerun?.status ?? null },
      optionalReviewedFilePin: { matches: hashMatches, ms: ms(hashStart) },
    };
  });
  const output = {
    host: {
      platform: process.platform, arch: process.arch, node: process.version,
      go: checked(env.GO_BIN || "go", ["version"]), git: checked("git", ["--version"]),
    },
    inputs: {
      source, sourceCommit, baseContract, baseContractSha256: sha256(join(root, baseContract)),
      trace: contract.obligations[0].oracle,
      rewaCliSha256: sha256(rewa), twinportCliSha256: sha256(twinport),
      engineSha256: sha256(join(root, "dist/engine/engine-run.js")),
      rewaCheckSha256: sha256(join(root, "dist/rewa/check.js")),
      rewaVerifySha256: sha256(join(root, "dist/rewa/verify.js")),
      reviewedFile: `${example}/ports/fixed-year1/${sourceFile}`, reviewedFileSha256: reviewedBytes,
      mismatchingFile: `${example}/ports/corrected/${sourceFile}`, mismatchingFileSha256: sha256(join(broken, sourceFile)),
    },
    receiptSetupMs: { genuine: genuine.ms, scoped: scoped.ms, failed: failed.ms },
    providerCalls: 0,
    providerCostUsd: 0,
    rows,
  };
  const outputPath = process.argv[2];
  if (outputPath) write(resolve(outputPath), output);
  console.table(rows.map(({ id, checklist: control, verify, optionalReviewedFilePin }) => ({
    id, checklist: control.decision, checklistMs: control.ms, rewaVerify: verify.decision, verifyMs: verify.ms,
    reviewedFileMatches: optionalReviewedFilePin.matches,
  })));
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
