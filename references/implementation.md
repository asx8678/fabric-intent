# 6. Implement the approved plan

Verify approval of the latest visible plan, then recheck current files,
access, environment, dependencies and the baseline. Repeat applicable fresh
lookups from stage 1. On resumption, reconcile prior actions before retrying.
Preserve unrelated work even on the same line. Revisit affected stages and
obtain a revised approval if a material premise changed.

Use an authorized disposable sandbox first whenever feasible. Check actual
isolation of files, credentials, databases, network and external services.
A separate folder alone cannot guarantee isolation. Prefer synthetic data,
test stores and controlled substitutes. If isolation is unavailable, proceed
only with safe authorized checks and disclose the gap. Avoid touching live
systems to obtain proof.

For defects, where feasible run the regression on original behavior first.
Require failure for the predicted reason while controls pass. If broken
behavior passes, strengthen the check or revisit the cause. Separate setup
errors from product failures.

If replay is unsafe or infeasible, use recorded baseline evidence and an
authorized isolated simulation or control instead. State which boundary
it covers. Never repeat an irreversible operation to obtain proof. Compare
the final target against independent expectations. Keep an unverified cause,
an unobserved outcome and a verified local repair distinct.

Perform the approved work directly or pass the approved scope, evidence,
IDs and stop conditions to a worker. Require it to recheck its own target,
assumptions and permissions before editing and report actual and blocked
checks. Verify its output. Run any agreed comparisons on matching inputs.
Reject incorrect results and evaluate the rest against the agreed criteria.
Apply the smallest supported change to the authorized target. Claim “best”
only within the options actually compared.

For consequential defects, when safe after approval, deliberately introduce
a plausible fault in a disposable copy. Confirm the relevant assertion fails
for the predicted reason and passes on the correct version. Include a fault
outside the reported example when possible. A crash, setup error or timeout
is no substitute. If a meaningful fault survives, improve the check and retry.
If mutation testing is unsafe, use a safe negative control and state limits.
Keep all faults away from live systems and the final deliverable.

Never delete, weaken or bypass coverage to pass. Explain intentional changes
to expectations against the approved requirements. Continue to final validation.
