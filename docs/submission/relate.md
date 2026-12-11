# REWA — Rewrite Anything: Relate entry draft

Draft for the owner. The owner edits, publishes and submits; nothing here has been sent. Release SHA and video URL are filled by the owner after publication.

## Title

REWA — Rewrite Anything: a Relate store that shows which caller a code port still needs to verify

## One-line description

REWA checks a code port against a behavior contract, writes a receipt that one changed byte invalidates, and keeps the caller → call site → trace → failing case path in a single Relate file that a judge can reopen and query.

## Description

A coding agent ports date-fns `isValid` from TypeScript to Go. Its own 5 Go tests pass. REWA replays what the original returned on 118 recorded inputs and finds 10 wrong answers. A corrected port matches all 118, and still rejects the valid date 0001-01-01 on a second, overlapping trace (26 of 27). A hand repair matches both traces, and the contract is still incomplete: the public caller `format` throws `RangeError` for an Invalid Date, and no trace records that yet.

The Relate store is where those facts meet. `rewa graph next --caller format` opens `examples/date-fns-isvalid/rewa.rl` read-only in a new process, follows the static CALLS edge at `format/index.ts:370` to `isValid`, and ranks the open behaviors: the year 0001 Witness to replay first, then the caller's own exception with no Oracle. Every answer prints the Cypher and parameters it ran. `rewa verify` then recomputes every digest and reruns the required checks itself before CI accepts a pass.

## How a judge checks it (no API key)

```powershell
git clone --single-branch --branch feat/rewa-release https://github.com/ducvuathuduc/twinport.git rewa
cd rewa
npm ci
npm run rewa:demo
```

Needs Node.js 22+, Git and Go 1.23+. The script prints 8 steps with expected and actual exit codes: 0 1 1 1 0 3 3 4.

| Criterion (points) | What to do | Where |
|---|---|---|
| Relate and connected context (30) | `node dist/rewa-cli.js graph next --caller format`, then `--caller lightFormat`, `--caller intlFormat`, `--caller formatISO --history`, and your own `graph query --cypher …` | `examples/date-fns-isvalid/rewa.rl`, README "Explore the Relate store" |
| Functionality and completeness (25) | Run the demo; check the three ports; verify a receipt; edit one byte and verify again | README "Get started" |
| Usefulness (20) | The ranked `graph next` answer names the next caller test | README "What REWA does" |
| Documentation and reproducibility (15) | Clean clone, four commands, `runs/demo-*/manifest.json` | README, `docs/evidence/rewa/` |
| Creativity (10) | The graph holds contracts, behaviors, gates, witnesses and receipts, not only calls; a caller that normalizes input gets its own open behavior | `examples/date-fns-isvalid/README.md` |

## Relate capabilities used

- Embedded single-file store through the `@relate/relate` 1.6.0 Node binding (`Database.open(path, { readOnly: true })`).
- Variable-length paths `[:CALLS*0..3]` with `all(r IN relationships(p) WHERE …)`, list comprehensions over `relationships(p)`, `OPTIONAL MATCH` chains, `UNWIND` batch writes.
- A writer that builds a new file and renames it into place; readers never open the store read-write.
- A flat JSON control with the same facts; both backends return identical answers on the example, so the entry claims no retrieval gain.

## Disclosure

REWA reuses Twinport, which the same team built from 2026-12-08 to 2026-12-10 (commits `c47bb98..af24bfb`, MIT): the record, replay, fuzz and gate engine, four language pairs, the MCP server and the plugins. Twinport was entered in an earlier contest; that entry stays at `feat/submission-upgrade` / `9860492` and is not rewritten. New for this entry, in commits after `af24bfb`: behavior contracts with obligation IDs, `rewa check`, digest-bound receipts and `rewa verify`, the Relate evidence graph with `graph next`, `graph query` and its flat control, the date-fns example and the walkthrough. Research for this entry started on 2026-12-10 (commit `19fad60`).

Third-party code: date-fns (MIT) as the example source, `@relate/relate` 1.6.0 (Apache-2.0), the MCP TypeScript SDK, zod, TypeScript, fast-check and vitest. AI tools: Kiro (Claude Opus 5.5) wrote the specs, the core REWA code and reviewed every change; CodeBuddy CLI wrote tests and the rename from Kiro's briefs; Codex CLI ran the December 9 Twinport benchmark. Codex also contributed to the REWA requirements review, implementation handoff, CLI and README work, and independent release checks. The demo and the film make no model call. The `ports/fixed-year1` repair is a hand edit, labelled as such.

## Scope and limits (say exactly this much)

- Shipped: one TypeScript to Go function contract (date-fns `isValid`, three required behaviors), `rewa check`, `rewa verify`, `rewa graph next`, `graph query`, the committed Relate store and its flat control.
- `FORMAT-THROW-001` is an open question, not a demonstrated bug: no trace records the caller's exception yet, so it stays `incomplete`.
- Not shipped: module, CLI or service checks, upgrade mode, MCP tools for the REWA commands, any agent benchmark of REWA. The Twinport benchmark numbers measure Twinport. The Relate and flat backends return identical answers on this example, so no retrieval gain is claimed.
- Two false passes found in review were fixed before release (`0155971`): a type difference no longer hides unequal values, and a contract whose exclusions cover every input is `incomplete`. CLI regression tests: `tests/rewa/false-pass.regression.test.ts`; red log before the fix: `docs/evidence/rewa/regressions/red-553a975.txt`.

## Evidence for judges

| What | Where |
|---|---|
| Clean-clone run at `394d050`: 1 cold and 5 warm walkthroughs, each with 8 exit codes and 12 content checks | `docs/evidence/rewa/clean-clone-394d050.json`, `.log` |
| Film capture: stdout of all 8 steps, check results, receipts, manifest | `docs/evidence/rewa/film-run/demo-20261211-132317-433b/` |
| Film: media check, storyboard, English captions | `docs/evidence/rewa/film/verify.json`, `storyboard.png`, `rewa-film.en.vtt` |
| Example provenance and expected results | `examples/date-fns-isvalid/README.md` |

## Owner checklist (target 08:00 ICT 12 Dec, hard deadline 09:00 ICT)

1. [ ] Push `feat/rewa-release` to `github.com/ducvuathuduc/twinport` and confirm the branch tip is the release SHA in the handoff message (`git ls-remote origin feat/rewa-release`).
2. [ ] From a fresh folder, run the four README commands against the public branch: `git clone --single-branch --branch feat/rewa-release https://github.com/ducvuathuduc/twinport.git rewa`, `cd rewa`, `npm ci`, `npm run rewa:demo`. The last line must read `every exit and 12 content checks as expected`.
3. [ ] Set the repository topic `relate` (required) and `relate-neo4j-hackathon` (recommended). Keep the repository public through winner announcement.
4. [ ] Watch `demo/rewa-film/renders/rewa-film.mp4` once at 1x with sound and once muted. Upload it as public (no login), attach `docs/evidence/rewa/film/rewa-film.en.vtt` as English captions, and paste the URL below. Media SHA-256 is in `docs/evidence/rewa/film/verify.json`.
5. [ ] Fill Devpost from this file: title, description, repository link (branch link plus the pinned SHA link), setup, demo URL, Relate capabilities, disclosure.
6. [ ] Submit, then open the public entry page without logging in.
7. [ ] Leave npm (`twinport` 0.1.0), dist-tags, the default branch (`master`) and the earlier entry (`feat/submission-upgrade` / `9860492`) unchanged until you confirm the earlier judging window has ended.
8. [ ] Optional: ask the organizers in writing whether reusing a codebase entered in another contest is acceptable.

Public video URL: (fill after upload)
Release SHA: (fill after push)