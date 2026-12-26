# Mandatory local GDP-wired

Use a trusted local binding for every substantive engineering task. Inspect
the approved project package, version, exports and capabilities before
loading it. A missing CLI does not rule out a local SDK. Never search unrelated
paths, fetch packages implicitly, run untrusted project code or upload sources.
Provision through npm only with explicit authorization. Respect data-only
access and host gates. If blocked, leave dependent acceptance on HOLD.

## Choose a law that can expose a real mistake

Before changing behavior derive falsifiable laws from the contract. Pick the
smallest useful representation. Define legal inputs, initial and restored
states, assumptions, units and consumers. Choose the method freely. For example,
use `proveDecision` for decisions, `proveRule` for invariants, `proveSteps` for
transitions and `proveLeadsTo` for eventual progress.

- **Integrity.** Match the subject, revision, method, law bodies, premises and
  coverage to actual local executions. Require nonempty, checked and proven
  obligations. Check translation and assumptions. Reject stale, copied,
  duplicate, omitted or conflicting evidence. Sampling or an unsuccessful
  bounded search cannot prove a universal claim.
- **Relevance.** Exhibit a legal path to the trigger under the claimed
  conditions, including guards on conditional steps. A counter starting
  at zero that increases only by two can never reach one.
  For progress, reach a state where the goal is still
  pending. Check fairness and the requested domain independently.
- **Sufficiency.** Try a plausible defect and a healthy control. Eventual
  progress beyond two allows a pause or a step from two to three. Neither
  satisfies a requirement to add exactly two on each step. A finite pause
  alone cannot establish permanent failure. Check the right law.
- **Correspondence.** Replay decisive traces against actual consumers.
  Verify the same inputs, observations and side effects independently.
  Keep unresolved gaps visible. For empirical work state precisely which
  formal properties the proof covers and test real behavior separately.

## Diagnose failures

In GDP-wired 0.75.0, `replayRefutation` checks the **last** transition of a
nonempty trace. Replay prefixes to expose temporary faults. Isolate the
failing step and its supporting invariants. Induction failure can describe
an unreachable state. Use `conformTrace` for independent observations,
`why_not` for invariant searches and `from: "any"` where supported for
arbitrary restores. Check restore invariants separately.

For `check_change` match both receipt subjects to the revisions under the same
laws. Compare joint step results and unchanged defects. For `proveMigration`
define what must be preserved and check both directions for equivalence.
For multiple writers verify individual behavior and interference via
`checkConflicts` including aliases and nested laws. Require checked and
proven conflict-free results.

## Host gates and proof accounting

The host owns classification, evidence provenance and effect authorization.
In a gated Pi session, only the trusted host may reaffirm a live receipt
for an unchanged reply contract. Always recheck independent evidence.
Named finalization tools require fresh proofs.
Preserve findings on HOLD or REVISE. Never reroute a blocked action.
When using the portable gate, require an engineering plan and live receipt
for acceptance and dispatch. Never downgrade to a plain comparison.

Report the subject, method, result and material limits. Unless an exact
format takes precedence, finish with this line when counts are supported.

`GDP validation — N runs | CPU: C | GPU: G | mixed: M | unknown: U`

Deduplicate actual `telemetry.executions` by ID across workers. Count proved,
refuted, failed and unknown executions once. Exclude cached or blocked
attempts. Use unknown for unattributed backends. Report zero only if observed.
If IDs are missing, counts unavailable or records conflicting or incomplete,
explain the gap and omit totals.
