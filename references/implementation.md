# 6. Implement the authorized change

Recheck approval of the latest active plan (not cancelled, rejected or
superseded) or all [direct edit conditions](../SKILL.md#authorize-a-change).
Recheck current files, access, environment, dependencies and baseline,
including applicable fresh lookups. Reconcile prior actions before resuming. Preserve unrelated work even
on the same line. Stop on material drift; reassess and obtain fresh authority.

For a Lightweight copy edit, compare the intended result in memory; don't
rehearse a second write. For other changes use an authorized disposable
sandbox first whenever feasible. Check actual isolation of files,
credentials, databases, network and external services.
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

Apply the smallest supported change. For delegated plans, separate roles:

- **Planner:** pass the approved target and exclusions, IDs, evidence, checks,
  allowed actions and stop conditions. A prompt alone is not an execution grant.
- **Worker:** verify the grant against the host and actual target. Don't restart
  the planning workflow. Preserve concurrent edits, stop on drift and return
  the diff, observed results and blocked checks. Don't self-certify the outcome.
- **Verifier:** independently reconstruct requirements from the request and
  amendments. Inspect the actual artifact and action history, rerun safe checks
  on matching inputs and challenge a false pass. Report decisions and gaps.
  Verification alone grants no repair rights; route defects to the authorized
  owner. If separate agents are unavailable, separate checks from construction.

For consequential defects, when safe after approval, deliberately introduce
a plausible fault in a disposable copy. Confirm the relevant assertion fails
for the predicted reason and passes on the correct version. Include a fault
outside the reported example when possible. A crash, setup error or timeout
is no substitute. If a meaningful fault survives, improve the check and retry.
If mutation testing is unsafe, use a safe negative control and state limits.
Keep all faults away from live systems and the final deliverable.

Never delete, weaken or bypass coverage to pass. Explain intentional changes
to expectations against the approved requirements. Continue to final validation.
