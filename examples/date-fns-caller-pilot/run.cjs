// Run from the release checkout: node --require tsx/cjs examples/date-fns-caller-pilot/run.cjs
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { createHash } = require("node:crypto");

process.env.TZ = "UTC";
const root = path.resolve(__dirname, "../..");
const repo = path.join(root, "vendor/date-fns");
const revision = "a9739fb3e5384a810e90d7376446f6d84ecc5029";
function git(...argv) {
  return execFileSync("git", ["-C", repo, ...argv], { encoding: "utf8" }).trim();
}
assert.equal(git("rev-parse", "HEAD"), revision);
assert.equal(git("status", "--porcelain", "--untracked-files=no"), "", "Use an unmodified upstream checkout");
const src = path.join(repo, "pkgs/core/src");
const calleefile = require.resolve(path.join(src, "isValid/index.ts"));
const original = require(calleefile);
let evaluateCallee;
require.cache[calleefile].exports = { ...original, isValid: (d) => evaluateCallee(d) };
const callers = ["format", "lightFormat"].map(name => ({
  name, invoke: require(path.join(src, name, "index.ts"))[name]
}));

const year1 = -62135596800000, maxDate = 8640000000000000;
const inputs = [year1, year1 - 1, year1 + 1, 0, Date.UTC(2000, 1, 29), -maxDate, maxDate,
  -maxDate - 1, maxDate + 1, NaN, 1e21];
let seed = 20261212;
for (let i = 0; i < 128; i++) {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  inputs.push(Date.UTC(1900, 0, 1) + seed * 123456);
}
const rows = [];
function observe(caller, value) {
  try { return { text: caller.invoke(value, "yyyy-MM-dd HH:mm:ss.SSS") }; }
  catch (e) { return { throws: e.name, message: e.message }; }
}
function normalize(d) {
  assert(d instanceof Date, "Caller did not pass a normalized Date");
  return Number.isNaN(+d) ? null : +d;
}
function argument(ms, form) { return form === "number" ? ms : new Date(ms); }
for (const caller of callers) for (const ms of inputs) for (const form of ["number", "Date"]) {
  const calls = [];
  evaluateCallee = (d) => {
    calls.push(normalize(d));
    return original.isValid(d);
  };
  const reference = observe(caller, argument(ms, form));
  assert.equal(calls.length, 1, "One public call must reach the real guard exactly once");
  rows.push({ caller, ms, form, reference, normalized: calls[0] });
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rewa-caller-"));
const result = {
  upstream: "date-fns", revision, scope: "TypeScript public callers with substituted Go isValid",
  timezone: process.env.TZ, format: "yyyy-MM-dd HH:mm:ss.SSS", node: process.version,
  fixtureTimestamps: inputs.length, callerObservations: rows.length,
  perCaller: rows.length / callers.length, distinctNormalizedArguments: new Set(rows.map(r => r.normalized)).size,
  invalidDateObservations: rows.filter(r => r.normalized === null).length, candidates: {}
};
try {
  for (const variant of ["corrected", "fixed-year1"]) {
    const candidate = path.join(root, "examples/date-fns-isvalid/ports", variant);
    const dir = path.join(tmp, variant);
    fs.cpSync(candidate, dir, { recursive: true });
    fs.mkdirSync(path.join(dir, "cmd/probe"), { recursive: true });
    fs.copyFileSync(path.join(__dirname, "probe.go"), path.join(dir, "cmd/probe/main.go"));
    const go = process.env.GO_BIN || "go";
    const binary = path.join(dir, process.platform === "win32" ? "probe.exe" : "probe");
    const goenv = { ...process.env, GOWORK: "off", GOPROXY: "off" };
    result.go = execFileSync(go, ["version"], { encoding: "utf8" }).trim();
    execFileSync(go, ["build", "-o", binary, "./cmd/probe"], { cwd: dir, env: goenv });
    const decisions = JSON.parse(execFileSync(binary, [], {
      encoding: "utf8", input: JSON.stringify(rows.map(r => r.normalized))
    }));
    assert.equal(decisions.length, rows.length);
    const differences = [], perCaller = {};
    let invalidDifferences = 0;
    for (const [i,row] of rows.entries()) {
      let calls = 0, observed;
      evaluateCallee = d => { calls++; observed = normalize(d); return decisions[i]; };
      const actual = observe(row.caller, argument(row.ms, row.form));
      assert.equal(calls, 1); assert.equal(observed, row.normalized);
      assert.equal(typeof decisions[i], "boolean");
      const counters = perCaller[row.caller.name] ??= { total: 0, different: 0 };
      counters.total++;
      if (JSON.stringify(actual) !== JSON.stringify(row.reference)) {
        counters.different++;
        if (row.normalized === null) invalidDifferences++;
        differences.push({ caller: row.caller.name, form: row.form, ms: String(row.ms), expected: row.reference, actual });
      }
    }
    result.candidates[variant] = { fileSha256: createHash("sha256").update(fs.readFileSync(path.join(dir,"isvalid.go"))).digest("hex"),
      perCaller, matched: rows.length - differences.length, differing: differences.length, invalidDifferences,
      firstDifference: differences[0] ?? null };
  }
} finally { fs.rmSync(tmp, { force: true, recursive: true }); }
assert.equal(result.candidates.corrected.differing, 4);
assert.equal(result.candidates["fixed-year1"].differing, 0);
for (const { name } of callers) {
  assert.equal(result.candidates.corrected.perCaller[name].different, 2);
}
assert.deepEqual(result.candidates.corrected.firstDifference.actual, {
  throws: "RangeError", message: "Invalid time value"
});
console.log(JSON.stringify(result, null, 2));
