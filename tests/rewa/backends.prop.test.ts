// Feature: rewa, task 4.5: Property 19, the Relate and flat backends agree.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fc from "fast-check";
import { afterAll, describe, expect, it } from "vitest";
import {
  FLAT_SCHEMA,
  type Facts,
  type FactEdge,
  type FactNode,
  type Props,
} from "../../src/rewa/graph/facts.js";
import { NEXT_CYPHER, type NextParams, flatNext, normalizeRows } from "../../src/rewa/graph/next.js";
import { loadRelate, withReadOnlyStore, writeStore } from "../../src/rewa/graph/relate.js";

const TIMEOUT = 120_000;

type Status = "passed" | "failed" | "incomplete";

interface WitnessSpec {
  count: number;
  traceLine: number;
  evidence: string;
}

interface GateSpec {
  obligation: number;
  status: Status;
  reasons: string;
  cases: number;
  failed: number;
  witnesses: WitnessSpec[];
}

interface PortSpec {
  current: boolean;
  gates: GateSpec[];
}

interface CallSpec {
  from: number;
  to: number;
  kind: "static" | "inferred";
  current: boolean;
  line: number;
}

interface ObligationSpec {
  unit: number;
  criticality: "required" | "optional";
  public: boolean;
  oracle: string | null;
  note: string | null;
}

interface Spec {
  units: number;
  calls: CallSpec[];
  obligations: ObligationSpec[];
  ports: PortSpec[];
  start: number;
  history: boolean;
}

const kindArb = fc.constantFrom<"static" | "inferred">("static", "inferred");
const statusArb = fc.constantFrom<Status>("passed", "failed", "incomplete");
const witnessArb: fc.Arbitrary<WitnessSpec> = fc.record({
  count: fc.integer({ min: 0, max: 9 }),
  traceLine: fc.integer({ min: 0, max: 99 }),
  evidence: fc.string({ minLength: 1, maxLength: 8 }),
});
const gateArb: fc.Arbitrary<GateSpec> = fc.record({
  obligation: fc.nat({ max: 2 }),
  status: statusArb,
  reasons: fc.constantFrom("", "divergence", "missing-oracle", "not-run"),
  cases: fc.integer({ min: 0, max: 50 }),
  failed: fc.integer({ min: 0, max: 10 }),
  witnesses: fc.array(witnessArb, { maxLength: 2 }),
});
const portArb: fc.Arbitrary<PortSpec> = fc.record({
  current: fc.boolean(),
  gates: fc.array(gateArb, { maxLength: 3 }),
});
const callArb: fc.Arbitrary<CallSpec> = fc.record({
  from: fc.nat({ max: 5 }),
  to: fc.nat({ max: 5 }),
  kind: kindArb,
  current: fc.boolean(),
  line: fc.integer({ min: 1, max: 500 }),
});
const obligationArb: fc.Arbitrary<ObligationSpec> = fc.record({
  unit: fc.nat({ max: 5 }),
  criticality: fc.constantFrom<"required" | "optional">("required", "optional"),
  public: fc.boolean(),
  oracle: fc.option(fc.string({ minLength: 1, maxLength: 8 }), { nil: null }),
  note: fc.option(fc.string({ maxLength: 8 }), { nil: null }),
});
const specArb: fc.Arbitrary<Spec> = fc.record({
  units: fc.integer({ min: 2, max: 6 }),
  calls: fc.array(callArb, { maxLength: 6 }),
  obligations: fc.array(obligationArb, { minLength: 1, maxLength: 3 }),
  ports: fc.array(portArb, { maxLength: 2 }),
  start: fc.nat({ max: 5 }),
  history: fc.boolean(),
});

const fileOf = (unit: string): string => unit.slice(0, unit.indexOf("#"));
const symbolOf = (unit: string): string => unit.slice(unit.indexOf("#") + 1);

/** One small fact set of the FLAT_SCHEMA shape, with unique node keys. */
function materialize(spec: Spec): { facts: Facts; params: NextParams } {
  const units = Array.from({ length: spec.units }, (_, i) => `u${i}.ts#f${i}`);
  const nodes: FactNode[] = [];
  const edges: FactEdge[] = [];
  const node = (label: FactNode["label"], key: string, props: Props): void => {
    nodes.push({ label, key, props });
  };
  const edge = (type: FactEdge["type"], from: string, to: string, props: Props = {}): void => {
    edges.push({ type, from, to, props });
  };

  for (const id of units) {
    node("SourceUnit", `unit:${id}`, {
      id,
      file: fileOf(id),
      symbol: symbolOf(id),
      sha256: null,
      commit: "c0",
      language: "typescript",
      public: false,
    });
  }

  for (const call of spec.calls) {
    const from = units[call.from % units.length];
    const to = units[call.to % units.length];
    edge("CALLS", `unit:${from}`, `unit:${to}`, {
      kind: call.kind,
      commit: "c0",
      extractor: "test",
      file: fileOf(from),
      line: call.line,
      current: call.current,
      seeded: false,
      note: null,
    });
  }

  spec.obligations.forEach((ob, i) => {
    const id = `OB-${i}`;
    const unit = units[ob.unit % units.length];
    node("Obligation", `obligation:${id}`, {
      id,
      criticality: ob.criticality,
      surface: "function",
      entry: unit,
      public: ob.public,
      observe: "outcome",
      oracle: ob.oracle,
      oracleSha256: null,
      note: ob.note,
    });
    edge("COVERS", `obligation:${id}`, `unit:${unit}`);
  });

  spec.ports.forEach((port, p) => {
    const pid = `p${p}`;
    node("Port", `port:${pid}`, {
      id: pid,
      dir: `dir-${p}`,
      pair: "typescript->go",
      candidateSha256: `sha-${p}`,
      origin: "test",
      current: port.current,
    });
    const seen = new Set<number>();
    port.gates.forEach((gate, g) => {
      const ob = gate.obligation % spec.obligations.length;
      if (seen.has(ob)) return; // unique gate key per Port and Obligation
      seen.add(ob);
      const obId = `OB-${ob}`;
      const gateKey = `gate:${pid}:${obId}`;
      node("ParityGate", gateKey, {
        id: `${pid}:${obId}`,
        port: pid,
        obligation: obId,
        status: gate.status,
        reasons: gate.reasons,
        cases: gate.cases,
        failed: gate.failed,
        report: null,
        reportSha256: null,
        run: `run-${p}`,
        createdAt: "2026-01-01T00:00:00.000Z",
        candidateSha256: `sha-${p}`,
        current: true,
      });
      edge("CHECKED_BY", `port:${pid}`, gateKey, { obligation: obId });
      gate.witnesses.forEach((w, k) => {
        const evidence = `${w.evidence}-${p}-${g}-${k}`;
        const witnessKey = `witness:${pid}:${obId}:${k}`;
        node("Witness", witnessKey, {
          evidence,
          obligation: obId,
          port: pid,
          group: `g${k}`,
          class: "port-behavior",
          count: w.count,
          input: JSON.stringify([w.count]),
          env: "UTC/en-US",
          expected: "{}",
          actual: "{}",
          traceFile: "trace.trace",
          traceLine: w.traceLine,
          run: `run-${p}`,
        });
        edge("FOUND", gateKey, witnessKey);
      });
    });
  });

  return {
    facts: { schema: FLAT_SCHEMA, nodes, edges },
    params: { node: units[spec.start % units.length], history: spec.history },
  };
}

const binding = loadRelate();
const mod = "error" in binding ? undefined : binding.mod;
if (mod === undefined) console.warn(`backends.prop.test: skipping: ${"error" in binding ? binding.error : ""}`);

const BASE = mkdtempSync(join(tmpdir(), "rewa-backends-prop-"));
afterAll(() => rmSync(BASE, { recursive: true, force: true }));
let stores = 0;

describe("Property 19: Relate and flat backends agree", () => {
  it.skipIf(mod === undefined)(
    "normalized NEXT_CYPHER rows equal flatNext on random fact sets",
    () => {
      const relate = mod;
      if (relate === undefined) return;
      fc.assert(
        fc.property(specArb, (spec) => {
          const { facts, params } = materialize(spec);
          const store = join(BASE, `store-${++stores}.rl`);
          writeStore(relate, facts, store);
          const rows = withReadOnlyStore(relate, store, (q) => q(NEXT_CYPHER, params));
          expect(normalizeRows(rows)).toEqual(normalizeRows(flatNext(facts, params)));
        }),
        { numRuns: 120 },
      );
    },
    TIMEOUT,
  );
});
