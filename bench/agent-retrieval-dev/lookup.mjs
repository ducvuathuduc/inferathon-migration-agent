import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const [backend, name] = process.argv.slice(2);
if (!["relate", "flat"].includes(backend) || !["formatISO", "intlFormat", "format"].includes(name)) {
  throw new Error("Invalid lookup");
}

const start = performance.now();
const run = spawnSync(process.execPath, [
  "dist/rewa-cli.js", "graph", "next", "--caller", name, "--backend", backend,
  "--port", "legacy", "--json",
], { cwd: root, encoding: "utf8", timeout: 15_000 });
const wallMs = Math.round(performance.now() - start);
if (run.status !== 0) throw new Error("Lookup failed", { cause: run.error ?? run.stderr });
const answer = JSON.parse(run.stdout);
if (answer.backend !== backend) throw new Error("Unexpected backend");

const items = answer.items.map((item) => ({
  obligation: item.obligation,
  status: item.status,
  public: item.public,
  path: item.path,
  verified: item.verified,
  witness: item.witness && {
    input: item.witness.input,
    expected: item.witness.expected,
    actual: item.witness.actual,
    trace: item.witness.trace,
  },
  missing: item.missing,
}));
const result = JSON.stringify({ caller: answer.caller, items, passed: answer.passed, truncated: answer.budget.truncated });
const bytes = Buffer.byteLength(result);
if (bytes > 2600) throw new Error("Lookup over budget");
const sha256 = createHash("sha256").update(result).digest("hex");
console.error(JSON.stringify({ backend, name, wallMs, bytes, sha256 }));
console.log(result);
