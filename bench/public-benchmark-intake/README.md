# Public benchmark intake

On 12 December 2026 (ICT), the public REWA release `35798c5b290ea9071bbd99882875097bfbc6adcf` recorded a Python function from the official RepoTransBench archive's `pypa_sampleproject` task. The matching upstream source passed 12 independently adapted source assertions. The archive ships a Go test scaffold and no translated implementation for this task. The untouched repository-level target suite also has verified Go compilation failures in two of its test files. This intake therefore has no official repository-level score or comparison with another system. [REWA release](https://github.com/ducvuathuduc/twinport/releases/tag/rewa-relate-2026) · [RepoTransBench v1.0 dataset](https://github.com/DeepSoftwareAnalytics/RepoTransBench/releases/tag/v1.0) · [Benchmark paper](https://ieeexplore.ieee.org/document/11303152)

## Selection and provenance

| Item | Pin or check |
|---|---|
| Dataset release | Git tag `v1.0` points to `7c096b0c89699266144953bfbf3770cc7ca2fc61`. Locally hashed `projects.tar.gz` is 393,013,151 bytes, SHA-256 `b0d1e0e2e8d1d49fd693e0119068f2fd69e978fe6bf362c3d0a97dc794e25675`, matching GitHub's asset digest. |
| Task | `pypa_sampleproject`, Python → Go, row in `target_projects/projects_summary.jsonl`. Source prefix `source_projects/Python/pypa_sampleproject/`, target prefix `target_projects/Python/Go/pypa_sampleproject/`. |
| Upstream source | PyPA sampleproject package v4.0.0. The archived `src/sample/simple.py`, `src/sample/__init__.py`, `pyproject.toml` and `LICENSE.txt` match the Git blobs at upstream commit `621e4974ca25ce531773def586ba3ed8e736b3fc`. The dataset manifest does not declare that commit, so the validation covers those four files. |
| Use rights | Upstream source is explicitly MIT at that commit. RepoTransBench's current README states MIT for the benchmark project, but there is no standalone license file in the inspected tag or current source tree. The separately generated or adapted tests stayed in scratch and were not redistributed. |
| Pair overlap | Public Twinport CLI `pairs` lists TS→Go, Python→Go, JS→TS and Python→TS for functions. Only Python→Go overlaps RepoTransBench's 13 directions. In the release asset, I counted 168 Python→Go task directories with files and found no Go implementation file outside the test scaffolds. |

[Release assets](https://github.com/DeepSoftwareAnalytics/RepoTransBench/releases/tag/v1.0) · [Pinned benchmark source](https://github.com/DeepSoftwareAnalytics/RepoTransBench/tree/7c096b0c89699266144953bfbf3770cc7ca2fc61) · [README license declaration, current publication snapshot](https://github.com/DeepSoftwareAnalytics/RepoTransBench/blob/f9f89ea27ca886571a5e59a8bb9a25deab5bd1c2/README.md#-license) · [PyPA pinned source](https://github.com/pypa/sampleproject/tree/621e4974ca25ce531773def586ba3ed8e736b3fc) · [PyPA MIT grant](https://github.com/pypa/sampleproject/blob/621e4974ca25ce531773def586ba3ed8e736b3fc/LICENSE.txt)

## Executed controls

1. **Source behavior.** Compiled and ran the two small archive source modules after checking their hashes. Python 3.15.2 passed all 12 assertions adapted from archive `tests/{test_simple,test_init}.py` and `public_tests/{test_public_simple,test_public_init}.py`. These assert eight returned values, two TypeErrors and two stdout substring observations. The latter share one captured invocation. The source control omits Nox packaging automation.
2. **Public release record.** With Node 22.23.5, Python 3.15.2 and Go 1.27.4 on Windows, the release's `twinport record` on upstream `src/sample/simple.py#add_one` exited 0. The resulting trace contains one harvested case, 30 generated cases and zero unrecordable cases, seed 1, UTC/en-US. `--budget 0` disables random cases while keeping edge cases. The entry digest is `d3a592e1527e258abe1da94950b6ef63d24c550892d75426aaa86f33418278fc`. The trace byte SHA-256 is `a5628468e23a6208768c814084ae90ab1ed384637ebff70c20bb764c3432eddd`. No model call was required. These are source observations only.
3. **Untouched target test compilation.** Each of the two archived Nox test files evaluated in isolation using `go test <file>` exited 1. `public_tests/test_public_noxfile_test.go` has unused imports `os`, `go/parser`, `go/token`, `go/ast`. `tests/original/test_noxfile_test.go` has an unused `errors` import. Even after build repair, the public tests read literal Python `noxfile.py`; the original tests call helpers defined entirely inside the test file. They do not substantiate a Go rewrite of the automation. The archive's own `run_tests.sh` is `go test ./...` under Bash; the target directory has no `go.mod` or implementation. I ran the two inspected compile probes directly with network proxy and checksum lookups disabled. No archive setup script was executed.

The four archived functional Go test files exercise candidate code from `pypa_sampleproject/src/sample` through `AddOne` and `Main`. Their original and public versions are suitable for an **adapted public development control** with a reviewed Go implementation and a standard-library-only module. They do not cover the package's automation and are already visible. A full benchmark run needs a genuine translated candidate, fixed candidate-dependent replacement for the invalid Nox tests or a published versioned benchmark correction, and a separate blind test suite to support generalization. For this small sample, the functional control and a hand-written local Go candidate are a small engineering task. Connecting this to a repository judgment requires an explicit packaging/automation contract and independent tests.

### Reproduce

Download only the GitHub v1.0 release asset. The source control reads the two inspected files directly, verifies SHA-256 pins and avoids general archive extraction.

```powershell
python bench/public-benchmark-intake/source-control.py <path-to-projects.tar.gz>
```

Build the REWA public tag in a separate checkout. Use any checkout of PyPA sampleproject pinned to `621e4974ca25ce531773def586ba3ed8e736b3fc`. On the tested platform, from the release checkout with Python and Go on PATH:

```powershell
node dist/toolkit-cli.js pairs
node dist/toolkit-cli.js record --pair 'python->go' --unit 'src/sample/simple.py#add_one' --repo <upstream-checkout> --budget 0 --seed 1 --runs-dir <scratch-runs> --approve
```

## Other external baselines reviewed

- **RepoMod-Bench.** The table at harness commit `1a3ec484e647b4c7e04de5930c6d944a03189322` lists 21 repository CLI/HTTP tasks. None has a source→target direction registered in this REWA release. The TOML parser task `012`, for example, is Go → Python and uses `BurntSushi/toml` v1.6.0 commit `ddcbbe200187bfa6e6d694cb992b27cc35b54dd7` with MIT source. The Apache-2.0 benchmark framework uses Docker. The Bosun dataset at `c1f493d9a0dbadf1f05311e3eda58e8e61bbad47` provides a public card covering candidate and evidence archives, but access to the actual files is terms-gated. No account access was requested or used. [Benchmark harness and task table](https://github.com/Modelcode-ai-research/mcode-benchmark/tree/1a3ec484e647b4c7e04de5930c6d944a03189322) · [TOML benchmark metadata](https://github.com/Modelcode-ai-research/mcode-benchmark/blob/1a3ec484e647b4c7e04de5930c6d944a03189322/dataset/toml/metadata.yml) · [Bosun evidence card](https://huggingface.co/datasets/bosun-ai/repomod/tree/c1f493d9a0dbadf1f05311e3eda58e8e61bbad47)
- **MigrationBench.** At `a022ab3c622deac52f9e8deb4c1111174615301a`, the Apache-2.0 evaluator tests Java 8 upgrades to newer LTS versions and publishes a source-license manifest. The public release has no Java adapter. The study informs choice of upgrade checks and deterministic baselines, without providing a score transferable to REWA. [MigrationBench source and license manifest](https://github.com/amazon-science/MigrationBench/tree/a022ab3c622deac52f9e8deb4c1111174615301a) · [Method and results](https://arxiv.org/html/2505.09569)
