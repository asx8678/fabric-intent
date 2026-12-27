# Scoped reviews

Use only when helpful or required during active Intent work. Honor requested
reviews even for simple questions. Otherwise answer simple questions directly.
Stay on Main for version checks or “do it yourself”. Stop affected
assignments on request. A human can authorize reviews by saving an automatic
profile in the Pi TUI (the default) or by confirming a manual session grant for an existing profile.
Never install or enable the extension for the user. A grant confers no disclosure authority,
spending budget or permission to act.

## Plan before assigning

For multiple models, dependencies or tight limits, use the [read-only planner](planning.md).
`intent.workers` reports `capacity.remaining` and `capacity.models[].remaining` for new
reservations, distinct from uncharged `requestBudget.remaining`. `reserved` blocks a
competing send, not the owner's held operation. Ask the human to use
`/intent-workers explain` for model exclusion reasons. Neither discovery nor a
proposal grants permission to send. If `plannerVersion` is absent, do not assume
cross-model checkpoint support.

## Choose a reviewer

From a fresh root `fabric_exec` use `await fabric.tools.call({ref:'intent.workers', args:{}})`
in TypeScript or `await tools.call(ref="intent.workers", args={})` in Python.
Disabled status grants no access. Check the live grant,
task restriction, route and effort. `routes` lists candidates. Require `availability: 'available'` and skip any role listed in that route’s `blocked` field. Discovery cannot verify the proposed task, revision or boundary.
Respect reapproval, refusal and cancellation. Never substitute a model,
effort or unguarded path. If unavailable, keep optional work on Main and
report any required opinion blocked.

When `reviewAuthorization` is present, the saved policy already authorizes
these routes. Do not ask for another enable command. Respect `maxParallel`,
`maxCouncilRounds`, `councilRoundsUsed` and `requestBudget.remaining`. A fresh
interactive prompt while idle starts a new task window. Never relabel or
split work to bypass a cap. If disabled, check the installed versions, scope
and profile before suggesting manual enable. Legacy profiles need one TUI Save.

Require `roleProfile` and match the exact `roles` and `efforts` on each live route. Never guess a model name. A temporary switch away from an allowed Main revokes old calls. After returning, rediscover the fresh automatic grant; histories are gone and counters are preserved. Never infer Worker from another role. Prefer suitable lower-cost models. Reserve premium seats for consequential questions and respect `remaining` and `maxTokens`. Do not call every eligible model just because it is available. No cross-role fallback.

- `role: 'worker'` permits advisory work and continuation. An absent profile does not authorize a default route.
- `role: 'secondOpinion'` or `role: 'council'` uses a fresh `worker` and no `replyTo`. Supply `question` (≤1,000 UTF-16 units) and only the authorized supporting material in `prompt`. Leave room for the host's review framing. One assignment per independent opinion or council seat; no reuse or summaries. Check the returned role and run, then verify independently.
- For `activation: 'escalation'`, require an unresolved question and set `escalateFrom` to a different model's latest verified, delivered READY_FOR_REVIEW run in this grant, task, revision and boundary. Rediscover `intent.workers` after the join. Match the full run and evidence scope against live worker status, not array order or a marker on an earlier return value. Check that the source model and effort are still in scope and that a reserved prior has the current `inputId`. Never cite a run marked `deliveryPending` or `supersededForEscalation`, even after the newer worker retires. Omit `escalateFrom` for other activation modes. Respect explicit-only requests. No role grants spending, disclosure or implementation authority.

## Check the assembled brief

Reviewers have no tools or project access. Share the smallest authorized
excerpt or fixture, a concrete question and the limits. Check the final
text against corrections, evidence, exclusions and the result needed.
Substitute intended values yourself. Paths and `{previous}` are literal.
Preserve sufficient wording. Restate changed rules and essential facts after
summaries. Changing the revision alone leaves the brief unchanged.

Choose a stable `boundary` for data allowed in one history. Never relabel
material to evade limits. Use fresh workers for independent reviews and
different boundaries. Check live limits. A prompt can contain 32,000 UTF-16
units, a parsed reply body 4,000. Each provider request allows at most 4,096 generation
tokens including reasoning. Ask a focused question without suggesting a verdict.

A reusable worker assignment can send a primary request and multiple paid summaries.
For a strict call limit, require a sufficiently narrow live cap and
check `requestBudget.remaining` across all reviewers. Never exceed a narrower
user limit. If the grant cannot enforce it, stay on Main. The cap covers model
requests, not money. Count all `requests`, including failures. Add `summaryUsage`
to primary `usage` only when reported. Missing usage or charges are unknown.

## Assign and verify

Use the same kernel API to call `intent.assign` with
`{grant, worker, boundary, task, revision, operation, model, thinking, prompt}`.
Use distinct operation IDs of 1–64 letters, digits, dots, underscores or
hyphens starting alphanumeric. One outstanding assignment per conversation.
For independent work use separate roots or [bounded batches](workflows.md).
Check live free slots and remaining task, model and user limits before each
batch. For an all-required group of automatic second opinions on one route,
check every worker name, question and prompt before `intent.reserve`.
Pass `workers` in `operations` order to reserve names and attempts together.
Require well-formed Unicode and the live `opinionLimits`. For routine
`intent.workers` discovery pass `focus` with all proposed worker names;
omit it for full history. An `UNAVAILABLE` worker still occupies its name
but supplies no evidence. For a dependent group on this scope, pass the
original required list and parent report to `collect` so `intent.reserve`
pins their exact runs and inherits their prerequisites. A retired ancestor
blocks the whole dependent chain. Use `intent.admit` for each batch.
Launch only the admitted prefix; leave unsubmitted seats for the next batch.
Hold on missing host support or zero admission. Never retry a refused send.
`Promise.allSettled` collects outcomes; it does not limit starts.
Keep successful siblings. Never queue dependent work alongside prerequisites.
Honor collective cancellation. For background chains set `background: true`
on the root tool and await results inside.

Compare the complete required list, not just submitted jobs, with distinct
current `READY_FOR_REVIEW` receipts. Match grant, operation, worker, run,
task, revision, role, model, effort and boundary. Reserved opinions also
require the current `inputId` on the receipt and live worker. Read every
[page](workflows.md) before using the answers. Missing, duplicate, stale,
clipped, undelivered or unverified results cannot satisfy a prerequisite. Preserve partial
results and report what was not started. Reconcile failures before any retry.

- For reusable workers only, continue with `replyTo` naming the latest run. Keep worker, boundary,
  model and effort fixed. Resolve QUESTION or BLOCKED on the same task.
  For READY_FOR_REVIEW, verify independently before relying on the result.
  Main applies changes and declares completion.
- After input changes or Main compaction, inspect outstanding sends, wait
  for current input and recheck the brief and permissions in a fresh root.
  Superseded replies retain receipts. Even direct `intent.assign` delivery
  can be withdrawn before it reaches Main. Never use obsolete text.
- Stop an active participant via `agents.stop` with ID `provider:intent:<run>`
  using the full run ID. Stop owning background tasks separately. Discard
  history via `intent.retire` with `{grant,worker,replyTo:latestRun}`.

## Recovering a failed review

Check [recovery](recovery.md) on interruption, clipping, refusal, failed
stop or uncertain delivery. Never resend automatically. A local stop
cannot retract disclosure. Preserve the original operation for reconciliation.
