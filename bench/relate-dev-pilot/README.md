# Relate vs flat retrieval Dev pilot

Both REWA backends answered all 12 cases correctly on a single public date-fns migration. Relate and flat agreed on all 48 paired runs after ignoring the backend label and the byte counter that includes that label. The sample showed equal retrieval quality, with lower median CLI wall time for flat.

| Metric | Relate | Flat |
|---|---:|---:|
| Correct cases | 12/12 | 12/12 |
| Correct invocations across four repetitions | 48/48 | 48/48 |
| Correct first actions on eligible invocations | 44/44 | 44/44 |
| Wrong alerts across repetitions | 0 | 0 |
| CLI wall time, median (range) | 1,023.28 ms (826.49–1,364.90) | 969.36 ms (768.50–1,496.94) |
| Stdout bytes, median (range) | 4,180 (0–6,510) | 4,178 (0–6,508) |
| Compact items bytes, median (range) | 1,018 (2–2,912) | 1,018 (2–2,912) |
| Store bytes | 86,016 | 28,052 |

Both stores hold 35 nodes and 46 edges from a single `graph build`. Each timing includes a new Node process, store open, retrieval, and JSON output. The expected unknown-caller error contributes zero stdout bytes and has no action payload. Each backend went first twice per case. The timed run took 98.3 seconds on Windows x64 with Node 22.23.5 and Relate 1.6.0. These timings describe one machine and one small store.

The [protocol](protocol.md) specifies the scoring and the [case list](cases.json) records the gold outcomes. Both were registered with hashes before querying either backend. Cases exercise static and seeded relationships, three stored revisions, an unseen candidate, numeric-range and year-0001 witnesses, and a missing exception oracle. Ground truth comes from pinned source, the contract, seeded-control declarations, and recorded parity outcomes. This was a non-blind CLI retrieval pilot with one public migration. The four repetitions measure repeatability and timing. The pilot contains no held-out work or agent runs.

## Reproduce

From the repository root, install the locked dependencies including the optional Relate binding and build the CLI. Use a clean date-fns checkout at the pinned revision shown below. If `npm run rewa:demo` already prepared that checkout, reuse it.

```powershell
npm.cmd ci
npm.cmd run build
git clone https://github.com/date-fns/date-fns.git vendor/date-fns
git -C vendor/date-fns checkout a9739fb3e5384a810e90d7376446f6d84ecc5029
node bench/relate-dev-pilot/run.mjs --run "$env:TEMP/relate-dev-pilot-reproduced.json"
```

The runner verifies the registered input hashes, builds temporary stores, and records the scores and timings. The [preregistration record](preregistration.json) identifies the frozen inputs and runner. The [results](results.json) contain each invocation's wall time, byte counts, stdout digest, exit and score, plus normalized first-repetition answers and per-case timings.
