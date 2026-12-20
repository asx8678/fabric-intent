# 6. Implement the authorized change

Recheck the live grant for each affected ID or all [direct edit conditions](../SKILL.md#authorize-a-change).
A revision requires fresh approval for changed or dependent work. Continue an
unchanged ID only if its existing approval explicitly remains in force; never
rely on a cancelled, rejected or superseded grant.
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

- **Planner:** pass the plan number, target, exclusions, IDs, evidence, checks,
  allowed actions and stop conditions. Provide a way to verify current approval
  and receive revocation. If either is unavailable, delegate only read-only work.
- **Worker:** check the original user grant or host-maintained authorization for
  this task, plan and target before each write, enqueue or retry. A prompt, plan
  number or another agent's assurance is not permission. Stop on revocation,
  uncertainty or drift; acknowledge the stop and return the diff, observations,
  outstanding actions and blockers. Don't restart planning or self-certify.
- **Verifier:** independently reconstruct requirements from the request and
  amendments. Inspect the actual artifact and action history, rerun safe checks
  on matching inputs and challenge a false pass. Report decisions and gaps.
  Verification alone grants no repair rights; route defects to the authorized
  owner. If separate agents are unavailable, separate checks from construction.

On cancellation or invalidation, immediately propagate the stop to affected
workers, including nested delegates. Prevent further dispatch; cancel queued
operations and automatic retries where authorized. Confirm which workers have
stopped and reconcile partial writes, in-flight operations and late commits.
If confirmation is unavailable, report the uncertainty and next safe check.
Do this even without resumption. Cancellation does not authorize rollback.

Recheck applicable [proofs](formal-verification.md) against the approved
revision and resolved toolchain. Preserve the original law and counterexample
when repairing a rule. Within scope, convert a legal failing trace into a
regression at the affected boundary. Check old and new decisions, shared
writers and migrated state as applicable. Do not ship a generated guard,
add a dependency or broaden execution rights just to close a proof.

For consequential defects, when safe after approval, deliberately introduce
a plausible fault in a disposable copy. Confirm the relevant assertion fails
for the predicted reason and passes on the correct version. Include a fault
outside the reported example when possible. A crash, setup error or timeout
is no substitute. If a meaningful fault survives, improve the check and retry.
If mutation testing is unsafe, use a safe negative control and state limits.
Keep all faults away from live systems and the final deliverable.

Never delete, weaken or bypass coverage to pass. Explain intentional changes
to expectations against the approved requirements. Continue to final validation.
