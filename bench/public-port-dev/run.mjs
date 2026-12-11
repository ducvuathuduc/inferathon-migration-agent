import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
assert(process.argv[2], 'Pass the inspected intake directory as the first argument');
const intake = resolve(process.argv[2]);
const upstream = join(intake, 'intake-pypa-reference');
const source = join(intake, 'source_projects/Python/pypa_sampleproject');
const target = join(intake, 'target_projects/Python/Go/pypa_sampleproject');
const commit = '621e4974ca25ce531773def586ba3ed8e736b3fc';
const go = process.env.GO_BIN ?? 'go';
const python = process.env.TWINPORT_PYTHON ?? 'python';
const env = { ...process.env, GO_BIN: go, TWINPORT_PYTHON: python, GOWORK: 'off', GOPROXY: 'off', GOSUMDB: 'off', GOTOOLCHAIN: 'local', GOFLAGS: '', PYTHONPATH: join(upstream, 'src') };
const testHashes = {
  'public_tests/test_public_init_test.go': '2d680a552d93485cdcde31c2062704147c7a15ea5271a87dfb2ac2babfdf9ae2',
  'public_tests/test_public_simple_test.go': '930a9b314f33d2bdfbe534822cbfafa5b5b672772ad3e027e7e341606d567184',
  'tests/original/test_init_test.go': '05a454e5eda522a1b0892d0497f8b8b28d24127cc1ed4b3b0eaea53c926a906d',
  'tests/original/test_simple_test.go': 'b756802acb6f15928a42be81e525e2336df2bba64a1941ba119bc1a9b522e595',
};
const sourceHashes = {
  'src/sample/__init__.py': '78952151cc8ec61f2cc1f983660ad4ba0a415676c859291b671726c13e46983c',
  'src/sample/simple.py': '8d0c6032edb0ba3579f8457b4881c362721f121989033c729f65caa98962081d',
};
const started = performance.now();
const trace = join(here, 'add-one-numeric.trace');
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

function run(command, args, cwd, expectedExit = 0) {
  const start = performance.now();
  const result = spawnSync(command, args, { cwd, env, encoding: 'utf8', timeout: 120_000 });
  if (result.error) throw result.error;
  assert.equal(result.status, expectedExit, `${args[0]}: ${result.stdout}\n${result.stderr}`);
  return { exitCode: result.status, stdout: result.stdout, stderr: result.stderr, ms: Math.round(performance.now() - start) };
}

function pin(dir, hashes) {
  for (const [file, hash] of Object.entries(hashes)) assert.equal(sha256(join(dir, file)), hash, file);
}

assert.equal(run('git', ['rev-parse', 'HEAD'], upstream).stdout.trim(), commit);
pin(source, sourceHashes);
for (const file of Object.keys(sourceHashes)) {
  const checkedOut = readFileSync(join(upstream, file), 'utf8').replaceAll('\r\n', '\n');
  assert.equal(checkedOut, readFileSync(join(source, file), 'utf8'), file);
}
pin(target, testHashes);

mkdirSync(join(root, 'runs'), { recursive: true });
const out = mkdtempSync(join(root, 'runs/public-port-dev-'));
const good = join(out, 'candidate');
const wrong = join(out, 'control');
cpSync(join(here, 'port'), good, { recursive: true });
cpSync(join(here, 'port'), wrong, { recursive: true });
const wrongFile = join(wrong, 'src/sample/simple.go');
const initial = readFileSync(wrongFile, 'utf8');
assert.equal(initial.split('return value + 1').length, 4);
writeFileSync(wrongFile, initial.replaceAll('return value + 1', 'return value + 2'));

const sourceControl = run(python, ['-B', join(here, 'source-control.py')], root);
const sourceControlCases = JSON.parse(sourceControl.stdout);
assert.equal(sourceControlCases.filter(({ matched }) => matched).length, 12);
const sourceCli = run(python, ['-B', '-c', 'from sample import main; main()'], root);
const sourceConsumer = run(python, ['-B', '-c', 'from sample.simple import add_one; print(add_one(13))'], root);

function projectCheck(role, stage, exitCode) {
  for (const file of Object.keys(testHashes)) {
    mkdirSync(dirname(join(stage, file)), { recursive: true });
    copyFileSync(join(target, file), join(stage, file));
  }
  pin(stage, testHashes);
  const result = run(go, ['test', '-count=1', '-json', './public_tests', './tests/original'], stage, exitCode);
  writeFileSync(join(out, `${role}.go-test.jsonl`), result.stdout);
  const cases = result.stdout.trim().split(/\r?\n/).map((line) => JSON.parse(line))
    .filter(({ Test, Action }) => Test && (Action === 'pass' || Action === 'fail'))
    .map(({ Package, Test, Action }) => ({ package: Package, test: Test, result: Action }))
    .sort((a, b) => a.test.localeCompare(b.test));
  assert.equal(cases.length, 12);
  assert.equal(cases.filter(({ result }) => result === 'fail').length, exitCode === 0 ? 0 : 8);

  const exe = join(out, `${role}-sample${process.platform === 'win32' ? '.exe' : ''}`);
  const build = run(go, ['build', '-o', exe, './cmd/sample'], stage);
  const cli = run(exe, [], stage);
  assert.equal(cli.stdout.replaceAll('\r\n', '\n'), sourceCli.stdout.replaceAll('\r\n', '\n'));
  assert.equal(cli.stderr, sourceCli.stderr);

  const consumer = join(out, `${role}-consumer`);
  mkdirSync(consumer);
  writeFileSync(join(consumer, 'go.mod'), `module clean_consumer\n\ngo 1.23\n\nrequire pypa_sampleproject v0.0.0\nreplace pypa_sampleproject => "../${role}"\n`);
  copyFileSync(join(here, 'consumer.go'), join(consumer, 'main.go'));
  const publicImport = run(go, ['run', '.'], consumer);
  assert.equal(publicImport.stdout, exitCode === 0 ? sourceConsumer.stdout.replaceAll('\r\n', '\n') : '15\n');
  assert.equal(publicImport.stderr, sourceConsumer.stderr);
  return { tests: { exitCode, ms: result.ms, cases }, build: { exitCode: build.exitCode, ms: build.ms }, cli, publicImport };
}

const candidate = projectCheck('candidate', good, 0);
const control = projectCheck('control', wrong, 1);
console.error('Project checks finished. REWA will replay the numeric function trace.');

function rewa(role, stage, expectedExit, status) {
  const module = join(out, `${role}-rewa-module`);
  mkdirSync(module);
  for (const file of ['go.mod', 'src/sample/init.go', 'src/sample/simple.go']) {
    const stripped = file.split('/').at(-1);
    copyFileSync(join(stage, file), join(module, stripped));
    assert.equal(sha256(join(stage, file)), sha256(join(module, stripped)));
  }
  const result = run(process.execPath, ['dist/rewa-cli.js', 'check', '--pair', 'python->go', '--unit', 'src/sample/simple.py#add_one', '--repo', upstream,
    '--trace', trace, '--candidate', module, '--runs-dir', out, '--run-id', `${role}-function`, '--json'], root, expectedExit);
  const check = JSON.parse(result.stdout);
  assert.equal(check.status, status);
  assert.equal(check.counts.run, 24);
  assert.equal(check.counts.passed, expectedExit === 0 ? 24 : 5);
  writeFileSync(join(out, `${role}.rewa-check.json`), result.stdout);
  return { status, exitCode: result.exitCode, ms: result.ms, counts: check.counts, toolchain: check.toolchain, engine: check.engine,
    witnesses: check.witnesses.map(({ count, input, expected, actual }) => ({ count, input, expected, actual })) };
}

const rewaCandidate = rewa('candidate', good, 0, 'passed');
const rewaControl = rewa('control', wrong, 1, 'failed');
const summary = {
  executedAt: new Date().toISOString(),
  scope: 'Adapted development sample',
  upstreamCommit: commit,
  sourceHashes,
  testHashes,
  environment: { os: process.platform, arch: process.arch, node: process.version, go: run(go, ['version'], root).stdout.trim(), python: run(python, ['--version'], root).stdout.trim(), rewaCheckoutHead: run('git', ['rev-parse', 'HEAD'], root).stdout.trim() },
  source: { control: { exitCode: sourceControl.exitCode, ms: sourceControl.ms, cases: sourceControlCases }, cli: sourceCli, publicImport: sourceConsumer },
  candidate,
  seededControl: { mutation: 'Change the increment from 1 to 2 in each numeric branch', ...control },
  rewaFunction: { trace: relative(root, trace).split('\\').join('/'), traceSha256: sha256(trace), candidate: rewaCandidate, control: rewaControl },
  cost: { modelCalls: 0, paidApiCalls: 0, billedUsd: 0 },
  elapsedMs: Math.round(performance.now() - started),
};

const summaryFile = join(out, 'summary.json');
writeFileSync(summaryFile, `${JSON.stringify(summary, null, 2)}\n`);
console.log(`Evidence written to ${relative(root, summaryFile)}`);
