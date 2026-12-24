# Verification when the answer is not obvious

Follow the [core evidence rules](../SKILL.md#establish-what-would-count). A safe read may be enough. Use [GDP-wired](adapters/gdp-wired.md) for all substantive engineering, including reviews, and whenever otherwise required. Hold any conclusion that depends on missing evidence.
Don't add a test or rehearse a patch before [authorization](../SKILL.md#authorize-a-change).

## Acceptance contract

Choose evidence by risk, not a fixed workflow. Levels guide effort, never
permission, spending, delegation or storage. Use the lowest sufficient level
for each part, retaining all required checks and approval rules.

- **L0 Direct:** answer a simple question from the decisive observation. No ceremony.
- **L1 Standard:** check the changed behavior and an unchanged control locally.
- **L2 Guarded:** for linked checks or shared inputs, pin the contract below
  and guard each dependent call. Keep independent work moving.
- **L3 Critical:** for sensitive, irreversible or hard-to-recover effects, also
  verify [authority and prior effects](consequential-work.md#three-different-questions),
  challenge the result independently and apply relevant [laws](formal-verification.md).
  Use a separate reviewer only when authorized; don't waive a required review.

Before collecting results, pin one contract per dependent operation. Bind its
stable identity, request and amendments, scope and exclusions, applicable plan,
final candidate revision (including inputs and configuration) and R-IDs. For
**each** ID list the required checks, sources and expected observations, including
any independent review. Check coverage against the request, not the tests that
happen to exist. Keep the live grant separate. A draft isn't an approved scope.
When a material input changes, stop affected work, recheck authority and issue a
new contract revision. Preserve unaffected results only with verified independence.

Select checks as data, not new decision code. Require one attributable current
observation per obligation. Missing, duplicate, unexpected, disputed or stale
evidence means **HOLD**; a confirmed counterexample means **REVISE**; only a
complete match means **ACCEPT**. Report individual failures even when another
check is unresolved. A method that demonstrably didn't run fails that method,
not necessarily the product. Apply this rule directly without Fabric; with
Fabric use the [fixed evaluator](adapters/guard.md#fixed-acceptance-evaluator).
A match establishes neither permission nor completion of the next action.

## Ground truth and coverage

Separate the desired result, the rule that defines it, the current observation
and the suggested implementation. Look for an existing solution through the
active entry point, configuration and actual version. Verify compatibility
against the resolved API. Distinguish installed, locked and published versions.
Check changing external facts at primary sources only if permitted. Resolve
conflicts by authority, scope and freshness; repeated copies aren't corroboration.
Cite paths, symbols or accessible records. Don't reveal secrets or search
unrelated sources.

For historical “why” questions, cite the reasons recorded at the time.
Separate later accounts and observed effects from the original rationale.
Label inferences. If the record doesn't establish the motive, say so.

For absence or uniqueness define the population. Inspect aliases, generated
registrations, ignored branches, pagination, filters and truncation. An empty
search isn't proof. Limit claims to inspected coverage. One valid counterexample
can refute a broader claim even when coverage is incomplete.

Tie material observations to the requirement ID, artifact and revision, inputs,
effective configuration, environment, method and raw result. Share common context
once. A changed premise, dependency, test or artifact invalidates dependent
claims unless independence is established. Don't fabricate run IDs.

For a test run, match the command and selected assertions to the actual check
contents, fixtures, tested build and relevant configuration. Include uncommitted
and untracked inputs that affect the result. Use trusted build records, content
comparisons or an isolated snapshot. Check for drift during the run and again
before reuse. A branch name, commit or matching test name can hide different
contents. If identity or coverage is uncertain, don't reuse the pass. Preserve
independently verified results that still match.

## Investigate and choose

Follow the active path from the caller through storage, affected interfaces,
shared state and indirect consumers. Match traces to the request, build, time
window and effective options. Include retries and successful neighbors. Missing
logs don't disprove an incident. Follow the first divergence. Vary one factor
where competing explanations predict different outcomes. A valid violation
doesn't establish frequency or cause. Don't patch a suspicion.

When one rule covers independent entry points, such as single and bulk
imports, check each within the permitted scope. Report which paths remain
unverified. Finding another path doesn't authorize changing it.

Compare alternatives only for material trade-offs or on request. Include no
change. For repairs, distinguish a narrow correction, a root-cause fix and
broader prevention only where they differ. For each, state what changes, what
remains unfixed, risks and follow-up work. Recommend the simplest option that
meets all requirements; flag any scope expansion rather than assuming it.
Apply the same criteria, refusal cases, resource limits and recovery conditions.
Remove proposed mechanisms together as well as individually.
Explain the deciding constraint or distinguishing history. Preserve state
whose absence lets two cases requiring different outputs become indistinguishable.

For uncertain designs propose an isolated experiment with a prediction,
control, budget and stop rule. Include it in the plan; don't represent an
untested recommendation as proven. For defects reproduce safely before repair.
If replay would be unsafe, preserve redacted incident records and use a
permitted simulation. State which historical or production claims remain open.

## Independent expectations

A test that calls the candidate helper to calculate its expected value is
circular. Use a separate calculation, protected reference or direct observation.
A reviewer with the same blind spot adds little. Challenge the checks as a
set. Could a constant answer, skipped work, shared mutable snapshot or a
hard-coded example pass them all? Include boundary cases, an unlike category,
interactions and a held-back example. Check values and order, not just counts.
Use [proof methods](formal-verification.md) where the domain warrants them.

When removing or replacing tests, compare which faults the old and new
suites detect, not just how many tests pass. Preserve detection of faults
that still violate the current requirements. Distinguish predicted detection
from observed failures.

Only with explicit permission for fault injection, introduce a plausible defect
in a disposable copy. A discovery-only grant doesn't cover this. Require the
relevant assertion to fail for the predicted reason and pass on the valid
version. A crash, unrelated assertion, setup failure or timeout doesn't count.
If a fault survives, strengthen the check only where the contract supports it.
Never inject faults into live systems. Prefer controlled events to delays.

For UI work trace the route, styles, overrides and project conventions. Observe
actual renders in the relevant state, viewport, theme and interaction mode.
Report source-based predictions separately from visible results.

## Measurements

Define scope, metric, units, direction, threshold and denominator before comparing.
Compute from the measured baseline without premature rounding. For fixed work,
speedup is old time divided by new; fractional reduction is (old − new) / old.
Use an agreed absolute measure when the denominator is zero. Resolve conflicting
examples before optimizing. Distinguish throughput, latency and resource usage.

Locate the bottleneck. Freeze inputs, versioned harness, environment, cache,
warm-up, concurrency, timing boundaries, repeats and statistic. Measure the
baseline before edits. Apply the [discovery write rules](../SKILL.md#authorize-a-change)
to the harness and its side effects, including caches. Retain
raw results, spread and failures. Verify equivalent work and correct outputs
independently. Check tails, subgroups and costs. Repeat if noise could reverse
the conclusion; keep incomparable measurements unresolved. For line counts
use identical file, format and exclusion rules including moved or added code.
Don't count deleted coverage or minification as simplification.

## Final checks

Reread the request and amendments. Verify complete delivery, not just the diff.
For literal changes check factual instructions at their defining source and
trace the consumer. Capture the agreed inventory first. For a creation verify
prior absence. Compare all agreed files against independently constructed
expected bytes, including additions, removals and pre-existing changes. Report
any unchecked boundary.

Exercise the affected interface and downstream journeys on the final target.
Rerun relevant regressions, controls and measurements. Inspect selection, actual
assertions, skips and exclusions: an empty file can appear as a passing test.
Judge procedure and product separately. Don't weaken coverage. Compare failure
signatures, assertions and symptoms under matched conditions, not just totals.
Separate pre-existing, resolved, changed and new failures. Explain intentional
expectation changes. Check linked conditions together, or separately only where
the contract actually assigns different modes.

If different fixes fail the same check, look for an assumption they share.
Before relying on it again, name it and test a prediction that would differ
if it were false. If you can't check it, report the gap. The same symptom
alone doesn't establish a common cause.

When successive repairs expose new cases of the same underlying failure or
introduce related regressions, pause those repairs and reassess the cause.
Compare a root-cause fix, a narrower fix and no change. If the approved scope
or premises change materially, [revise the plan](../SKILL.md#act-and-reconcile)
and obtain renewed consent before resuming the affected work.

For a material gap, give the smallest decisive check, expected observation and
control. For a retry state the changed premise and distinguishing prediction,
or a controlled repeat to quantify noise. Respect budgets. Stop when no useful
permitted check remains. Report enough setup, inputs, commands, evidence and
limits to reproduce the decision. Keep release advice separate from acceptance.

When [resuming or handing off](consequential-work.md#resume-or-hand-off),
report current authority separately from what the evidence establishes. For
structured multi-finding tables, confirmed vs. hypothesis vs. missing-test
labels and workflow route summaries, follow
[presentation](presentation.md#explain-results-in-a-consistent-order) without
deriving solver execution counts from diagram nodes or assertions.
