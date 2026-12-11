# Coding-agent retrieval and repair pilot

Two fresh Codex subagents independently diagnosed and repaired the same legacy Go port on one public date-fns development fixture. Both earned all three diagnosis points and both repairs cleared every recorded replay. Each agent held the release because the public caller’s exception behavior still lacked an oracle.

| Outcome | Relate | Flat |
| --- | ---: | ---: |
| Correct caller, witness and control classifications | 3/3 | 3/3 |
| Lookup requests and returned payload bytes | 3 / 2,759 | 3 / 2,759 |
| Range trace | 118/118 | 118/118 |
| Year-0001 trace | 27/27 | 27/27 |
| Full contract | Incomplete (exit 3) | Incomplete (exit 3) |

The traces overlap. A fresh legacy control failed 10 of 118 range cases and 3 of 27 year-0001 cases, exiting 1. Both agents chose `ISVALID-RANGE-001` at `range.trace:12`, where the TypeScript source returned false and the legacy Go candidate returned true for `1.7976931348623157e308`. They also repaired the separate zero-`time.Time` error exposed by the year-0001 trace. Both identified `format` as the verified caller, `intlFormat` as an inferred path, and `formatISO` as having no current evidence. `FORMAT-THROW-001` remains incomplete because the contract has no oracle for `RangeError("Invalid time value")`.

The two backends delivered byte-identical responses for each caller through the same interface, in orders the agents chose. They yielded equivalent repair outcomes on this fixture. Backend differences in retrieval quality, cost, or agent reliability require different workloads and more observations. This used one published example and existing subscription access. Native collaboration did not expose returned model identity, per-agent token usage, quota consumption, or a reliable arm wall-clock metric. The [lookup log](lookup-log.json) records individual broker process times, which include startup and the installed machine's concurrent work and are unsuitable for a benchmark speed claim.

The operator knew which backend was assigned to each agent. The agents received the same [prompt](prompt.md) and [legacy Go file](../../examples/date-fns-isvalid/ports/legacy/isValid.go), with no backend label or inherited chat context. They used a parent message broker and returned their Go files in their answers. Shared tool access was restricted by prompt. No other tools were observed. Arm A queued all three requests before receiving replies and sent one extra unsolicited summary. It remained within the three-query limit. The exact [Relate](arm-a.md) and [flat](arm-b.md) final responses include the submitted files.

## Reproduction

Run from repo root with Node 22, Go available on `PATH` or through `GO_BIN`, the optional Relate binding installed, and built `dist`. [Protocol](protocol.md) and the preregistration hashes in the lookup log fix the workload, allocation rules and rubric. The broker runs the CLI on demand and writes backend metadata to stderr and the agent-facing JSON to stdout. Replace `format` with either other caller to reproduce those lookups.

```powershell
npm.cmd run build
node bench/agent-retrieval-dev/lookup.mjs relate format
node bench/agent-retrieval-dev/lookup.mjs flat format
node bench/agent-retrieval-dev/score.mjs bench/agent-retrieval-dev/arm-a.md
node bench/agent-retrieval-dev/score.mjs bench/agent-retrieval-dev/arm-b.md
```

The scorer copies each submitted Go code block and the original `go.mod` into a fresh temporary candidate and runs the full contract. It prints the nested gate exit and report; the scoring command itself exits 0 when it obtains a result. The [scoring record](scores.json) preserves the candidate and evidence digests, per-obligation results, and full gate status.
