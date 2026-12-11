import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import { indexFacts, reachable } from "./adjacency.mjs";

const [mode, factsPath, storePath, workloadPath] = process.argv.slice(2);
const require = createRequire(import.meta.url);
const types = ["IMPORTS", "REEXPORTS", "CALLS"];
const json = (path) => JSON.parse(readFileSync(path));
const digest = (data) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
const rss = () => process.memoryUsage.rss();
const emit = (output) => process.stdout.write(JSON.stringify(output));

function measure(fn) {
  const start = performance.now();
  const data = fn();
  return { data, ms: performance.now() - start };
}

function eachBatch(rows, fn) {
  const size = 256;
  for (let i = 0; i < rows.length; i += size) fn(rows.slice(i, i + size));
}

function relateQuery(conn, { id, kind, direction, depth }) {
  assert(types.includes(kind));
  assert(depth === 1 || depth === 3);
  const arrow = direction === "out" ? "-[:" + kind + "*1.." + depth + "]->"
    : "<-[:" + kind + "*1.." + depth + "]-";
  const cypher = "MATCH (s:Module {id:$id})" + arrow +
    "(t:Module) WHERE t.id <> $id RETURN DISTINCT t.id AS target";
  return conn.query(cypher, { id }).rows.map((row) => row.target).sort();
}

const memory = { initialRssBytes: rss() };
if (mode === "build") {
  const { data: sdk, ms: sdkMs } = measure(() => require("@relate/relate"));
  const { data: facts, ms: readJsonMs } = measure(() => json(factsPath));
  const { data: db, ms: openMs } = measure(() => sdk.Database.open(storePath));
  const conn = db.connect();
  const { ms: insertMs } = measure(() => {
    eachBatch(facts.modules, (rows) => conn.query("UNWIND $rows AS id CREATE (:Module {id:id})", { rows }));
    for (const kind of types) {
      eachBatch(facts.relations.filter((edge) => edge.kind === kind), (rows) => {
        conn.query(
          "UNWIND $rows AS r MATCH (a:Module {id:r.from}), (b:Module {id:r.to}) " +
          "CREATE (a)-[:" + kind + " {lines:r.lines}]->(b)", { rows },
        );
      });
    }
  });
  const { ms: checkpointMs } = measure(() => db.checkpoint());
  memory.afterInsertAndCheckpointRssBytes = rss();
  conn.close();
  db.close();
  emit({ sdkMs, readJsonMs, openMs, insertMs, checkpointMs, bytes: statSync(storePath).size, memory });
} else {
  const workload = json(workloadPath);
  const setup = {};
  let close = () => {};
  let verify = () => null;
  let query;
  if (mode === "flat") {
    const { data: facts, ms: readJsonMs } = measure(() => json(factsPath));
    const { data: index, ms: indexMs } = measure(() => indexFacts(facts));
    Object.assign(setup, { readJsonMs, indexMs });
    query = (one) => reachable(index, one);
  } else {
    assert.equal(mode, "relate");
    const { data: sdk, ms: sdkMs } = measure(() => require("@relate/relate"));
    const { data: db, ms: openMs } = measure(() => sdk.Database.open(storePath, { readOnly: true }));
    const { data: conn, ms: connectMs } = measure(() => db.connect());
    Object.assign(setup, { sdkMs, openMs, connectMs });
    query = (one) => relateQuery(conn, one);
    close = () => { conn.close(); db.close(); };
    verify = () => {
      const ids = conn.query("MATCH (n:Module) RETURN n.id AS id").rows.map((n) => n.id).sort();
      const edges = conn.query(
        "MATCH (a:Module)-[r]->(b:Module) RETURN type(r) AS kind, a.id AS source, b.id AS destination, r.lines AS lines",
      ).rows.map((edge) => [edge.kind, edge.source, edge.destination, edge.lines]);
      return { modules: ids.length, relationships: edges.length, digest: digest([ids, edges.map(JSON.stringify).sort()]) };
    };
  }
  memory.afterSetupRssBytes = rss();
  const cold = measure(() => query(workload.queries[workload.cold]));
  const warm = workload.rounds.map((round) => round.map((index) => {
    const { data, ms } = measure(() => query(workload.queries[index]));
    return { index, ms, count: data.length, sha256: digest(data) };
  }));
  memory.afterQueriesRssBytes = rss();
  const verification = verify();
  close();
  emit({ setup, cold, warm, memory, verification });
}
