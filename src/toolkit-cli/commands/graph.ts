// `rewa graph build | next | query` (tasks 4.2 to 4.4; Requirements 10, 11, 12).

import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { ContractError, loadContract } from "../../rewa/contract.js";
import { candidateDigest, displayPath } from "../../rewa/digest.js";
import { buildFacts, type Facts, FLAT_SCHEMA, type PortEntry, type SeededEdge } from "../../rewa/graph/facts.js";
import {
  assembleNext,
  CONTRACT_CYPHER,
  flatContracts,
  flatNext,
  flatPorts,
  flatResolve,
  NEXT_CYPHER,
  type NextAnswer,
  PORTS_CYPHER,
  type PortRow,
  RESOLVE_CYPHER,
  selectCandidate,
} from "../../rewa/graph/next.js";
import { loadRelate, type Row, storeCounts, withReadOnlyStore, writeStore } from "../../rewa/graph/relate.js";
import { canonicalText, shellJoin } from "../../rewa/report.js";
import type { CommandContext, CommandSpec } from "../command.js";
import { CliStop } from "../shared.js";
import { cliArgv } from "./check.js";

const EXAMPLE = "examples/date-fns-isvalid";

function readJson<T>(path: string, what: string): T {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch (e) {
    throw new CliStop(2, `${what} ${path}: ${(e as Error).message}`);
  }
}

export const graphBuildCommand: CommandSpec = {
  name: "graph build",
  summary: "build the Relate evidence store and its Flat_Index from a Contract and check runs",
  usesLlm: false,
  flags: [
    { name: "contract", kind: "file", value: "<file>", description: "Contract JSON.", required: true, example: `--contract ${EXAMPLE}/rewa.contract.json` },
    { name: "ports", kind: "file", value: "<file>", description: "Port manifest: variant, dir, origin, current, run (check run directory).", required: true, example: `--ports ${EXAMPLE}/ports.json` },
    { name: "seeded", kind: "file", value: "<file>", description: "Seeded control CALLS edges, labelled seeded in the store.", example: `--seeded ${EXAMPLE}/seeded-controls.json` },
    { name: "out", kind: "path", value: "<file.rl>", description: "Relate store to write (replaced atomically).", required: true, example: `--out ${EXAMPLE}/rewa.rl` },
    { name: "flat", kind: "path", value: "<file.json>", description: "Flat_Index JSON to write with the same facts.", required: true, example: `--flat ${EXAMPLE}/rewa.flat.json` },
  ],
  examples: [`graph build --contract ${EXAMPLE}/rewa.contract.json --ports ${EXAMPLE}/ports.json --seeded ${EXAMPLE}/seeded-controls.json --out ${EXAMPLE}/rewa.rl --flat ${EXAMPLE}/rewa.flat.json`],
  async run(flags, ctx) {
    let l;
    try {
      l = loadContract(flags.contract as string);
    } catch (e) {
      if (e instanceof ContractError) throw new CliStop(2, e.message);
      throw e;
    }
    const ports = readJson<{ ports: PortEntry[] }>(flags.ports as string, "port manifest").ports;
    const seeded = flags.seeded === undefined ? [] : readJson<{ edges: SeededEdge[] }>(flags.seeded as string, "seeded controls").edges;
    const t0 = Date.now();
    const { facts, calls } = buildFacts({ root: ctx.cwd, contract: l.contract, contractFile: displayPath(ctx.cwd, flags.contract as string), contractSha256: l.digest, ports, seeded });
    const factsMs = Date.now() - t0;
    const flatPath = flags.flat as string;
    const tmp = `${flatPath}.tmp-${process.pid}`;
    writeFileSync(tmp, `${JSON.stringify(facts, null, 1)}\n`);
    renameSync(tmp, flatPath);
    const relate = loadRelate();
    if ("error" in relate) throw new CliStop(1, `wrote ${displayPath(ctx.cwd, flatPath)}; cannot write the Relate store: ${relate.error}`);
    const out = flags.out as string;
    const ms = writeStore(relate.mod, facts, out);
    const counts = storeCounts(relate.mod, out);
    const lines = [
      `store: ${displayPath(ctx.cwd, out)}  ${statSync(out).size} bytes  ${counts.nodes} nodes  ${counts.edges} edges  relate ${relate.version}`,
      `flat: ${displayPath(ctx.cwd, flatPath)}  ${statSync(flatPath).size} bytes  ${facts.nodes.length} nodes  ${facts.edges.length} edges`,
      `CALLS: ${calls.length} static from the source checkout, ${seeded.length} seeded controls`,
      `time: facts ${factsMs} ms (includes the CALLS extractor), store write ${ms} ms`,
    ];
    ctx.io.out(`${lines.join("\n")}\n`);
    if (counts.nodes !== facts.nodes.length || counts.edges !== facts.edges.length) throw new CliStop(1, "the store does not hold every fact");
    return 0;
  },
};

type Backend = {
  name: "relate" | "flat";
  resolve(caller: string): string[];
  ports(): PortRow[];
  contracts(): Row[];
  next(node: string, history: boolean): Row[];
};

function openBackend(flags: Record<string, unknown>, ctx: CommandContext): { backend: Backend; close: () => void; note?: string } {
  const store = (flags.store as string | undefined) ?? resolve(ctx.cwd, EXAMPLE, "rewa.rl");
  const flatPath = (flags.flat as string | undefined) ?? join(dirname(store), "rewa.flat.json");
  const flatBackend = (note?: string) => {
    if (!existsSync(flatPath)) throw new CliStop(2, `Flat_Index ${flatPath} does not exist`);
    const facts = readJson<Facts>(flatPath, "Flat_Index");
    if (facts.schema !== FLAT_SCHEMA) throw new CliStop(2, `${flatPath} is not ${FLAT_SCHEMA}`);
    const b: Backend = {
      name: "flat",
      resolve: (c) => flatResolve(facts, c),
      ports: () => flatPorts(facts) as unknown as PortRow[],
      contracts: () => flatContracts(facts),
      next: (node, history) => flatNext(facts, { node, history }),
    };
    return { backend: b, close: () => undefined, ...(note === undefined ? {} : { note }) };
  };
  const want = (flags.backend as string | undefined) ?? "relate";
  if (want !== "relate" && want !== "flat") throw new CliStop(2, `--backend must be relate or flat, got ${want}`, true);
  if (want === "flat") return flatBackend();
  const relate = loadRelate();
  if ("error" in relate) return flatBackend(`Relate binding missing, answered from the Flat_Index: ${relate.error}`);
  if (!existsSync(store)) throw new CliStop(2, `store ${store} does not exist`);
  // One read-only connection for every query of this answer.
  const db = relate.mod.Database.open(store, { readOnly: true });
  const conn = db.connect();
  const q = (cypher: string, params: Record<string, unknown>): Row[] => conn.query(cypher, params).rows;
  const b: Backend = {
    name: "relate",
    resolve: (c) => q(RESOLVE_CYPHER, { caller: c }).map((r) => String(r.id)),
    ports: () => q(PORTS_CYPHER, {}) as unknown as PortRow[],
    contracts: () => q(CONTRACT_CYPHER, {}),
    next: (node, history) => q(NEXT_CYPHER, { node, history }),
  };
  return {
    backend: b,
    close: () => {
      conn.close();
      db.close();
    },
  };
}

export function renderNext(a: NextAnswer): string {
  const lines: string[] = [
    `graph next --caller ${a.caller}  backend ${a.backend}  candidate ${a.candidate.candidateDir} (${a.candidate.how}${a.candidate.port === null ? "" : `: Port ${a.candidate.port}`})`,
  ];
  if (a.note !== undefined) lines.push(`note: ${a.note}`);
  for (const it of a.items) {
    const via = it.hops === 0 ? "covers the caller itself" : `via ${it.path.callsites.join(" → ")} (${it.path.kinds.join(", ")}${it.path.seeded ? ", seeded control" : ""})`;
    lines.push(`${it.rank}. ${it.obligation} ${it.status} (${it.reasons.join(", ")}) ${it.criticality}${it.public ? " public" : ""} · ${via}${it.verified ? "" : ` · UNVERIFIED: confirm with ${it.confirmBy ?? "?"}`}`);
    if (it.witness !== undefined) {
      const inp = Array.isArray(it.witness.input) ? (it.witness.input as never[]).map((x) => canonicalText(x)).join(", ") : JSON.stringify(it.witness.input);
      const ex = it.witness.expected as { value?: never } | undefined;
      const ac = it.witness.actual as { value?: never } | undefined;
      lines.push(`   witness ${it.witness.evidence}${it.witness.historical ? " (historical, " + it.witness.from + ")" : ""}: input ${inp} ${it.witness.env}  expected ${canonicalText(ex?.value)}  actual ${canonicalText(ac?.value)}  ${it.witness.trace}`);
    }
    if (it.missing !== undefined) lines.push(`   missing: observe ${it.missing.observation}; ${it.missing.oracle}`);
    lines.push(`   replay: ${shellJoin(it.replay)}`);
  }
  if (a.items.length === 0) lines.push("no open Obligation is reachable from this caller on this Candidate");
  if (a.callerGap !== undefined) lines.push(`uncovered caller: ${a.callerGap.caller} calls ${a.callerGap.calls.join(", ")}. ${a.callerGap.reason} ${a.callerGap.check}`);
  if (a.passed.length > 0) lines.push(`passed on this Candidate: ${a.passed.join(", ")}`);
  if (a.budget.truncated) lines.push(`truncated at ${a.budget.cap} ${a.budget.unit}; continue with --cursor ${a.budget.cursor}`);
  for (const c of a.cypher) lines.push(`cypher (params ${JSON.stringify(c.params)}):`, ...c.text.split("\n").map((l) => `  ${l}`));
  return `${lines.join("\n")}\n`;
}

export const graphNextCommand: CommandSpec = {
  name: "graph next",
  summary: "rank the open Obligations reachable from a caller, with the Witness to replay first",
  usesLlm: false,
  flags: [
    { name: "caller", kind: "string", value: "<id>", description: "Caller SourceUnit: <file>#<symbol>, or a symbol name that matches one unit.", required: true, example: "--caller format" },
    { name: "store", kind: "file", value: "<file.rl>", description: `Relate store, opened read-only. Default: ${EXAMPLE}/rewa.rl.`, example: `--store ${EXAMPLE}/rewa.rl` },
    { name: "flat", kind: "file", value: "<file.json>", description: "Flat_Index JSON. Default: rewa.flat.json next to the store.", example: `--flat ${EXAMPLE}/rewa.flat.json` },
    { name: "backend", kind: "string", value: "relate|flat", description: "Query backend. Default: relate (flat when the binding is missing).", example: "--backend flat" },
    { name: "port", kind: "string", value: "<variant>", description: "Use this stored Port's results as the current Status.", example: "--port legacy" },
    { name: "candidate", kind: "dir", value: "<dir>", description: "A Candidate directory: matched to a stored Port by digest; an unknown digest gets historical Witnesses to replay.", example: "--candidate my-port" },
    { name: "history", kind: "boolean", description: "Also follow CALLS edges that are not current (stale revisions, seeded controls)." },
    { name: "cursor", kind: "int", value: "<n>", description: "Continue a truncated answer from this item.", example: "--cursor 2" },
    { name: "json", kind: "boolean", description: "Print one rewa.graph-answer/1 JSON document." },
  ],
  examples: ["graph next --caller format", `graph next --caller pkgs/core/src/format/index.ts#format --store ${EXAMPLE}/rewa.rl --json`, "graph next --caller lightFormat --backend flat"],
  async run(flags, ctx) {
    const { backend, close, note } = openBackend(flags, ctx);
    try {
      const caller = flags.caller as string;
      const ids = backend.resolve(caller);
      if (ids.length === 0) throw new CliStop(2, `no SourceUnit ${JSON.stringify(caller)} in the store`);
      if (ids.length > 1) throw new CliStop(2, `${ids.length} SourceUnits match ${JSON.stringify(caller)}: ${ids.join(", ")}`);
      const node = ids[0];
      const ports = backend.ports();
      let selected;
      try {
        const cdir = flags.candidate as string | undefined;
        selected = selectCandidate(ports, {
          ...(flags.port === undefined ? {} : { port: flags.port as string }),
          ...(cdir === undefined ? {} : { candidateDir: displayPath(ctx.cwd, cdir).startsWith("<outside>") ? cdir : displayPath(ctx.cwd, cdir), candidateSha256: candidateDigest(cdir).sha256 }),
        });
      } catch (e) {
        throw new CliStop(2, (e as Error).message);
      }
      const contract = backend.contracts()[0];
      const history = flags.history === true;
      const rows = backend.next(node, history);
      const answer = assembleNext({
        backend: backend.name,
        caller: node,
        rows,
        selected,
        contractFile: String(contract?.file ?? `${EXAMPLE}/rewa.contract.json`),
        cliArgv: cliArgv(ctx),
        cypher: [
          { text: RESOLVE_CYPHER, params: { caller } },
          { text: NEXT_CYPHER, params: { node, history } },
        ],
        ...(flags.cursor === undefined ? {} : { cursor: flags.cursor as number }),
        ...(note === undefined ? {} : { note }),
      });
      ctx.io.out(flags.json === true ? `${JSON.stringify(answer, null, 2)}\n` : renderNext(answer));
      return 0;
    } finally {
      close();
    }
  },
};

export const graphQueryCommand: CommandSpec = {
  name: "graph query",
  summary: "run one read-only Cypher query on the Relate store and print the rows as JSON",
  usesLlm: false,
  flags: [
    { name: "cypher", kind: "string", value: "<text>", description: "openCypher text. The store is opened read-only, so writes are refused.", required: true, example: '--cypher "MATCH (o:Obligation) RETURN o.id AS id, o.public AS public"' },
    { name: "params", kind: "string", value: "<json>", description: "Query parameters as a JSON object.", example: "--params '{\"node\":\"pkgs/core/src/format/index.ts#format\",\"history\":false}'" },
    { name: "store", kind: "file", value: "<file.rl>", description: `Relate store. Default: ${EXAMPLE}/rewa.rl.`, example: `--store ${EXAMPLE}/rewa.rl` },
  ],
  examples: ['graph query --cypher "MATCH (a:SourceUnit)-[c:CALLS]->(b:SourceUnit) RETURN a.id AS caller, c.kind AS kind, c.file AS file, c.line AS line, c.current AS current, c.seeded AS seeded ORDER BY caller"'],
  async run(flags, ctx) {
    const relate = loadRelate();
    if ("error" in relate) throw new CliStop(2, relate.error);
    const store = (flags.store as string | undefined) ?? resolve(ctx.cwd, EXAMPLE, "rewa.rl");
    if (!existsSync(store)) throw new CliStop(2, `store ${store} does not exist`);
    let params: Record<string, unknown> = {};
    if (flags.params !== undefined) {
      try {
        params = JSON.parse(flags.params as string) as Record<string, unknown>;
      } catch (e) {
        throw new CliStop(2, `--params is not JSON: ${(e as Error).message}`, true);
      }
    }
    try {
      const rows = withReadOnlyStore(relate.mod, store, (q) => q(flags.cypher as string, params));
      ctx.io.out(`${JSON.stringify(rows, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v), 2)}\n`);
      return 0;
    } catch (e) {
      throw new CliStop(1, `query failed: ${(e as Error).message}`);
    }
  },
};
