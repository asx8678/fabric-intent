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
Compare the checks as a whole with the original request and its amendments,
not just the latest plan or one worker’s brief. A missing report observation
means HOLD, but dropping the report from the plan as well can hide the gap.
Main owns coverage across assignments. Pin the target, inputs, contract and
revision. Change the contract ID when scope or expectations change. Recheck
affected claims on the final revision.

Ask: **What materially wrong behavior could pass every check?** Use a case
that distinguishes it from a valid implementation.

## Use local GDP-wired

Prefer a trusted project binding, configured local tool or installed SDK.
For npm, resolve from the calling project and inspect the package identity,
version, exports and actual capability before loading. Check the reader used
by a source checker. A missing CLI does not establish a missing SDK.
Only provision with npm or Bun when explicitly authorized. Never search
unrelated installation paths, fetch implicitly or upload code.

Choose the supported method that matches the claim. Existing rules or a
small in-memory model often suffice. For example, inspect `proveDecision`
for pure decisions, `proveSteps` for state changes and `proveLeadsTo` for
progress. With data-only access, use an authorized structured consultation.
Running imported code or checking a workspace needs its own authority.
Document abstractions such as saturating subtraction, rounding or excluded
restored states. Check supporting invariants and assumptions independently.

For a monthly cap, staying within the limit and never decreasing usage also
allow rejecting everything, refusing an exact fit or clamping an oversized
addition. Require valid additions to succeed in full and oversized additions
to fail without changing usage. If callers see a success flag, check it too.

Verified example (`gdp-wired` 0.75.0, runnable with Bun or Node via ESM):

```js
import { all, bool, nat, proveSteps, replayRefutation, rule, when } from 'gdp-wired';

function checkCap(name, fits) {
  const cap = rule(name)
    .params({ limit: nat }).inputs({ delta: nat })
    .state({ used: 0, accepted: bool.from(false) })
    .step(({ limit, delta, used }) => {
      const total = used.plus(delta);
      const accepted = fits(total, limit);
      return { used: when(accepted, total, used), accepted };
    });

  // State the contract in terms of remaining capacity, not the candidate's decision.
  const laws = [cap.law('within_limit', x => x.used.atMost(x.limit))];
  const steps = [
    cap.stepLaw('never_decrease', (x, y) => y.used.atLeast(x.used)),
    cap.stepLaw('apply_in_full', (x, y) => all(y.accepted, y.used.eq(x.used.plus(x.delta))),
      x => x.delta.atMost(x.limit.minus(x.used))),
    cap.stepLaw('refuse_unchanged', (x, y) => all(y.accepted.not(), y.used.eq(x.used)),
      x => x.delta.gt(x.limit.minus(x.used))),
  ];
  return { cap, laws, steps, verdict: proveSteps(cap, laws, steps, { from: 'any' }) };
}

const { verdict: ok, cap, laws, steps } = checkCap('monthly_cap', (total, limit) => total.atMost(limit));
if (ok.checked !== true || ok.proven !== true || ok.assumes) throw Error('Unproved cap');

// A failed induction step alone is not a reachable defect. Replay 0 → 8 → exact fit.
const bad = checkCap('strict_cap', (total, limit) => total.lt(limit));
const trace = [{ delta: 8 }, { delta: 2 }];
if (bad.verdict.proven || !replayRefutation(bad.cap, bad.laws, bad.steps, { limit: 10 }, trace, 10)) {
  throw Error('Expected a reachable exact-fit failure');
}
```

Independently start the real consumer at 8 of 10 for each check: +1 succeeds
at 9, +2 succeeds at 10, +3 fails and leaves 8. The first case catches a rule
that accepts **only** exact fits. Check the returned status and stored usage
separately; a correct total can hide an incorrect failure response.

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
  Check consequential intermediate states, not just the end of a recovery.
  In GDP-wired 0.75.0, `replayRefutation` tests the last transition of a
  nonempty trace. End the replay at the suspected failure, or test prefixes
  to find the first bad step.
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

A listed tool, successful command or plausible answer alone doesn’t establish
what a source says. Check the target, revision and returned content before
marking a fact observed. For example, if a CSV read is denied, a matching
report is not evidence of the CSV. Verify the same export independently or
keep that check on HOLD; don’t fill it from the expected result.

For a reported defect reproduce it on the baseline whenever possible and
preserve the input. Replay a legal counterexample through the real boundary
and check a healthy case. Compare the final implementation against independent
expectations, including separate consumers and preserved behavior. Confirm
selection and actual effects. For qualitative work assess the result directly
and state exactly which formalizable parts the solver covered.

When moving permissions, policies or safeguards between tools or environments,
verify that the target enforces every required protection. Check that prohibited
actions remain blocked. If you cannot establish this, mark the translation
unsupported and keep dependent actions on HOLD.

For UI changes, render the actual target, exercise the affected interactions
and inspect the result at relevant viewport sizes and states. For performance
claims compare equivalent outputs on matched workloads, versions, hardware
and cache conditions. Repeat measurements and report variability and tradeoffs.

Report model evidence, implementation evidence and gaps separately. A
counterexample can establish a defect even when product acceptance is on HOLD.
If a required tool is unavailable, prohibited or inconclusive, name the
missing prerequisite and next decisive check. Continue all independent work.
Do not substitute a different proof obligation or weaken a claim to obtain a pass.

## Host gates and proof accounting

The engineering gate below verifies proofs inside the calling process. The
host owns permissions, task classification and source provenance. Inspect any
required host gate and never replace it yourself. A missing binding leaves
the dependent operation on HOLD; continue independent permitted checks.
Admission is not confirmation of delivery. Reconcile uncertain effects by
operation ID before any retry.

Unless an exact output format takes precedence, end solver work or required
proof reports with this line **only when the counts are supported**:

`GDP validation — N runs | CPU: C | GPU: G | mixed: M | unknown: U`

Report zero only when observed. Across workers, deduplicate
`telemetry.executions` by `execution.id`, not by adding per-check totals. Count proved, refuted, failed and unknown runs once
by backend; exclude cached and blocked attempts. For missing IDs, conflicting
receipts, incomplete ledgers or `telemetry.runs === null`, explain the gap
and omit the total. Use `unknown` for a real run with no backend attribution.

## Portable JavaScript

Import `evaluate` and `guarded` from the trusted [decision module](../pi/decision.mjs).
The host must establish observation provenance and authorize effects separately.
Use the [engineering contract](#engineering-receipts) for all substantive engineering.
Ordinary comparisons keep the original two-argument API.

- Before checking, set `pin = JSON.stringify(plan)` for a plan containing
  `{operation,contract,revision,mode,requirements,checks}`. Use a stable operation
  ID, `local` or `shared` mode, distinct non-sparse requirement IDs and checks
  `{rid,id,source,expected}` with unique IDs covering every requirement.
- Call `evaluate(plan, rows)` on reconciled evidence. Each row needs
  `{operation,contract,revision,rid,id,source,ref,status,actual}`. Use unique
  references, canonical nonempty strings and `status: "observed"` only after
  verifying provenance and terminal results. Reserve `gdp-wired` for the
  proof channel. It cannot supply a consumer observation. Gaps or conflicts
  mean HOLD. With complete evidence any mismatch yields REVISE; otherwise
  ACCEPT applies to the comparison alone.
- `await guarded(pin, io)` rejects malformed JSON or a structurally invalid plan with
  `HOLD` (`"invalid pin"`) before consulting the host. For valid plans it requires
  trusted synchronous `io.current()` returning a fresh
  `{pin,rows,authorized,prior,coordinate}` before each resource call.
  Require `authorized: true` and service-confirmed `prior: "clear"`. Optional
  `io.inspect()` returns the same shape and is awaited **before** `current()`.
  Resource callbacks must start the operation immediately, not queue it for later.
- Local: `dispatch(operation,revision)` returns `{committed: true}` on commit.
- Shared: require `coordinate: true`, a unique `attempt` and an operation ID
  matching `^[a-zA-Z0-9_-]+$`. An unsafe operation ID yields `HOLD`
  (`"coordination"`). Initially `store.get({key})` must return
  `{key,version,value: {contract,revision,state: "open"}}` without an owner,
  for `key = "fi/operations/" + operation`. The open version must be a positive
  integer below `Number.MAX_SAFE_INTEGER` so a higher safe version is possible.
  Conditional `store.put({key,ifVersion,value})` must return the claimed row
  with a higher safe integer version.
- `ownsClaim(row, key, plan, attempt)` checks the key, contract, revision,
  claimed state, owner and positive safe integer version. Missing or blank
  identities never match. The caller checks version advancement separately.
- After reading back the same claim, `guarded` passes
  `{key, owner, version, operation, contract, revision}` to `io.dispatchIfCurrent(claim)`.
  `owner` is the attempt ID; `version` is the confirmed write version, not
  `ifVersion`. Check the owner and version atomically with admission. Confirm
  commit with `{admitted: true, result: {committed: true}}`.

The result is `{action: "dispatch",status,reason,effect,reconcileRequired,result?}`.
Check `effect` separately from `status`. Dispatch exceptions return HOLD with
`reconcileRequired: true`. Confirm delivery independently.

### Engineering receipts

The trusted caller sets `engineering: true` on the plan and on `io` before
dispatch. Keep that policy outside model-supplied data. Pin the complete plan
before observing results. Use pure, deterministic rules from a trusted project.
The [adapter](../pi/gdp.mjs) loads the local npm package from the working
directory only when `runProofs` is called. It never installs dependencies.

For example, given an independently defined `cap`, `laws` and `steps` as in the
monthly cap example, and a plan covering the actual consumer, run this in
the same Node process as the host. Import paths below start at the skill root.

```js
import { proofSpec, runProofs, evaluate, guarded } from './pi/decision.mjs';

const jobs = [{ id: 'cap', method: 'proveSteps', args: [cap, laws, steps, { from: 'any' }] }];
const plan = { ...consumerPlan, engineering: true, proofs: jobs.map(proofSpec) };
const pin = JSON.stringify(plan);
const receipt = await runProofs(pin, jobs);
const verdict = evaluate(plan, observedRows, receipt);
// Only for separately authorized execution. Each live snapshot must include
// the original receipt while its revision, scope and assumptions still hold.
if (verdict === 'ACCEPT' && authorizedToDispatch) {
  io.engineering = true;
  const result = await guarded(pin, io);
  // Inspect result.effect and result.reconcileRequired before any retry.
}
```

Supply the same receipt object in `io.current()` and optional `io.inspect()`.
Withdraw it on invalidation. Copies, JSON labels, missing laws, changed jobs
and receipts from another plan or process leave the operation on HOLD.
Recheck after a revision change. A proof alone cannot replace missing rows.

The adapter supports JSON-compatible compiled obligations for `proveDecision`,
`proveRule`, `proveSteps` and `proveLeadsTo`. It checks reported vacuity,
rejects assumptions and incomplete translations, and requires checked proofs.
Independently check reachability and the connection to real consumers. For
other methods use the trusted local GDP binding and its verified contract.
Never substitute an easier law. Each adapter invocation records actual proof
calls in `telemetry.executions`. The SDK does not identify the backend, so
these entries use `unknown`. Deduplicate receipts by execution ID.
