# Mandatory local GDP-wired

Use a trusted local binding for every substantive engineering task. Inspect
the approved project package, version, exports and capabilities before
loading it. A missing CLI does not rule out a local SDK. Never search unrelated
paths, fetch packages implicitly, run untrusted project code or upload sources.
Provision through npm only with explicit authorization. Respect data-only
access and host gates. If blocked, leave dependent acceptance on HOLD.

## Local example and limits

From a trusted project with its approved dependency already present, run
`node --permission --allow-fs-read=* /absolute/skill/examples/local-proof.mjs`
([source](../examples/local-proof.mjs); checkout: `npm run proof:example`).
It checks the pinned package before loading,
proves a step, refutes an off-by-one variant, checks an independent function
and measures a fresh versus reused receipt. No network or provisioning.
Inspect the binding in the **target project**, not just the checkout.
The portable adapter accepts `gdp-wired` `0.75.x` (`>=0.75.1 <0.76.0`; tested baseline `0.75.1`)
and supports `proveRule`, `proveSteps`, `proveDecision` and `proveLeadsTo`.
For migrations or conflicts use the trusted SDK directly;
if unsupported HOLD that claim. Use plain, dense JSON witnesses and SDK-
supported decimal strings for exact large values, never raw BigInt. A proof
of a decision does not certify UI fidelity, latency or the deployed code.

## When local GDP-wired is unavailable (HOLD checklist)

1. Mark proof-dependent engineering acceptance `HOLD` (never upgrade to `ACCEPT` on tests or model opinion alone).
2. Deliver all verified independent findings separately (reproduced defects, source analysis, non-proof tests, reversible diffs).
3. Do not auto-install, weaken the claim, or search unrelated directories for a solver.
4. Name the exact unblock requirement (authorized local `gdp-wired` installation/binding) and keep an undo record for any local edits.

## Choose a law that can expose a real mistake

What realistic defect would pass every proposed check? Derive the expected
outcome from the contract. Pick the smallest law and independent observation
that reject that defect and accept a healthy control. Define legal inputs, initial and restored
states, assumptions, units and consumers. Choose the method freely. For example,
use `proveDecision` for decisions, `proveRule` for invariants, `proveSteps` for
transitions and `proveLeadsTo` for eventual progress.

- **Integrity.** Match the subject, revision, method, law bodies, premises and
  coverage to actual local executions. Require nonempty, checked and proven
  obligations. Check translation and assumptions. Reject stale, copied,
  duplicate, omitted or conflicting evidence. Sampling or an unsuccessful
  bounded search cannot prove a universal claim.
- **Relevance.** Exhibit a legal path to the trigger under the claimed
  conditions. Exercise the whole window of each step law, even without a
  guard. One permit cannot cover two consumptions if the second is forbidden.
  Supply a legal trace when discovery misses it. A miss is inconclusive.
  For progress, reach a state where the goal is still
  pending. Check fairness and the requested domain independently.
- **Sufficiency.** Use [ground truth](ground-truth.md) to challenge the law,
  not just the candidate. A proof covers its premises, not the choice of rule.
  For example, four boundary probes can identify one contiguous interval on
  integer minutes. They cannot rule out an interior omission unless contiguity
  also holds for the consumer. Try a plausible defect and a healthy control. Eventual
  progress beyond two allows a pause or a step from two to three. Neither
  satisfies a requirement to add exactly two on each step. A finite pause
  alone cannot establish permanent failure. Check the right law.
- **Correspondence.** Replay decisive traces against actual consumers.
  Verify the same inputs, observations and side effects independently.
  Keep unresolved gaps visible. For empirical work state precisely which
  formal properties the proof covers and test real behavior separately.

## Diagnose failures

In GDP-wired 0.75.1, `replayRefutation` checks the **last** transition of a
nonempty trace. Replay prefixes to expose temporary faults. Isolate the
failing step and its supporting invariants. Induction failure can describe
an unreachable state. Use `conformTrace` for independent observations,
`why_not` for invariant searches and `from: "any"` where supported for
arbitrary restores. Check restore invariants separately.

For `check_change` match both receipt subjects to the revisions under the same
laws. Compare joint step results and unchanged defects.
For migrations, even two checked `proveMigration` mappings can preserve a counter
while the replacement stops incrementing it. Compare legal inputs, transitions,
refusals, errors and observable effects on both versions where relevant.
Replay the same traces against their consumers, including concurrent requests
when applicable. For `checkConflicts`, bind all writers to actual shared storage.
For example, bind a retry worker’s `used` and the original writer’s `count` to
the same column. Check nested laws and demand checked, conflict-free results.

## Host gates and proof accounting

The host owns classification, evidence provenance and effect authorization.
In a gated Pi session, only the trusted host may reaffirm a live receipt
for an unchanged reply contract. Always recheck independent evidence.
Named finalization tools require fresh proofs.
Preserve findings on HOLD or REVISE. Never reroute a blocked action.
When using the portable gate, require an engineering plan and live receipt
for acceptance and dispatch. Never downgrade to a plain comparison.

Report the subject, method, result, fresh or reused proof, and material limits. Unless an exact
format takes precedence, finish with this line when counts are supported.

`GDP validation — N runs | CPU: C | GPU: G | mixed: M | unknown: U`

Deduplicate `telemetry.executions` by ID across workers. The portable
outcomes are `proved`, `unproved` (including a `refuted` HOLD code) and
`failed`. Count each execution once, excluding cached and blocked attempts.
Backend is separate: this adapter reports `unknown`, not inferred CPU. Use unknown for unattributed backends. Report zero only if observed.
If IDs are missing, counts unavailable or records conflicting or incomplete,
explain the gap and omit totals.
