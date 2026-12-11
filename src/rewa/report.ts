// Text form of a Check_Result (Requirements 4.4, 4.5): at most 12 lines.

import type { Canonical } from "../engine/canonical.js";
import type { CheckResult, ObligationResult, WitnessObservation } from "./check.js";

export const MAX_SUMMARY_LINES = 12;

/** Quote an argv for a POSIX or PowerShell prompt: plain words stay bare. */
export function shellJoin(argv: readonly string[]): string {
  return argv.map((a) => (/^[A-Za-z0-9_./:=,@+-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`)).join(" ");
}

export function canonicalText(v: Canonical | undefined): string {
  if (v === undefined) return "none";
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  const o = v as { t?: string; v?: unknown };
  if (o.t === "bool") return String(o.v);
  if (o.t === "null") return "null";
  if (o.t === "datetime" && o.v !== null && typeof o.v === "object" && "ms" in (o.v as object)) {
    const ms = Number((o.v as { ms: string }).ms);
    const iso = Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? new Date(ms).toISOString() : "out of range";
    return `datetime ms=${(o.v as { ms: string }).ms} (${iso})`;
  }
  if (o.t === "float" || o.t === "int" || o.t === "str") return `${o.t} ${String(o.v)}`;
  return JSON.stringify(v);
}

function obsText(o: WitnessObservation): string {
  if (o.kind === "return") return canonicalText(o.value);
  if (o.kind === "throw") return `throws ${o.error?.kind ?? "?"}`;
  return `missing (${o.reason ?? "no observation"})`;
}

function shortSha(s: string): string {
  return `${s.slice(0, 12)}…`;
}

function obligationLine(o: ObligationResult): string {
  const cases = o.cases === undefined ? "" : `  ${o.failed ?? 0}/${o.cases} cases failed`;
  return `${o.id} ${o.status}${o.reasons.length > 0 ? `  ${o.reasons.join(", ")}` : ""}${cases}`;
}

export function statusLine(r: CheckResult, pair: string): string {
  const scope = r.scope.complete ? "" : `  scope ${r.scope.obligations.join(",")} (not the whole Contract)`;
  return `${r.status.toUpperCase()}  ${r.contract.id}@${r.contract.version}  ${pair}  contract ${shortSha(r.contract.sha256)}${scope}`;
}

export function renderSummary(r: CheckResult, pair: string): string {
  const req = r.obligations.filter((o) => o.criticality === "required");
  const n = (s: string): number => req.filter((o) => o.status === s).length;
  const lines: string[] = [
    statusLine(r, pair),
    `candidate ${r.candidate.dir}  sha256 ${shortSha(r.candidate.sha256)}`,
    `required: ${n("passed")} passed, ${n("failed")} failed, ${n("incomplete")} incomplete`,
  ];
  const open = r.obligations.filter((o) => o.status !== "passed");
  const w = r.witnesses[0];
  const budget = MAX_SUMMARY_LINES - lines.length - 2 - (w === undefined ? 0 : 2);
  for (const o of open.slice(0, Math.max(1, budget))) {
    lines.push(obligationLine(o));
    if (w !== undefined && w.obligation === o.id && lines.length <= MAX_SUMMARY_LINES - 4) {
      const where = w.expected.provenance.line === null ? w.expected.provenance.file : `${w.expected.provenance.file}:${w.expected.provenance.line}`;
      lines.push(`  input ${w.input.map(canonicalText).join(", ")}  ${w.env.zone}/${w.env.locale}  class ${w.class}`);
      lines.push(`  expected ${obsText(w.expected)} (${where}, recorded from source)  actual ${obsText(w.actual)}`);
    }
  }
  if (open.length > Math.max(1, budget)) lines.push(`… ${open.length - Math.max(1, budget)} more open Obligations in check.json`);
  lines.push(`replay: ${shellJoin(r.replay)}`);
  lines.push(`${w === undefined ? "" : `evidence: ${w.evidence} · `}receipt: ${r.receipt}`);
  return `${lines.slice(0, MAX_SUMMARY_LINES).join("\n")}\n`;
}
