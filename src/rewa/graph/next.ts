// `rewa graph next` (design 7.5 query 3, 7.6; tasks 4.3, 4.4; Requirements
// 10.5, 10.8, 11.3 to 11.7, 12.2, 12.3).
//
// Both backends return the same raw rows for the same parameters: the Relate
// backend runs NEXT_CYPHER read-only, the flat backend walks the Flat_Index
// arrays with the same semantics (variable-length CALLS of 0 to 3 hops with
// relationship uniqueness, current edges only unless `history`). The rows are
// normalized (sorted by canonical JSON) and then one shared function ranks
// them, picks the Witness to replay first, and applies the output budget.

import { canonicalJson } from "../canonical.js";
import type { Facts, FactEdge, FactNode, Prop } from "./facts.js";
import type { Row } from "./relate.js";

export const GRAPH_ANSWER_SCHEMA = "rewa.graph-answer/1";
/** Output cap. The pinned tokenizer is not a dependency, so the design 7.6 byte fallback applies. */
export const BUDGET = { unit: "bytes", cap: 8000 } as const;

export const RESOLVE_CYPHER = "MATCH (s:SourceUnit) WHERE s.id = $caller OR s.symbol = $caller RETURN s.id AS id ORDER BY id";

export const NEXT_CYPHER = [
  "MATCH p = (start:SourceUnit {id: $node})-[:CALLS*0..3]->(u:SourceUnit)",
  "WHERE all(r IN relationships(p) WHERE r.current = true OR $history)",
  "MATCH (u)<-[:COVERS]-(o:Obligation)",
  "OPTIONAL MATCH (port:Port)-[:CHECKED_BY]->(g:ParityGate {obligation: o.id})",
  "OPTIONAL MATCH (g)-[:FOUND]->(w:Witness)",
  "RETURN o.id AS obligation, o.criticality AS criticality, o.public AS public, o.oracle AS oracle, o.observe AS observe, o.note AS note,",
  "  u.id AS unit, length(p) AS hops, [r IN relationships(p) | r.kind] AS kinds,",
  "  [r IN relationships(p) | r.file + ':' + toString(r.line)] AS callsites, [r IN relationships(p) | r.current] AS currents,",
  "  [r IN relationships(p) | r.seeded] AS seeded, [r IN relationships(p) | r.commit] AS commits,",
  "  port.id AS port, port.candidateSha256 AS portSha256, port.dir AS portDir, port.current AS portCurrent, port.origin AS portOrigin,",
  "  g.status AS status, g.reasons AS reasons, g.cases AS cases, g.failed AS failed, g.report AS report, g.createdAt AS checkedAt, g.run AS run,",
  "  w.evidence AS evidence, w.class AS class, w.count AS count, w.input AS input, w.env AS env, w.expected AS expected,",
  "  w.actual AS actual, w.traceFile AS traceFile, w.traceLine AS traceLine",
].join("\n");

export const PORTS_CYPHER = "MATCH (p:Port) RETURN p.id AS id, p.candidateSha256 AS candidateSha256, p.dir AS dir, p.current AS current, p.origin AS origin ORDER BY id";

export const CONTRACT_CYPHER = "MATCH (c:Contract) RETURN c.id AS id, c.version AS version, c.file AS file, c.sha256 AS sha256 ORDER BY id";

export interface NextParams {
  node: string;
  history: boolean;
}

/** Normal form of a row list: sorted by canonical JSON, so backend order does not matter. */
export function normalizeRows(rows: readonly Row[]): Row[] {
  return rows.map((r) => JSON.parse(canonicalJson(r)) as Row).sort((a, b) => {
    const x = canonicalJson(a);
    const y = canonicalJson(b);
    return x < y ? -1 : x > y ? 1 : 0;
  });
}

// ---------------------------------------------------------------------------
// Flat backend: the same rows from the Flat_Index arrays.

function index(f: Facts) {
  const byKey = new Map<string, FactNode>();
  for (const n of f.nodes) byKey.set(n.key, n);
  const out = new Map<string, FactEdge[]>();
  const into = new Map<string, FactEdge[]>();
  for (const e of f.edges) {
    out.set(e.from, [...(out.get(e.from) ?? []), e]);
    into.set(e.to, [...(into.get(e.to) ?? []), e]);
  }
  return { byKey, out, into };
}

const p = (n: FactNode | undefined, k: string): Prop => (n === undefined ? null : (n.props[k] ?? null));

export function flatResolve(f: Facts, caller: string): string[] {
  return f.nodes
    .filter((n) => n.label === "SourceUnit" && (n.props.id === caller || n.props.symbol === caller))
    .map((n) => String(n.props.id))
    .sort();
}

export function flatPorts(f: Facts): Row[] {
  return f.nodes
    .filter((n) => n.label === "Port")
    .map((n) => ({ id: p(n, "id"), candidateSha256: p(n, "candidateSha256"), dir: p(n, "dir"), current: p(n, "current"), origin: p(n, "origin") }))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
}

export function flatContracts(f: Facts): Row[] {
  return f.nodes.filter((n) => n.label === "Contract").map((n) => ({ id: p(n, "id"), version: p(n, "version"), file: p(n, "file"), sha256: p(n, "sha256") }));
}

export function flatNext(f: Facts, params: NextParams): Row[] {
  const { byKey, out, into } = index(f);
  const start = f.nodes.find((n) => n.label === "SourceUnit" && n.props.id === params.node);
  if (start === undefined) return [];
  const paths: { end: string; rels: FactEdge[] }[] = [];
  const walk = (key: string, rels: FactEdge[]): void => {
    paths.push({ end: key, rels });
    if (rels.length === 3) return;
    for (const e of out.get(key) ?? []) {
      if (e.type !== "CALLS" || rels.includes(e)) continue;
      if (!(e.props.current === true || params.history)) continue;
      if (byKey.get(e.to)?.label !== "SourceUnit") continue;
      walk(e.to, [...rels, e]);
    }
  };
  walk(start.key, []);
  const rows: Row[] = [];
  for (const path of paths) {
    const u = byKey.get(path.end);
    for (const cov of into.get(path.end) ?? []) {
      if (cov.type !== "COVERS") continue;
      const o = byKey.get(cov.from);
      if (o?.label !== "Obligation") continue;
      const gates: { port: FactNode | undefined; g: FactNode | undefined }[] = [];
      for (const n of f.nodes) {
        if (n.label !== "Port") continue;
        for (const cb of out.get(n.key) ?? []) {
          if (cb.type !== "CHECKED_BY") continue;
          const g = byKey.get(cb.to);
          if (g?.label === "ParityGate" && g.props.obligation === o.props.id) gates.push({ port: n, g });
        }
      }
      if (gates.length === 0) gates.push({ port: undefined, g: undefined });
      for (const { port, g } of gates) {
        const ws = g === undefined ? [] : (out.get(g.key) ?? []).filter((e) => e.type === "FOUND").map((e) => byKey.get(e.to));
        for (const w of ws.length === 0 ? [undefined] : ws) {
          rows.push({
            obligation: p(o, "id"),
            criticality: p(o, "criticality"),
            public: p(o, "public"),
            oracle: p(o, "oracle"),
            observe: p(o, "observe"),
            note: p(o, "note"),
            unit: p(u, "id"),
            hops: path.rels.length,
            kinds: path.rels.map((r) => r.props.kind ?? null),
            callsites: path.rels.map((r) => `${String(r.props.file)}:${String(r.props.line)}`),
            currents: path.rels.map((r) => r.props.current ?? null),
            seeded: path.rels.map((r) => r.props.seeded ?? null),
            commits: path.rels.map((r) => r.props.commit ?? null),
            port: p(port, "id"),
            portSha256: p(port, "candidateSha256"),
            portDir: p(port, "dir"),
            portCurrent: p(port, "current"),
            portOrigin: p(port, "origin"),
            status: p(g, "status"),
            reasons: p(g, "reasons"),
            cases: p(g, "cases"),
            failed: p(g, "failed"),
            report: p(g, "report"),
            checkedAt: p(g, "createdAt"),
            run: p(g, "run"),
            evidence: p(w, "evidence"),
            class: p(w, "class"),
            count: p(w, "count"),
            input: p(w, "input"),
            env: p(w, "env"),
            expected: p(w, "expected"),
            actual: p(w, "actual"),
            traceFile: p(w, "traceFile"),
            traceLine: p(w, "traceLine"),
          });
        }
      }
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Answer assembly, shared by both backends.

export interface PortRow {
  id: string;
  candidateSha256: string;
  dir: string;
  current: boolean;
  origin: string;
}

export interface Selected {
  /** The Port whose gates give the current Status, or null for an unknown Candidate. */
  port: string | null;
  candidateDir: string;
  candidateSha256: string | null;
  how: "--port" | "--candidate digest" | "default current Port" | "unknown Candidate";
}

export interface NextItem {
  rank: number;
  obligation: string;
  criticality: string;
  status: "failed" | "incomplete" | "unchecked";
  reasons: string[];
  public: boolean;
  hops: number;
  path: { unit: string; callsites: string[]; kinds: string[]; seeded: boolean };
  verified: boolean;
  /** When `verified` is false: the public-boundary Obligation that would confirm the path. */
  confirmBy?: string;
  witness?: {
    evidence: string;
    from: string;
    historical: boolean;
    class: string;
    count: number;
    input: unknown;
    env: string;
    expected: unknown;
    actual: unknown;
    trace: string;
    note?: string;
  };
  missing?: { observation: string; oracle: string; check: string };
  replay: string[];
  report?: string;
}

export interface NextAnswer {
  schema: typeof GRAPH_ANSWER_SCHEMA;
  query: "next";
  backend: "relate" | "flat";
  caller: string;
  candidate: Selected;
  items: NextItem[];
  callerGap?: { caller: string; calls: string[]; reason: string; check: string };
  passed: string[];
  budget: { unit: "bytes"; cap: number; used: number; truncated: boolean; cursor?: string };
  cypher: { text: string; params: Record<string, unknown> }[];
  note?: string;
}

const RANK_STATUS: Record<string, number> = { failed: 0, incomplete: 1, unchecked: 2 };

function parseJson(v: unknown): unknown {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

export interface AssembleInput {
  backend: "relate" | "flat";
  caller: string;
  rows: Row[];
  selected: Selected;
  contractFile: string;
  cliArgv: readonly string[];
  cypher: { text: string; params: Record<string, unknown> }[];
  cursor?: number;
  note?: string;
}

/** Ranks and budgets the rows (Requirements 11.3 to 11.5, 10.5, 10.8). Deterministic for equal normalized rows. */
export function assembleNext(i: AssembleInput): NextAnswer {
  const rows = normalizeRows(i.rows);
  const byOb = new Map<string, Row[]>();
  for (const r of rows) byOb.set(String(r.obligation), [...(byOb.get(String(r.obligation)) ?? []), r]);
  const items: NextItem[] = [];
  const passed: string[] = [];
  const publicOb = rows.find((r) => r.public === true)?.obligation as string | undefined;
  for (const [id, rs] of byOb) {
    // The shortest path (fewest hops, then first by normal order) represents the Obligation.
    const best = [...rs].sort((a, b) => Number(a.hops) - Number(b.hops))[0];
    const mine = rs.filter((r) => i.selected.port !== null && r.port === i.selected.port);
    const gate = mine.find((r) => r.status !== null);
    let status: NextItem["status"];
    let reasons: string[];
    if (best.oracle === null) {
      status = "incomplete";
      reasons = ["missing-oracle"];
    } else if (gate === undefined) {
      status = "unchecked";
      reasons = ["not-checked-on-this-candidate"];
    } else if (gate.status === "passed") {
      passed.push(id);
      continue;
    } else {
      status = gate.status === "failed" ? "failed" : "incomplete";
      reasons = String(gate.reasons ?? "").split(",").filter((s) => s !== "");
    }
    const kinds = (best.kinds as string[]) ?? [];
    const verified = !kinds.includes("inferred");
    const own = mine.find((r) => r.evidence !== null);
    const hist = rs
      .filter((r) => r.evidence !== null && r.port !== i.selected.port)
      .sort((a, b) => String(b.checkedAt).localeCompare(String(a.checkedAt)) || String(a.port).localeCompare(String(b.port)))[0];
    const w = own ?? hist;
    const item: NextItem = {
      rank: 0,
      obligation: id,
      criticality: String(best.criticality),
      status,
      reasons,
      public: best.public === true,
      hops: Number(best.hops),
      path: { unit: String(best.unit), callsites: (best.callsites as string[]) ?? [], kinds, seeded: ((best.seeded as boolean[]) ?? []).some((s) => s === true) },
      verified,
      ...(verified ? {} : { confirmBy: publicOb ?? "a caller Obligation at the public boundary (none in this Contract)" }),
      replay: [...i.cliArgv, "check", "--contract", i.contractFile, "--candidate", i.selected.candidateDir, "--only", id],
      ...(gate?.report === null || gate?.report === undefined ? {} : { report: String(gate.report) }),
    };
    if (w !== undefined) {
      item.witness = {
        evidence: String(w.evidence),
        from: `port ${String(w.port)} run ${String(w.run)}`,
        historical: w !== own,
        class: String(w.class),
        count: Number(w.count),
        input: parseJson(w.input),
        env: String(w.env),
        expected: parseJson(w.expected),
        actual: parseJson(w.actual),
        trace: w.traceLine === null ? String(w.traceFile) : `${String(w.traceFile)}:${String(w.traceLine)}`,
        ...(w !== own ? { note: "Historical Witness from another revision: replay it on this Candidate; only a check on this Candidate can close the Obligation." } : {}),
      };
    } else if (best.oracle === null) {
      item.missing = {
        observation: String(best.observe ?? ""),
        oracle: "none: the Contract has no Oracle for this Obligation",
        check: typeof best.note === "string" ? best.note : "record the caller's observable outcome from the source",
      };
    }
    items.push(item);
  }
  items.sort(
    (a, b) =>
      (a.criticality === "required" ? 0 : 1) - (b.criticality === "required" ? 0 : 1) ||
      RANK_STATUS[a.status] - RANK_STATUS[b.status] ||
      (a.public ? 0 : 1) - (b.public ? 0 : 1) ||
      a.hops - b.hops ||
      a.obligation.localeCompare(b.obligation),
  );
  items.forEach((it, k) => (it.rank = k + 1));
  const covered = rows.some((r) => Number(r.hops) === 0);
  const firstHops = rows.filter((r) => Number(r.hops) >= 1).map((r) => (r.callsites as string[])[0]);
  const callerGap =
    covered || rows.length === 0
      ? undefined
      : {
          caller: i.caller,
          calls: [...new Set(firstHops)].sort(),
          reason: "No Obligation covers this caller. Its own observable outcome (a return or an exception) is not in any Trace.",
          check: "Add a caller Obligation for it to the Contract, with an Oracle recorded from the source caller (as FORMAT-THROW-001 does for format).",
        };
  const answer: NextAnswer = {
    schema: GRAPH_ANSWER_SCHEMA,
    query: "next",
    backend: i.backend,
    caller: i.caller,
    candidate: i.selected,
    items,
    ...(callerGap === undefined ? {} : { callerGap }),
    passed: passed.sort(),
    budget: { unit: BUDGET.unit, cap: BUDGET.cap, used: 0, truncated: false },
    cypher: i.cypher,
    ...(i.note === undefined ? {} : { note: i.note }),
  };
  return applyBudget(answer, i.cursor ?? 0);
}

/** Keeps the answer under the cap; drops trailing items and prints a cursor (Requirement 11.5). */
export function applyBudget(a: NextAnswer, cursor: number): NextAnswer {
  const rest = a.items.slice(cursor);
  const size = (x: NextAnswer): number => Buffer.byteLength(JSON.stringify(x), "utf8");
  const make = (k: number): NextAnswer => {
    const truncated = cursor + k < a.items.length;
    return { ...a, items: rest.slice(0, k), budget: { unit: BUDGET.unit, cap: BUDGET.cap, used: 0, truncated, ...(truncated ? { cursor: String(cursor + k) } : {}) } };
  };
  let n = rest.length;
  let out = make(n);
  while (n > 1 && size(out) > BUDGET.cap) out = make(--n);
  out.budget.used = size(out);
  out.budget.used = size(out);
  return out;
}
/** Picks the Port that decides the current Status. */
export function selectCandidate(ports: readonly PortRow[], opts: { port?: string; candidateDir?: string; candidateSha256?: string }): Selected {
  if (opts.port !== undefined) {
    const p = ports.find((x) => x.id === opts.port);
    if (p === undefined) throw new Error(`no Port ${opts.port} in the store; known: ${ports.map((x) => x.id).join(", ")}`);
    return { port: p.id, candidateDir: p.dir, candidateSha256: p.candidateSha256, how: "--port" };
  }
  if (opts.candidateDir !== undefined) {
    const p = ports.find((x) => x.candidateSha256 === opts.candidateSha256);
    if (p !== undefined) return { port: p.id, candidateDir: opts.candidateDir, candidateSha256: p.candidateSha256, how: "--candidate digest" };
    return { port: null, candidateDir: opts.candidateDir, candidateSha256: opts.candidateSha256 ?? null, how: "unknown Candidate" };
  }
  const cur = ports.find((x) => x.current) ?? ports[0];
  if (cur === undefined) return { port: null, candidateDir: "<candidate>", candidateSha256: null, how: "unknown Candidate" };
  return { port: cur.id, candidateDir: cur.dir, candidateSha256: cur.candidateSha256, how: "default current Port" };
}
