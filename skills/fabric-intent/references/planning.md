# Adaptive planning

Main owns meaning, permissions, verification and the final answer. Use the smallest
useful workflow. Answer a factual question, rewrite a prompt or reproduce a small
bug on Main. Respect an explicit review requirement or a no-delegation request.
For complex debugging, separate independent hypotheses. For design reviews ask
complementary questions. For refactors keep edits and regression checks on Main;
reviewers can examine only the approved excerpts. Do not assign every model.

## Propose first — no request or reservation

Read `intent.workers` in a fresh root. Require a current automatic grant, inputId,
`plannerVersion: 1`, a matching task and sufficient disclosure and cost authority.
Call `intent.workers` with `{plan: request}` to obtain `{plan: proposal}`. An old
host returning ordinary status is **not** a plan. Keep the request and original
job IDs outside the call. Example request (substitute the live values):

```json
{
  "grant":"live-grant", "inputId":"live-input", "task":"orders", "revision":"r1",
  "boundary":"synthetic", "allowance":3, "maxParallel":2, "diversify":true,
  "jobs":[
    {"id":"counts", "thinking":"high", "prefer":"debugging"},
    {"id":"dates", "thinking":"low"},
    {"id":"join", "thinking":"high", "dependsOn":["counts","dates"], "required":false}
  ]
}
```

- Up to 15 jobs. `id` is **both** the fresh worker and operation ID. Specify exact
  `thinking`; use `models` for allowlists or a singleton for a pinned reviewer.
  `role` defaults to `secondOpinion`. `minTokens`, `minContext` (tokens) and
  `capability` are hard constraints. `prefer` is a soft strength. `distinctModels`
  requires different model IDs across the whole graph; `diversify` only prefers it.
  A required job makes its ancestors required. Only request optional work if useful.
- `allowance` is the remaining permitted provider attempts, not money or slots.
  Keep any tighter limits. The planner reserves nothing. It matches the required
  group first, adds feasible optional branches, and returns only the IDs that fit
  **now** in `next`. `waiting` needs verified parents. `BUSY` is not a retry order.
  `HOLD` names blocked work; independent `next` work may continue if authorized.
  A group shortfall starts nothing. `COMPLETE` is not an acceptance verdict.
  If a partial Council wave would leave too few rounds for the required seats,
  `next` excludes Council until enough slots are free. Do not start a prefix
  yourself. Unrelated work can still proceed; otherwise expect `BUSY`.
- `mode: direct` is a proposal only. Use the [ordinary protocol](workers.md) for
  independent Council seats, a single fresh reusable Worker, or an escalation.
  Do not mix them into the reserved-wave example. A Worker can require paid
  summaries. The planner requires its host cap to fit the allowance. For unresolved
  disagreement add an explicit independent job with `escalateFrom` equal to the
  latest verified, eligible run on another model in this scope. Do not forward the
  source automatically. A conditional route cannot be used as a normal opinion.
  Recheck live rounds and slot limits. Manual and explicit routes remain manual.
- A plan is not a send or a promise of capacity. Review assignments, exclusions,
  all required briefs, cost, capability limits and expected checks before spending.
  Proposals are checked again at delivery. `HOLD` with `plan_changed` or
  `input_changed` withdraws the whole stale proposal, not prior valid results.
  Get a fresh proposal and review it again; never auto-substitute.

## Rank eligible models

Use only saved preferences or independently verified observations. Never invent
measurements. The host reads `tier`, output limits and any `preferences` in the
verified profile, plus the live model’s context window. Only use profile fields
supported by your role editor. Alternatively pass ranking hints as the optional
`preferences` array on the request, e.g. (synthetic values):

```json
[{"model":"demo/reviewer", "strengths":["debugging","review"],
  "latencyMs":820, "verified":20, "passed":18, "escalationPriority":60}]
```

Omit unknowns. `passed` and `verified` are a pair, not a self-rating. Higher
priority (0–100) favors an eligible escalation. Suggestions cannot supply a
required `capability`, add roles, change efforts or relax a budget. The matcher
minimizes total ranking cost across feasible seats, not a dollar estimate.
The tier, preferred strength, failure fraction and latency contribute penalties;
`diversify` penalizes repeated seats, including earlier direct Council seats.
Keep the original jobs when replanning. A sent direct seat still counts for
`distinctModels` during HOLD or after retirement in the same grant and input.
It cannot satisfy a dependency. Supply `run` only for verified reserved opinions.
Optional jobs are considered in dependency order, breaking ties by input order.
Use an explicit allowlist for any mandatory model or cost restriction.

## One approved wave of automatic opinions

Use the **single TypeScript block** in [workflows.md](workflows.md). Append
`return await propose(JSON.parse(π.request))` and pass the request as JSON
in `payloads.request`. This call spends nothing. Inspect `next`, all briefs,
routes and limits. For an authorized reserved wave, use the same block in
a fresh root with `return await reviewWave(JSON.parse(π.request),
JSON.parse(π.approved), JSON.parse(π.seats))`. Supply the original request,
exact proposal and one `{worker, operation, question, prompt}` per `next` ID
in order. A changed plan stops the wave. All reservations and admissions
must succeed before the first send. Refusal can consume IDs; never retry.

`covered` applies only to this wave. Independently inspect **each** answer. For a
verified reserved success, keep the original job and add `run` from its exact
receipt to the next request. Leave unresolved diagnostics blocked, retain good
siblings, reduce `allowance` by actual attempts and replan. Never supply a
partial required list. Do not cite a different worker with the same name.

On cancellation stop the affected participants and owning tasks, mark the
unsent jobs `cancelled:true` and replan only unaffected work. After corrections
or compaction rediscover in a new root, recheck permissions and replace invalid
checkpoints; a changed input cannot inherit a reserved answer. Reconcile every
uncertain operation before considering any new send. On timeout or `next:0`
withhold dependent work; use `recoverCompleted(scope,[seat],0)` for each
original model/effort and operation, or group by exact scope and follow every
page. See [recovery](recovery.md). Never infer permission from the proposal.
