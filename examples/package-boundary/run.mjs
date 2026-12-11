import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const source = resolve(process.argv[2] ?? join(root, 'vendor/escape-html'));
const commit = 'b42947eefa79efff01b3fe988c4c7e7b051ec8d8';
const pairDir = 'docs/evidence/pairs/js-ts/escapeHtml';
const historical = join(pairDir, 'port');
const trace = join(pairDir, 'attempt-1/index.js_escapeHtml-ebc5ff98e839.trace');
const started = performance.now();
const npmCli = [process.env.NPM_CLI, join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'),
  resolve(dirname(process.execPath), '../lib/node_modules/npm/bin/npm-cli.js'), '/usr/share/nodejs/npm/bin/npm-cli.js']
  .find((path) => path && existsSync(path));
assert(npmCli, 'Set NPM_CLI to the full path to npm-cli.js');

function run(command, args, cwd, exitCode = 0) {
  const start = performance.now();
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', timeout: 180_000 });
  if (result.error) throw result.error;
  assert.equal(result.status, exitCode, `${args.join(' ')}\n${result.stdout}\n${result.stderr}`);
  return { exitCode: result.status, ms: Math.round(performance.now() - start), stdout: result.stdout };
}

const node = (args, cwd = root, code = 0) => run(process.execPath, args, cwd, code);
const npm = (args, cwd = root) => node([npmCli, ...args], cwd);
const git = (args, cwd = source) => run('git', args, cwd).stdout.trim();
const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
assert.equal(git(['rev-parse', 'HEAD']), commit);
assert.equal(git(['status', '--porcelain', '--untracked-files=no']), '', 'Source tracked files must match the pinned checkout');

mkdirSync(join(root, 'runs'), { recursive: true });
const out = mkdtempSync(join(root, 'runs/package-boundary-'));
const compiled = join(out, 'compiled');
const compile = node(['node_modules/typescript/bin/tsc', '--module', 'commonjs', '--target', 'es2022', '--outDir', compiled, join(historical, 'index.ts')]);
const built = join(compiled, 'index.js');
const wrapper = "module.exports = require('./implementation.js').escapeHtml;\n";

function stage(role, repaired) {
  const dir = join(out, role);
  mkdirSync(dir);
  const manifest = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
  for (const name of ['package.json', ...manifest.files.filter((file) => file !== 'index.js')]) {
    copyFileSync(join(source, name), join(dir, name));
  }
  if (repaired) {
    copyFileSync(built, join(dir, 'implementation.js'));
    manifest.files.push('implementation.js');
    writeFileSync(join(dir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    writeFileSync(join(dir, 'index.js'), wrapper);
  } else {
    copyFileSync(built, join(dir, 'index.js'));
  }
  return dir;
}

function packAndConsume(role, packageDir, expectedExit) {
  const dest = join(out, `${role}-tarball`);
  const consumer = join(out, `${role}-consumer`);
  mkdirSync(dest);
  mkdirSync(consumer);
  // Anchor npm's project discovery here so it never installs the parent repo's dependencies.
  writeFileSync(join(consumer, 'package.json'), '{"name":"escape-html-consumer-pilot","private":true}\n');
  const pack = npm(['pack', '--offline', '--ignore-scripts', '--json', '--pack-destination', dest], packageDir);
  const [{ name, version, filename, files }] = JSON.parse(pack.stdout);
  assert.equal(name, 'escape-html');
  assert.equal(version, '1.0.3');
  const tarball = join(dest, filename);
  const install = npm(['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock', '--no-save', tarball], consumer);
  copyFileSync(join(here, 'consumer.cjs'), join(consumer, 'consumer.cjs'));
  const call = node(['consumer.cjs'], consumer, expectedExit);
  const cases = JSON.parse(call.stdout);
  const installed = join(consumer, 'node_modules/escape-html');
  return {
    pack: { exitCode: pack.exitCode, ms: pack.ms, name, version, filename, sha256: sha256(tarball), files: files.map(({ path }) => path) },
    install: { exitCode: install.exitCode, ms: install.ms },
    consumer: { exitCode: call.exitCode, ms: call.ms, cases },
    implementationSha256: sha256(join(installed, role === 'repaired' ? 'implementation.js' : 'index.js')),
  };
}

const upstream = packAndConsume('upstream', source, 0);
const candidate = packAndConsume('candidate', stage('candidate', false), 1);
const repaired = packAndConsume('repaired', stage('repaired', true), 0);
assert.equal(upstream.implementationSha256, sha256(join(source, 'index.js')));
assert.equal(candidate.implementationSha256, sha256(built));
assert.equal(repaired.implementationSha256, candidate.implementationSha256);
assert.deepEqual(candidate.consumer.cases.filter(({ matched }) => matched).map(({ id }) => id), ['package-identity', 'local-installed-entry']);
assert.deepEqual(repaired.consumer.cases, upstream.consumer.cases);
console.error('The upstream and repaired packages passed all consumer cases. The original port failed the CommonJS callable entry check.');

const rewaRun = node(['dist/rewa-cli.js', 'check', '--pair', 'javascript->typescript', '--unit', 'index.js#escapeHtml', '--repo', source,
  '--trace', trace, '--candidate', historical, '--runs-dir', out, '--run-id', 'function-check', '--json']);
const { status, counts, engine, toolchain } = JSON.parse(rewaRun.stdout);
assert.equal(status, 'passed');
assert.equal(counts.run, 135);
assert.equal(counts.passed, 135);
writeFileSync(join(out, 'rewa-check.json'), rewaRun.stdout);

const summary = {
  executedAt: new Date().toISOString(),
  upstreamSource: { url: 'https://github.com/component/escape-html', commit },
  historicalCandidate: { path: `${historical}/index.ts`, sha256: sha256(join(root, historical, 'index.ts')) },
  consumer: { path: 'examples/package-boundary/consumer.cjs', sha256: sha256(join(here, 'consumer.cjs')) },
  packageRepair: { wrapper, manifestFileAdded: 'implementation.js' },
  environment: { os: process.platform, arch: process.arch, node: process.version, npm: npm(['--version']).stdout.trim(), git: git(['--version']), rewaCheckoutHead: git(['rev-parse', 'HEAD'], root) },
  compile: { exitCode: compile.exitCode, ms: compile.ms },
  arms: { upstream, candidate, repaired },
  rewaFunction: { exitCode: rewaRun.exitCode, ms: rewaRun.ms, status, counts, engine, toolchain },
  costs: { modelCalls: 0, paidApiCalls: 0, billedUsd: 0 },
  elapsedMs: Math.round(performance.now() - started),
};
const summaryFile = join(out, 'summary.json');
writeFileSync(summaryFile, `${JSON.stringify(summary, null, 2)}\n`);
console.log(`Evidence written to ${relative(root, summaryFile)}`);
