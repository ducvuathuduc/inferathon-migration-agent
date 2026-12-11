import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { arch, platform, release, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = resolve(here, "../..");
const example = "examples/date-fns-isvalid";
const vendor = "vendor/date-fns";
const cli = "dist/rewa-cli.js";
const backends = ["relate", "flat"];
const variants = ["legacy", "corrected", "fixed-year1"];
const inputs = [
  "bench/relate-dev-pilot/protocol.md",
  "bench/relate-dev-pilot/cases.json",
  "bench/relate-dev-pilot/unchecked-port/candidate.go",
  ...["rewa.contract.json", "ports.json", "seeded-controls.json", "range.trace", "year-0001.trace"].map(
    (file) => join(example, file),
  ),
  ...variants.flatMap((port) =>
    ["check.json", "groups.json", "receipt.json"].map((file) => join(example, "evidence", port, file)),
  ),
].map((file) => file.replaceAll("\\", "/"));

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const read = (path) => readFileSync(join(root, path));
const json = (path) => JSON.parse(read(path));
const equal = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const write = (path, data) => writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
const { seed, repetitions, caseList } = json("bench/relate-dev-pilot/cases.json");
const groups = Object.fromEntries(
  variants.map((port) => [port, json(join(example, "evidence", port, "groups.json"))]),
);

function exec(command, args) {
  const start = performance.now();
  const result = spawnSync(command, args, { cwd: root, encoding: "utf8", timeout: 120_000 });
  const ms = performance.now() - start;
  if (result.error) throw result.error;
  assert.notEqual(result.status, null, command + " terminated by " + result.signal);
  return { ...result, ms };
}

function output(command, args) {
  const result = exec(command, args);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}

function planOrder() {
  let state = seed;
  const shuffle = (list) => {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i--) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      const j = (state >>> 0) % (i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };
  assert.equal(repetitions % 2, 0);
  const firstByCase = new Map(
    caseList.map(({ id }) => [
      id,
      shuffle(Array.from({ length: repetitions }, (_, i) => backends[i % backends.length])),
    ]),
  );
  return Array.from({ length: repetitions }, (_, round) =>
    shuffle(caseList).map((test) => ({
      test,
      order: backends[0] === firstByCase.get(test.id)[round] ? backends : [...backends].reverse(),
    })),
  );
}

function validWitness(item, mode, selectedPort) {
  const witness = item.witness;
  if (!witness) return false;
  const sourcePort = /^port (\S+) run \S+$/.exec(witness.from)?.[1];
  const historical = mode === "historical";
  if (witness.historical !== historical) return false;
  if (historical ? sourcePort === selectedPort : sourcePort !== selectedPort) return false;
  const group = groups[sourcePort]?.[witness.evidence];
  return (
    group?.obligation === item.obligation &&
    witness.class === group.class &&
    witness.count === group.cases.length &&
    group.cases.some(
      (one) =>
        equal(witness.input, one.case) &&
        witness.env === one.zone + "/" + one.locale &&
        witness.expected?.kind === one.source.kind &&
        witness.actual?.kind === one.target.kind &&
        equal(witness.expected?.value, one.source.value) &&
        equal(witness.actual?.value, one.target.value) &&
        witness.trace.startsWith(item.obligation === "ISVALID-RANGE-001"
          ? example + "/range.trace:"
          : example + "/year-0001.trace:"),
    )
  );
}

function score(test, exit, diagnostic, answer) {
  if (test.exit !== undefined) {
    const correct = exit === test.exit && diagnostic.includes("no SourceUnit " + JSON.stringify(test.caller));
    return {
      correct,
      firstActionCorrect: false,
      wrongAlerts: answer?.items?.length ?? 0,
      disagreements: correct ? [] : ["expected unknown-caller diagnostic"],
    };
  }

  const disagreements = [];
  function check(condition, label) {
    if (!condition) disagreements.push(label);
  }
  if (!answer || !Array.isArray(answer.items)) {
    return { correct: false, firstActionCorrect: false, wrongAlerts: 0, disagreements: ["missing JSON answer"] };
  }
  const expected = test.items.map(([id, status]) => [id, status]);
  const actual = answer.items.map(({ obligation, status }) => [obligation, status]);
  check(equal(actual, expected), "ranked items");
  check(equal(answer.passed, test.pass), "passed obligations");
  check(equal([answer.candidate.port, answer.candidate.how], test.selected), "selected candidate");
  check((answer.callerGap !== undefined) === test.gap, "caller coverage gap");
  if (test.gap) check(equal(answer.callerGap?.calls, test.path.callsites), "gap call sites");
  check(answer.budget.truncated === false, "unexpected truncation");

  const seen = new Set();
  let wrongAlerts = 0;
  for (const item of answer.items) {
    const spec = test.items.find(([id]) => id === item.obligation);
    const self = item.obligation === "FORMAT-THROW-001";
    const claim = test.path;
    if (
      !spec ||
      spec[1] !== item.status ||
      seen.has(item.obligation) ||
      (!self && claim?.verified === false && item.verified !== false) ||
      (test.id === "formatiso-no-current-edge" && item.path?.seeded)
    ) wrongAlerts++;
    seen.add(item.obligation);
    if (!spec) continue;
    const mode = spec[2];
    if (self) {
      check(item.hops === 0 && equal(item.path?.callsites, []) && item.verified === true, "own caller obligation path");
    } else {
      check(
        item.hops === 1 &&
        item.path?.unit === "pkgs/core/src/isValid/index.ts#isValid" &&
        equal(item.path?.callsites, claim.callsites) &&
        equal(item.path?.kinds, [claim.kind]) &&
        item.path?.seeded === claim.seeded &&
        item.verified === claim.verified &&
        (item.verified || typeof item.confirmBy === "string"),
        "path for " + item.obligation,
      );
    }
    if (mode === "missing") {
      check(
        item.witness === undefined &&
        item.reasons.includes("missing-oracle") &&
        item.missing?.oracle.includes("no Oracle"),
        "missing oracle",
      );
    } else {
      check(validWitness(item, mode, test.selected[0]), "witness for " + item.obligation);
    }
  }
  return {
    correct: disagreements.length === 0,
    firstActionCorrect: equal(actual[0], expected[0]),
    wrongAlerts,
    disagreements,
  };
}

function measure(test, backend, store, flat) {
  const args = [
    cli, "graph", "next", "--caller", test.caller, ...(test.args ?? []),
    "--store", store, "--flat", flat, "--backend", backend, "--json",
  ];
  const { status, stdout, stderr, ms } = exec(process.execPath, args);
  const answer = status === 0 && stdout ? JSON.parse(stdout) : undefined;
  if (answer) assert.equal(answer.backend, backend, "CLI backend fallback");
  const diagnostic = (stderr || (status !== 0 ? stdout : "")).trim();
  const { backend: _backend, budget, ...payload } = answer ?? {};
  const comparable = answer
    ? { ...payload, budget: { ...budget, used: 0 } }
    : { exit: status, diagnostic };
  const row = {
    backend,
    exit: status,
    stderr: stderr.trim(),
    wallMs: Math.round(ms * 100) / 100,
    stdoutBytes: Buffer.byteLength(stdout),
    stdoutSha256: sha256(stdout),
    actionBytes: answer ? Buffer.byteLength(JSON.stringify(answer.items)) : null,
    ...score(test, status, diagnostic, answer),
  };
  return { row, comparable };
}

function stats(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return { min: sorted[0], median: Math.round(median * 100) / 100, max: sorted.at(-1) };
}

const [mode, outputPath] = process.argv.slice(2);
const registration = join(here, "preregistration.json");
const source = output("git", ["-C", vendor, "rev-parse", "HEAD"]);
assert.equal(source, "a9739fb3e5384a810e90d7376446f6d84ecc5029");
assert.equal(output("git", ["-C", vendor, "status", "--porcelain", "--untracked-files=no"]), "");
const inputHashes = Object.fromEntries(inputs.map((file) => [file, sha256(read(file))]));
const runnerPath = fileURLToPath(import.meta.url);
if (mode === "--register") {
  writeFileSync(
    registration,
    JSON.stringify({
      registeredUtc: new Date().toISOString(),
      source,
      inputHashes,
      runnerSha256: sha256(readFileSync(runnerPath)),
    }, null, 2) + "\n",
    { flag: "wx" },
  );
} else {
  assert.equal(mode, "--run", "use --register or --run [output.json]");
  const registeredBytes = readFileSync(registration);
  const registered = JSON.parse(registeredBytes);
  assert.equal(registered.source, source);
  assert.deepEqual(registered.inputHashes, inputHashes, "registered input changed");
  const runnerSha256 = sha256(readFileSync(runnerPath));
  const base = mkdtempSync(join(tmpdir(), "rewa-dev-pilot-"));
  const store = join(base, "rewa.rl");
  const flat = join(base, "rewa.flat.json");
  try {
    const built = output(process.execPath, [
      cli, "graph", "build", "--contract", example + "/rewa.contract.json", "--ports", example + "/ports.json",
      "--seeded", example + "/seeded-controls.json", "--out", store, "--flat", flat,
    ]);
    const facts = JSON.parse(readFileSync(flat, "utf8"));
    const startedUtc = new Date().toISOString();
    const samples = [];
    const answers = {};
    for (const [index, round] of planOrder().entries()) {
      for (const { test, order } of round) {
        const [first, second] = order.map((backend) => measure(test, backend, store, flat));
        const agreement = equal(first.comparable, second.comparable);
        if (index === 0) {
          answers[test.id] = agreement
            ? first.comparable
            : { [order[0]]: first.comparable, [order[1]]: second.comparable };
        }
        samples.push({ case: test.id, repetition: index + 1, agreement, runs: [first.row, second.row] });
      }
      console.log("Completed repetition " + (index + 1) + "/" + repetitions);
    }
    const byCase = {};
    const summary = {};
    for (const backend of backends) {
      const runs = samples.flatMap((sample) => sample.runs.filter((row) => row.backend === backend));
      summary[backend] = {
        firstRoundCorrect: caseList.filter(
          ({ id }) => samples.find((sample) => sample.case === id).runs.find((row) => row.backend === backend).correct,
        ).length,
        correct: runs.filter((row) => row.correct).length,
        firstActionCorrect: runs.filter((row) => row.firstActionCorrect).length,
        firstActionTotal: repetitions * caseList.filter(({ exit }) => exit === undefined).length,
        wrongAlerts: runs.reduce((sum, row) => sum + row.wrongAlerts, 0),
        total: runs.length,
        wallMs: stats(runs.map((row) => row.wallMs)),
        stdoutBytes: stats(runs.map((row) => row.stdoutBytes)),
        actionBytes: stats(runs.flatMap((row) => row.actionBytes === null ? [] : [row.actionBytes])),
      };
    }
    for (const { id } of caseList) {
      byCase[id] = Object.fromEntries(backends.map((backend) => {
        const runs = samples.filter((sample) => sample.case === id)
          .flatMap((sample) => sample.runs.filter((row) => row.backend === backend));
        return [backend, stats(runs.map((row) => row.wallMs))];
      }));
    }
    const metadata = {
      startedUtc,
      finishedUtc: new Date().toISOString(),
      source,
      head: output("git", ["rev-parse", "HEAD"]),
      node: process.version,
      os: [platform(), release(), arch()],
      seed,
      repetitions,
      preregistrationSha256: sha256(registeredBytes),
      runnerSha256,
      registeredRunner: runnerSha256 === registered.runnerSha256,
      cliSha256: sha256(read(cli)),
      relateVersion: / relate ([^\s]+)/.exec(built)?.[1],
      stores: {
        nodes: facts.nodes.length,
        edges: facts.edges.length,
        relateBytes: statSync(store).size,
        flatBytes: statSync(flat).size,
      },
    };
    const pairedAgreements = samples.filter((sample) => sample.agreement).length;
    write(outputPath ?? join(here, "results.json"), {
      metadata, cases: caseList.length, pairedAgreements, pairedTotal: samples.length,
      summary, byCase, answers, samples,
    });
    console.log(JSON.stringify({ cases: caseList.length, pairedAgreements, pairedTotal: samples.length, summary }, null, 2));
  } finally {
    for (const name of readdirSync(base)) rmSync(join(base, name));
    rmdirSync(base);
  }
}
