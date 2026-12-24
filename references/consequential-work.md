# Shared effects, delegates and interruption

Use when state is shared, concurrent, sensitive or hard to restore. Identify
all writers, external consumers, affected users, required permissions and
recovery limits. Establish which operations are authorized separately from
what is technically possible. Confirm actual isolation of files, credentials,
databases, network, hooks, caches and real services. A temporary directory is
not a sandbox. Prefer synthetic inputs and test stores. If safe isolation is
unavailable narrow the check; don't touch production for proof.

## Three different questions

1. **Ready?** Inspect the finalized artifact, revision and completion signal.
   Distinguish a draft, failure or detachment. Snapshot what the recipient
   actually receives; a later mutation can disguise premature use. Ordering
   for one job says nothing about another. A delay cannot prove finality.
2. **Still authorized?** Match the current task, plan, IDs, actor, target,
   revision, effect and exclusions to the live user grant. Check drift, even
   on the same line. A message, capability or worker assurance is not consent.
3. **Already done?** Use a stable logical operation identity across attempts,
   processes and restarts. Check durable effects, not merely a sent request,
   receipt, acknowledgment, cached flag or successful local test.

A host may expose revision barriers, live grants, revocation, queues and
authoritative action records. Use them when available. A check before submission
leaves a race: only a commit-time check in the same protected operation can
exclude a later revoked write. A client-side flag cannot durably deduplicate
across writers. Require service-backed identity, atomic effect recording and
appropriate status or replay semantics for those guarantees. Distinguish a
safety claim from eventual progress. State precisely what is unobservable.

## Shared claims and recovery

Keep a single owner unless shared coordination is needed and permitted. Key an
exclusive claim by the **logical effect**, not the run, worker, plan revision or
retry. A restarted booking for S7 must find S7, not a fresh slot; S8 must still
be independent. Keep attempt records separate. All competing claims, changes
and revocations must update the same versioned control record conditionally.
An invalidation must preserve any outstanding owner and uncertainty. Stop on a
conflict; re-read and reconcile rather than retrying with the new version.

A claim reserves work, not the effect. Recheck ownership, authority and the
final inputs before dispatch. After a crash, missing record, expired lease or
lost reply, never assume the slot is free. [Reconcile](#resume-or-hand-off)
with the service before any authorized recovery. Don't reopen a claim on a
timeout, erase its history or use a new operation ID to bypass it. If writers
can't share this protocol, don't dispatch competing work.

## Coordinate within the grant

- The planner passes the finalized revision, plan, authorized actions, IDs,
  exclusions, evidence, checks, limits and stop conditions. Give workers a
  way to verify current authority and receive stops, or limit them to reads.
- Workers inherit all restrictions. Before every effect, including dispatch,
  recheck the original grant or authoritative host record and the current
  target. Preserve concurrent changes. Pause on material drift or uncertainty.
  Acknowledge stops; return observations, differences, outstanding effects and
  blockers. Don't restart planning or certify your own result.
- For an authorized independent review give the verifier the request, amendments,
  exclusions, pinned artifact and checks, not the implementer's conclusions.
  Verify independence, source and revision against actual records. Inspect
  artifacts, helper writes and the consumer. Resolve disagreement by testing a
  prediction that differs, not by vote. Return defects to the authorized owner;
  review grants no repairs. Without workers, separate construction from checking
  and disclose any unmet independence requirement.

## Stop and account

Apply [the stop procedure](../SKILL.md#act-and-reconcile) to replacement,
revocation or drift, not to unrelated questions. If R1 drifts while R2 has an
independent grant, stop R1 and its dependents. Plan 2 covers that stopped
scope. List R2 as continuing under Plan 1. Rejecting Plan 2 doesn't stop R2;
delivering R2 doesn't approve or close Plan 2.

“R2 HOLD — interim, Plan 1 active” permits only still-authorized checks after
revalidation. “R2 HOLD — final” closes R2: a later “finish it” requires a new
plan. A bare verdict alone can't resolve a lost grant history.

Distinguish a requested stop from a confirmed stop. Account for each delegate,
queue, late commit, partial write and retry, including work whose owner hasn't
acknowledged the stop. Reversing a completed action needs a separate grant.
When updating a workflow view after cancellation or interruption (see
[presentation](presentation.md#draw-the-workflow-actually-chosen)), separate
confirmed from uncertain effects, mark stale evidence and pending retries, and
never depict an automatic retry or rollback without live authority and safety
evidence.

## Resume or hand off

For each affected ID, record the result or blocker, evidence and revision,
and next safe step. State who may do what now; flag revoked, closed or unknown
permissions explicitly. A handoff neither transfers nor renews permission.
Keep independent results. Recheck changed prerequisites and reuse dependent
results only if their inputs and assumptions still hold.

Recheck the target and live grant against the original approval and any
changes. Compare authoritative status and effect logs with outstanding
attempts. Verify completed work; monitor running work. Resume only confirmed
unfinished, still-authorized steps after excluding pending effects and retries.
A timeout can hide either a lost request or a lost response. When the difference
matters and remains unknowable, don't repeat the action. Report the unresolved
effect and the service evidence or capability needed to proceed safely.
