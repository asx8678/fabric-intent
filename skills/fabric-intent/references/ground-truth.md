# Establish ground truth

Ground truth is the basis for a particular claim, not the agent's verdict.
Use the smallest check that can tell a correct result from a plausible mistake.
A lookup may need just the original source. For wording, use the draft and
corrections; do not execute them. Do not impose a solver on non-engineering work.

## Before judging the result

1. **Identify what decides the claim.** The request and corrections set the goal,
   scope and exclusions. An applicable policy can define a business rule; a
   measurement can establish what happened. Existing code, tests and examples
   describe the baseline unless the contract explicitly makes them normative.
   Separate facts, assumptions, preferences and unresolved decisions.
2. **Look for a different interpretation that changes the answer.** Choose a
   concrete input on which the alternatives disagree. Use original evidence to
   settle the rule, not a vote, a proof or the candidate output. If the sources
   are insufficient or conflict, ask the decision maker one focused question.
   Continue independent work. Don't ask again about an explicit choice or
   delay a conclusion common to every relevant interpretation.
3. **Set expectations independently.** For material work keep a compact working
   record: claim ID, source and revision, domain, assumptions, expected result,
   preserved behavior, competing case, consumer and decisive check. Map back to
   the original request in both directions, including exclusions. No invented
   requirements. This is not a required user-facing report or a file to persist.
4. **Challenge the check.** Try a healthy control and a realistic wrong result
   in isolation. Would the observer detect the defect, or does it share the
   candidate's assumption? Change just the rule in a synthetic case: the
   relevant expectation should change. Changing just the implementation must
   not rewrite the expectation. Never mutate authoritative inputs or repeat a
   real effect for a test.

## Example: March orders

“Match the report” and “follow the New York calendar” are different contracts.
If New York is stipulated, an order at `2025-04-01T03:30Z` belongs to March,
even if both the report and export say April. One example doesn't identify
the policy: fixed UTC−4 agrees there but misclassifies `2025-03-01T04:30Z`.
Check both ends and compare ID frequencies against the original records.
An omitted interior order can pass every boundary check. Do not infer general
correctness from finite examples without establishing the model assumptions.

## Recheck and decide

Pin the target, rule, inputs and observer before inspecting results. If any
change, identify the affected claims and recheck them. Preserve unrelated
findings, but never reuse an old receipt across a changed plan. Never redefine
success to accommodate a result. Keep confirmed defects visible even when a
missing prerequisite puts overall acceptance on HOLD.

A trusted host can put source-derived checks in `plan.groundTruth` and require
them with `requireGroundTruth: true`. It must re-read the source and observe
the consumer independently. A label cannot supply evidence. The skill alone
cannot install a gate, prove authority or authorize actions. See
[verification](verification.md) and [engineering proof limits](gdp-wired.md).
