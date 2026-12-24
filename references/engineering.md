# Engineering workflow

Work backward from what the user must be able to observe. Use the
[core rules](../SKILL.md#authorize-a-change) for scope and consent. This guide
adds no permissions, required files, background jobs or extra approval stage.

## Establish the contract

GDP-wired is mandatory for substantive design, analysis, debugging, reviews, repairs, refactors, migrations and workflow changes, even without the Pi gate. Before edits record ground truth and derive named [laws](formal-verification.md) including state, interference and progress. Pin a compact table: ID, source/revision, consumer, domain/units, assumptions and enforcer, law, method and binding, legal trigger and disproof, control, proof result, observations and decision. Keep bulky artifacts separate. Seek legal failures on the baseline; run the [local solver](adapters/gdp-wired.md) on proposed behavior before relying on it. Challenge each family, then rerun on the final revision. Missing or inconclusive proof is HOLD.

## Choose the work

No recipe is required. Compose permitted calls, loops, fan-out and joins directly. Keep plans private and in memory unless saving is authorized. Bound concurrency, recursion, time and spend. Independently change tactics, worker roles, branch structure or equivalent authorized sources. A disappearing source may have a substitute; a denial may not be bypassed. Bind prerequisites to effects, not step names. Recheck changed dependencies, never drop a required consumer or resurrect consent. Preserve independent work. Replan only material changes to outcome, targets, effects, privacy, limits or required methods.

For each R-ID, identify the affected consumer and a plausible wrong result.
Choose the smallest observation that distinguishes it from success. Include
what must stay unchanged. Trace backward to the inputs, prerequisites and
permissions needed for that observation. Share setup across checks when safe.
Keep mandatory steps. Add optional ones only to close a gap or enable required
work. As facts change, adjust the remaining steps, not the success criteria.

Use existing project checks where they suffice. Inspect how they select tests,
what they assert and what they write. Prefer one local check to a team of agents.
Run independent checks together only if authorized and they cannot disturb one
another's inputs. Wait for actual prerequisite results, not just task completion.

| If you discover… | Adapt the workflow |
| --- | --- |
| One local defect | Reproduce through the affected entry point, repair in scope and recheck with a neighboring control. |
| A separate required consumer | Run the same cases through that path too. A shared helper passing doesn't establish either integration. |
| A visible interaction or speed target | Observe the actual interaction or [measure matched workloads](verification.md#measurements). An isolated unit test can't establish the user outcome. |
| A rule over inputs or histories | Derive [laws](formal-verification.md) and apply the [local GDP-wired route](adapters/gdp-wired.md) per claim. Check a legal failure and a valid control against the model and the real consumer separately. |
| A missing prerequisite | Use a permitted equivalent observation if it answers the same question. Otherwise keep that claim open. Continue independent checks. |

Preserve required methods even when another check would be cheaper. Fit the
selected work into the existing numbered plan, including any new tests, fixtures,
isolation or review. Don't edit, rehearse a patch or create tests during discovery.
If safe reproduction needs a new test, include it in the repair plan. After
approval run it on the original behavior **before** applying the repair.

## Pin the checks

Derive expectations independently of the proposed fix. For each check keep its
ID, R-ID, source, fixture, expected observation and the command or manual action
that exercises it. Identify what should fail on the original and what must pass
on both. For linked checks use the [acceptance contract](verification.md#acceptance-contract).
Keep expectations fixed across candidates; bind each run to its own actual revision.

Example: in the agreed reporting zone the March report must keep order A at
March 1 00:00 (R1), include B at March 31 23:59 (R2) and exclude C at April 1
00:00 (R3). For this fixture require exactly A and B, once each in either
order (R4). These are the checks, not observations or a file to create:

```json
[
  {"rid":"R1", "id":"A", "source":"report", "expected":"included"},
  {"rid":"R2", "id":"B", "source":"report", "expected":"included"},
  {"rid":"R3", "id":"C", "source":"report", "expected":"excluded"},
  {"rid":"R4", "id":"all-ids", "source":"report", "expected":"[\"A\",\"B\"]"}
]
```

With all three fixtures present, inspect returned IDs. Getting only A reproduces
the missing B. Getting A and C gives the right count but fails R2, R3 and R4.
For R4, sort a copy of the complete returned ID list and encode it as compact
JSON. Don't filter to known IDs or remove duplicates: `[A, B, X]` and `[A, B, B]`
must both fail. If CSV is also required, add distinct CSV checks. If the zone is
unclear and changes the expected IDs, settle it before choosing a cutoff.

## Repair within bounds

Before the first patch, set a small attempt limit and a stop condition within
user, project and host limits. Count partial attempts too.

1. **Reproduce.** Observe the specific failure and passing control. A setup
   error, unrelated failure or skip isn't reproduction. If the target already
   passes, reconcile the original inputs, version and path before proposing a
   fix. Where reproduction is unsafe, use permitted records and state the gap.
2. **Diagnose.** Find the first divergence. Predict a result that separates
   competing causes. For example, compare the parsed local date with the bound
   sent to storage before changing either. If a premise or scope changes
   materially, [stop and revise](../SKILL.md#act-and-reconcile) affected work.
3. **Repair and verify.** Within approval, make the smallest sufficient change.
   Run the pinned checks and affected regressions through the final consumer.
   Compare test and fixture changes against the originals. Don't loosen an
   assertion, update a snapshot to match the fix, hide a skip or change the
   selector to turn a failure green. Correct a faulty check only within approval.
   Preserve its requirement, invalidate dependent evidence and demonstrate
   detection on the original fault again.
4. **Decide before retrying.** Require both live authority and remaining budget.
   State what changed and what observation would distinguish the new hypothesis,
   or specify the noise a bounded repeat will measure. Otherwise stop.
   If fixes fail alike, test their shared assumption first. Stop when the budget
   runs out or no decisive step remains. Give the failure, what remains unknown
   and the smallest useful next check.

## Finish or resume

Inspect actual results, including which assertions ran. An author's summary,
exit code or unchanged Git commit alone cannot establish success. Check
[evidence freshness](verification.md#ground-truth-and-coverage) before reuse.
On interruption [reconcile](consequential-work.md#resume-or-hand-off) authority,
prior effects and pending work first. Carry forward the attempt count, last
observed failure and pending check in the handoff; don't create a journal or
shared checkpoint by default. Never reset the budget or replay an uncertain
effect. If the tested inputs changed or cannot be matched, rerun affected checks
only when safe and authorized; otherwise report **HOLD**. Don't overwrite
concurrent work to recreate a pass.

Report demonstrated matches, confirmed mismatches and missing evidence per
requirement. A skipped mandatory run fails the procedure, not necessarily the
product. Without execution tools, give the exact check and expected result,
not a claim it ran. A verified patch doesn't authorize publication.
