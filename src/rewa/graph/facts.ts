// Evidence_Graph facts (design 7.2; task 4.2; Requirements 10.1 to 10.4, 12.1).
//
// One fact set feeds both backends: the Relate store and the Flat_Index JSON
// (`rewa.flat-index/1`). Nodes carry a label and a key; edges carry a type,
// the two keys and their properties. Every property is a string, number,
// boolean or null, so both backends store the same values.

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { CheckResult, Receipt } from "../check.js";
import type { Contract } from "../contract.js";
import { displayPath, fileSha256 } from "../digest.js";
import { type CallEdge, CALLS_EXTRACTOR, extractCalls } from "./calls-ts.js";

export const FLAT_SCHEMA = "rewa.flat-index/1";

export type Prop = string | number | boolean | null;
export type Props = Record<string, Prop>;

export type NodeLabel = "SourceUnit" | "Contract" | "Obligation" | "Port" | "Trace" | "ParityGate" | "Witness" | "Receipt";
export type EdgeType = "CALLS" | "REQUIRES" | "COVERS" | "PORTED_AS" | "CHECKED_BY" | "REPLAYED" | "FOUND" | "ISSUED";

export interface FactNode {
  label: NodeLabel;
  key: string;
  props: Props;
}
export interface FactEdge {
  type: EdgeType;
  from: string;
  to: string;
  props: Props;
}
export interface Facts {
  schema: typeof FLAT_SCHEMA;
  nodes: FactNode[];
  edges: FactEdge[];
}

/** One Port of the example manifest (`ports.json`). */
export interface PortEntry {
  variant: string;
  dir: string;
  /** Where the Candidate came from, in words (shown to judges). */
  origin: string;
  /** The Port the demo treats as the current Candidate. */
  current: boolean;
  /** The check run directory (holds check.json and receipt.json). */
  run: string;
}

export interface SeededEdge extends Omit<CallEdge, "seeded" | "extractor"> {
  extractor?: string;
  note: string;
}

export interface BuildInputs {
  root: string;
  contract: Contract;
  contractFile: string;
  contractSha256: string;
  ports: PortEntry[];
  seeded: SeededEdge[];
  /** Precomputed CALLS edges; when absent they are extracted from the source checkout. */
  calls?: CallEdge[];
}

const json = (v: unknown): string => JSON.stringify(v);

export function buildFacts(i: BuildInputs): { facts: Facts; calls: CallEdge[] } {
  const { root, contract } = i;
  const nodes = new Map<string, FactNode>();
  const edges: FactEdge[] = [];
  const node = (label: NodeLabel, key: string, props: Props): void => {
    const prev = nodes.get(key);
    nodes.set(key, prev === undefined ? { label, key, props } : { label, key, props: { ...prev.props, ...props } });
  };
  const edge = (type: EdgeType, from: string, to: string, props: Props = {}): void => {
    edges.push({ type, from, to, props });
  };
  const repoRoot = resolve(root, contract.source.repo);
  const unitNode = (id: string, extra: Props = {}): string => {
    const key = `unit:${id}`;
    const file = id.slice(0, id.lastIndexOf("#"));
    const abs = join(repoRoot, ...file.split("/"));
    node("SourceUnit", key, {
      id,
      file,
      symbol: id.slice(id.lastIndexOf("#") + 1),
      sha256: existsSync(abs) ? fileSha256(abs) : null,
      commit: contract.source.commit,
      language: contract.source.language,
      public: false,
      ...extra,
    });
    return key;
  };

  const ckey = `contract:${contract.id}@${contract.version}`;
  node("Contract", ckey, { id: contract.id, version: contract.version, sha256: i.contractSha256, file: i.contractFile });
  for (const ob of contract.obligations) {
    const okey = `obligation:${ob.id}`;
    node("Obligation", okey, {
      id: ob.id,
      criticality: ob.criticality,
      surface: ob.surface,
      entry: ob.entry,
      public: ob.public === true,
      observe: ob.observe.join(","),
      oracle: ob.oracle === null ? null : ob.oracle.path,
      oracleSha256: ob.oracle === null ? null : ob.oracle.sha256,
      note: ob.note ?? null,
    });
    edge("REQUIRES", ckey, okey);
    edge("COVERS", okey, unitNode(ob.entry, ob.public === true ? { public: true } : {}));
    if (ob.oracle !== null) {
      const tkey = `trace:${ob.oracle.path}`;
      node("Trace", tkey, { file: ob.oracle.path, sha256: ob.oracle.sha256 });
    }
  }

  const entries = [...new Set(contract.obligations.map((o) => o.entry))];
  const calls = i.calls ?? extractCalls(repoRoot, entries, contract.source.commit);
  for (const c of calls) {
    edge("CALLS", unitNode(c.from), unitNode(c.to), { kind: c.kind, commit: c.commit, extractor: c.extractor, file: c.file, line: c.line, current: c.current, seeded: false, note: null });
  }
  for (const s of i.seeded) {
    edge("CALLS", unitNode(s.from), unitNode(s.to), {
      kind: s.kind,
      commit: s.commit,
      extractor: s.extractor ?? "manual",
      file: s.file,
      line: s.line,
      current: s.current && s.commit === contract.source.commit,
      seeded: true,
      note: s.note,
    });
  }

  for (const p of i.ports) {
    const checkPath = resolve(root, p.run, "check.json");
    const check = JSON.parse(readFileSync(checkPath, "utf8")) as CheckResult;
    const receiptPath = resolve(root, p.run, "receipt.json");
    const receipt = JSON.parse(readFileSync(receiptPath, "utf8")) as Receipt;
    const pkey = `port:${p.variant}`;
    node("Port", pkey, { id: p.variant, dir: p.dir, pair: receipt.engine.pair, candidateSha256: check.candidate.sha256, origin: p.origin, current: p.current });
    const units = new Set(contract.obligations.filter((o) => o.oracle !== null).map((o) => o.entry));
    for (const u of units) edge("PORTED_AS", unitNode(u), pkey);
    const rkey = `receipt:${displayPath(root, receiptPath)}`;
    node("Receipt", rkey, { file: displayPath(root, receiptPath), sha256: fileSha256(receiptPath), status: receipt.status, createdAt: receipt.createdAt, candidateSha256: receipt.candidateSha256 });
    for (const ob of check.obligations) {
      const gkey = `gate:${p.variant}:${ob.id}`;
      node("ParityGate", gkey, {
        id: `${p.variant}:${ob.id}`,
        port: p.variant,
        obligation: ob.id,
        status: ob.status,
        reasons: ob.reasons.join(","),
        cases: ob.cases ?? null,
        failed: ob.failed ?? null,
        report: ob.report?.file ?? null,
        reportSha256: ob.report?.sha256 ?? null,
        run: check.run.id,
        createdAt: receipt.createdAt,
        candidateSha256: check.candidate.sha256,
        current: true,
      });
      edge("CHECKED_BY", pkey, gkey, { obligation: ob.id });
      edge("ISSUED", gkey, rkey);
      if (ob.trace !== undefined) edge("REPLAYED", gkey, `trace:${ob.trace.file}`);
      for (const w of check.witnesses.filter((x) => x.obligation === ob.id)) {
        const wkey = `witness:${p.variant}:${w.evidence}`;
        node("Witness", wkey, {
          evidence: w.evidence,
          obligation: w.obligation,
          port: p.variant,
          group: w.group,
          class: w.class,
          count: w.count,
          input: json(w.input),
          env: `${w.env.zone}/${w.env.locale}`,
          expected: json({ kind: w.expected.kind, value: w.expected.value ?? null, error: w.expected.error ?? null }),
          actual: json({ kind: w.actual.kind, value: w.actual.value ?? null, error: w.actual.error ?? null }),
          traceFile: w.expected.provenance.file,
          traceLine: w.expected.provenance.line,
          run: check.run.id,
        });
        edge("FOUND", gkey, wkey);
      }
    }
  }
  const sortedNodes = [...nodes.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return { facts: { schema: FLAT_SCHEMA, nodes: sortedNodes, edges }, calls };
}

export { CALLS_EXTRACTOR };
