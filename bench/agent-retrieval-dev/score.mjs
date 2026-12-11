import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const fixture = "examples/date-fns-isvalid";
const cli = "dist/rewa-cli.js";
const raw = process.argv[2];
if (!raw) throw new Error("Pass the path to an agent response");
const file = readFileSync(raw, "utf8").match(new RegExp("```go\\r?\\n([\\s\\S]*?)```"))?.[1];
if (!file) throw new Error("No Go file in response");

const scratch = mkdtempSync(join(tmpdir(), "rewa-agent-dev-"));
const candidate = join(scratch, "candidate");
mkdirSync(candidate);
writeFileSync(join(candidate, "isValid.go"), file);
copyFileSync(join(root, fixture, "ports/legacy/go.mod"), join(candidate, "go.mod"));
const run = spawnSync(process.execPath, [
  cli, "check", "--contract", `${fixture}/rewa.contract.json`, "--candidate", candidate,
  "--runs-dir", join(scratch, "runs"), "--json",
], { cwd: root, encoding: "utf8", timeout: 120_000 });
if (run.error || ![0, 1, 3].includes(run.status)) {
  throw new Error("Candidate check did not complete", { cause: run.error ?? run.stderr });
}
const result = JSON.parse(run.stdout);
console.log(JSON.stringify({
  submittedFileSha256: createHash("sha256").update(file).digest("hex"),
  gateExitCode: run.status,
  result,
}));
