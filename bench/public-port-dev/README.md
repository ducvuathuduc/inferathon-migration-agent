# RepoTransBench Python-to-Go development port

This adapted development run uses one purposefully selected sample, `pypa_sampleproject`, from the RepoTransBench v1.0 archive. The Codex worker's Go module ports the PyPA `add_one` function and the `sample` console entry. The dataset pins to `7c096b0c89699266144953bfbf3770cc7ca2fc61` and the upstream Python source pins to `621e4974ca25ce531773def586ba3ed8e736b3fc`. Both imported Python files match the archive copies after normalizing checkout line endings. The [intake report](../public-benchmark-intake/README.md) records the archive digest and provenance. [Dataset release](https://github.com/DeepSoftwareAnalytics/RepoTransBench/releases/tag/v1.0) · [PyPA source at the pin](https://github.com/pypa/sampleproject/tree/621e4974ca25ce531773def586ba3ed8e736b3fc).

| Check | Python source | Go candidate | Seeded Go control |
| --- | --- | --- | --- |
| Functional cases | 12/12, independent source assertions | 12/12, four byte-identical archive test files | 4/12, test command exits 1 |
| Console process, stdout and exit | `Call your main application code here`, exit 0 | Same text, empty stderr, exit 0 | Same text, empty stderr, exit 0 |
| Independent consumer of `add_one(13)` | `14` | `14` from a clean Go module importing `pypa_sampleproject/src/sample` | `15` from the same Go consumer |
| REWA numeric function replay | 24 recorded observations | 24/24, exit 0 | 5/24, 19 divergences, exit 1 |

The seeded control increments by two in each numeric branch, so it preserves the console behavior and fails eight arithmetic tests. The four Go test files come from the archive's `public_tests` and `tests/original` directories and stay outside this repository. The runner verifies each file's SHA-256 before execution. It omits the two automation tests because their unused imports prevent the full Go suite from compiling unmodified. The Python control reproduces the 12 included assertions against the pinned upstream using the standard library. This is an adapted development result for a small public sample.

The [numeric trace](add-one-numeric.trace) keeps the ten integer and fourteen float observations from the [upstream recording described in the intake](../public-benchmark-intake/README.md). The projection keeps all float observations and the integers whose increment fits in signed 64 bits. The parent 31-case trace file has SHA-256 `a5628468e23a6208768c814084ae90ab1ed384637ebff70c20bb764c3432eddd`. The projection excludes the six string exception cases and the maximum signed 64-bit integer. The runner stages the same Go package files at a temporary module root for `rewa check`; the archive tests and clean consumer use the normal nested package. The REWA result covers numeric function behavior. The process and package checks use the adapted test harness.

## Reproduce

After `npm ci` and `npm run build`, supply the inspected intake directory described in the [intake report](../public-benchmark-intake/README.md). It must contain `source_projects/Python/pypa_sampleproject`, `target_projects/Python/Go/pypa_sampleproject` and the pinned PyPA checkout in `intake-pypa-reference`. The runner uses Go and Python on `PATH` or accepts `GO_BIN` and `TWINPORT_PYTHON` paths. It runs locally with Go dependency downloads disabled and writes logs to a fresh `runs/public-port-dev-*` directory.

```sh
node bench/public-port-dev/run.mjs /path/to/intake
```

The [recorded run](evidence.json) took 17.180 seconds on Windows x64 with Go 1.27.4, Python 3.15.2 and Node 22.23.5, excluding archive acquisition, source recording and CLI build. The measurement runner made zero model or paid API calls. Candidate authoring used the Codex session; per-agent tokens and total authoring cost were not measured.
