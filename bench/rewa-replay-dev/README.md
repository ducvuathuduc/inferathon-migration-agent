# Paired replay on published frozen traces

REWA replayed the original final baseline and toolkit candidates from Iteration 1 against the same published trace for each task. The comparison uses the published `twinport-scorer/2` result for that candidate and trace. The sweep covers 24 candidates from 12 distinct tasks and units, five repositories and four language pairs. Both scorers replayed 6,216 observations across the two arms. There were zero new agent runs. The remaining 15 tasks lacked published frozen traces and were excluded. [Final replay results](results.json)

| Arm | Historical parity | REWA passed | REWA failed | REWA incomplete |
| --- | ---: | ---: | ---: | ---: |
| Baseline | 4 | 4 | 5 | 3 |
| Toolkit | 7 | 6 | 4 | 2 |

Ten historical parity results passed REWA and one became incomplete. Nine historical non-parity results failed REWA and four became incomplete because the check could not invoke the candidate for some cases. Every historical non-parity result still blocked acceptance. The two extra candidate passes in REWA's toolkit arm describe this retained population.

In the first sweep, the three Python-to-TypeScript tasks contributed 56 extra `oracle` entries across six candidates. The engine appended unsent Fuzzer inputs to reports even though the contracts supplied frozen traces. Separately, REWA double-counted 54 unrecordable entries for each `roundToNearestMinutes` candidate, reporting 108. [Initial replay results](results.before-fixes.json)

The complete rerun removed all 56 unsent entries and restored the reported `roundToNearestMinutes` count to 54 for each arm. The raw divergence count now matches the historical count for every candidate. Candidate digests, replay counts, confirmed failure counts and all 24 verdicts stayed the same. The toolkit's `roundToNearestMinutes` candidate still returned `incomplete` after matching all 138 available observations because 54 required observations were missing. [Final replay results](results.json)

## Replay method

The contract has one required function obligation. It uses exact numeric comparison with observable numeric tags, the pair's default error map and ignored error messages. Each trace must match the original manifest and the historical score's SHA-256. Each candidate is hashed before and after replay, and its digest must match the check output. Historical records identify the retained ports by public run ID. The records lack a contemporaneous port digest, so the new hash identifies the exact retained bytes used here.

The historical scorer counts replay divergences, including invocation failures, toward parity. REWA separates confirmed failures from open invocation cases and can return `incomplete`. Each result row records one candidate recheck. Observation totals count each trace across both arms.

## Reproduce

From the release checkout, use Node 22+, existing npm dependencies and the Go and Python toolchains required by the adapters.

```powershell
npm.cmd run build
node bench/rewa-replay-dev/replay.mjs bench/rewa-replay-dev/results.json
```

Pass a public task ID after the output path to repeat just its two candidates.

```powershell
node bench/rewa-replay-dev/replay.mjs (Join-Path $env:TEMP 'rewa-rounding-recheck.json') tsgo-datefns-roundtonearestminutes
```

The driver uses the historical benchmark home (`TWINPORT_BENCH_HOME` or the default Twinport location) for cached pinned source checkouts and retained candidates. It uses the repository's published traces and ledger, with zero repository downloads, vault reads or model provider calls. Per-case output stays in temporary storage. The tracked result contains only public references, digests, toolchain versions and aggregate counts. The build digest identifies the CLI used for each artifact.
