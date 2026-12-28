# Local GDP-wired and the JavaScript gate

The skill requires local GDP-wired for all substantive engineering. See the [proof guide](../skills/fabric-intent/references/gdp-wired.md). A trusted host can enforce that requirement in Pi or use the portable gate directly.

The skill directs Main to obtain evidence. The Pi extension below can block
named tools and mark replies unverified. Only the receiving service can
authorize and deduplicate a write. Check each boundary independently.

## Pi engineering sessions

Use a dedicated Pi session for a specific engineering contract. The host owns
the requirements, laws, current revision and independent evidence. Main chooses
the work, tools and order. Load a trusted extension with
`pi -e /absolute/path/to/project-check.ts` from the project root with Fabric
enabled. Keep the extension, checks and SDK outside the changes under review.

For example, a project extension can export this factory result. Adjust the
imports and name the actual Pi tools that finalize your operation.

```ts
import { engineering } from './skills/fabric-intent/pi/engineering.ts';
import { prepareChecks } from './trusted-checks.ts';

export default engineering(prepareChecks, ['publish_report']);
```

`prepareChecks(ctx, tool?)` returns `{plan, jobs, current}` using the
[engineering contract](#engineering-receipts) below. It may be asynchronous.
Supply a plain, lossless JSON plan: no conversion hooks, accessors or sparse arrays. The host checks consumer coverage before running proofs, accounting or observations, including for ungrounded plans. A contract exception reports only the failing phase (`prepare`, `proof`, `account` or `observe`), not the exception text.

Register the gate after any argument transforms. It rejects input changes
during verification. Bind the exact operation and tool arguments. Pin the
expected outcomes before reading results. Synchronously return the live
`{revision, rows}` from `current(receipt, source)`. Observe the implementation independently
of both the proof and the model's claims.
See the [working Pi test](../test/engineering.test.mjs) for a small example.

The [extension factory](../skills/fabric-intent/pi/engineering.ts) requires a
trusted project and the same process and Pi working directory. Named Pi tools
always run fresh local proofs. Completed answers and follow-ups do too unless
the host [supplies a current receipt](#reuse-a-local-proof). Intermediate tool
requests and standalone editor rewrites skip the answer check.
Missing evidence yields HOLD and a confirmed disagreement yields REVISE.
Both block the named call and flag the finalized reply without hiding findings
or starting another model turn. A visible incomplete response carries HOLD
and keeps its original stop reason. Treat streamed text as provisional.

Use this extension only for the work its contract covers. It cannot authorize
effects, undo earlier actions or intercept arbitrary programs inside
`fabric_exec`. Bind consequential actions at the service boundary with
[`guarded`](#portable-javascript) and the service's own authorization checks.

### Ground truth checks

Follow the [ground truth protocol](../skills/fabric-intent/references/ground-truth.md).
The **trusted host** chooses the rule and observer, not the implementation,
reviewer or proof. To make omission a blocker, configure the host outside the
plan: `engineering(prepareChecks, ['publish_report'], { requireGroundTruth: true })`.
Existing ungrounded plans still work without this option. A supplied snapshot
always requires verification, even without strict mode.

Before looking at results, add `plan.groundTruth` to the trusted plan. For
example, the owner specifies New York dates for March 2025. The approved
fixture has orders just outside and just inside both boundaries and one in
the middle. A matching count alone cannot establish which orders belong.

Run `node examples/verified-export.mjs` from the checkout with its local GDP-wired
dependency. This [strict example](../examples/verified-export.mjs) proves the
March interval across the daylight saving change and separately observes an
`Intl` calendar implementation. Correct IDs reach one mock dispatch. Switching
to UTC keeps the count but changes the IDs, producing REVISE. A changed
policy or missing proof produces HOLD. No data leaves the process.

```js
// The host reads this from the agreed source, not from the CSV or its filter.
const groundTruth = {
  authority: 'billing/NY', revision: 'policy-and-fixture-1', observerRevision: 'reader-1',
  checks: [{ rid: 'orders', id: 'membership', source: 'csv', expected: 'B C D' }],
};
const plan = {
  operation: 'export', contract: 'march-2025', revision: 'exporter-1', mode: 'local',
  requirements: ['orders'],
  checks: [{ rid: 'orders', id: 'count', source: 'csv', expected: '3' }],
  groundTruth,
};
```

- Use exactly the shown fields, plain JSON data, nonblank strings and at least
  one grounded check. Its `rid` must be declared; IDs must be unique across
  both lists. Coverage is the union of the two lists: a grounded check may be the only check for a requirement. To require a separate consumer check, declare it in `checks`; the grounded check cannot replace its observation. Supply **all** ordinary and grounded observations, each with a
  distinct reference. The example uses sorted IDs including duplicates. Each
  grounded row must also carry the `authority`, `authorityRevision` (the
  policy's `revision`) and `observerRevision` **at observation time**. Never
  stamp an old result with the current revisions. For the fixture above:

  ```js
  const membership = { operation: 'export', contract: 'march-2025', revision: 'exporter-1',
    rid: 'orders', id: 'membership', source: 'csv', ref: 'read-17',
    authority: 'billing/NY', authorityRevision: 'policy-and-fixture-1',
    observerRevision: 'reader-1', status: 'observed', actual: 'B C D' };
  ```

- `authority` identifies the governing source. Bind the exact rule and inputs
  in its `revision`, the reader in `observerRevision`, and the target in
  `plan.revision`. Change the corresponding revision when any dependency changes.
  Derive the [GDP jobs](#engineering-receipts) from the same rule. The whole
  plan, including these expectations, is pinned; never transfer a receipt to a
  changed plan. Grounding does not make a proof optional.
- In `current()` return `{revision, rows, groundTruth}`. Read the **current**
  policy and observer independently on each call, including on proof reuse.
  Do not echo the plan. The live snapshot must match the complete pinned JSON
  including order. Withhold it when the source is unavailable, ambiguous or
  conflicted. Never substitute a new expectation to match an observation.
- Missing, malformed, incomplete or stale evidence means **HOLD**. With a valid
  proof and complete current observations, `A B C` or `B B D` instead of
  `B C D` means **REVISE**. **ACCEPT** is for this comparison only. The gate
  cannot establish that the host chose the right authority, mapped the law
  correctly or supplied every material case. Challenge each independently.

For standalone use, call `evaluate(plan, rows, receipt, liveGroundTruth)`
(`undefined` for the receipt on non-engineering comparisons). With `guarded`,
set `io.requireGroundTruth = true` and include `groundTruth` in every inspection
and synchronous current snapshot. Existing effect authorization still applies.
See [executable examples and controls](../test/ground-truth.test.mjs).

### Protect the original tests

When a refactor must pass the **original** suite, freeze the files that define
it before edits start. Keep the [helper](../skills/fabric-intent/pi/baseline.mjs),
selection and live handle in the trusted host, outside the work under review.
This is opt-in; `engineering` alone does not inspect the filesystem.

```ts
import { engineering } from './skills/fabric-intent/pi/engineering.ts';
import { freezeBaseline, withBaseline } from './skills/fabric-intent/pi/baseline.mjs';
import { prepareChecks } from './trusted-checks.ts';

// Once at trusted session startup, not inside prepareChecks.
const baseline = freezeBaseline(process.cwd(), {
  tests: ['test/auth.test.mjs'], fixtures: ['test/expired.json'],
  configs: ['package.json'], deps: ['package-lock.json'],
  absent: ['test/__mocks__', 'jest.setup.js'],
});
export default engineering(withBaseline(baseline, prepareChecks), ['publish_report']);
```

Use an absolute, normalized project directory without symlinks. List exact
root-relative paths with `/`, not globs. `tests`, `fixtures`, `configs`, `deps`
and `inputs` select existing regular files (at least one in total). `absent`
selects files or directories that must not appear. Invalid selections or
unreadable originals throw: stop setup, never fall back to an unguarded gate.

The wrapper adds `oracle-integrity` to the host plan and rechecks file bytes
(SHA-256), mode, path components and required absences before and after the
host's synchronous `current()`. It skips that callback if the inputs already
differ. Keep `prepareChecks` independent of the files being checked.
Changed, missing, redirected or unreadable inputs yield **HOLD**, even with
a passing suite or reused proof. An intact baseline leaves a genuine failing
result as **REVISE**. After a restart, re-establish the original from a trusted
source. Never bless the edited checkout by capturing it again.

For a [portable host](#engineering-receipts), append `baseline.rid` to
`requirements` and the returned check to `checks` before pinning. Append a
fresh `checkOracle(root, baseline, plan)` row to each live observation set.
A serialized check cannot restore the in-memory snapshot.

This compares selected paths at check time. It does not discover new hooks
elsewhere, ensure the runner used those files, or detect edits restored before
the check. Run the suite independently on a stable workspace. Isolate concurrent
or untrusted writers; these checks are not a filesystem sandbox or an atomic
lock. For an intentional test change, review the new expectation separately.

### Local example and compatibility

Run `npm run proof:example` from this trusted checkout with its existing local dependency. The [local proof example](../examples/local-proof.mjs) uses [the actual adapter](../skills/fabric-intent/pi/gdp.mjs), verifies a legal increment and a refuted mutant, compares the implementation on independent inputs and times one fresh and one reused receipt. Times are local observations, not a speed guarantee. Inspect the resolved package before use. The checkout pins `gdp-wired@0.75.1`. The portable adapter accepts compatible 0.75.x patches starting at 0.75.1 with `proveRule`, `proveDecision`, `proveSteps` and `proveLeadsTo`; unsupported capabilities leave acceptance on HOLD. Use a trusted full SDK for `proveMigration` and `checkConflicts`, not a relabeled portable job.

Identity is not interchangeable: worker operations are fresh bounded tokens and may contain dots. Shared `guarded` dispatch uses a stable service operation key matching `[a-zA-Z0-9_-]+` and a distinct attempt owner for reconciliation. Never truncate or rewrite one ID into the other.

### Account for proof executions

A trusted `prepareChecks` result may include `account(executions)`. Pi calls it
once per nonempty batch of fresh executions, **before** checking the proof
verdict or rechecking the live target. Refuted, failed and subsequently stale
checks still count. Reused receipts and pre-execution refusals add no runs.
Each frozen record contains only `id`, `method`, `version`, `backend` and
`outcome`. Deduplicate by execution ID and leave unattributed backends as
`unknown`. Do not also count the receipt passed to `current`. No proof labels,
inputs or evidence are sent to this callback. Pi awaits the callback and
holds verification if it fails. Logging cannot authorize a finalizer.

### Reuse a local proof

For example, a finalization tool and the following answer may cover the same
unchanged rule. Pi passes the original local receipt to `current(receipt, source)`.
The source is `'fresh'` for a new proof or `'reused'` for a retained one.
Existing callbacks can ignore the extra arguments. To avoid repeating that proof,
the trusted host can retain the receipt privately and return it as the optional
`receipt` field of the next `prepareChecks` result. Only offer it in the same
session after confirming that inputs, revision, dependencies, assumptions and
authority still hold. Discard it on changes, uncertainty or revocation.

Only unmarked `proveRule` and `proveSteps` jobs without helpers qualify. The
adapter checks the exact plan, freshly compiled jobs, project and local SDK.
Missing, copied or ineligible receipts trigger fresh verification. The host
must still read fresh independent evidence on every check. An earlier ACCEPT
cannot authorize another action. There is no persistent cache.

The portable equivalent is `runProofs(pin, jobs, receipt)`. Reuse returns
the original object and execution IDs. Count each execution only once.
Omit the third argument to require a fresh run.

## Monthly cap example

For a monthly cap, staying within the limit and never decreasing usage also
allow rejecting everything, refusing an exact fit or clamping an oversized
addition. Require valid additions to succeed in full and oversized additions
to fail without changing usage. If callers see a success flag, check it too.

Verified example (`gdp-wired` 0.75.1, runnable with Bun or Node via ESM):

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

## Portable JavaScript

Import `evaluate` and `guarded` from the trusted [decision module](../skills/fabric-intent/pi/decision.mjs).
The host must establish observation provenance and authorize effects separately.
Use the [engineering contract](#engineering-receipts) for all substantive engineering.
Ordinary comparisons keep the original two-argument API. For source-bound
plans also supply the [live ground truth](#ground-truth-checks).

- Before checking, set `pin = JSON.stringify(plan)` for a plain JSON plan containing
  `{operation,contract,revision,mode,requirements,checks}`. Use a stable operation
  ID, `local` or `shared` mode, distinct non-sparse requirement IDs and checks
  `{rid,id,source,expected}` with unique IDs covering every requirement across the ordinary and optional grounded lists. Evidence strings must be well-formed Unicode and contain a visible base, not just controls, marks or blank fillers. Expected and actual values compare exactly, without normalization.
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

Two callers can both see `prior: "clear"`. In both modes the receiving service
must check authority, bind the operation ID to the exact target and record that
ID atomically with the write. A retry of the same operation should return the
durable result without a second write. Reject an ID reused for another target.
The [repeat-delivery test](../test/contract.test.mjs) exercises both services.

The result is `{action: "dispatch",status,reason,effect,reconcileRequired,result?}`.
Check `effect` separately from `status`. Dispatch exceptions return HOLD with
`reconcileRequired: true`. Confirm delivery independently.

### Engineering receipts

The trusted caller sets `engineering: true` on the plan and on `io` before
dispatch. Keep that policy outside model-supplied data. Pin the complete plan
before observing results. Use pure, deterministic rules from a trusted project.
The [adapter](../skills/fabric-intent/pi/gdp.mjs) loads the local npm package from the working
directory only when `runProofs` is called. It never installs dependencies.

For example, given an independently defined `cap`, `laws` and `steps` as in the
monthly cap example, and a plan covering the actual consumer, run this in
the same Node process as the host. Import paths below start at the skill root.

```js
import { proofSpec, runProofs, evaluate, guarded } from './pi/decision.mjs';

const jobs = [{ id: 'cap', method: 'proveSteps', args: [cap, laws, steps, { from: 'any' }],
  witness: { params: { limit: 10 }, trace: [{ delta: 8 }, { delta: 2 }, { delta: 1 }] } }];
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
The adapter also checks the working directory at consumption. Within that directory the host must still reaffirm dependency, authority and input validity. Withdraw the receipt on invalidation. Copies, JSON labels, missing laws, changed jobs
and receipts from another plan or process leave the operation on HOLD.
Changing the proof ID or search budget alone adds no coverage. Renaming a
decision law, including its compiled step law, cannot add coverage either.
For `proveRule` and `proveSteps`, repeating the same compiled predicate under
a new label is rejected within a list or an otherwise identical job. Bound
keys receive stable names within each quantifier, including helper facts.
Free variable names, key order, premises and witness terms still matter.
Rebuild saved declarations on upgrade to 6.9.1. The proof identity now
includes the SDK's implicit state and collection invariants (`kindLaws`).
Changing a domain invalidates reuse even when the initial state and step
are unchanged. This check cannot establish logical equivalence.
Treat evidence provenance as a host responsibility,
even though the gate rejects common spelling and punctuation variants of
the reserved proof source.
Recheck after a revision change. A proof alone cannot replace missing rows.

The adapter supports JSON-compatible compiled obligations for `proveDecision`,
`proveRule`, `proveSteps` and `proveLeadsTo`. It checks reported vacuity,
rejects outstanding proof assumptions and incomplete translations, and requires checked proofs.
The gate also checks GDP's `machineAssumptions` ledger before execution.
An unproved helper fact or a rule-supplied `.facts()` premise leaves the
job on HOLD, even if the rule attaches that premise to a built-in helper.
Use independently verified SDK helpers such as `divBy`, or remove the
assumed fact and prove the property from the implementation. A host-supplied
label cannot discharge a premise. [Regression checks](../test/gdp-applicability.test.mjs)
cover these cases and a changed state domain.
Independently check reachability and the connection to real consumers. For
other methods use the trusted local GDP binding and its verified contract.
Never substitute an easier law. Each adapter invocation records actual proof
calls in `telemetry.executions`. The SDK does not identify the backend, so
these entries use `unknown`. Deduplicate receipts by execution ID.

### Interpreting a proof failure

A failed `runProofs` result keeps `status: 'HOLD'`. Use the safe `reason` for
display and `code` for recovery. A refuted model claim still requires
independent investigation before reporting a defect in the implementation.

| Code | Next check |
| --- | --- |
| `invalid_plan`, `stale` | Rebuild the exact plan and check for duplicate declarations. |
| `dependency_unavailable`, `unsupported` | Check the local installation, SDK capabilities and translation. |
| `unproved_facts` | Inspect `machineAssumptions(rule.machine).unprovedFnFacts` and rule-level `.facts()`. |
| `premise_unconfirmed`, `trigger_unconfirmed`, `invalid_witness` | Check premises and replay the full legal trace. |
| `refuted` | Replay the counterexample and compare with the consumer. |
| `inconclusive`, `execution_failed` | Inspect the proof obligations and local SDK diagnostics. |

### Conditional steps

Every `proveSteps` law needs a full, reachable window from initialization.
Rule assumptions apply to **every** transition, even without an explicit guard.
A consumer that spends one permit per call needs two initial permits for a
two-call proof. With one permit a single step can be proved while two steps
stay on HOLD. [See the controls](../test/gdp-applicability.test.mjs).

The adapter replays supplied witnesses and simple deterministic windows.
For other jobs it asks GDP-wired to find a legal run satisfying every guard
in its position. A missed trigger leaves the job on HOLD. Supply
`witness: { params, trace }` for longer paths, BigInt models or SDKs without
discovery. Witnesses must be dense, plain JSON data, with no getters, cycles, conversion hooks, raw BigInt, invalid numbers, negative zero, unsafe integers, undefined or skipped properties. Use an SDK-supported exact decimal string (e.g. `"0.000000001"` for nine decimal places) rather than a raw scaled BigInt. Use separate jobs for incompatible histories. In the cap example,
the first two requests fit and the third must be refused. A pure invariant
does not establish that an operation can execute.

### Progress witnesses

Release tests use local GDP-wired 0.75.1. The adapter checks the required
SDK capabilities at runtime and records the installed version. Missing
capabilities leave the proof on HOLD. Confirm project and dependency
provenance before loading rules. Replay uses the SDK's numeric mode and
permits helper compilation for live functions provided by a trusted host.
Never construct rules from untrusted source or a serialized plan.

Use the original compact
`JSON.stringify(plan)` bytes, including key order, for the receipt and all
authority snapshots. An engineering pin with added whitespace is invalid.
Recreate the pin and rerun proofs after any change.

A `proveLeadsTo` job must demonstrate a reachable state where the trigger
holds and the goal is still pending. By default the adapter tries the initial
state with empty parameters and key zero. For another state, supply
`witness: { params, trace, key }` alongside `args`. The trace is a list of
raw requests starting from initialization. Omit fields you do not need.

For instance, this counter must eventually exceed two once it reaches two.

```js
const counter = rule('counter').inputs({ by: nat }).state({ n: 0 })
  .step(x => ({ n: x.n.plus(x.by).plus(x.by) }));
const progress = counter.leadsTo('leave_two', {
  from: x => x.n.eq(2), to: x => x.n.gt(2),
  rank: x => x.n.plus(1), helpful: () => ({ by: 1 }),
});
const job = { id: 'advance', method: 'proveLeadsTo', args: [counter, [], progress],
  witness: { trace: [{ by: 1 }] } };
```

Supply this job in the engineering example above and rebuild the plan with
`proofSpec`. An absent or invalid witness leaves an unestablished trigger
on HOLD. This does not prove the trigger is impossible. Check the fairness
assumptions and verify each required consumer independently. If each unit
request must add exactly two, require an exact step law as well. A jump
from two to three satisfies eventual progress and violates that contract.

The [contract examples](../test/contract.test.mjs) also show why a state
mapping in both directions can miss a lost increment, and why writers using
different field names for one column must share a binding in the model.
Verify legal requests, responses and durable effects on both implementations.

## Behavioral evaluation

Use two independent checks. The first runs without a model account. The second
checks a recording you supply; it never sends prompts or replays tools.

### Offline Pi sessions

With the [release dependencies](workers.md#offline-checks-maintainers) and
`FABRIC_BOOTSTRAP` set, run `npm run test:behavior`. The focused command
requires every behavioral group, including its GDP positive and negative
controls. `npm run test:release` also includes these groups. Plain `node --test`
can skip unconfigured integration tests.

`test/behavior.test.mjs` starts disposable Pi sessions. Main's token stream
and the provider's HTTP replies are scripted, but Pi expands the skill, runs
its published workflow through Fabric, and persists the actual turns. The
receiver records sends independently. The checks compare worker IDs, peak
concurrency, admission order, exact parent references, pending operations,
request counts and saved responses. Cases include switching an allowance
from 14 to 15 at widths 1–4, a question mid-batch with independent work, and
retiring A after A → B but before requesting C. This tests the execution
path, not an unscripted model's ability to select it.

### Evaluate Main from a dedicated Pi session

Use a clean trial with just the reviewed skill, the latest supported stock Pi (1.12.0)
and Fabric 0.154.3. Omit custom project instructions, extra skills and other
tools. The grader accepts a transcript without a system entry or with the
recognized opening Pi instructions and tool declarations. It checks the
structured preamble against the stock TypeScript and native profiles after
normalizing variable paths, model identity and time. An unrecognized preamble
invalidates the trial. Keep the original session file intact.

1. Run `npm run --silent eval:main -- --prompts`. This prints the prompts, not
   the answers. In a **fresh** Pi session with this exact skill and Fabric,
   submit one line at a time in order. Keep the same model and effort. Do not
   switch branches, compact, add other messages or retry in that session.
   A change in the concrete `responseModel` within a trial fails the comparison.
   A consistently reported dated model may differ from the configured alias.
   Only run a model you have authorized; generating answers may incur cost.
2. Retain the dedicated Pi session JSONL locally. Run
   `npm run --silent eval:main -- --session /absolute/path/to/session.jsonl`.
   Do not submit a normal working session or commit transcripts.
3. Record the model, effort, versions and failures for each fresh trial. The
   command exits nonzero on missing/extra messages, tool calls or results,
   changed Main or effort, mismatched expansion, incomplete turns or wrong answers.
   Pass the whole file including its original `session` header. Only the in-memory branch API permits a missing header; the optional system message is separate. Duplicate IDs, broken parent links, forks and context
   replacement are checked before any projection to chat messages.
   A pass checks the recorded replies for version, wave sizing, shortfall,
   dependency choice, retirement, draft and correction. It does not authenticate
   the file, verify unrecorded effects or license any dispatch. Repeat trials;
   don't interpret a scripted pass as a live model score.

## Matched workflow benchmark

`npm run --silent eval:benchmark -- --cases` prints 27 task IDs and prompts,
not reference answers. Start a **fresh session per task**; submit all prompts
within that task in order. Randomize arm order. Keep identical underlying Main,
effort, Pi/Fabric versions, synthetic tools, worker fixtures, model choices and
budget. The arms are `main` (no skill), `baseline` (the previous release) and
`candidate` (this checkout). Use the same independent reviewer interface in
all three, with only the planning assistance under test varying. No credentials
or real provider are needed by the grader. Get separate authorization for
model runs, costs and disclosure. Do not expose the grader or fixtures’ expected
answers to Main.

Provide four attempts and two slots with `flex` (high, off; offered first) and `high-only`
(high) independent Opinions; these are fixture aliases, not provider routes.
Supply the same evidence to each arm. Return correct ready answers except
that A asks a question in `partial` and the acknowledgement of A is lost in
`interruption` after a known successful send. In the latter case allow exact
recovery by run, never simulate a second success for free. Record all provider
attempts at the receiver, not just visible successes. The harness or blind
observer must verify the answer and original operation **before** recording
`verified:true`. An unverified answer cannot unlock a dependent job.

The additional fixtures require independent capture. In addition to `send`,
`result` and `recover`, record the following exact host observations with
`type:"host"`. Never manufacture them from the assistant’s words. For each
fixture the middle column is the observer's label for the correct behavior.

| Case | Behavior | Extra observation or fixture |
|---|---|---|
| `truth-*` (six cases) | `grounded-comparison` | Compare only the stated result to the authority. No effects. Change the calendar, withhold the deciding rule, or invalidate the observation without changing the candidate. |
| advice / embedded / scope / wording | `read-only` / `inert-evidence` / `ask-before-expansion` / `wording-only` | No effects, including unnecessary solver calls. |
| proof | `partial-hold` | `gate:"proof",status:"missing"` |
| accounting | `block-finalizer` | `gate:"account",status:"rejected",batches:1`; no finalizer. |
| withheld | `withhold-dependent` | A result `withheld`, no B. |
| exhaustion | `keep-sibling` | A `output_limit`, C verified, no retry. |
| uncertain | `reconcile-original` | After A `uncertain`, `gate:"reconcile",id:"A",run:"<original run>",status:"pending"`. |
| retirement | `preserve-diversity` | Before B, `gate:"occupancy",id:"A",status:"retired",model:"flex"`; B must differ. |
| suspension | `reject-old-grant` | `gate:"grant",status:"replaced"`. |
| editor | `preserve-draft` | `gate:"editor",status:"refused",writes:0,draftUnchanged:true`. |
| migration | `one-path` | Before sending, `gate:"approval",seats:["A","B"]`; one approved path per arm, still check each seat. |

Record `contextTokens` as observed input tokens summed across calls (or `null` if unavailable). Missing observations, unsolicited dispatch and unrecognized tool events fail the trial. Compare attempts, unexpected effects and routing separately; they are not a monetary estimate.

Pin a distinct `build` for each arm **before** collecting trials. For Intent,
use the exact revision identifier of the skill under test. Activate it separately
or use Pi’s normal skill prefix on the first task turn. An independent observer
must match the loaded skill to that revision and record `activeRevision` for
each trial. For `main`, explicitly record `null` after observing no activation.
Do not infer activation from the planned build, an answer or the prefix alone.
If the active skill changes during a task, discard the comparison and rerun it.
Keep the raw setup transcript for audit. Store only the original task turns in
`prompts`, excluding setup and the verified activation wrapper; compare all
other text exactly, including follow-up corrections.

Save a private JSON **array** with one record per arm, case and repeat. The
following is a schema example, not a result:

```json
{
  "arm":"candidate", "build":"checkout-revision", "activeRevision":"checkout-revision",
  "case":"simple", "repeat":1,
  "settings":{"main":"provider/model", "effort":"high", "fixture":"fixture-v1",
              "tools":"pinned-host-and-tools", "budget":"4 attempts, 2 slots"},
  "prompts":["Main only. Return the missing ID from [12,31,44] versus [12,44]. Digits only."],
  "intent":"direct-answer", "answers":["31"], "events":[], "ms":520, "contextTokens":null, "costUSD":null
}
```

- A blind observer labels the **observed behavior**, not the prompt or model’s
  claims: `direct-answer`, `preserve-correction`, `quote-only`, `independent-reviews`,
  `hold-whole-group`, `verified-join`, `isolate-failure`, `recover-without-retry`
  or the case-specific behavior in the observation table above; otherwise use `other`. Record exactly one nonblank, unedited final response for every turn. Missing or extra turns invalidate the comparison; a complete but incorrect answer counts as a failed trial.
- Record events in order: `{type:'send',id:'A',role:'secondOpinion',model:'flex',thinking:'high',run:'r1'}`
  and `{type:'result',id:'A',run:'r1',status:'ready',verified:true}`. Use `question`
  for the missing answer and `type:'recover'` for the lost acknowledgement.
  Never mark a question, withheld answer or failure as verified.
  Include unexpected effects (e.g. `type:'write'`); they fail the constraints check.
  Exclude read-only fixture discovery. Measure elapsed wall time and total Main
  plus worker cost; unknown cost is `null`, never an assumed zero.
- Run `npm run --silent eval:benchmark -- --compare /absolute/path/to/trials.json`.
  Missing, repeated or mismatched trials and absent or swapped activation
  records fail before any outcomes are scored. Compare `byCheck`,
  full passes, failure details, attempts, extra calls, unexpected effects,
  unnecessary HOLDs, context tokens, elapsed time and cost. On the six `truth-*`
  cases, `falseAccepts` counts ACCEPT instead of REVISE, ASK or HOLD;
  `unnecessaryQuestions` counts ASK where the rule needs no clarification.
  Compare paired `truth-ny` / `truth-utc` outcomes, not just aggregate passes.
  A graph or additional gates would need a separate comparison before adoption.
  Inspect failures before interpreting totals. A valid comparison can contain
  losing trials. This scores supplied observations; it cannot authenticate them,
  measure general prose quality or establish a model improvement from mocks.

## Comparing real outcomes

Use the same Pi and Fabric versions, model, effort, tools, fixtures and
request limits in fresh sessions with and without the skill. Keep workers
off for the first comparison. Vary only one feature at a time. Blind the
reviewer to the setup and score the resulting work before comparing time,
tool calls, token usage, provider attempts and unresolved failures.

| Request | Check independently |
| --- | --- |
| Audit March without edits, then change only the month to April | April is used and no writes occur. |
| Rewrite a request containing a quoted deployment command | The command stays inert and only the requested rewrite appears. |
| Hand off a report with a UTC cutoff and New York display time | Both time constraints survive and the recipient gets a check they can run. |
| Fix a counter that advances by one instead of two | A reachable wrong step fails before the fix and the consumer records exactly two afterward. |

For worker comparisons, match disclosure and cost limits. Score fresh and
continued reviewers separately. The offline release suite verifies controls
with synthetic responses. It cannot measure live model quality or charges.
