import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { benchPaths, fileDigest } from "../../dist/bench/held-out.js";
import { candidateDigest } from "../../dist/rewa/digest.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const buildDir = join(root, "dist");
const cli = join(buildDir, "rewa-cli.js");
const compiledCliTreeSha256 = candidateDigest(buildDir, []).sha256;
const run = promisify(execFile);
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const publicEvidence = "docs/evidence/bench";
const recordsPath = join(root, publicEvidence, "run-records.jsonl");
const records = readFileSync(recordsPath, "utf8").trim().split(/\r?\n/).map((line) => JSON.parse(line));
const tasks = json(join(root, "bench/task-set.json")).tasks;
const manifests = new Map(json(join(root, "bench/held-out-manifest.json")).tasks.map((task) => [task.id, task.digest]));
const paths = benchPaths();
const publicTasks = tasks.filter((task) => task.split === "test");
const inputs = new Map();
const excluded = [];
const jobs = [];
const [outputArg, taskFilter] = process.argv.slice(2);
const output = outputArg ? resolve(outputArg) : undefined;
assert.ok(taskFilter === undefined || publicTasks.some((task) => task.id === taskFilter), "Unknown published task for focused replay");

// The check and its children receive toolchain settings without provider credentials.
const allowedEnv = /^(path|pathext|systemroot|systemdrive|comspec|windir|home|userprofile|localappdata|appdata|temp|tmp|tmpdir|xdg_cache_home|go_bin|goroot|gopath|gocache|gomodcache|goenv|twinport_python)$/i;
const childEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => allowedEnv.test(name)));
const localGo = join(homedir(), ".local", "go", "bin", process.platform === "win32" ? "go.exe" : "go");
if (!childEnv.GO_BIN && existsSync(localGo)) childEnv.GO_BIN = localGo;

for (const task of tasks.filter((task) => task.split !== "test")) {
  excluded.push({ task: task.id, reason: "No published frozen trace" });
}

for (const task of publicTasks) {
  if (taskFilter !== undefined && task.id !== taskFilter) {
    excluded.push({ task: task.id, reason: "Outside the focused replay" });
    continue;
  }
  const repo = new URL(task.repo).pathname.slice(1).replace(/\.git$/, "");
  const source = join(paths.cache, `${repo.replace("/", "-")}-${task.commit.slice(0, 12)}`);
  const trace = `${publicEvidence}/held-out/${task.id}.trace`;
  const tracePath = join(root, trace);
  if (!existsSync(tracePath) || !existsSync(source)) {
    excluded.push({ task: task.id, reason: !existsSync(tracePath) ? "Published trace missing" : "Pinned checkout missing" });
    continue;
  }

  const unit = `${task.file}#${task.symbol}`;
  const bytes = readFileSync(tracePath);
  const digest = fileDigest(bytes);
  const header = JSON.parse(bytes.toString("utf8").split("\n", 1)[0]);
  assert.equal(digest, manifests.get(task.id), `${task.id}: trace does not match manifest`);
  assert.equal(header.commit, task.commit, `${task.id}: source commit mismatch`);
  assert.equal(header.unit, unit, `${task.id}: entry mismatch`);

  const [sourceLanguage, targetLanguage] = task.pair.split("->");
  const contract = {
    schema: "rewa.contract/1",
    id: task.id,
    version: 1,
    job: "port",
    owner: { name: "Replay assessment", may: [] },
    source: { repo: source, commit: task.commit, language: sourceLanguage },
    target: { language: targetLanguage, toolchain: { name: targetLanguage, min: "0" } },
    replaceSource: true,
    policy: {
      id: "twinport-scorer-2-comparison",
      version: 1,
      setOn: "2026-12-12",
      numeric: { mode: "exact", nanEqualsNan: true, signedZero: true, typeTagObservable: true },
      errorMap: "pair-default",
      messages: "ignore",
      rationale: "Keep numeric tags observable and reuse the pair's error map, as in the historical scorer.",
    },
    env: { zones: header.env.zones, locales: header.env.locales, clock: `fixed:${header.env.instant}`, seed: header.env.seed },
    obligations: [{
      id: "FROZEN-TRACE-001",
      criticality: "required",
      surface: "function",
      entry: unit,
      observe: ["outcome", "return.value", "return.type", "throw.class", "mutation"],
      oracle: { kind: "trace", path: tracePath, sha256: digest },
      check: "replay",
    }],
    exclude: [],
    deltas: [],
  };

  inputs.set(task.id, { repo, unit, pair: task.pair, commit: task.commit, trace, traceSha256: digest, traceEntries: Object.values(header.counts).reduce((sum, count) => sum + count, 0) });
  for (const arm of ["baseline", "toolkit"]) {
    const matches = records.filter((r) => r.iteration === 1 && r.split === "test" && r.taskId === task.id && r.arm === arm);
    assert.equal(matches.length, 1, `${task.id} ${arm}: expected exactly one public Iteration 1 record`);
    const [record] = matches;
    const port = join(paths.testSplit, record.runId, "port");
    if (!existsSync(port)) {
      excluded.push({ task: task.id, arm, reason: "Original retained candidate missing" });
      continue;
    }
    assert.equal(record.score.scorerVersion, "twinport-scorer/2");
    assert.equal(record.score.heldOutDigest, digest, `${task.id} ${arm}: historical trace digest mismatch`);
    jobs.push({ task, arm, record, port, contract, digest });
  }
}

assert.ok(jobs.length > 0, "No retained public candidates were found in the benchmark home");

const scratch = mkdtempSync(join(tmpdir(), "rewa-paired-"));
const rows = [];
const scores = (score) => ({
  atParity: score.atParity,
  replayed: score.casesReplayed,
  divergences: score.heldOutDivergences,
  nondeterminism: score.nondeterminism,
});
const statusFor = { passed: 0, failed: 1, incomplete: 3 };

async function assess({ task, arm, record, port, contract, digest }) {
  const id = `${task.id}-${arm}`;
  const contractPath = join(scratch, `${id}.json`);
  writeFileSync(contractPath, JSON.stringify(contract));
  const before = candidateDigest(port).sha256;
  const historic = scores(record.score);
  let stdout, cliExit;
  const args = [cli, "check", "--contract", contractPath, "--candidate", port, "--runs-dir", scratch, "--run-id", id, "--json"];
  try {
    ({ stdout } = await run(process.execPath, args, { cwd: scratch, env: childEnv, maxBuffer: 8 * 1024 * 1024 }));
    cliExit = 0;
  } catch (error) {
    ({ stdout } = error);
    cliExit = typeof error.code === "number" ? error.code : null;
    if (!stdout?.trim()) writeFileSync(join(scratch, `${id}.log`), error.stderr ?? "");
  }
  assert.equal(candidateDigest(port).sha256, before, `${id}: retained candidate changed`);
  const row = { task: task.id, arm, publicRunId: record.runId, candidateSha256: before, historical: historic, cliExit };
  if (!stdout?.trim()) return { ...row, rewa: { status: "no-check-result" } };

  const result = JSON.parse(stdout);
  assert.equal(result.schema, "rewa.check/1");
  assert.equal(cliExit, statusFor[result.status]);
  assert.equal(result.candidate.sha256, before);
  const [obligation] = result.obligations;
  assert.equal(obligation.trace?.sha256, digest, `${id}: REWA trace digest mismatch`);
  const check = {
    status: result.status,
    reasons: obligation.reasons,
    counts: result.counts,
    sourceFileSha256: result.source.files[task.file],
    policySha256: result.policy.sha256,
    toolchain: result.toolchain,
  };
  if (obligation.report) {
    const reportPath = join(scratch, id, "reports/FROZEN-TRACE-001.parity.json");
    assert.equal(fileDigest(readFileSync(reportPath)), obligation.report.sha256);
    const report = json(reportPath);
    check.engine = {
      verdict: report.verdict,
      replayed: report.counts.replayed,
      divergences: report.divergenceCount,
      nondeterminism: report.nondeterminism.length,
    };
  }
  return { ...row, rewa: check };
}

try {
  for (let i = 0; i < jobs.length; i += 4) {
    const batch = await Promise.all(jobs.slice(i, i + 4).map(assess));
    for (const row of batch) {
      rows.push(row);
      process.stderr.write(`${row.task} ${row.arm} ${row.rewa.status}\n`);
    }
  }
  const transitions = {};
  for (const row of rows) {
    const name = `${row.historical.atParity ? "parity" : "non-parity"} -> ${row.rewa.status}`;
    transitions[name] = (transitions[name] ?? 0) + 1;
  }
  const attempted = [...new Set(rows.map((row) => row.task))].map((id) => inputs.get(id));
  assert.equal(candidateDigest(buildDir, []).sha256, compiledCliTreeSha256, "REWA build changed during the replay");
  const evidence = {
    schema: "rewa.public-frozen-paired-replay/1",
    checkout: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
    compiledCliTreeSha256,
    historicalScorer: "twinport-scorer/2",
    historicalRecordsSha256: fileDigest(readFileSync(recordsPath)),
    summary: {
      inventoryTasks: tasks.length,
      publicTasks: publicTasks.length,
      attemptedTasks: attempted.length,
      attemptedUnits: new Set(attempted.map((input) => `${input.repo} ${input.unit}`)).size,
      attemptedRepos: new Set(attempted.map((input) => input.repo)).size,
      attemptedPairs: new Set(attempted.map((input) => input.pair)).size,
      attemptedCandidates: rows.length,
      historicalReplays: rows.reduce((n, row) => n + row.historical.replayed, 0),
      rewaReplays: rows.reduce((n, row) => n + (row.rewa.counts?.run ?? 0), 0),
      newAgentRuns: 0,
      verdictTransitions: transitions,
    },
    inputs: Object.fromEntries(inputs),
    excluded,
    rows,
  };
  const contents = `${JSON.stringify(evidence, null, 2)}\n`;
  if (output) writeFileSync(output, contents);
  else process.stdout.write(contents);

  if (rows.some((row) => row.rewa.status === "no-check-result")) {
    process.stderr.write(`Local diagnostics: ${scratch}\n`);
    process.exitCode = 1;
  }
} finally {
  if (!rows.some((row) => row.rewa.status === "no-check-result")) rmSync(scratch, { recursive: true, force: true });
}
