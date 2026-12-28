# Independent evidence

Apply the [ground truth protocol](ground-truth.md) before checking. Prefer original
requirements, contracts and authoritative examples. Explain conflicts.
A legacy defect establishes baseline behavior only. Keep expectations
independent even when you design both implementation and tests.

## Cover the request

For multiple obligations keep stable identifiers, sources, outcomes and
checks. Compare the whole plan to the request and amendments. Include each
affected consumer, unchanged behavior and required independent review.
The gate can detect a missing observation only for a check the plan contains.
For a once-only write, observe both the first attempt and a controlled retry
in an isolated fixture. A check after the first attempt alone misses duplicates.
Never repeat a real effect to test this. Require atomic admission by the service.

With a grounded host plan, verify every ordinary check **and** the additional
source-derived cases. A missing case, conflicting source or changed observer
leaves acceptance on HOLD. Distinct labels do not establish independence.

Pin target, inputs, contract and revision. Change the contract when scope
or expectations change. Recheck affected claims after revisions, changed
assumptions or revoked access. After interruptions recover the actual
conversation and corrections. Verify attachments separately.

Ask what materially wrong behavior could pass every check. A March export
with 42 rows could duplicate order 12 and omit order 31. Compare ID
frequencies in both the original report and CSV. Exercise the exact month
boundary in the agreed time zone. An inaccessible CSV leaves that claim open.

When original tests must stay fixed, a trusted host can use the optional
[baseline helper](../pi/baseline.mjs). Before edits, call `freezeBaseline(root,
{ tests, fixtures, configs, deps, inputs, absent })` with selected relative paths. Wrap the
host's check provider with `withBaseline(baseline, prepareChecks)`. Keep the
original handle; never recapture edited files to clear a HOLD. This checks
only named paths at observation time, not which tests actually ran.

When preserving a test suite, compare the IDs and outcomes of the cases run
before and after the change, not just pass counts. If either report is missing
or incomplete, put the preservation claim on HOLD.

## Test the connection

- For engineering, require [local GDP-wired](gdp-wired.md) and evidence
  from each real consumer. A model can satisfy the wrong specification.
  Reproduce a fault on the baseline where possible. Replay the same legal
  input through the implementation and a healthy control. Verify intermediate
  states, refusals, side effects and the final result.
- Inspect source content, coverage, errors and truncation. A successful
  command or repeated summary alone establishes little. For migrated controls
  confirm that prohibited actions remain blocked on the target.
- Render actual UI states and exercise interactions at relevant viewport
  sizes. For speed claims compare equivalent results on matched workloads,
  versions, hardware and cache conditions. Repeat and report variability.
- For qualitative work assess the result directly. Check rewritten requests
  against the original and latest corrections for meaning, limits, language
  and stopping point. Successful insertion alone says nothing about fidelity.

## Decide per claim

Identify what the skill requested, what the host actually checked and which
effects the service confirmed. Incomplete replies are unverified. Report
model evidence, implementation evidence and gaps separately. Distinguish
a proven defect from an unverified fix. HOLD missing prerequisites and name
the next decisive check. Complete independent work. ACCEPT requires positive
evidence for the full requirement. Authorization, dispatch and confirmation of
delivery are separate decisions. Reconcile uncertain effects before retrying.
