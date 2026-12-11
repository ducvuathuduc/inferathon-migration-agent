# Minimal verifier control

Run from the repository root with Node, Git, Go, a built `dist/`, and `vendor/date-fns` at the commit pinned by the example contract.

```powershell
node bench/minimal-verifier-control/run.mjs bench/minimal-verifier-control/results.json
```

Both methods receive the same host-owned contract and current Go candidate. The checklist checks the source commit, the existence and SHA-256 of every required trace, and each trace's source and unit identifiers. It runs the stock Twinport gate per required obligation and checks that every recorded case replayed. REWA additionally receives a receipt for an earlier check. It checks the receipt against the current inputs and reruns the required obligations before accepting a pass.

The four situations from task 3.3 are an omitted required oracle, one extra byte, a line-ending-only edit, and an altered claimed evidence digest. The genuine pass and the fabricated pass provide positive and behavioral failure controls. All six use `year-0001.trace`, which contains 27 observations across five real and 22 generated inputs. The missing-oracle case adds the existing required `FORMAT-THROW-001` obligation, which has no trace. The initial check only covers the `ISVALID-YEAR1-001` obligation for that receipt.

| Scenario | Checklist | REWA verify | What the test isolates |
| --- | --- | --- | --- |
| Genuine pass | Passed | Passed | Both replay the required trace successfully. |
| One byte appended to the Go file | Failed | Invalid | The gate sees a build failure on the current candidate. REWA detects that the earlier receipt belongs to different bytes before rerunning. |
| Line-ending-only edit | Passed | Invalid | Current behavior still passes. Receipt provenance detects the changed bytes. |
| Missing required oracle | Incomplete | Incomplete | Both detect the coverage gap. |
| Altered evidence digest in receipt | Passed | Invalid | The checklist tests the host-pinned trace. REWA also checks what the receipt claims about that trace. |
| Fabricated pass | Failed | Failed | The fabricated receipt retains the failure run's matching fingerprints. Both verifiers detect the stored-input behavior difference by replaying. |

A separate timing column in the JSON records a one-file SHA-256 comparison against the reviewed `isvalid.go`. That simple pin also detects both stale edits when the host keeps the reviewed fingerprint. The file pin covers one file in this fixture and cannot check claims about historical evidence.

The JSON records per-run wall time, each gate's replay count and failing check, verifier exit codes, toolchain versions, and fixture digests. Timings include subprocess startup and any build or replay work. Receipt creation is recorded separately, and the checklist consumes no receipt. The measurements come from one local run with existing toolchain caches. Provider calls and charges are zero for both methods. Go module and toolchain downloads are disabled by the runner. The runner uses a private temporary folder for generated contracts, copied candidates, and CLI artifacts and removes it when finished.
