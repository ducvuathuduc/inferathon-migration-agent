import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const runStarted = performance.now();
const contract = JSON.parse(readFileSync(join(here, 'parse.contract.json'), 'utf8'));
const source = resolve(process.argv[2] ?? join(root, contract.source.repo));
const candidate = join(root, 'docs/evidence/pairs/js-ts/parse/port');

function run(command, args, expectedExit, env = process.env) {
  const start = performance.now();
  const result = spawnSync(command, args, { cwd: root, env, encoding: 'utf8', timeout: 180_000 });
  if (result.error) throw result.error;
  if (expectedExit !== undefined) {
    assert.equal(result.status, expectedExit, `${args[0]}: ${result.stdout}\n${result.stderr}`);
  }
  assert.equal(result.signal, null, `${args[0]}: process terminated`);
  return { exitCode: result.status, stdout: result.stdout, stderr: result.stderr, ms: Math.round(performance.now() - start) };
}

const git = (...args) => run('git', ['-C', source, ...args], 0).stdout.trim();
assert.equal(git('rev-parse', 'HEAD'), contract.source.commit, 'bytes.js source commit');
const sourceModule = join(source, 'index.js');
for (const file of ['index.js', 'package.json']) {
  assert.equal(git('hash-object', `--path=${file}`, join(source, file)), git('rev-parse', `HEAD:${file}`), file);
}

mkdirSync(join(root, 'runs'), { recursive: true });
const out = mkdtempSync(join(root, 'runs/consumer-pilot-'));
const control = join(out, 'decimal-kb');
mkdirSync(control);
const candidateText = readFileSync(join(candidate, 'index.ts'), 'utf8');
const originalLine = '  kb: 1 << 10,';
assert.equal(candidateText.split(originalLine).length, 2, 'expected one binary KB conversion in the candidate');
const controlText = candidateText.replace(originalLine, '  kb: 1000,');
writeFileSync(join(control, 'index.ts'), controlText, 'utf8');
contract.source.repo = relative(root, source).split('\\').join('/');
const runContract = join(out, 'contract.json');
writeFileSync(runContract, `${JSON.stringify(contract, null, 2)}\n`);

const cases = [
  { id: 'zero', args: ['0', '0'], exitCode: 0, body: { decision: 'accepted', uploadBytes: 0, limitBytes: 0 } },
  { id: 'at-limit', args: ['1KB', '1024'], exitCode: 0, body: { decision: 'accepted', uploadBytes: 1024, limitBytes: 1024 } },
  { id: 'above-limit', args: ['1KB', '1000'], exitCode: 1, body: { decision: 'rejected', uploadBytes: 1024, limitBytes: 1000 } },
  { id: 'limit-unit', args: ['1024', '1KB'], exitCode: 0, body: { decision: 'accepted', uploadBytes: 1024, limitBytes: 1024 } },
  { id: 'fractional-unit', args: ['1.5mb', '1572864'], exitCode: 0, body: { decision: 'accepted', uploadBytes: 1572864, limitBytes: 1572864 } },
  { id: 'invalid-upload', args: ['unknown', '4KB'], exitCode: 2, body: { decision: 'invalid-size' } },
  { id: 'invalid-limit', args: ['1000', '-1'], exitCode: 2, body: { decision: 'invalid-size' } },
  { id: 'missing-limit', args: ['1000'], exitCode: 2, body: { decision: 'invalid-size' } },
];

function consumer(module, args) {
  const { exitCode, stdout, stderr, ms } = run(process.execPath, [join(here, 'upload-policy.mjs'), ...args], undefined, {
    ...process.env,
    BYTES_MODULE: module,
  });
  return { exitCode, stdout, stderr, ms };
}

function sameOutput(actual, expected) {
  return actual.exitCode === expected.exitCode && actual.stdout === expected.stdout && actual.stderr === expected.stderr;
}

const consumerCases = cases.map(({ id, args, exitCode, body }) => {
  const expected = { exitCode, stdout: `${JSON.stringify(body)}\n`, stderr: '' };
  const source = consumer(sourceModule, args);
  const candidateRun = consumer(join(candidate, 'index.ts'), args);
  const controlRun = consumer(join(control, 'index.ts'), args);
  assert(sameOutput(source, expected), `${id}: unexpected source output ${JSON.stringify(source)}`);
  assert(sameOutput(candidateRun, source), `${id}: candidate differs ${JSON.stringify(candidateRun)}`);
  assert.equal(controlRun.stderr, '', `${id}: control stderr`);
  JSON.parse(controlRun.stdout);
  return { id, args, source, candidate: candidateRun, control: controlRun, controlMatches: sameOutput(controlRun, source) };
});
assert.deepEqual(consumerCases.filter((c) => !c.controlMatches).map((c) => c.id), ['at-limit', 'above-limit', 'limit-unit']);
assert.equal(consumerCases.find((c) => c.id === 'above-limit').control.exitCode, 0);
assert.equal(consumerCases.find((c) => c.id === 'limit-unit').control.exitCode, 1);
console.error(`Consumer commands matched ${consumerCases.length}/${consumerCases.length}, with 3 control mismatches.`);

function rewa(command, flags, expectedExit, file) {
  const result = run(process.execPath, ['dist/rewa-cli.js', command, ...flags, '--contract', runContract, '--runs-dir', out, '--json'], expectedExit);
  writeFileSync(join(out, file), result.stdout);
  return { exitCode: result.exitCode, ms: result.ms, json: JSON.parse(result.stdout) };
}

function check(dir, role, code, status) {
  const { exitCode, ms, json } = rewa('check', ['--candidate', dir, '--run-id', role], code, `${role}.check.json`);
  const { counts, scope, toolchain, witnesses, engine } = json;
  assert.equal(json.status, status);
  assert.deepEqual(scope, { obligations: ['BYTES-PARSE-001'], complete: true });
  assert.equal(counts.run, 183);
  assert.equal(counts.excluded + counts.unrecordable, 0);
  console.error(`REWA check (${role}) exited ${exitCode} in ${ms} ms.`);
  return {
    exitCode, ms, status, toolchain, engine, scope, counts,
    witnesses: witnesses.map(({ count, input, expected, actual }) => ({ count, input, expected, actual })),
  };
}

const correctCheck = check(candidate, 'candidate', 0, 'passed');
const incorrectCheck = check(control, 'control', 1, 'failed');
assert.equal(correctCheck.counts.passed, 183);
assert(incorrectCheck.counts.failed > 0);
const { exitCode, ms, json } = rewa('verify', ['--candidate', candidate, '--receipt', join(out, 'candidate/receipt.json')], 0, 'candidate.verify.json');
assert.equal(json.decision, 'passed');
assert.equal(json.rerun.status, 'passed');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const summary = {
  executedAt: new Date().toISOString(),
  source: { project: 'bytes.js', version: JSON.parse(readFileSync(join(source, 'package.json'), 'utf8')).version, url: 'https://github.com/visionmedia/bytes.js', commit: contract.source.commit, entry: 'index.js#parse', sha256: hash(readFileSync(sourceModule)) },
  candidate: { file: 'docs/evidence/pairs/js-ts/parse/port/index.ts', sha256: hash(candidateText) },
  control: { mutation: 'Replace the KB multiplier 1 << 10 with 1000', sha256: hash(controlText) },
  platform: { os: process.platform, arch: process.arch, node: process.version, git: git('--version'), rewaCheckoutHead: gitVersionOfCheckout() },
  consumer: { entry: 'examples/consumer-pilot/upload-policy.mjs', cases: consumerCases },
  rewa: { function: { candidate: correctCheck, control: incorrectCheck, verify: { exitCode, ms, decision: json.decision, rerunStatus: json.rerun.status } } },
  cost: { modelCalls: 0, paidApiCalls: 0, billedUsd: 0 },
  elapsedMs: Math.round(performance.now() - runStarted),
};

function gitVersionOfCheckout() {
  return run('git', ['rev-parse', 'HEAD'], 0).stdout.trim();
}

const evidenceFile = join(out, 'consumer-pilot.json');
writeFileSync(evidenceFile, `${JSON.stringify(summary, null, 2)}\n`);
console.log(`Evidence written to ${relative(root, evidenceFile)}`);
