<div align="center">

<img src="docs/assets/readme/logo.png" alt="REWA pixel mark in pink and purple on a dark rounded tile" width="200">

# REWA: rewrite the code, keep the behavior

**Give your coding agent a failing input it can replay before you accept a rewrite.**

REWA checks a port against a behavior contract and writes a receipt that one changed byte invalidates.<br />A Relate store links each public caller to the trace, the failing case and the check that is still missing.

[![GitHub stars](https://img.shields.io/github/stars/ducvuathuduc/twinport?style=flat-square&logo=github)](https://github.com/ducvuathuduc/twinport)
[![Node.js runtime](https://img.shields.io/badge/node-22%2B-417346?style=flat-square)](#setup-and-run)
[![MIT license](https://img.shields.io/badge/license-MIT-bb9cff?style=flat-square)](LICENSE)
[![Tests](https://img.shields.io/badge/tests-1624%20passing-2E7D32?style=flat-square)](CONTRIBUTING.md)

<a href="#get-started"><img alt="Get started" src="https://img.shields.io/badge/Get%20started-ff80d9?style=for-the-badge" height="40"></a> <a href="examples/date-fns-isvalid/README.md"><img alt="Docs" src="https://img.shields.io/badge/Docs-bb9cff?style=for-the-badge" height="40"></a> <a href="docs/evidence/bench/benchmark-table.md"><img alt="Benchmark" src="https://img.shields.io/badge/Benchmark-16151c?style=for-the-badge" height="40"></a>

<br />

<img src="docs/assets/readme/hero.png" alt="Two windows on a pink and blue background. Left, a coding agent asked to port date-fns isValid to Go answers that the port was blocked: it passes 5 of 5 of its own Go tests, but 10 of 118 replayed cases differ, and for 1e21 the TypeScript original returns false while the Go port returns true. Right, the gate output: verdict failed, 10 divergences, exit code 1." width="1000" />

<sub>The Twinport gate, the engine REWA builds on, checking a Go port of date-fns <code>isValid</code>. Output from Twinport run <code>cli-20261209-013720-5ba510</code>.</sub>

</div>

## Use case

You are reviewing a migration. The port builds and its tests pass. Can an existing caller still use it the same way?

REWA is for the person who hands a rewrite to a coding agent and has to sign off on it. It answers three questions about a TypeScript to Go port: which caller still needs a test, what failed on this candidate, and whether CI should accept this exact revision.

- **`rewa check`** runs every required behavior of a contract on the candidate and prints the status, one failing case per group and the command that replays it.
- **`rewa verify`** recomputes the digests of the contract, source, candidate, traces and toolchain, then reruns the required checks itself before it accepts a pass.
- **`rewa graph next`** opens the committed Relate store read-only and ranks the open behaviors reachable from a caller, with the case to replay first.

The bug REWA exists for: a port that passes the tests written with it and still answers differently. A Go port of date-fns `isValid` passed 5<!--@gif-run-mxendsfx-d594f5-tests-passed-->/5<!--@gif-run-mxendsfx-d594f5-tests-total--> of its own tests and failed 10 of 118 cases of `range.trace`. The corrected port matched 118 of 118 on `range.trace` and 26 of 27 on `year-0001.trace`: it rejects the valid date 0001-01-01. The two traces overlap. A hand edit of that port matches 118 of 118 and 27 of 27, and the contract is still incomplete, because the public caller `format` throws an exception no trace records yet.

Today REWA checks one TypeScript to Go function contract, the date-fns example in [`examples/date-fns-isvalid`](examples/date-fns-isvalid/README.md). Whole projects, other language pairs under the contract and platform upgrades are on the [Roadmap](#roadmap). REWA reuses the Twinport record, replay and gate engine in this repository.

## How it uses Relate

- **Mode:** single file, embedded in-process through the npm package `@relate/relate` 1.6.0 (no server, no account).
- **Why this mode:** the store is one small file committed next to the code it describes ([`examples/date-fns-isvalid/rewa.rl`](examples/date-fns-isvalid/rewa.rl), 84 KB), so a judge reopens exactly the reviewed snapshot read-only, and `git diff` shows when the evidence changed. In-memory would vanish when the CLI exits; a directory store adds nothing for one reviewer.
- **What the graph models:** `SourceUnit` nodes joined by `CALLS` edges (call sites with file and line, current or historical, static or seeded), `Obligation` nodes that `COVERS` a unit, `Port` nodes `CHECKED_BY` a `ParityGate`, and the `Witness` (failing input, expected and actual output, trace line) each gate `FOUND`. `graph next` walks up to three `CALLS` hops from a public caller to every obligation it depends on and ranks what to replay or test first.

REWA opens a **single-file embedded Relate database**. Start with a public caller such as `format`. Follow its call to `isValid`, the Go port, the gate that checked it and the failing input. The graph returns two actions: replay the failing case and test the caller’s exception. The exception stays open until a caller-level oracle exists.

The single file travels with the code, so a judge can reopen exactly the reviewed snapshot, inspect its provenance and run Cypher locally without a database server.

![From caller to replay and missing caller check](docs/assets/readme/caller-evidence.svg)

## Where the data lives

The persistent store is [examples/date-fns-isvalid/rewa.rl](examples/date-fns-isvalid/rewa.rl). Its [flat JSON counterpart](examples/date-fns-isvalid/rewa.flat.json), [contract](examples/date-fns-isvalid/rewa.contract.json) and [range trace](examples/date-fns-isvalid/range.trace) sit beside it.

<a id="get-started"></a>

## Setup and run

### Connect a coding agent

With Node.js 22+ and your agent CLI installed, run **one** command for your host (macOS/Linux first, then Windows PowerShell). The agent starts the MCP server through npx using the prebuilt npm tarball from this GitHub release. No clone or global npm installation is needed.

**Codex**

```bash
codex mcp add rewa -- npx --yes --package=https://github.com/ducvuathuduc/twinport/releases/download/rewa-relate-2026/rewa-agent-4b39780.tgz rewa-mcp
```

```powershell
codex.cmd mcp add rewa -- cmd.exe /d /c npx --yes --package=https://github.com/ducvuathuduc/twinport/releases/download/rewa-relate-2026/rewa-agent-4b39780.tgz rewa-mcp
```

**Claude Code** (run inside your project)

```bash
claude mcp add --scope local rewa -- npx --yes --package=https://github.com/ducvuathuduc/twinport/releases/download/rewa-relate-2026/rewa-agent-4b39780.tgz rewa-mcp
```

```powershell
claude.cmd mcp add --scope local rewa -- cmd.exe /d /c npx --yes --package=https://github.com/ducvuathuduc/twinport/releases/download/rewa-relate-2026/rewa-agent-4b39780.tgz rewa-mcp
```

Open a new agent session and ask: **“Use REWA’s list_pairs tool and show the supported migration pairs.”** The server exposes nine parity tools. Write approval is off by default. The contract and Relate graph walkthrough below uses the CLI.

### Reproduce the judge walkthrough

[Open the illustrated quickstart](https://rewa-judge.twinport.pages.dev/) · [Watch the 65-second walkthrough](https://github.com/ducvuathuduc/twinport/releases/download/rewa-relate-2026/rewa-judge.mp4) or run the checks yourself.

You need [Node.js](https://nodejs.org/) 22 or later, Git, and Go 1.23 or later on your `PATH` (or set `GO_BIN`). No API key and no model call. Run one line from a folder that does not already contain a directory named `rewa`:

macOS or Linux (bash or zsh):

```bash
git clone --single-branch --branch feat/rewa-release https://github.com/ducvuathuduc/twinport.git rewa && cd rewa && npm ci && npm run rewa:demo
```

Windows (PowerShell 7):

```powershell
git clone --single-branch --branch feat/rewa-release https://github.com/ducvuathuduc/twinport.git rewa && npm.cmd --prefix ./rewa ci && npm.cmd --prefix ./rewa run rewa:demo
```

No Go yet? The demo still runs the Relate part (step 1) and the receipt checks, and tells you which steps it skipped. Install Go with `brew install go` (macOS) or from [go.dev/dl](https://go.dev/dl/) to run all 8 steps.

`npm run rewa:demo` builds the CLI, clones date-fns into `vendor/date-fns` at `a9739fb`, then runs 8 steps as separate processes and checks what they printed. Each step prints its command, the expected and actual exit code and the file it wrote, and the script stops on an unexpected exit. Everything goes to a new `runs/demo-<time>/` folder with a `manifest.json`. From a clean clone of the release commit `394d050` on Windows 11 (Node 22.23.5, Go 1.27.4, warm npm and Go caches, cloned from the local repository), `npm ci` took 6.8 s and the first `rewa:demo`, with the build and the date-fns clone, took 57.7 s. Five more runs took 43.8 to 45.6 s (median 44.8 s). In those, `graph next` took a median 0.42 s and printed 2,480 bytes, the first Witness on the corrected port took 9.7 s, and `verify` took 0.46 s. Every run also passed the script's 12 content checks on the witness, counts, replay, caller gap and stale receipt. [Timing log](docs/evidence/rewa/clean-clone-394d050.json). An earlier run at `e5ff6c3` is in [clean-clone-2026-12-11.json](docs/evidence/rewa/clean-clone-2026-12-11.json).

| Step | Command | Exit |
|---|---|---|
| 1 | `graph next --caller format`: ISVALID-YEAR1-001 failed first, FORMAT-THROW-001 incomplete second | 0 |
| 2 | `check` on the legacy port: ISVALID-RANGE-001 failed, 10/118 | 1 |
| 3 | `check` on the corrected port: RANGE passed, YEAR1 failed at 0001-01-01 | 1 |
| 4 | the printed replay command, unchanged: the same Witness | 1 |
| 5 | `check --only ISVALID-RANGE-001,ISVALID-YEAR1-001` on the hand-edited repair | 0 |
| 6 | `check` on the repair against the whole contract: FORMAT-THROW-001 has no Oracle | 3 |
| 7 | `verify` of the step 5 receipt against the whole contract | 3 |
| 8 | `verify` of the same receipt after a one-byte edit of a scratch copy | 4 |

Exit codes: passed is 0, failed 1, a usage or input error 2, incomplete 3 and an invalid receipt 4.

### Run each step yourself

After the demo has built the CLI and cloned date-fns, every step runs on its own. Try your own candidate by copying a port and editing it:

```bash
node dist/rewa-cli.js graph next --caller format
node dist/rewa-cli.js check --contract examples/date-fns-isvalid/rewa.contract.json --candidate examples/date-fns-isvalid/ports/corrected
cp -R examples/date-fns-isvalid/ports/corrected my-port   # PowerShell: Copy-Item -Recurse ...
node dist/rewa-cli.js check --contract examples/date-fns-isvalid/rewa.contract.json --candidate my-port --only ISVALID-YEAR1-001
node dist/rewa-cli.js graph next --caller format --candidate my-port
```

A candidate the store has not seen gets status `unchecked` for every behavior, with the historical Witnesses of the stored ports proposed for replay. `check --json` prints one `rewa.check/1` document, and `rewa evidence show <evidence-id> --page 2` pages through the cases of a group. A receipt is written next to each check in `runs/<run>/receipt.json`:

```bash
node dist/rewa-cli.js verify --receipt runs/<run>/receipt.json --contract examples/date-fns-isvalid/rewa.contract.json --candidate my-port
```

### Explore the Relate store

[`examples/date-fns-isvalid/rewa.rl`](examples/date-fns-isvalid/rewa.rl) holds the facts behind every answer. `graph next` prints the Cypher it ran with its parameters, and `graph query` runs your own Cypher on a read-only connection:

```bash
node dist/rewa-cli.js graph next --caller lightFormat
node dist/rewa-cli.js graph next --caller intlFormat
node dist/rewa-cli.js graph next --caller formatISO --history
node dist/rewa-cli.js graph next --caller format --port legacy
node dist/rewa-cli.js graph query --cypher "MATCH (a:SourceUnit)-[c:CALLS]->(b:SourceUnit) RETURN a.id AS caller, c.kind AS kind, c.file AS file, c.line AS line, c.current AS current, c.seeded AS seeded ORDER BY caller"
```

`lightFormat` calls `isValid` and has no behavior of its own in the contract, so the answer names that gap. The `intlFormat` edge is a seeded control from name matching, and its answers are marked unverified. The `formatISO` edge is a seeded stale edge from an older revision: it answers only with `--history`.

### Connect your agent

The plugins and the MCP server still install under their published Twinport IDs, so existing installs keep working. Replace `<repo>` with the absolute checkout path:

```bash
claude plugin marketplace add "<repo>" && claude plugin install twinport@twinport
codex plugin marketplace add "<repo>" && codex plugin add twinport@twinport
claude mcp add rewa -- node "<repo>/dist/mcp/main.js"
```

| Name today | Same thing under REWA |
|---|---|
| `twinport` CLI (npm package `twinport` 0.1.0) | `rewa`, with the REWA commands `check`, `verify`, `evidence show` and `graph` added. Every `twinport` command works unchanged under both names |
| `twinport-mcp` | `rewa-mcp`, the same server |
| plugin `twinport@twinport` | unchanged until a REWA package is published |

## Showcases

![Function and package-consumer results for escape-html](docs/assets/readme/package-consumer.svg)

In a separate JavaScript-to-TypeScript pilot, the function passed all recorded cases. Installing the package exposed a broken CommonJS export. A one-line wrapper restored direct calls while preserving the compiled implementation bytes. The installation checks used an independent consumer. [Reproduce the pilot](examples/package-boundary/README.md) · [Recorded measurements](examples/package-boundary/evidence.json)

Each card links the trace, report or store behind it.

### date-fns isValid: catch a Go port that passed its own tests

<a href="docs/evidence/pairs/ts-go/isValid/legacy-port-caught/README.md"><img src="docs/assets/readme/caught.png" alt="Left, go test output for a Go port of isValid: 5 of 5 of its own tests pass. Right, the gate on the same port: 118 cases replayed, 10 divergences, each a large float where the original returns false and the port returns true." width="800" /></a>

The Go port passed all 5 Go tests written with it. Replaying the 118 cases of `range.trace` found 10 wrong answers, all timestamps outside the JavaScript date range. `rewa check` reports them as one group under ISVALID-RANGE-001. [Read the case study](docs/evidence/pairs/ts-go/isValid/legacy-port-caught/README.md)

### date-fns isValid: a port that matched one trace still misses year 1

<a href="examples/date-fns-isvalid/README.md"><img src="docs/assets/readme/isvalid-parity.png" alt="Left, the agent reports that StepFun step-5 wrote the Go port in one LLM call and found 0 divergences in 126 cases; the port checks that a timestamp is within 8640000000000000. Right, the gate output: verdict parity, 126 case runs replayed with zero divergences." width="800" /></a>

The corrected port matched 118 of 118 cases on `range.trace`. On `year-0001.trace` it matched 26 of 27: Go decodes 0001-01-01 to the zero `time.Time`, and the port's `IsZero` guard rejects it. The contract keeps the two traces as separate behaviors, so a pass on one never stands for the other. The image shows an earlier Twinport port of the same function. [Read the case study](examples/date-fns-isvalid/README.md)

### Relate store: from the caller format to the failing case

<a href="docs/assets/readme/relate-path.svg"><img src="docs/assets/readme/relate-path.svg" alt="A terminal reading the Relate store read-only in a new process. For caller format, callee isValid at format/index.ts line 370, the corrected port is at parity with 0 of 118 divergences, and the legacy port failed with 10 of 118, including 1e21 where the source returns false and the target true." width="800" /></a>

`graph next --caller format` follows the static call at `format/index.ts:370` to `isValid`, returns the year 0001 Witness to replay on the corrected port, and names the caller's own `RangeError` as a behavior with no Oracle yet. The image shows the earlier research store; the example store adds the contract, its behaviors and the receipts. [Read the case study](examples/date-fns-isvalid/README.md)

### Benchmark: Codex with and without Twinport

<a href="docs/evidence/bench/benchmark-table.md"><img src="docs/assets/readme/benchmark.png" alt="Bar chart for 12 held-out tasks. Codex with Twinport reached parity on 7 of 12 runs, Codex alone on 4 of 12. The final ports still had 610 divergent observations with Twinport and 1191 without." width="800" /></a>

Codex ran 12<!--@benchmark.toolkit.total.n--> held-out functions once alone and once with Twinport. With Twinport it reached parity on 7<!--@benchmark.toolkit.total.parity-count--> against 4<!--@benchmark.baseline.total.parity-count-->, at 79.5% more estimated cost. Only 3 tasks differ between the arms, so this is no proof of an advantage (exact McNemar p = 0.25). The 610<!--@benchmark.toolkit.total.escaped-divergences--> divergent observations (against 1191<!--@benchmark.baseline.total.escaped-divergences-->) cover 295 distinct task and argument pairs, most of them invocation failures or numeric tags. Whether either breaks a caller depends on the contract. This benchmark measured Twinport, not REWA. [Read the case study](docs/evidence/bench/benchmark-table.md)

## How REWA works

1. **A contract names what must not change.** Each required behavior gets an ID, the inputs it covers and the trace its expected answers come from. A behavior without a trace stays `incomplete`, never `passed`.
2. **Your agent writes the rewrite.** REWA never generates the code in this mode.
3. **REWA checks the candidate.** It replays each trace on the candidate, sorts every difference into a wrong answer, a call it could not make, a type tag or an error mapping, and returns one case per group with its replay command. A type difference is excused only when the numbers are equal and the policy hides the tag, and a contract whose exclusions cover every input is `incomplete`. Both were false passes before `0155971`; [two CLI regression tests](tests/rewa/false-pass.regression.test.ts) keep them out.
4. **Your CI accepts only a verified receipt.** `rewa verify` recomputes every digest from its own inputs and reruns the required checks before it returns 0, so a receipt from an edited or older candidate exits 4.

## Explore the graph

- **Mode**: embedded, single file, [`examples/date-fns-isvalid/rewa.rl`](examples/date-fns-isvalid/rewa.rl) through the `@relate/relate` 1.6.0 Node binding. Every query opens it read-only from a new process.
- **Why this mode**: a judge or a CI job can copy one file, reopen it and rerun the printed Cypher. Nothing runs as a server.
- **What the graph models**: `SourceUnit` nodes linked by `CALLS` edges with kind (static, inferred), commit, extractor, file, line and `current`. A `Contract` `REQUIRES` each `Obligation`, which `COVERS` a unit. Each `Port` is `CHECKED_BY` one `ParityGate` per behavior, which `REPLAYED` a `Trace`, `FOUND` its `Witness` cases and `ISSUED` a `Receipt`.
- **Where the data lives**: the 8 static CALLS edges come from the TypeScript compiler API over the pinned date-fns source. Two seeded control edges are labelled `seeded`. The gates come from the committed check results in `examples/date-fns-isvalid/evidence/`. `npm run rewa:example` rebuilds it all: 35 nodes and 46 edges.

The same facts sit in [`rewa.flat.json`](examples/date-fns-isvalid/rewa.flat.json), and `--backend flat` answers every `graph next` from that file. On this example both backends return identical answers, and the earlier research lookup returns the same 612 bytes from both:

```bash
node dist/rewa-cli.js graph next --caller format --backend flat
node examples/relate-lookup/relate-smoke.cjs compare examples/relate-lookup/impact.rl
```

So REWA claims no retrieval gain from the graph. What the store adds today is one inspectable file with provenance on every edge, variable-length reachability in one query, and history kept across revisions. A blind agent test with aliases, several callers and stale revisions decides whether the graph becomes the default lookup.

## What you can rewrite

| Scope | State |
|---|---|
| TypeScript to Go function, checked against a contract with `check`, `verify` and `graph next` | Runs today, on the date-fns `isValid` example |
| Python to Go, JavaScript to TypeScript, Python to TypeScript functions | The Twinport replay and gate run; `check` loads the pair but has no committed contract example |
| A caller's own exception, such as `format` throwing `RangeError` for an Invalid Date | Shown as `incomplete`: the wire format cannot encode an Invalid Date yet |
| Module with state, CLI with file effects, service with transactions and events | Roadmap |
| Upgrades with owner-approved changes, such as Java 9 to 23 | Roadmap. `check` rejects a contract with Deltas |

In the historical Twinport runs with StepFun step-5, the engine recorded parity for 13<!--@live-pairs-total-parity--> of 14<!--@live-pairs-total-attempted--> units across the four pairs. A new language pair joins the contract checks when its adapters pass a probe suite: source against source matches, and every planted wrong port is caught.

## Also in the box

- **The Twinport commands.** `rewa record`, `replay`, `fuzz`, `gate`, `port` and `audit verify` run each engine step on its own.
- **An MCP server.** `rewa-mcp` gives any MCP client the engine steps as 9<!--@mcp-tools-count--> tools ([tool list](docs/evidence/mcp/tools-list-2026-12-09.json)). The REWA commands are not MCP tools yet.
- **Plugins for Claude Code, Codex and Cursor.** They ship 37<!--@homepage-catalog-skills--> Skills and 6<!--@homepage-catalog-subagents--> Subagents for the engine steps.
- **A benchmark harness.** It runs an agent on a [task set](bench/task-set.json) with and without the toolkit and scores the final ports on held-out cases.

## Roadmap

- An Invalid Date encoding in the TypeScript adapter, so `FORMAT-THROW-001` gets an Oracle recorded from `format`.
- MCP tools for `check`, `verify`, `evidence show` and `graph next` that return the exact command line when the transport fails, and three Skills in place of the 37.
- `rewa graph order` and `rewa graph impact`, a probe suite per language pair, and policy versions with a rescore of the Twinport benchmark under both.
- Module, CLI and service checks, upgrade mode with owner-approved Deltas, and an OS sandbox for candidate runs.
- A preregistered benchmark on 100 independent repositories, with its rules fixed before the first scored run.


## Questions

`check`, `verify` and `graph` make no network call and no model call. `rewa port` is the one command that calls a model: it sends the unit's source to StepFun `step-5` when `STEPFUN_API_KEY` is set, and to Superlinked SIE when `SIE_API_KEY` is set. Set keys in your shell or in the ignored `.env` file. Ask anything else in [GitHub issues](https://github.com/ducvuathuduc/twinport/issues).

## Documentation

- [The date-fns example](examples/date-fns-isvalid/README.md): the contract, every file's provenance and the expected results.
- [Contract schema](schemas/rewa.contract-1.json) and [receipt schema](schemas/rewa.receipt-1.json).
- [Supported language pairs](site/docs-src/language-pairs.md), [replay engine](site/docs-src/parity-engine.md) and [historical benchmark](docs/evidence/bench/benchmark-table.md).

Report vulnerabilities through [SECURITY.md](SECURITY.md).

## Community

- **[GitHub issues](https://github.com/ducvuathuduc/twinport/issues)**: report a bug, or ask for a language pair.
- **[Pull requests](https://github.com/ducvuathuduc/twinport/pulls)**: share a rewrite you checked, with its receipt.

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
