// `rewa verify`: the independent Verifier (design 5.6; task 3.2; Requirement 6).
//
// The host supplies the Contract and the Candidate. The Verifier decides from
// digests, files and its own rerun only, and never reads a `note`, `message`
// or any text an agent wrote about the result (Requirement 6.7).
//
// Decision order:
//   1. Receipt shape. A malformed Receipt is `invalid`.
//   2. Recompute every digest the Receipt names, from host inputs: Contract,
//      Policy, source commit and files, Candidate (with the Contract's
//      excludes, not the Receipt's), Oracle traces, reports, toolchain and
//      engine version, and the Receipt's own Status roll-up. Any difference
//      is `invalid` with each field, exit 4.
//   3. A `failed` Receipt is reported as failed, exit 1.
//   4. A required Obligation without an entry is `incomplete`, exit 3.
//   5. An `incomplete` Receipt is reported as incomplete, exit 3.
//   6. A `passed` Receipt is accepted only after the Verifier reruns every
//      required check on the sealed Candidate itself: 0, 1 or 3 from the rerun.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { ToolchainMissingError } from "../adapters/registry.js";
import type { DefaultRegistry } from "../adapters/index.js";
import { readGitCommit } from "../mcp/tools.js";
import { Sandbox } from "../engine/sandbox.js";
import { RECEIPT_SCHEMA, REWA_VERSION, RUN_PREFIX, runCheck, type Receipt } from "./check.js";
import { type Contract, contractPair, policyDigest } from "./contract.js";
import { DEFAULT_CANDIDATE_EXCLUDES, candidateDigest, displayPath, fileSha256 } from "./digest.js";
import { type Status, contractStatus } from "./status.js";

export const VERIFY_SCHEMA = "rewa.verify/1";

const status = z.enum(["passed", "failed", "incomplete"]);
const hex = z.string().regex(/^[0-9a-f]{64}$/);
export const receiptSchema = z
  .object({
    schema: z.literal(RECEIPT_SCHEMA),
    status,
    createdAt: z.string(),
    scope: z.array(z.string()),
    contract: z.object({ id: z.string(), version: z.number() }).passthrough(),
    contractSha256: hex,
    policy: z.object({ id: z.string(), version: z.number(), sha256: hex }).passthrough(),
    source: z.object({ commit: z.string(), files: z.record(hex) }).passthrough(),
    candidateSha256: hex,
    candidateExcludes: z.array(z.string()),
    toolchain: z.record(z.string()),
    engine: z.object({ rewa: z.string(), twinportEngine: z.string(), pair: z.string() }).passthrough(),
    evidence: z.record(hex),
    obligations: z.record(status),
    sandbox: z.string(),
  })
  .passthrough();

export type Decision = Status | "invalid";

export interface InvalidField {
  field: string;
  expected: string;
  actual: string;
}

export interface VerifyResult {
  schema: typeof VERIFY_SCHEMA;
  decision: Decision;
  exitCode: 0 | 1 | 3 | 4;
  receipt: string;
  contract: { id: string; sha256: string };
  candidate: { dir: string; sha256: string };
  invalid: InvalidField[];
  missing: string[];
  /** Obligations the decision covers. */
  checked: string[];
  rerun?: { status: Status; run: string; obligations: Record<string, Status> };
  reason: string;
}

export interface VerifyOptions {
  receiptPath: string;
  contract: Contract;
  contractDigest: string;
  contractPath: string;
  candidateDir: string;
  root: string;
  runsDir: string;
  runId: string;
  registry: () => DefaultRegistry;
  cliArgv: readonly string[];
  log?: (line: string) => void;
}

const EXIT: Record<Decision, 0 | 1 | 3 | 4> = { passed: 0, failed: 1, incomplete: 3, invalid: 4 };

export async function runVerify(o: VerifyOptions): Promise<VerifyResult> {
  const { contract, root } = o;
  const log = o.log ?? (() => undefined);
  const invalid: InvalidField[] = [];
  const diff = (field: string, expected: string, actual: string): void => {
    if (expected !== actual) invalid.push({ field, expected, actual });
  };
  const receiptRel = displayPath(root, o.receiptPath);
  const base = {
    schema: VERIFY_SCHEMA,
    receipt: receiptRel,
    contract: { id: contract.id, sha256: o.contractDigest },
  } as const;
  const excludes = contract.candidateExcludes ?? [...DEFAULT_CANDIDATE_EXCLUDES];
  const cand = candidateDigest(o.candidateDir, excludes);
  const done = (decision: Decision, reason: string, extra: Partial<VerifyResult> = {}): VerifyResult => ({
    ...base,
    candidate: { dir: displayPath(root, o.candidateDir), sha256: cand.sha256 },
    decision,
    exitCode: EXIT[decision],
    invalid,
    missing: [],
    checked: [],
    reason,
    ...extra,
  });

  // 1. Shape.
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(o.receiptPath, "utf8"));
  } catch (e) {
    invalid.push({ field: "receipt", expected: "rewa.receipt/1 JSON", actual: (e as Error).message });
    return done("invalid", "the Receipt is not JSON");
  }
  const parsed = receiptSchema.safeParse(raw);
  if (!parsed.success) {
    for (const i of parsed.error.issues) invalid.push({ field: i.path.join(".") || "receipt", expected: "rewa.receipt/1", actual: i.message });
    return done("invalid", "the Receipt does not match rewa.receipt/1");
  }
  const r = parsed.data as unknown as Receipt;

  // 2. Digests from host inputs.
  diff("contractSha256", o.contractDigest, r.contractSha256);
  diff("contract.id", contract.id, r.contract.id);
  diff("policy.sha256", policyDigest(contract), r.policy.sha256);
  diff("candidateSha256", cand.sha256, r.candidateSha256);
  diff("candidateExcludes", JSON.stringify(excludes), JSON.stringify(r.candidateExcludes));
  diff("engine.rewa", REWA_VERSION, r.engine.rewa);
  diff("engine.pair", contractPair(contract), r.engine.pair);
  diff("source.commit", contract.source.commit, r.source.commit);
  const repoRoot = resolve(root, contract.source.repo);
  if (!existsSync(repoRoot)) {
    return done("incomplete", `source checkout ${contract.source.repo} is missing; the Verifier cannot recompute source digests`);
  }
  diff("source checkout HEAD", contract.source.commit, readGitCommit(repoRoot));
  const entryFiles = new Set(contract.obligations.map((ob) => ob.entry.slice(0, ob.entry.lastIndexOf("#"))));
  for (const f of new Set([...entryFiles, ...Object.keys(r.source.files)])) {
    const abs = join(repoRoot, ...f.split("/"));
    const actual = existsSync(abs) ? fileSha256(abs) : "missing";
    diff(`source.files[${f}]`, actual, r.source.files[f] ?? "missing");
  }
  for (const [f, sha] of Object.entries(r.evidence)) {
    const abs = f.startsWith(RUN_PREFIX) ? resolve(dirname(o.receiptPath), f.slice(RUN_PREFIX.length)) : resolve(root, f);
    diff(`evidence[${f}]`, existsSync(abs) ? fileSha256(abs) : "missing", sha);
  }
  for (const ob of contract.obligations) {
    if (ob.oracle === null || !r.scope.includes(ob.id)) continue;
    diff(`oracle[${ob.id}]`, ob.oracle.sha256, r.evidence[ob.oracle.path] ?? "missing");
  }
  const scoped = contract.obligations.filter((ob) => r.scope.includes(ob.id));
  for (const id of r.scope) if (!contract.obligations.some((ob) => ob.id === id)) invalid.push({ field: `scope[${id}]`, expected: "an Obligation of the Contract", actual: id });
  for (const ob of scoped) if (r.obligations[ob.id] === undefined) invalid.push({ field: `obligations[${ob.id}]`, expected: "a status", actual: "missing" });
  const rolled = contractStatus(scoped.map((ob) => ({ id: ob.id, criticality: ob.criticality, status: r.obligations[ob.id] ?? "incomplete" })));
  diff("status", rolled, r.status);

  // Toolchain versions, queried now on this machine.
  const registry = o.registry();
  let sandbox: Sandbox | undefined;
  try {
    sandbox = Sandbox.open({ runId: o.runId, runsDir: o.runsDir, sourceDir: repoRoot, allowedHosts: [], approved: true, dryRun: false, engine: "rewa-verify" });
    const rs = await registry.checkToolchains(contractPair(contract), { audit: sandbox.audit });
    for (const t of rs) diff(`toolchain.${t.toolchain}`, t.version, r.toolchain[t.toolchain] ?? "missing");
  } catch (e) {
    if (!(e instanceof ToolchainMissingError)) throw e;
    if (invalid.length === 0) return done("incomplete", `a toolchain is missing, so the Verifier cannot rerun: ${e.message}`);
  }
  if (invalid.length > 0) {
    log(`invalid: ${invalid.map((i) => i.field).join(", ")}`);
    return done("invalid", `${invalid.length} recomputed field(s) differ from the Receipt`);
  }

  // 3 to 5. Status the Receipt states, and required coverage.
  const required = contract.obligations.filter((ob) => ob.criticality === "required").map((ob) => ob.id);
  const missing = required.filter((id) => r.obligations[id] === undefined);
  const checked = r.scope.filter((id) => contract.obligations.some((ob) => ob.id === id));
  if (r.status === "failed") return done("failed", "the Receipt records a failed required Obligation", { checked, missing });
  if (missing.length > 0) return done("incomplete", `required Obligation(s) without an entry in the Receipt: ${missing.join(", ")}`, { checked, missing });
  if (r.status === "incomplete") return done("incomplete", "the Receipt records an incomplete required Obligation", { checked });

  // 6. Independent rerun before accepting a pass.
  log(`rerunning ${required.length} required Obligation(s) on the sealed Candidate`);
  const rerun = await runCheck({
    contract,
    contractDigest: o.contractDigest,
    contractPath: o.contractPath,
    candidateDir: o.candidateDir,
    root,
    only: required,
    runsDir: o.runsDir,
    runId: `${o.runId}-rerun`,
    registry: () => registry,
    cliArgv: o.cliArgv,
    log,
  });
  const rr = { status: rerun.result.status, run: rerun.result.run.dir, obligations: Object.fromEntries(rerun.result.obligations.map((x) => [x.id, x.status])) };
  if (rerun.result.candidate.sha256 !== cand.sha256) {
    invalid.push({ field: "candidateSha256 (during rerun)", expected: cand.sha256, actual: rerun.result.candidate.sha256 });
    return done("invalid", "the Candidate changed while the Verifier ran", { checked: required, rerun: rr });
  }
  const reason =
    rerun.result.status === "passed"
      ? `the Verifier reran ${required.length} required Obligation(s) and all passed`
      : `the Receipt says passed, but the Verifier's own rerun gives ${rerun.result.status}: ${rerun.result.open.map((x) => `${x.id} ${x.status}`).join(", ")}`;
  return done(rerun.result.status, reason, { checked: required, rerun: rr });
}
