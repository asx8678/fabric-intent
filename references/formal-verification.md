# Prove the right claim

Use for subtle domains, rules or histories. Choose a method for each claim,
not a tool for the whole task. Tool use isn't evidence by itself.

## Define the domain before the check

Write down the forbidden observation and an allowed one. Define the starting
and loadable states, legal inputs, events, transition boundaries and observable
results. Include denials, unchanged state and side effects where promised.
Check units, precision, rounding, signedness, overflow, missing values, aliasing
and storage semantics. Show that every restriction is enforced at the real
boundary. Don't silently assume trusted callers or serialized operations.

## Pick the smallest decisive argument

- For a bound, prove it initially and show every legal transition preserves it.
  Include restarts and arbitrary permitted loaded state. Prove any supporting
  invariants together. For a conditional guarantee show a legal trigger; for
  equivalence check both directions. A system that refuses every request may
  satisfy safety while failing its purpose.
- For a small finite domain, justify completeness, enumerate all cases and
  compare with independently derived expectations. Report the actual coverage.
  For an unbounded domain a finite search can refute but cannot generally prove.
- For ordering and interference, compare legal histories. Include all writers,
  reads, stale state, retries and partial commits. Split non-atomic steps.
  Use controlled schedules or a formal model if examples alone can't settle it.
- For migration define a relation between old and new observations, not just
  separate invariants. For isolation compare two executions holding public inputs
  fixed and varying another principal's data. Include visible refusals and effects.
- For progress explain why a pending state cannot last forever. Identify helpful
  events, a decreasing measure where relevant, delivery assumptions, recovery
  and scheduler fairness. Try starvation. Distinguish weak fairness for a
  continuously enabled event from strong fairness for recurring opportunities.
  A fixed observation window or a safety property alone doesn't imply progress.

For [eligible claims](../SKILL.md#establish-what-would-count), use the local
[gdp-wired adapter](adapters/gdp-wired.md) during diagnosis as well as verification.
Seek a legal counterexample on the baseline. Check the fix against the same law,
any failing trace and a valid control. For example, if the latest search wins,
start A then B and finish B then A. B must appear and A must not replace it.
Replay both completion orders in the actual UI.

When a project or user requires a method, check the designated route within
permission. Never infer permission from a package or guide. A blocked run
stays a separate procedure gap even if another argument settles the result.

## Challenge and connect

Try a plausible wrong implementation against **all** obligations. Look for
vacuous premises, unreachable triggers, dropped inputs, observationally invisible
failures and assumptions shared with the candidate. Require a valid positive
control as well as a rejected fault. Don't invent behavior beyond the contract.

An induction failure can start in an impossible state. Find a legal path or a
permitted loaded state, minimize the history and replay without losing the
violation. Distinguish failure to prove from a proved failure. A model witness
is a product counterexample only if the implementation admits it.

Bind results to IDs, revision, domain, method, checked statements, assumptions
and budget. Independently observe actual inputs, outputs, state and committed
effects. Test a mismatched observation. Conformance of sampled runs is not an
all-runs proof. Recheck affected claims on the final revision and report model,
source and runtime coverage separately.
