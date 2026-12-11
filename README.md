<div align="center">

<img src="docs/assets/readme/logo.png" alt="REWA pixel mark in pink and purple on a dark rounded tile" width="200">

# REWA: rewrite the code, keep the behavior

**Give your coding agent a failing input it can replay before you accept a rewrite.**

REWA replays the original program’s behavior against the port. Open the Relate store to follow a caller to the exact trace and wrong answer.<br />In the date-fns example, one missing date changes the verdict.

[![GitHub stars](https://img.shields.io/github/stars/ducvuathuduc/twinport?style=flat-square&logo=github)](https://github.com/ducvuathuduc/twinport)
[![npm version](https://img.shields.io/npm/v/twinport?style=flat-square&label=npm)](#get-started)
[![MIT license](https://img.shields.io/badge/license-MIT-bb9cff?style=flat-square)](LICENSE)
[![Tests](https://img.shields.io/badge/tests-1532%20passing-2E7D32?style=flat-square)](CONTRIBUTING.md)

<a href="#get-started"><img alt="Get started" src="https://img.shields.io/badge/Get%20started-ff80d9?style=for-the-badge" height="40"></a> <a href="https://preview.twinport.pages.dev/"><img alt="Docs" src="https://img.shields.io/badge/Docs-bb9cff?style=for-the-badge" height="40"></a> <a href="docs/evidence/bench/benchmark-table.md"><img alt="Benchmark" src="https://img.shields.io/badge/Benchmark-16151c?style=for-the-badge" height="40"></a>

<br />

<img src="docs/assets/readme/hero.png" alt="Two windows on a pink and blue background. Left, a coding agent asked to port date-fns isValid to Go answers that the port was blocked: it passes 5 of 5 of its own Go tests, but 10 of 118 replayed cases differ, and for 1e21 the TypeScript original returns false while the Go port returns true. Right, the gate output: verdict failed, 10 divergences, exit code 1." width="1000" />

<sub>The Twinport gate, which REWA builds on, checking a Go port of date-fns <code>isValid</code>. Output from run <code>cli-20261209-013720-5ba510</code>.</sub>

</div>

## What REWA does

REWA is for the person who hands a rewrite to a coding agent and has to sign off on it. It covers two jobs:

- **Port**: move code to another language and keep what callers observe.
- **Upgrade**: move to a newer language, runtime or framework version, and allow only the changes the owner approved.

Your agent writes and fixes the code. REWA records what the original returns, throws and prints, replays those cases against the rewrite, and hands back the smallest failing case with the command that reproduces it. The check runs on your computer with no model call.

The bug REWA exists for: a port that passes the tests written with it and still answers differently. A Go port of date-fns `isValid` passed 5<!--@gif-run-mxendsfx-d594f5-tests-passed-->/5<!--@gif-run-mxendsfx-d594f5-tests-total--> of its own tests. Replaying 118<!--@legacy-port-caught-replayed--> recorded cases found 10<!--@legacy-port-caught-divergences--> wrong answers. The fixed port then passed all 118 and still failed on the date 0001-01-01. The walkthrough below reproduces both results.

REWA is built on Twinport, the record, replay and gate engine in this repository. The REWA CLI runs the existing replay commands from this checkout. The REWA contract, receipt and graph commands are being built and are listed under [Roadmap](#roadmap).

## Get started

You need [Node.js](https://nodejs.org/) 22 or later, Git, and Go 1.23 or later on your `PATH` (or set `GO_BIN`). The commands are PowerShell and were run on Windows 11 with Node 22.23.5 and Go 1.27.4. No API key is needed.

From the root of this REWA checkout, build the CLI and fetch the source revision used in the reports:

```powershell
npm.cmd ci
npm.cmd run build
node dist/rewa-cli.js --help
git clone https://github.com/date-fns/date-fns.git vendor/date-fns
git -C vendor/date-fns checkout --detach a9739fb3e5384a810e90d7376446f6d84ecc5029
```

### See a port fail on `1e21`

Set up the shared flags, then gate the old Go port and the fixed one against the same recorded trace:

```powershell
$out = Join-Path ([IO.Path]::GetTempPath()) ("rewa-" + [guid]::NewGuid())
$case = 'docs/evidence/pairs/ts-go/isValid/legacy-port-caught'
$trace = (Get-ChildItem $case -Filter '*.trace').FullName
$flags = @('--pair','typescript->go','--unit','pkgs/core/src/isValid/index.ts#isValid','--repo','vendor/date-fns','--runs-dir',$out,'--approve')
node dist/rewa-cli.js gate @flags --budget 100 --trace $trace --port-dir "$case/port"
node dist/rewa-cli.js gate @flags --budget 100 --trace $trace --port-dir docs/evidence/demo-video/cli-20261209-103206-0723bd/output/port
```

The first gate exits 1 with 10 divergences, such as `1e21`, where TypeScript returns `false` and Go returns `true`. The second exits 0 at verdict `parity` on all 118 cases.

### See the fixed port fail on 0001-01-01

Add one valid date to the recorded inputs, record the original again, and gate the fixed port:

```powershell
$fixture = Join-Path $out 'extended.fixture.jsonl'
Get-Content docs/evidence/pairs/ts-go/isValid/real-inputs.fixture.jsonl | Set-Content $fixture
Add-Content $fixture '{"origin":"real","args":[{"t":"datetime","v":{"ms":"-62135596800000"}}]}'
node dist/rewa-cli.js record @flags --budget 0 --fixture $fixture
$rec = Get-ChildItem $out -Directory | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
$extended = (Get-ChildItem $rec.FullName -Recurse -Filter '*.trace').FullName
node dist/rewa-cli.js gate @flags --budget 0 --trace $extended --port-dir docs/evidence/demo-video/cli-20261209-103206-0723bd/output/port
```

`record` prints digest `796b3541…` and 5 real plus 22 generated cases. The gate exits 1 with 1 divergence: Go reads 0001-01-01 as the zero `time.Time`, and the port rejects it.

### Open the Relate store

The connected evidence lives in one Relate file. Install the Relate Node binding in a scratch folder and read the store from a new process:

```powershell
$scratch = Join-Path ([IO.Path]::GetTempPath()) ("relate-rewa-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $scratch | Out-Null
npm.cmd install --prefix $scratch --ignore-scripts --no-audit --no-fund @relate/relate@1.6.0
$env:NODE_PATH = Join-Path $scratch 'node_modules'
node docs/rewe-research/relate-smoke.cjs read docs/rewe-research/impact.rl
```

It prints the Cypher query and two rows: the fixed port at `parity` with 0 divergences, and the old port at `failed` with `1e21`, `false`, `true`. [How REWA uses Relate](#how-rewa-uses-relate) explains the graph.

To connect your agent, register the MCP server built in this checkout. The existing Claude and Codex plugin installers still use their published Twinport IDs. Replace `<repo>` with the absolute checkout path:

```bash
claude plugin marketplace add "<repo>" && claude plugin install twinport@twinport
codex plugin marketplace add "<repo>" && codex plugin add twinport@twinport
claude mcp add rewa -- node "<repo>/dist/mcp/main.js"
```

The [install guide](https://preview.twinport.pages.dev/docs/install/) has the steps for Cursor and links the recorded install transcripts.

## Showcases

Each card links the trace, report or store behind it.

### date-fns isValid: catch a Go port that passed its own tests

<a href="docs/evidence/pairs/ts-go/isValid/legacy-port-caught/README.md"><img src="docs/assets/readme/caught.png" alt="Left, go test output for a Go port of isValid: 5 of 5 of its own tests pass. Right, the gate on the same port: 118 cases replayed, 10 divergences, each a large float where the original returns false and the port returns true." width="800" /></a>

The Go port passed all 5 Go tests written with it. The gate replayed 118 cases and blocked it over 10 wrong answers, all timestamps outside the JavaScript date range. [Read the case study](docs/evidence/pairs/ts-go/isValid/legacy-port-caught/README.md)

### date-fns isValid: a port at parity still misses year 1

<a href="docs/evidence/pairs/ts-go/isValid/README.md"><img src="docs/assets/readme/isvalid-parity.png" alt="Left, the agent reports that StepFun step-5 wrote the Go port in one LLM call and found 0 divergences in 126 cases; the port checks that a timestamp is within 8640000000000000. Right, the gate output: verdict parity, 126 case runs replayed with zero divergences." width="800" /></a>

This port reached parity on its 126 recorded cases. Recording one more valid date, 0001-01-01T00:00:00Z, made the gate fail on it, because the port treats the zero time as invalid. A pass covers the recorded cases only, so REWA contracts name each required case set. [Read the case study](docs/evidence/pairs/ts-go/isValid/README.md) and the [year 1 result](docs/rewe-research/year-0001.parity.json).

### Relate store: from the caller format to the failing case

<a href="docs/assets/readme/relate-path.svg"><img src="docs/assets/readme/relate-path.svg" alt="A terminal reading the Relate store read-only in a new process. For caller format, callee isValid at format/index.ts line 370, the corrected port is at parity with 0 of 118 divergences, and the legacy port failed with 10 of 118, including 1e21 where the source returns false and the target true." width="800" /></a>

The store links the public caller `format` to `isValid`, its two Go ports, their gates, the trace and the failing cases. `format` normalizes its input and throws `RangeError` when `isValid` is false. The trace holds only `isValid` answers, so the caller's exception still needs its own check. [Read the case study](docs/evidence/pairs/ts-go/isValid/legacy-port-caught/README.md)

### Benchmark: Codex with and without Twinport

<a href="docs/evidence/bench/benchmark-table.md"><img src="docs/assets/readme/benchmark.png" alt="Bar chart for 12 held-out tasks. Codex with Twinport reached parity on 7 of 12 runs, Codex alone on 4 of 12. The final ports still had 610 divergent observations with Twinport and 1191 without." width="800" /></a>

Codex ran 12<!--@benchmark.toolkit.total.n--> held-out functions once alone and once with Twinport. With Twinport it reached parity on 7<!--@benchmark.toolkit.total.parity-count--> against 4<!--@benchmark.baseline.total.parity-count-->, at 79.5% more estimated cost. Only 3 tasks differ between the arms, so this is no proof of an advantage (exact McNemar p = 0.25). Most of the 610<!--@benchmark.toolkit.total.escaped-divergences--> divergent observations (against 1191<!--@benchmark.baseline.total.escaped-divergences-->) involve an invocation failure or a numeric tag. Whether either breaks a caller depends on the contract. [Read the case study](docs/evidence/bench/benchmark-table.md)

## How REWA works

1. **A contract names what must not change.** Each required behavior gets an ID, the inputs it covers and where its expected answers come from.
2. **Your agent writes the rewrite.** REWA never generates the code in this mode.
3. **REWA checks the candidate.** It replays and fuzzes the recorded cases, sorts each difference into a wrong answer, a call it could not make or a rule gap, and returns one small case per cause.
4. **Your CI accepts only a valid receipt.** The receipt holds the digests of the source, candidate, contract and evidence, so changing one byte makes it stale.

Today the agent can write the port and run REWA’s recorder and gate. Contract-aware classification and independently verified receipts are on the [Roadmap](#roadmap).

## How REWA uses Relate

- **Mode**: single file, `docs/rewe-research/impact.rl` (40,960 bytes, opened read-only).
- **Why this mode**: a judge or a CI job can copy one file, reopen it from a new process and run the same Cypher. Nothing runs as a server.
- **What the graph models**: `SourceUnit` nodes linked by `CALLS` (static, with commit, file and line), `PORTED_AS` to each port, `CHECKED_BY` to each gate, `REPLAYED` to the trace and `FOUND` to each counterexample.
- **Where the data lives**: the store and its builder `docs/rewe-research/relate-smoke.cjs`, which checks the SHA-256 of every input file before it writes.

The store answers "which gate, trace and counterexample sit behind this caller" in one query. A flat lookup over the same pinned source and report JSON gives the same 612 bytes on this example:

```powershell
node docs/rewe-research/relate-smoke.cjs compare docs/rewe-research/impact.rl
```

So REWA claims no retrieval gain from the graph yet. A blind test with aliases, several callers and stale revisions decides whether the graph becomes the default lookup.

## What you can rewrite

REWA’s current replay engine checks single-process, deterministic functions in four language pairs. In the historical Twinport runs with StepFun step-5, the engine recorded parity for 13<!--@live-pairs-total-parity--> of 14<!--@live-pairs-total-attempted--> units.

| Language pair | Example | Units at parity |
|---|---|---|
| TypeScript to Go | [date-fns `isValid`](docs/evidence/pairs/ts-go/isValid/README.md) | 4<!--@live-pairs-ts-go-parity-->/4<!--@live-pairs-ts-go-attempted--> |
| Python to Go | [inflection `dasherize`](docs/evidence/pairs/py-go/dasherize/README.md) | 3<!--@live-pairs-py-go-parity-->/3<!--@live-pairs-py-go-attempted--> |
| JavaScript to TypeScript | [escape-html `escapeHtml`](docs/evidence/pairs/js-ts/escapeHtml/README.md) | 3<!--@live-pairs-js-ts-parity-->/3<!--@live-pairs-js-ts-attempted--> |
| Python to TypeScript | [inflection `humanize`](docs/evidence/pairs/py-ts/humanize/README.md) | 3<!--@live-pairs-py-ts-parity-->/4<!--@live-pairs-py-ts-attempted--> |

| Scope | State |
|---|---|
| One function, record, replay, fuzz and gate | Runs today |
| Contract with required behaviors, three results (passed, failed, incomplete) and receipts | Roadmap |
| Module with state, CLI with file effects, service with transactions and events | Roadmap |
| Upgrades with owner-approved changes, such as Java 9 to 23 | Roadmap |

A new language pair joins when its adapters pass a probe suite: source against source matches, and every planted wrong port is caught.

## Also in the box

- **A command-line tool.** `rewa record`, `gate`, `port` and `audit verify` run each step on its own.
- **An MCP server.** `rewa-mcp` exposes the existing server and gives any MCP client the same steps as 9<!--@mcp-tools-count--> tools ([tool list](docs/evidence/mcp/tools-list-2026-12-09.json)).
- **Plugins for Claude Code, Codex and Cursor.** They ship 37<!--@homepage-catalog-skills--> Skills and 6<!--@homepage-catalog-subagents--> Subagents. REWA plans to cut these to three Skills.
- **A benchmark harness.** It runs an agent on a [task set](bench/task-set.json) with and without the toolkit and scores the final ports on held-out cases.

## Roadmap

The deadline slice adds these commands, in this order:

- `rewa check --contract <file> --candidate <dir>`: checks every required behavior of a contract on a known symbol, without scanning the repository first.
- `rewa verify --receipt <file>`: checks the bound digests, rejects stale evidence and independently replays required checks before accepting a pass.
- `rewa graph next --caller <id>`: ranks the open behaviors reachable from a caller and prints the case to replay first.
- A committed example in `examples/date-fns-isvalid/` with the contract, both ports, both traces and the store.

After that: MCP tools that return the exact command line when the transport fails, three Skills, `rewa setup` with a dry run and backups, `rewa doctor`, module, CLI and service checks, and upgrade mode. A preregistered benchmark on 100 independent repositories comes last, with its rules fixed before the first scored run. The [design](.kiro/specs/rewa/design.md) has every decision and the [task plan](.kiro/specs/rewa/tasks.md) has the order.

## Questions

The recorder, replay and gate can run locally without a provider key on the bundled example. `rewa port` is the one command that calls a model: it sends the unit's source to StepFun `step-5` when `STEPFUN_API_KEY` is set, and to Superlinked SIE when `SIE_API_KEY` is set. Set keys in your shell or in the ignored `.env` file. The [parity engine](https://preview.twinport.pages.dev/docs/parity-engine/) and [safety](https://preview.twinport.pages.dev/docs/safety/) pages explain why a port is blocked. Ask anything else in [GitHub issues](https://github.com/ducvuathuduc/twinport/issues).

## Documentation

- [Design](.kiro/specs/rewa/design.md): facts checked, research, architecture, contract and receipt formats, the Relate graph and the benchmark protocol.
- [Requirements](.kiro/specs/rewa/requirements.md) and [tasks](.kiro/specs/rewa/tasks.md).
- [Install](https://preview.twinport.pages.dev/docs/install/), [language pairs](https://preview.twinport.pages.dev/docs/language-pairs/), [parity engine](https://preview.twinport.pages.dev/docs/parity-engine/) and [benchmark](https://preview.twinport.pages.dev/docs/benchmark/) for the Twinport engine.

Report vulnerabilities through [SECURITY.md](SECURITY.md).

## Community

- **[GitHub issues](https://github.com/ducvuathuduc/twinport/issues)**: report a bug, or ask for a language pair.
- **[Pull requests](https://github.com/ducvuathuduc/twinport/pulls)**: share a rewrite you checked, with its report.

## Contributing

[Open an issue](https://github.com/ducvuathuduc/twinport/issues) or [send a pull request](https://github.com/ducvuathuduc/twinport/pulls). See [CONTRIBUTING.md](CONTRIBUTING.md) for the rules on published numbers and the [Code of Conduct](CODE_OF_CONDUCT.md). You need Node.js 22 or later.

```bash
npm ci
npm run build && npm run build:scripts
npm run checks           # typecheck, tests, secret scan, README, evidence and catalog checks
```

## License

[MIT](LICENSE)

Relate, Neo4j, date-fns, escape-html, inflection, Superlinked, StepFun, Go, Claude Code, Codex and Cursor are names of their owners. They appear here only to describe what REWA uses or supports. This project is not affiliated with or endorsed by any of them.
