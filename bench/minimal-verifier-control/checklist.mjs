import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");

// A current-state check driven by the same owner-controlled contract.
// The gate result is necessary, and every required trace must have replay coverage.
export function checklist({ root, manifest, candidate, gate, gitHead }) {
  const required = manifest.obligations.filter((obligation) => obligation.criticality === "required");
  if (required.length === 0) return { decision: "incomplete", reason: "no required obligations", gates: [] };
  const repo = resolve(root, manifest.source.repo);
  if (gitHead(repo) !== manifest.source.commit) return { decision: "invalid", reason: "source commit changed", gates: [] };
  const traces = [];
  for (const obligation of required) {
    const { oracle, id, entry } = obligation;
    if (!oracle || !existsSync(resolve(root, oracle.path))) {
      return { decision: "incomplete", reason: `missing required oracle ${id}`, gates: [] };
    }
    const path = resolve(root, oracle.path);
    const header = JSON.parse(readFileSync(path, "utf8").split("\n", 1)[0]);
    if (sha256(path) !== oracle.sha256 || header.unit !== entry || header.commit !== manifest.source.commit) {
      return { decision: "invalid", reason: `trace binding differs for ${id}`, gates: [] };
    }
    traces.push({ id, entry, path, cases: header.counts.real + header.counts.generated, gaps: header.counts.unrecordable });
  }
  const pair = `${manifest.source.language}->${manifest.target.language}`;
  const gates = traces.map(({ id, entry, path, cases, gaps }) => {
    const result = gate({ repo, pair, entry, candidate, trace: path });
    return { id, ...result, covered: cases > 0 && gaps === 0 && result.replayed === cases };
  });
  if (gates.some((gateResult) => gateResult.exit !== 0)) return { decision: "failed", reason: "gate failed", gates };
  if (gates.some((gateResult) => !gateResult.covered)) return { decision: "incomplete", reason: "required replay coverage missing", gates };
  return { decision: "passed", reason: "all required gates passed with replay coverage", gates };
}
