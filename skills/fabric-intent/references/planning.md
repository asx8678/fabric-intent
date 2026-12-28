# Adaptive planning

Identify independent questions, prerequisites and effects. Use only necessary
seats. Keep implementation and verification on Main. Honor required methods,
no-delegation instructions and disclosure limits.

## Propose first — no request or reservation

Check [workers](workers.md) in a fresh root. Require automatic authorization,
`inputId`, `plannerVersion:1`, matching task and sufficient budget. Pass
`{plan:request}` to `intent.workers` and read `result.plan`, or use `propose`
in the [packaged program](workflows.md). A schema rejection or missing plan means no support.

```json
{"grant":"live-grant","inputId":"live-input","task":"orders","revision":"r1",
 "boundary":"synthetic","allowance":3,"maxParallel":2,"diversify":true,
 "jobs":[{"id":"counts","thinking":"high","prefer":"debugging"},
         {"id":"dates","thinking":"low"},
         {"id":"join","thinking":"high","dependsOn":["counts","dates"]}]}
```

- 1–15 jobs. `id` is both worker and operation. `thinking` is exact. `models`
  restricts choices; a singleton pins one. `role` defaults to `secondOpinion`.
  `escalateFrom` targets an escalation route and cannot combine with
  `dependsOn` or be depended upon by children. `minTokens` (effective generation
  ceiling), `minContext` and `capability` are hard constraints. A live required
  job makes its ancestors required too. Cancelling a job removes its inherited
  priority from optional parents unless another live required job needs them.
  Set `required:false` only for optional work.
  Ties among ready jobs follow original job order, not dependency-list order.
- `distinctModels` requires different IDs across the graph; `diversify` only
  prefers this. `prefer` favors a verified strength. Optional `preferences`
  entries can rank by model, strengths, `latencyMs`, paired `verified` and
  `passed` counts or `escalationPriority` (0–100). Use independent measurements;
  omit unknowns. Hints cannot grant capabilities, relax constraints or quote
  a price. Use `routes[].strengths` from the trusted profile or the matching
  agent-local `intent-capabilities.json`. On `missing_capability`, keep the
  requirement and report it blocked. Tier including `local` ranks eligible routes, not custom transports.
- `allowance` counts remaining permitted attempts, not money or slots. Check
  `capacity.remaining` and `capacity.models[].remaining` for new reservations;
  held attempts are not fresh capacity. Plan `maxParallel` limits each wave.
  The profile caps all concurrent seats. An open, charged Council round
  can still take free seats until the first finish. Council goes first if
  required seats would otherwise be lost. When that round is essential, the
  planner chooses seats that preserve required escalation sources or holds
  the group. The planner checks that all required escalations can finish
  in a safe order, including across Council rounds. If it cannot confirm
  an order within 256 rematches, `escalation_order_unconfirmed` stops the
  group. Recheck the required sources, routes and round limits before trying
  again. A short required budget starts nothing.
  Only start `next`. `waiting` needs parents; `BUSY` may protect a Council
  round. `HOLD` can retain independent work. `COMPLETE` is not acceptance.
  Recheck a withdrawn `plan_changed` or `input_changed` proposal from scratch.

## One approved wave of automatic opinions

Review every assignment, brief, exclusion and cost. For `mode:reserve` pass
the original request and **unchanged** proposal to `reviewWave` in a fresh
root with one seat per `next` ID, in order. No implicit substitutions. Cross-
model parent references include the parent's exact `model` and `thinking`;
omit both only for same-route legacy references. Never auto-forward bodies.

For `mode:direct` use [workers](workers.md) separately: Council, escalation
or one reusable worker with its entire possible spend covered. Never mix these
into a reserved wave. Only verified, delivered reserved opinions can be parents.
Read pages and reconcile interruptions. Replan with the original graph and
remaining allowance; bind each verified opinion by its `run` and original `briefHash`.
Keep failed and retired jobs visible; mark withdrawn jobs `cancelled:true`, without a run.
For the same grant and input, a reserved or pending seat holds its model
until released or sent. A sent seat keeps its model even after retirement.
Neither a hold nor a spend counts as evidence.
