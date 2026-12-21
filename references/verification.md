# 4. Verify the design before changing anything

Derive expected answers from the governing requirement before seeing candidate
output. Check every ID against a source independent of the proposed solution.
For important claims, plan a separate check through the real boundary, an
independent calculation or a protected reference case. A second model sharing
the same assumption adds no proof.

Anchor expected values to the specification, a separate calculation or
an independent reference. Trace how the expected answer was produced.
A test calling the same helper or reading the candidate's output as its
expected result is circular. Use a different method or HOLD that claim.
A separate reviewer is useful only with independent evidence.

Test the **set of checks** against the original request. Try to construct a
wrong implementation that passes them all. Check whether it satisfies the
laws throughout their stated domain. Find a legal input that exposes the
wrong result. If the checks miss it, identify the missing obligation and
strengthen only what the request supports. Show that the revised checks reject
the wrong implementation while admitting a valid control. If an assumption
excludes that example, verify the exclusion at the real boundary or widen
the domain. Ask about ambiguous requirements rather than inventing them.
Not finding a loophole is not a proof of completeness.

For login and password changes, for example, verify valid and refused login,
a rejected change leaving the credential intact, and an approved change after
which fresh sessions reject the old password and accept the new one. Check
another account remains unaffected. Follow actual session policy. A success
screen alone cannot establish that the new credential works.

For defects, predict the original failure, expected repair and unaffected
control. Challenge checks with known bad results. Prefer controlled events
and clocks over sleeps.

For universal claims define the domain and assumptions. Check every case
in a finite domain or give a proof. For an invariant prove both that it
holds in every allowed initial state and that every allowed transition
preserves it, including relevant interleavings, restarts and retries. For
eventual outcomes justify progress separately. Seek a counterexample.
A reachable violation means REVISE for the claim it contradicts. HOLD an
unresolved claim unless other evidence settles it. A failed method alone
does not establish impossibility.

For expressible rules, [attempt gdp-wired](formal-verification.md) within
permission and budget. Derive the law independently of the candidate. Check
that the requested laws actually ran on the right revision, including any
supporting invariants, and that the trigger can occur. Distinguish modeled
progress under fairness from guaranteed delivery. If automation cannot decide,
use another sound argument where possible; never report a tool run by inference.

## What a test run establishes

Check the selection, test counts and assertions against the requested
behavior and revision. A runner may count an empty file as a passing test.
A successful exit with zero tests, only skips or unrelated coverage supplies
no evidence for that behavior. Preserve required commands and report the gap.
Correct discovery when authorized or use an independent permitted check.
Separate a required run from the behavior it tests, as in the
[decision rules](../SKILL.md#report-outcomes). For example, if the required
shipping test selected zero cases, mark its execution ID REVISE. HOLD the
shipping behavior unless independent evidence establishes or contradicts it.
If the run itself is uncertain, HOLD its execution ID too.

## Repeatable measurements

Lock the workload, inputs, environment, versioned harness, timing boundaries,
warm-up, cache state, concurrency, repeats and statistic before optimization.
Use representative data. Repeat comparable runs and retain raw measurements,
spread and aggregate. Include failures. Verify equivalent work and correct
outputs independently. If the baseline needs setup or writes, plan it as the
first approved experiment before edits. Never substitute a convenient proxy
for the requested workload. Remeasure when noise or drift could reverse the
decision. Correct biased samples or denominators from raw records when
possible. HOLD inconclusive comparisons.

Check material trade-offs on the same workload. Inspect tails, failure
rates, affected subgroups and resource costs where relevant. Report any
significant harm even if the headline metric passes. Distinguish a missed
requirement from a release risk. Do not silently expand the approved work.
