# What breaks at the date-fns caller?

With the retained corrected Go `isValid` substituted at its real callsite, the TypeScript public API throws `RangeError("Invalid time value")` where unmodified date-fns returns `0001-01-01 00:00:00.000`. Both `format` and `lightFormat` exhibit this regression for a timestamp and a Date object representing the same instant. The hand-repaired Go candidate returns the same public result as the reference for all the observations in this pilot.

| Go callee | Public observations matched | Differing | Invalid-Date outcomes differing |
|---|---:|---:|---:|
| Previously corrected | 552/556 | 4 | 0/16 |
| After the year-0001 repair | 556/556 | 0 | 0/16 |

These are four manifestations of the known year-0001 defect. The test exercises 139 timestamps in two input representations through two callers at one timezone. The caller implementations are the actual upstream TypeScript code. An explicit bridge represents Invalid Date as nil for this experiment. The released native Go caller obligation remains open. See the [protocol](protocol.md), [results](results.json), and [Go bridge](probe.go).

From the REWA checkout with its dependencies and the pinned date-fns source installed by the walkthrough, and Go on PATH (or `GO_BIN` pointing to the executable):

```sh
node --require tsx/cjs examples/date-fns-caller-pilot/run.cjs
```
