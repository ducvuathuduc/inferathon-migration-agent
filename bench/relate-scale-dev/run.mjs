import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { arch, platform, release, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { corpora, digest, extract, types } from "./extract.mjs";
import { indexFacts, reachable } from "./adjacency.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = resolve(here, "../..");
const seed = "rewa-relate-scale-dev-1";
const rounds = 5;
const repetitions = 2;
const limitMs = 65_000;
const out = process.argv[2] ?? join(here, "results.json");
const worker = join(here, "worker.mjs");
const base = mkdtempSync(join(tmpdir(), "rewa-relate-scale-"));
const asJson = (data) => JSON.stringify(data);
const write = (path, data) => writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
const label = (text) => digest(seed + ":" + text);

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const pick = (ratio) => sorted[Math.ceil(sorted.length * ratio) - 1];
  return { count: sorted.length, min: sorted[0], median: pick(.5), p95: pick(.95), max: sorted.at(-1) };
}

function taskPlan(facts, index) {
  const queries = [];
  for (const kind of types) {
    for (const direction of ["in", "out"]) {
      const q = (id, depth) => ({ id, kind, direction, depth });
      const byHash = [...facts.modules].sort((a, b) => label(a).localeCompare(label(b)));
      const byDegree = byHash.map((id) => ({ id, degree: reachable(index, q(id, 1)).length }))
        .sort((a, b) => b.degree - a.degree);
      const high = byDegree[0].id;
      const zero = byDegree.find(({ degree }) => degree === 0)?.id;
      const second = byDegree.find(({ id, degree }) => id !== high && degree > 0)?.id;
      const indirect = byHash.find((id) => id !== high && id !== second &&
        reachable(index, q(id, 3)).length > reachable(index, q(id, 1)).length);
      const sampled = byHash.find((id) => id !== high && id !== second && id !== indirect &&
        reachable(index, q(id, 1)).length > 0);
      for (const [profile, id, depth] of [
        ["high-fan-out", high, 1], ["high-fan-out", high, 3],
        ["high-fan-out", second, 3],
        ["indirect", indirect, 1], ["indirect", indirect, 3],
        ["seeded-sample", sampled, 3], ["isolated", zero, 3],
        ["absent", "rewa-scale-dev/nonexistent.ts", 3],
      ]) {
        if (id !== undefined) queries.push({ ...q(id, depth), profile });
      }
    }
  }
  const cold = queries.findIndex((q) => q.kind === "IMPORTS" && q.direction === "in" && q.depth === 3);
  const order = Array.from({ length: rounds }, (_, i) =>
    queries.map((_, index) => index).sort((a, b) => label(i + ":" + a).localeCompare(label(i + ":" + b))),
  );
  return { queries, cold, rounds: order };
}

function execute(mode, facts, store, workload) {
  const start = performance.now();
  const result = spawnSync(process.execPath, [worker, mode, facts, store, workload], {
    cwd: root, encoding: "utf8", timeout: limitMs, maxBuffer: 8_388_608,
  });
  const processMs = performance.now() - start;
  if (result.error || result.status !== 0) {
    throw Error(mode + " worker failed (" + processMs.toFixed(0) + " ms): " +
      (result.error?.code ?? result.status) + " " + (result.stderr || "").trim());
  }
  return { ...JSON.parse(result.stdout), processMs };
}

function checkSourceSamples(facts) {
  const sample = facts.name === "date-fns"
    ? [
        ["IMPORTS", "pkgs/core/src/format/index.ts", "pkgs/core/src/isValid/index.ts", 10],
        ["CALLS", "pkgs/core/src/format/index.ts", "pkgs/core/src/isValid/index.ts", 370],
        ["REEXPORTS", "pkgs/core/src/index.ts", "pkgs/core/src/format/index.ts", 66],
      ]
    : [
        ["IMPORTS", "src/v3/index.ts", "src/v3/external.ts", 1],
        ["REEXPORTS", "src/v3/index.ts", "src/v3/external.ts", 2],
        ["CALLS", "src/v4/classic/schemas.ts", "src/v4/classic/parse.ts", 151],
      ];
  for (const [kind, from, to, line] of sample) {
    assert(facts.relations.some((edge) =>
      edge.kind === kind && edge.from === from && edge.to === to && edge.lines.includes(line),
    ), "Expected source sample " + asJson([kind, from, to, line]));
  }
  return sample;
}

function run(corpus) {
  const t0 = performance.now();
  const facts = extract(corpus);
  const extractionMs = performance.now() - t0;
  const samplesFromSource = checkSourceSamples(facts);
  const factsPath = join(base, corpus.name + "-facts.json");
  const store = join(base, corpus.name + ".rl");
  const planPath = join(base, corpus.name + "-plan.json");
  const { modules, relations, ...snapshot } = facts;
  writeFileSync(factsPath, asJson(facts));
  const index = indexFacts(facts);
  const planned = taskPlan(facts, index);
  write(planPath, planned);
  const gold = planned.queries.map((one) => reachable(index, one));
  const plan = planned.queries.map((one, i) => {
    return { ...one, count: gold[i].length, sha256: digest(asJson(gold[i])) };
  });
  const result = {
    snapshot, extractionMs, graph: { modules: modules.length, relationships: relations.length },
    flatBytes: statSync(factsPath).size, samplesFromSource, plan, planSha256: digest(asJson(planned)),
    readers: { flat: [], relate: [] },
  };
  console.log(corpus.name + ": " + modules.length + " modules, " + relations.length + " relationships, " + plan.length + " queries");
  const factsDigest = digest(asJson([
    [...modules].sort(),
    relations.map((e) => asJson([e.kind, e.from, e.to, e.lines])).sort(),
  ]));
  result.factsDigest = factsDigest;
  try {
    result.relateBuild = execute("build", factsPath, store, planPath);
  } catch (error) {
    result.relateError = error.message.replaceAll(base, "<temp>");
  }
  for (let i = 0; i < repetitions; i++) {
    const order = i % 2 ? ["flat", "relate"] : ["relate", "flat"];
    for (const backend of order) {
      if (backend === "relate" && result.relateError) continue;
      try {
        const reader = execute(backend, factsPath, store, planPath);
        assert.deepEqual(reader.cold.data, gold[planned.cold]);
        assert.equal(reader.warm.length, rounds);
        for (const [r, measured] of reader.warm.entries()) {
          assert.deepEqual(measured.map((row) => row.index), planned.rounds[r]);
          for (const sample of measured) {
            assert.equal(sample.count, plan[sample.index].count, "row count for query " + sample.index);
            assert.equal(sample.sha256, plan[sample.index].sha256, "answer for query " + sample.index);
          }
        }
        if (backend === "relate") {
          assert.deepEqual(reader.verification, { ...result.graph, digest: factsDigest });
        }
        result.readers[backend].push(reader);
      } catch (error) {
        result[backend + "Error"] = error.message.replaceAll(base, "<temp>");
      }
    }
  }
  result.coldQuery = planned.cold;
  result.summary = Object.fromEntries(Object.entries(result.readers).map(([kind, readers]) => {
    const configuration = readers.length ? Object.keys(readers[0].setup) : [];
    return [kind, {
      readers: readers.length,
      coldFirstQueryMs: readers.map((reader) => reader.cold.ms),
      setup: Object.fromEntries(configuration.map((one) => [one, readers.map((r) => r.setup[one])])),
      setupRssDeltaBytes: readers.map((r) => r.memory.afterSetupRssBytes - r.memory.initialRssBytes),
      warmQueryMs: readers.length ? stats(readers.flatMap((r) => r.warm.flat().map((row) => row.ms))) : null,
      allRepeatedQueriesMatch: readers.length === repetitions,
    }];
  }));
  return result;
}

const results = [];
try {
  for (const corpus of corpora(root)) {
    const result = run(corpus);
    results.push(result);
    console.log(corpus.name + " " + JSON.stringify(result.summary));
    if (result.relateError || result.flatError) console.error(result.relateError ?? result.flatError);
  }
  write(out, {
    utc: new Date().toISOString(), platform: [platform(), release(), arch()], node: process.version,
    relate: JSON.parse(readFileSync(join(root, "node_modules/@relate/relate/package.json"))).version,
    seed, rounds, repetitions, workerLimitMs: limitMs, results,
  });
  if (results.some((entry) => entry.relateError || entry.flatError)) process.exitCode = 1;
} finally {
  for (const name of readdirSync(base)) rmSync(join(base, name));
  rmdirSync(base);
}
