// `rewa verify` (task 3.2; Requirement 6). Exit 0 passed, 1 failed, 2 usage,
// 3 incomplete, 4 invalid.

import { resolve } from "node:path";
import { CheckUsageError } from "../../rewa/check.js";
import { ContractError, loadContract } from "../../rewa/contract.js";
import { runVerify } from "../../rewa/verify.js";
import type { CommandSpec } from "../command.js";
import { CliStop } from "../shared.js";
import { cliArgv, rewaRunId, rewaRunsDir } from "./check.js";

export const verifyCommand: CommandSpec = {
  name: "verify",
  summary: "recompute a Receipt's digests and rerun required checks; exit 0 passed, 1 failed, 3 incomplete, 4 invalid",
  usesLlm: false,
  flags: [
    { name: "receipt", kind: "file", value: "<file>", description: "Receipt JSON (rewa.receipt/1) written by `check`.", required: true, example: "--receipt runs/<run>/receipt.json" },
    { name: "contract", kind: "file", value: "<file>", description: "The host's copy of the Contract.", required: true, example: "--contract examples/date-fns-isvalid/rewa.contract.json" },
    { name: "candidate", kind: "dir", value: "<dir>", description: "The sealed Candidate directory; only read.", required: true, example: "--candidate examples/date-fns-isvalid/ports/fixed-year1" },
    { name: "json", kind: "boolean", description: "Print one rewa.verify/1 JSON document on stdout." },
    { name: "runs-dir", kind: "path", value: "<dir>", description: "Parent of the Verifier's rerun directory. Default: runs/ under the working directory.", example: "--runs-dir runs" },
  ],
  examples: ["verify --receipt runs/<run>/receipt.json --contract examples/date-fns-isvalid/rewa.contract.json --candidate examples/date-fns-isvalid/ports/fixed-year1"],
  async run(flags, ctx) {
    const { io } = ctx;
    let l;
    try {
      l = loadContract(flags.contract as string);
    } catch (e) {
      if (e instanceof ContractError) throw new CliStop(2, e.message);
      throw e;
    }
    try {
      const r = await runVerify({
        receiptPath: flags.receipt as string,
        contract: l.contract,
        contractDigest: l.digest,
        contractPath: resolve(ctx.cwd, flags.contract as string),
        candidateDir: flags.candidate as string,
        root: ctx.cwd,
        runsDir: rewaRunsDir(flags, ctx),
        runId: rewaRunId(ctx, "verify"),
        registry: ctx.registry,
        cliArgv: cliArgv(ctx),
        log: (line) => io.err(`${line}\n`),
      });
      if (flags.json === true) io.out(`${JSON.stringify(r, null, 2)}\n`);
      else {
        const lines = [`${r.decision.toUpperCase()}  receipt ${r.receipt}  exit ${r.exitCode}`, `reason: ${r.reason}`];
        for (const f of r.invalid.slice(0, 8)) lines.push(`  ${f.field}: now ${f.expected}, receipt has ${f.actual}`);
        if (r.missing.length > 0) lines.push(`missing: ${r.missing.join(", ")}`);
        if (r.checked.length > 0) lines.push(`checked: ${r.checked.join(", ")}`);
        if (r.rerun !== undefined) lines.push(`rerun: ${r.rerun.status}  ${r.rerun.run}`);
        io.out(`${lines.join("\n")}\n`);
      }
      return r.exitCode;
    } catch (e) {
      if (e instanceof CheckUsageError) throw new CliStop(2, e.message);
      throw e;
    }
  },
};
