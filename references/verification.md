# Ground truth, laws and evidence

Start with the behavior the user can observe. Derive expectations from
requirements, authoritative examples and the actual contract. If they conflict,
surface the conflict. A legacy defect is evidence about the baseline, not
automatically a requirement. Keep an independent expectation even when the
model writes the experiment, the implementation and the tests.

## Express the claim

Choose the smallest useful representation. Identify the affected consumers,
revision, legal inputs, starting and restored states, units, boundaries and
assumptions. Check that triggers are reachable and that the premises do not
assume the desired outcome. Distinguish invariants, transitions, bounded
histories and eventual progress. Include refusal, unchanged fields, retries,
interleavings and failure recovery where relevant.

For example, a monthly export must include the first instant of the month
and exclude the first instant of the next one. A count can stay correct when
one row replaces another. Check identities through the report and the actual
export in the agreed time zone. Challenge the law with the inclusive end and
a valid half-open interval. A migration may need both parity on valid behavior
and a separate law for a known defect.

Before observing results, give each requirement a checkable outcome and an
authoritative source. Include refused cases and unchanged consumers. Keep
different outputs and mandatory independent reviews as separate checks.
Pin the target, inputs, contract and revision. Change the contract ID when
scope or expectations change. Recheck affected claims on the final revision.

## Use local GDP-wired

Prefer a trusted project binding, configured local tool or installed SDK.
For npm, resolve from the calling project and inspect the package identity,
version, exports and actual capability before loading. Check the reader used
by a source checker. A missing CLI does not establish a missing SDK.
Use npm for explicitly authorized provisioning. Do not search unrelated
installation paths, fetch implicitly, change dependencies or upload code.

Choose the supported method that matches the claim. Existing rules or a
small in-memory model often suffice. For example, inspect `proveDecision`
for pure decisions, `proveSteps` for state changes and `proveLeadsTo` for
progress. With data-only access, use an authorized structured consultation.
Running imported code or checking a workspace needs its own authority.
Document abstractions such as saturating subtraction, rounding or excluded
restored states. Check supporting invariants and assumptions independently.

Verified example (`gdp-wired` 0.75.0, runnable with Bun or Node via ESM):

```js
import { rule, nat, when, proveSteps } from 'gdp-wired';

const cap = rule('monthly_cap')
  .params({ limit: nat })
  .inputs({ delta: nat })
  .state({ used: 0 })
  .step(({ limit, delta, used }) => ({
    used: when(used.plus(delta).atMost(limit), used.plus(delta), used),
  }));

const bounded = cap.law('used_within_limit', ({ used, limit }) => used.atMost(limit));
const monotonic = cap.stepLaw('used_never_decreases', (prev, next) => next.used.atLeast(prev.used));

const ok = proveSteps(cap, [bounded], [monotonic], { from: 'any' });
// Require ok.checked === true && ok.proven === true && !ok.assumes

// Plausible defect challenge: drop the guard and confirm refutation (stuck === 'sat')
const buggy = rule('monthly_cap_buggy')
  .params({ limit: nat })
  .inputs({ delta: nat })
  .state({ used: 0 })
  .step(({ delta, used }) => ({ used: used.plus(delta) }));
const bad = proveSteps(buggy, [buggy.law('used_within_limit', ({ used, limit }) => used.atMost(limit))], [], { from: 'any' });
```

Match each required statement to the actual subject, revision, method,
domain, law body and assumptions. Require nonempty coverage and both
`checked === true` and `proven === true` for each required proof. Inspect
translation coverage and replay where applicable. Reject stale, duplicate,
conflicting, omitted, sampled-only or unchecked evidence for a universal claim.
An exit code, cached label, generated certificate or unrelated law cannot
establish it. A bounded search without a witness does not prove impossibility.

### When a claim needs more

- For data-only proofs, match the exact rule, revision, law bodies, premises,
  names and counts to the receipt. A joint step verdict can repeat across
  rows. Isolate the failing step with its supporting invariants before
  assigning blame. For source checks inspect translation and replay coverage.
  Limit sampled claims to the cases exercised.
- For a failure, find a legal trigger. `why_not` searches invariants. For a
  transition, check the step law and replay a reachable counterexample.
  Induction failure alone can describe an unreachable state. With `conformTrace`
  compare independent observations along a nonempty trace. For arbitrary
  restores, check which invariants hold on load and use `from: "any"` where supported.
- For `check_change`, match `receipt.before` and `receipt.subject` to baseline and
  candidate under the same laws. Compare before/after verdicts and the joint
  step result. Empty regression lists can hide an unchanged bug. Recheck the
  full contract, including refusals. For `proveMigration` define the cross-version
  `preserves` relation. For equivalence compare domains and both directions.
- With multiple writers prove each one's own behavior, then check interference
  over the shared bindings with `checkConflicts`. Require `checked` and
  `provenConflictFree` to be true. Include all writers, aliases and nested laws.

## Test the connection

For a reported defect reproduce it on the baseline whenever possible and
preserve the input. Replay a legal counterexample through the real boundary
and check a healthy case. Compare the final implementation against independent
expectations, including separate consumers and preserved behavior. Confirm
selection and actual effects. For qualitative work assess the result directly
and state exactly which formalizable parts the solver covered.

For UI changes, render the actual target, exercise the affected interactions
and inspect the result at relevant viewport sizes and states. For performance
claims compare equivalent outputs on matched workloads, versions, hardware
and cache conditions. Repeat measurements and report variability and tradeoffs.

Report model evidence, implementation evidence and gaps separately. A
counterexample can establish a defect even when product acceptance is on HOLD.
If a required tool is unavailable, prohibited or inconclusive, name the
missing prerequisite and next decisive check. Continue all independent work.
Do not substitute a different proof obligation or weaken a claim to obtain a pass.

## Bound operations and telemetry accounting

When a host separately exposes a bound verification gate (such as `fi_verify` / `extensions.fi_verify`),
inspect its current contract before calling it. With the v6 schema, each action returns `{action, status, reason, ...}`:

- `{action:"list"}` returns `status: "OK" | "HOLD"` and `operations`.
- `{action:"check", operation}` requires input access and returns
  `status: "ACCEPT" | "REVISE" | "HOLD"`, `attempt`, `observed`, deduplicated
  `failed` requirement IDs and `telemetry: {runs, cacheHits, blocked, executions}`.
- `{action:"dispatch", operation}` needs separate live authority and returns
  `status: "ACCEPT" | "REVISE" | "HOLD"`, `attempt`,
  `effect: "not_started" | "unknown" | "committed"`, `reconcileRequired` and
  `failed`.

Never enable a gate, invent an operation or replace a required binding on your
own. An `ACCEPT` admission is distinct from `effect: "committed"`. Whenever
`reconcileRequired` is true, reconcile the operation ID before any retry.
Without a binding use permitted checks directly and keep any required bound
operation on HOLD.

When summarizing solver runs across checks or workers:

1. Never sum per-check `telemetry.runs` values blindly.
2. Deduplicate real runs by `execution.id` across `telemetry.executions`.
3. Exclude entries whose `outcome` is `"cached"` or `"blocked"`. Include
   `"proved"`, `"refuted"`, `"failed"` and `"unknown"` runs in the total.
4. Tally each unique real run once by its normalized `backend` (`CPU`, `GPU`,
   `mixed` or `unknown`).
5. If any check reports `telemetry.runs === null`, hits ledger saturation, or
   shows conflicting metadata for the same `execution.id`, explain the gap and
   omit the `GDP validation — ...` summary line.

## Portable JavaScript

For a reproducible decision without Pi, import `evaluate` and `guarded` from the
trusted [decision module](../pi/decision.mjs). In a compatible `fabric_exec`
kernel, include its declarations unchanged up to the export line and pass
inputs as data. Never evaluate untrusted source. Use this only for the calls
you control. Keep required GDP proofs, host gates and permissions in force.

- Pin the exact JSON of `{operation,contract,revision,mode,requirements,checks}`
  before checking. Use a stable operation ID, mode `local` or `shared`, distinct
  non-sparse requirement IDs and checks `{rid,id,source,expected}` with unique
  check IDs.
- Call `evaluate(plan, rows)` on reconciled evidence. Each row needs
  `{operation,contract,revision,rid,id,source,ref,status,actual}`. Use unique
  references, canonical nonempty strings and `status: "observed"` only after
  verifying provenance, terminal results and any required proofs. Leave gaps
  or conflicts on HOLD. A complete mismatch yields REVISE. Matching rows
  yield ACCEPT for the comparison alone.
- For a dependent effect, call `await guarded(pin, io)` only with trusted host
  callbacks. Synchronous `current()` is always required and must freshly obtain
  `{pin,rows,authorized,prior,coordinate}` from live evidence and authority
  immediately before each resource call. Portable callers with an asynchronous
  check source may also supply `inspect()`; `guarded()` then awaits `inspect()`
  and confirms synchronously with `current()` (synchronous hosts may omit
  `inspect()` so `guarded()` calls `current()` directly once per resource
  boundary). Require `prior: "clear"` from the service. With one writer use
  `dispatch(operation,revision)` returning `{committed: true}` on confirmed
  commit. For shared work require coordination permission, unique `attempt`,
  versioned `store.get` and conditional `store.put` plus atomic
  `dispatchIfCurrent(claim)` checking exact owner/version and returning
  `{admitted: true, result: {committed: true}}`. `guarded()` returns
  `{action: "dispatch", status, reason, effect, reconcileRequired, result?}`
  and converts dispatch exceptions into fail-closed `HOLD` with
  `reconcileRequired: true`. Confirm delivery independently and reconcile
  uncertain effects before retry.
