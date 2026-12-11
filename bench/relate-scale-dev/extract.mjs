import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import ts from "typescript";

export const types = ["IMPORTS", "REEXPORTS", "CALLS"];
export const digest = (value) => createHash("sha256").update(value).digest("hex");
const packageRoots = ["pkgs/core/src", "pkgs/tz/src", "pkgs/utc/src"];
const dateCommit = "a9739fb3e5384a810e90d7376446f6d84ecc5029";
const zodVersion = "3.25.76";
const sourceFile = /\.(?:ts|mts|cts|js|mjs|cjs)$/;
const declaration = /\.d\.[cm]?ts$/;
const testFile = /(?:^|\/)(?:(?:__)?(?:tests?|benchmarks?|bench|fixtures?)(?:__)?\/)|(?:^|[./])(?:tests?|spec|bench)\.[cm]?[jt]s$/;
const readJson = (path) => JSON.parse(readFileSync(path));
const posixPath = (path) => path.split(sep).join("/");

function git(cwd, args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", timeout: 20_000 });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

export function corpora(root) {
  const date = join(root, "vendor/date-fns");
  assert.equal(git(date, ["rev-parse", "HEAD"]), dateCommit);
  assert.equal(git(date, ["status", "--porcelain", "--untracked-files=no"]), "");
  const dateFiles = git(date, ["ls-tree", "-r", "--name-only", dateCommit, "--", ...packageRoots]).split("\n");
  const zod = join(root, "node_modules/zod");
  const installed = readJson(join(zod, "package.json"));
  const locked = readJson(join(root, "package-lock.json")).packages["node_modules/zod"];
  assert.equal(installed.version, zodVersion);
  assert.equal(locked.version, zodVersion);
  const zodFiles = readdirSync(join(zod, "src"), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => posixPath(relative(zod, join(entry.parentPath, entry.name))));
  return [
    { name: "date-fns", root: date, pin: dateCommit, files: dateFiles, roots: packageRoots },
    { name: "zod", root: zod, pin: zodVersion, integrity: locked.integrity, files: zodFiles, roots: ["src"] },
  ];
}

const isText = (node) => node && ts.isStringLiteralLike(node);
const isCallable = (node) => node && (
  ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) ||
  ts.isFunctionExpression(node) || ts.isArrowFunction(node)
);

function typeOnly(node) {
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause;
    if (clause?.isTypeOnly) return true;
    const bindings = clause?.namedBindings;
    return !clause?.name && bindings && ts.isNamedImports(bindings) &&
      bindings.elements.length > 0 && bindings.elements.every((entry) => entry.isTypeOnly);
  }
  const clause = node.exportClause;
  return node.isTypeOnly || (clause && ts.isNamedExports(clause) &&
     clause.elements.length > 0 && clause.elements.every((entry) => entry.isTypeOnly));
}

export function extract(corpus) {
  const eligible = corpus.files.filter((file) => sourceFile.test(file)).sort();
  const files = eligible.filter((file) => !declaration.test(file) && !testFile.test(file));
  const chosen = new Set(files);
  const fileId = (file) => posixPath(relative(corpus.root, file));
  const paths = files.map((file) => join(corpus.root, file));
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowJs: true, noEmit: true, skipLibCheck: true, types: [],
  };
  const program = ts.createProgram(paths, options);
  const checker = program.getTypeChecker();
  const hash = createHash("sha256");
  const edges = new Map();
  const counts = {
    sourceCandidates: eligible.length,
    excludedDeclarations: eligible.filter((f) => declaration.test(f)).length,
    excludedTestOrBench: eligible.filter((f) => !declaration.test(f) && testFile.test(f)).length,
    typeOnlyImportsOrReexports: 0,
    importsOrReexportsOutsideScope: 0,
    unresolvedRelativeImportsOrReexports: 0,
    dynamicImportOrRequire: 0,
    callExpressions: 0,
    localResolvedCallExpressions: 0,
    outsideOrNonconcreteCallExpressions: 0,
  };

  function add(kind, from, to, node, sf) {
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    const key = JSON.stringify([kind, from, to]);
    if (!edges.has(key)) edges.set(key, { kind, from, to, lines: [] });
    edges.get(key).lines.push(line);
  }

  function moduleTarget(source, specifier) {
    const resolved = ts.resolveModuleName(specifier.text, source.fileName, options, ts.sys).resolvedModule;
    const target = resolved && fileId(resolved.resolvedFileName);
    if (chosen.has(target)) return target;

    if (!specifier.text.startsWith(".")) {
      counts.importsOrReexportsOutsideScope++;
      return undefined;
    }
    const absolute = resolve(dirname(source.fileName), specifier.text);
    const stem = absolute.replace(/\.[cm]?[jt]s$/, "");
    const fallback = [absolute, stem + ".ts", stem + ".js", join(stem, "index.ts"), join(stem, "index.js")]
      .map(fileId).find((candidate) => chosen.has(candidate));
    if (fallback) return fallback; // e.g. an adjacent .d.ts resolved ahead of the .js implementation.
    if (target || existsSync(absolute)) counts.importsOrReexportsOutsideScope++;
    else counts.unresolvedRelativeImportsOrReexports++;
    return undefined;
  }

  for (const [index, path] of paths.entries()) {
    const from = files[index];
    const sf = program.getSourceFile(path);
    assert(sf, "Source not loaded: " + from);
    hash.update(from + "\0").update(readFileSync(path)).update("\0");
    function visit(node) {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && isText(node.moduleSpecifier)) {
        if (typeOnly(node)) counts.typeOnlyImportsOrReexports++;
        else {
          const to = moduleTarget(sf, node.moduleSpecifier);
          if (to) add(ts.isImportDeclaration(node) ? "IMPORTS" : "REEXPORTS", from, to, node, sf);
        }
      }
      if (ts.isCallExpression(node)) {
        const callee = node.expression;
        if (callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === "require")) {
          counts.dynamicImportOrRequire++;
        } else {
          counts.callExpressions++;
          const signature = checker.getResolvedSignature(node)?.declaration;
          // A typed value such as Zod's exported const parse has a function-type
          // signature. The source relationship leads to the initialized binding.
          const symbol = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(callee) ? callee.name : callee);
          const binding = symbol && (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol).valueDeclaration;
          const callable = binding && ts.isVariableDeclaration(binding) && binding.initializer && signature
            ? binding : isCallable(signature) ? signature : undefined;
          const to = callable && fileId(callable.getSourceFile().fileName);
          if (to === from) counts.localResolvedCallExpressions++;
          else if (chosen.has(to)) add("CALLS", from, to, node, sf);
          else counts.outsideOrNonconcreteCallExpressions++;
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
  }
  const relations = [...edges.values()];
  return {
    name: corpus.name, pin: corpus.pin, integrity: corpus.integrity, roots: corpus.roots,
    typescript: ts.version, inputSha256: hash.digest("hex"), modules: files, relations,
    coverage: counts,
    edgeCounts: Object.fromEntries(types.map((kind) => [kind, relations.filter((e) => e.kind === kind).length])),
    siteCounts: Object.fromEntries(types.map((kind) => [
      kind, relations.filter((e) => e.kind === kind).reduce((n, e) => n + e.lines.length, 0),
    ])),
  };
}
