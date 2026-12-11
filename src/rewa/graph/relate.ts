// Relate backend (tasks 4.2, 4.4; Requirements 10.6, 10.7).
//
// `@relate/relate` is an optional dependency, loaded on demand. The writer
// builds a new `.rl` file next to the target and renames it into place, so no
// reader sees a half-written store. Readers always open with `readOnly: true`.

import { existsSync, renameSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import type { Facts, FactEdge, FactNode } from "./facts.js";

export type Row = Record<string, unknown>;

interface RelateConn {
  query(q: string, params?: Record<string, unknown>): { rows: Row[] };
  close(): void;
}
interface RelateDb {
  connect(): RelateConn;
  checkpoint(): void;
  close(): void;
}
interface RelateModule {
  Database: { open(path: string, opts?: { readOnly?: boolean }): RelateDb };
}

export const RELATE_PACKAGE = "@relate/relate";

/** The Node binding, or undefined with the reason when it is not installed. */
export function loadRelate(): { mod: RelateModule; version: string } | { error: string } {
  const req = createRequire(import.meta.url);
  try {
    const mod = req(RELATE_PACKAGE) as RelateModule;
    let version = "unknown";
    try {
      version = (req(`${RELATE_PACKAGE}/package.json`) as { version?: string }).version ?? "unknown";
    } catch {
      // version stays unknown
    }
    return { mod, version };
  } catch (e) {
    return { error: `${RELATE_PACKAGE} is not installed (${(e as Error).message.split("\n")[0]}). Run \`npm ci\` with optional dependencies, or use --backend flat.` };
  }
}

const LABEL = /^[A-Za-z][A-Za-z0-9_]*$/;

/** Writes `facts` to a new store at `out` (replaced atomically). Returns build time in ms. */
export function writeStore(mod: RelateModule, facts: Facts, out: string): number {
  const t0 = Date.now();
  const tmp = `${out}.tmp-${process.pid}.rl`;
  if (existsSync(tmp)) rmSync(tmp);
  const db = mod.Database.open(tmp);
  const conn = db.connect();
  try {
    const byLabel = new Map<string, FactNode[]>();
    for (const n of facts.nodes) byLabel.set(n.label, [...(byLabel.get(n.label) ?? []), n]);
    for (const [label, rows] of byLabel) {
      if (!LABEL.test(label)) throw new Error(`bad label ${label}`);
      conn.query(`UNWIND $rows AS r CREATE (n:${label}) SET n += r.props, n._key = r.key`, { rows: rows.map((n) => ({ key: n.key, props: n.props })) });
    }
    const byType = new Map<string, FactEdge[]>();
    for (const e of facts.edges) byType.set(e.type, [...(byType.get(e.type) ?? []), e]);
    for (const [type, rows] of byType) {
      if (!LABEL.test(type)) throw new Error(`bad type ${type}`);
      conn.query(`UNWIND $rows AS r MATCH (a {_key: r.from}), (b {_key: r.to}) CREATE (a)-[e:${type}]->(b) SET e += r.props`, { rows });
    }
    db.checkpoint();
  } finally {
    conn.close();
    db.close();
  }
  renameSync(tmp, out);
  return Date.now() - t0;
}

/** Runs read-only queries on a store from this process. */
export function withReadOnlyStore<T>(mod: RelateModule, store: string, fn: (q: (cypher: string, params: Record<string, unknown>) => Row[]) => T): T {
  const db = mod.Database.open(store, { readOnly: true });
  const conn = db.connect();
  try {
    return fn((cypher, params) => conn.query(cypher, params).rows);
  } finally {
    conn.close();
    db.close();
  }
}

/** Counts of nodes and edges in a store, read-only. */
export function storeCounts(mod: RelateModule, store: string): { nodes: number; edges: number } {
  return withReadOnlyStore(mod, store, (q) => {
    const n = q("MATCH (n) RETURN count(n) AS c", {})[0]?.c;
    const e = q("MATCH ()-[r]->() RETURN count(r) AS c", {})[0]?.c;
    return { nodes: Number(n), edges: Number(e) };
  });
}
