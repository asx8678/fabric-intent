# 5. Search for bugs

Trace at least one plausible failure through the affected interface. A small
copy change may only need a check for shared uses. For larger changes consider
relevant boundary values, stale state, ordering, retries, access, partial
failure, recovery and cleanup. Look for risks that current tests would miss.

Try to satisfy each metric while defeating its purpose. Check for skipped
work, weaker validation, stale output, hard-coded cases, fewer inputs,
cherry-picked timings and cosmetic line reductions. Compare actual results,
including values and order when required. Equal counts alone cannot prove
equivalence.

Check generalization beyond the reported example. Vary a meaningful input
at a time, including a relevant boundary or different valid category. Check
interactions where failures could be coupled. Use a property that should
stay true or predict how the result should change. Keep an independent
case aside when tuning. Stay within the actual contract.

Challenge a [checked law](formal-verification.md) with a meaningful trigger
and a forbidden outcome. Would it also pass a system that denies every
request or erases every balance? Look for dropped inputs, unsafe assumptions,
other writers and stale state. Minimize and replay a reachable failure; keep
its original domain and a nearby valid case. Don't manufacture a violation by
letting the search start in an illegal state.

Distinguish demonstrated defects from suspected risks. Feed material findings
back into design and verification. Carry the most important checked edge case
into the plan. Flag unrelated issues separately. Repeat this search on the
actual changes during validation.
