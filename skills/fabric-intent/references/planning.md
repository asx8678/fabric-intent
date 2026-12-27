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
`diversify` penalizes repeated seats including verified jobs on earlier waves.
Optional jobs are considered in dependency order, breaking ties by input order.
Use an explicit allowlist for any mandatory model or cost restriction.

## One approved wave of automatic opinions

Use this **after** the TypeScript block in [workflows.md](workflows.md) in the
same program. First call `propose(request)` alone. Only after Main checks the
proposal and actual briefs call `reviewWave(request, approved, seats)` in a
fresh root with the original proposal and a `Seat` for each `next` ID in order.
Set a sufficient outer deadline. The per-seat reservations deliberately do not
make independent siblings prerequisites; all must succeed before starting this
wave. A refusal can consume IDs, never a reason to retry.

```ts
type PlannedScope = {grant:string; inputId:string; task:string; revision:string; boundary:string};
type RequestPlan = PlannedScope & {allowance:number; jobs:Record<string,unknown>[]; preferences?:Record<string,unknown>[]; maxParallel?:number; distinctModels?:boolean; diversify?:boolean};
type Proposal = PlannedScope & {status:string; next:string[]; assignments:{id:string; model?:string; thinking?:string; mode?:string; requires?:Receipt[]}[]};
async function propose(plan: RequestPlan) {
  const result = await fabric.tools.call({ref:'intent.workers',args:{plan}}) as {plan?:Proposal};
  if (!result.plan) throw Error('Planner unavailable');
  return result.plan;
}
async function reviewWave(request:RequestPlan, approved:Proposal, seats:Seat[]) {
  const input:RequestPlan = JSON.parse(JSON.stringify(request));
  const pin = JSON.stringify(approved);
  seats = seats.map(({worker,operation,question,prompt})=>({worker,operation,question,prompt}));
  const stop = (reason:string) => report({covered:false,reason,rows:[],notStarted:seats.map(s=>s.operation)});
  const plan = await propose(input);
  if (JSON.stringify(plan)!==pin || !seats.length || seats.length!==plan.next.length ||
      !seats.every((s,i)=>s.worker===plan.next[i] && s.operation===s.worker)) return stop('Recheck proposal');
  const {grant,task,revision,boundary,inputId}=plan;
  const before=await getLive(seats);
  if (before.grant!==grant || before.inputId!==inputId || !validBriefs(seats,before)) return stop('Check scope and briefs');
  const wave=seats.map(s=>{
    const row=plan.assignments.find(r=>r.id===s.worker);
    if (row?.mode!=='reserve' || !row.model || !row.thinking) throw Error('Expected automatic opinions only');
    const scope:Scope={grant,task,revision,boundary,model:row.model,thinking:row.thinking};
    return {scope,seat:s,requires:row.requires};
  });
  try {
    for (const {scope,seat,requires} of wave) {
      const ack=await fabric.tools.call({ref:'intent.reserve',args:{...scope,operations:[seat.operation],workers:[seat.worker],
        ...(requires && {requires})}}) as {reserved:number};
      if (ack.reserved!==1) return stop('Unconfirmed reservation');
    }
    for (const {scope,seat} of wave) {
      const ack=await fabric.tools.call({ref:'intent.admit',args:{...scope,operations:[seat.operation]}}) as {admitted:string[]};
      if (ack.admitted.length!==1 || ack.admitted[0]!==seat.operation) return stop('Slots changed');
    }
  } catch { return stop('Reservation or admission refused; reconcile IDs'); }
  const rows=await workflow.parallel(wave.map(({scope,seat})=>async():Promise<Receipt>=>{
    try {return await fabric.tools.call({ref:'intent.assign',args:{...scope,...seat,role:'secondOpinion'}}) as Receipt;}
    catch {return {worker:seat.worker,operation:seat.operation,status:'UNVERIFIED'};}
  }),{concurrency:wave.length});
  let now:Snapshot;
  try {now=await getLive(seats);} catch {return report({covered:false,rows,notStarted:[],reason:'Reconcile delivery'},true);}
  const ok=wave.map(({scope,seat},i)=>{
    if (now.inputId!==inputId || !currentReceipts(scope,[seat],[rows[i]],now).length) delete rows[i].text;
    return now.inputId===inputId && covered(scope,[seat],[rows[i]],now);
  });
  return report({covered:ok.every(Boolean),rows,notStarted:[]},rows.some(r=>r.status==='UNVERIFIED'));
}
```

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
