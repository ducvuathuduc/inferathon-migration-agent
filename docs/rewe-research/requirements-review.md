# REWA requirements review, 10 December 2026

**Decision: proceed to design and tasks on the revised requirements.** Ship one inspectable path from a real caller through Relate to a replay decision. The current evidence supports the date-fns demo and a historical function benchmark. A fresh-clone judge run, a trusted verifier, a caller-level candidate check and a blind agent comparison still need implementation or evidence. No new model benchmark ran in this review.

## What the evidence supports

Reviewed the 24 requirements in the working tree of `feat/rewa-specs` at base `af24bfb`. Kiro's config selects a requirements-first workflow. Design, tasks and the REWA README are future deliverables. The requirements and research bundle are untracked in this checkout. Historical runs used toolkit `40cca41`; score revision 2 was introduced at `bd45b6b`. Keep those pins distinct from a future comparison using Twinport at `af24bfb`.

| Iteration 1, 12 paired Test functions | Codex alone | Codex + Twinport |
|---|---:|---:|
| Passed the recorded oracle | 4 | 7 |
| Divergent observations / 3,108 replays | 1,191 | 610 |
| Estimated USD, including failed runs | 4.4865 | 8.0512 |
| Estimated USD per passing function | 1.1216 | 1.1502 |

Four pairs passed both arms, five failed both, and three passed only with Twinport. Exact two-sided McNemar p = 0.25. This is a 25 percentage point increase and 48.8% fewer divergent observations on this sample, accompanied by 79.5% higher estimated cost. Three toolkit tasks completed an MCP gate. All five toolkit failures were Python source tasks with a recorded 300 s plan timeout. A timeout and a later semantic failure in the same transcript do not establish causality. The provider-returned model was unreported.

| Toolkit task | Divergent observations | Distinct typed argument tuples within task | Recorded symptom |
|---|---:|---:|---|
| leapdays | 224 | 107 | 224 missing target observations |
| monthrange | 244 | 117 | 224 missing, 20 unmapped IllegalMonthError → ErrValue |
| _check_date_fields | 18 | 9 | 6 source throws vs target returns, 12 error-class differences |
| hsv_to_rgb | 114 | 57 | 108 numeric tag differences, 6 unmapped OverflowError → OverflowError |
| _days_before_year | 10 | 5 | 10 numeric tag differences |

The 610 observations contain **295 distinct (task, typed arguments)**, **184 distinct typed argument tuples across tasks**. Of the 295 task-specific tuples, 287 occur twice, six occur four times and two occur six times. Both UTC and America/New_York appear. Summing failed cases across environments overcounts independent examples. Invocation failures may still break a public caller that legitimately passes a bool. Whether numeric tags and exception classes matter depends on the owner's frozen contract. The 18 conspicuous discrepancies are another symptom category; the number of confirmed independent port defects remains unknown.

**Do not publish the projected 8/12 or 9–11/12.** In the baseline diagnostics, roundToNearestMinutes has 138 stored divergent observations versus 69 in its v2 score; the local diagnostic for rgb_to_hls did not supply the 304 scored divergences. Both arms require replay against the same versioned policy and same scorer before quoting a revised score. Any policy informed by these failures yields a post-hoc analysis; reserve a disjoint cohort for confirmation.

Recount the public runs, then optionally verify the private diagnostic aggregates on a machine with the historical archive. The optional command prints only aggregate evidence.

```powershell
python docs/rewe-research/audit-iteration1.py
python docs/rewe-research/audit-iteration1.py --private "$env:LOCALAPPDATA/twinport-bench/private/test-split"
npm.cmd run build:scripts
npm.cmd run evidence-check
```

## A demo a judge can challenge

At pinned date-fns `a9739fb`, freshly reran the two original gates and both extended gates using the procedure in [the technical report](README.md). The legacy port diverged on 10/118 including `1e21`; the video port matched 118/118. The year-0001 trace matched 26/27 on both the video port and the retained live port. Gate exits in order were **1, 0, 1, 1**. Separately calling the real TypeScript `format` under UTC confirmed RangeError for `8.64e15 + 1`, `1e21` and an Invalid Date object, and returned `0001` for the valid year with format string `yyyy`. This last check covers the source caller. The captured trace and port concern its callee.

**Positive repair control.** Copy `docs/evidence/demo-video/cli-20261209-103206-0723bd/output/port` to scratch. Remove the three-line `if d.IsZero() { return false }` guard from the `time.Time` branch in the copy, retaining the existing millisecond bounds. Run the same two gate commands with that directory as `--port-dir`. The changed file SHA-256 was `cc3ea6f90cf257a379cea6ad74b15f4e0b03c063046fd23f4e76a6d44edbab03`. On the two public traces this copy matched **118/118 and 27/27**, both with zero unrecordable cases. These overlapping traces exercise an already disclosed repair. Keep this in Dev. A public caller obligation remains for the normalized Invalid Date at the target.

Built a new Relate store from the pinned source and frozen reports, reopened it in another process and also read the bundled 40,960-byte store. The new comparison reads the caller from the pinned source and the outcomes from frozen JSON independently of the graph, then checks byte equality on an explicit projection. With the binding and vendor checkout prepared as in the technical report:

```powershell
node docs/rewe-research/relate-smoke.cjs compare docs/rewe-research/impact.rl
```

Both backends produced 612 UTF-8 bytes with SHA-256 `7789504890b020811645e8b79d77cc0bd3a02f4214dfb2e6c2f0a554f4d54478`. The projection includes callsite and trace digest. The old 407-byte projection has no identified executable reproduction in this checkout. The only research store located in this checkout is `impact.rl`; no claim about artifacts on other machines follows. The comparison supplies the caller and witness in advance. It measures lookup equivalence; judge agent discovery using the blind protocol in R18.

## Design handoff

| Requirements reviewed | Decision for design and tasks |
|---|---|
| R1–4, R23 | One command from a clean release checkout to the first result. Document install time, warm replay, public scope and actual commands. Preserve README layout and captions. Resolve replay paths relative to the documented checkout. |
| R5–8, R24 | Independently pin obligations and rerun the first verifier. Test a self-consistent fabricated pass, stale candidate and empty required set. Separate observed symptom, contract disposition and diagnosed root cause. |
| R9, R16–17 | Keep untrusted/general execution and project claims behind isolation and consumer checks. Use reviewed fixtures for the offline demo. Add a second independent consumer, one I/O effect and one intentional upgrade delta before expanding to services. |
| R10–12 | Start with `graph next`, provenance, a stale revision and an open obligation. Ship a same-facts flat control. Defer generic exporters and dependency ordering. Freeze observation, policy and revision together; old witnesses can propose a replay but cannot certify a new candidate. |
| R13–15 | Move dead-transport fallback to the host. General onboarding and additional adapters follow the demo. Test minimal setup from clean clients and count the cost of unsuccessful attempts. |
| R18–21 | Pilot 6 within 24 Dev; reserve 100 separate Final repositories. Lock data families, rules, quotas, terminal cells and time limits. More available quota buys more Dev repeats and hard negatives. Publish all assigned primary cells. To measure learning, freeze two evidence snapshots, hold the agent and budget constant, and check independent unseen cases, critical misses, false alerts and time. |
| R22 | Fix the public release SHA, provenance/disclosure, runnable store, required topic and verified quickstart. Show the real engine result after retrieving a relationship. Include a transcript only for a real agent decision. |

**Submission order.** First, a fresh checkout opens the store and follows the callsite to the witness. Second, the same checkout reproduces the old failure, scoped pass, new failure and repaired result. Third, the demo makes the caller gap visible and the independent verifier rejects stale evidence. Then record a 60–120 s video and preserve a release buffer before 09:00 ICT on 12 December. If time is short, cut the general graph order/impact commands and broad host integration first. The two highest-weight judging criteria allocate 55 points to connected context and functioning software. The official rules require a qualifying project start during the contest, disclosure of reuse, and a public repository tagged `relate` through winner announcement. The overview also requests an inspectable store and a 1–2 minute demo. Check actual project provenance before claiming eligibility. [Devpost overview](https://relate.devpost.com/) · [Official rules §§1, 3–5](https://relate.devpost.com/rules)
