# Bounded workflows

Use [adaptive planning](planning.md) for mixed models and per-job dependencies.
The single TypeScript block below supports both `reviewWave` (one approved
mixed-model wave) and `collect` (all required seats on one exact route).
Never substitute models. Explicit cross-model `requires` references add **both**
`model` and `thinking` of the parent, not the child. Omit both only for the
original same-route binding. A new wave is not permission to forward answers.

Choose the simplest plan that meets the request. Separate independent work
from steps that require its results. `workflow.pipeline` orders stages within
one item; it does not wait for other items. A rejected parallel call can leave
other lanes starting queued jobs. Put a dependent action **after** the join,
never in that queue. Stop affected work on cancellation or changed input.

## Reusable program for automatic opinions

For a mixed wave, use `propose` and `reviewWave` as described in
[planning](planning.md#one-approved-wave-of-automatic-opinions). For a group
on one automatic route use `collect`. Both require authorized `secondOpinion`
seats. Main chooses the route, checks disclosure,
question, effort, token and cost limits, and supplies the original required
list, not a filtered list of available seats. Use a fresh worker and operation
per seat. Pass only the listed fields; treat all material as data. Before
reserving, check every handle and brief against the live `opinionLimits`.
Reject split UTF-16 pairs in the question or material; never silently repair
an approved brief. The host still checks each assignment.
`allowance` is the remaining number of requests permitted for this
stage, not a concurrency setting. If all five opinions are required but only
four attempts are authorized, hold before spending. With five attempts and
two free slots, start 2, then 2, then 1. Discovery alone does not reserve
capacity. `collect` passes `workers` in `operations` order to `intent.reserve`.
The host reserves all those names and attempts together for this root. A
competing root cannot take a later seat while approval is pending. Before
each wave, `intent.admit` holds slots for the prefix that still fits. Neither action
sends nor authorizes a review. Use a separate root for each plan so unused
holds end promptly on failure. Reserved IDs cannot be reused. Assigning a
reserved seat directly without `intent.admit` creates a one-seat wave;
use explicit admission to run independent siblings together.

`intent.workers` with `focus: [worker, ...]` skips unrelated ready receipts
from older inputs. Include every proposed name to detect collisions. Active
work, current checkpoints, diagnostics and reconciliation stay visible.
An `UNAVAILABLE` row means the worker name is occupied but its answer
cannot be used. Use `{}` without `focus` for full history.

Set `timeoutMs` on the outer `fabric_exec` **before** starting. Allow 90 s
per expected wave plus overhead (e.g. 300000 ms for three waves), within
the host cap. The default 120 s covers the whole program, not each batch.
Fewer available slots can mean more waves. Keep the original scope and IDs
available to Main outside that call for recovery.

```ts
type Scope = { grant: string; task: string; revision: string; boundary: string; model: string; thinking: string };
type Seat = { worker: string; operation: string; question: string; prompt: string };
type Receipt = Record<string, unknown>;
type Snapshot = {
  enabled: boolean; availability: string; grant: string; task?: string; roleProfile: string;
  reviewAuthorization?: { maxParallel: number }; requestBudget: { remaining: number };
  inputId?: string; heldSlots?: number; workers: Receipt[];
  opinionLimits?: { questionUtf16: number; combinedUtf16: number };
  routes: { model: string; activation: string; roles: string[]; efforts: string[];
    blocked?: { secondOpinion?: string }; remaining: number | null }[];
};

function batchSize(left: number, slots: number, busy: number, task: number, model: number | null) {
  if (left > task || (model !== null && left > model)) return 0;
  return Math.max(0, Math.min(left, slots - busy));
}

async function getLive(required: Seat[] = []) {
  const focus = required.map(s => s.worker);
  return await fabric.tools.call({ ref: 'intent.workers', args: { focus } }) as Snapshot;
}

function workersById(live: Snapshot) {
  const index = new Map<unknown, Receipt>();
  for (const row of live.workers ?? []) index.set(row.worker, row);
  return index;
}

function currentReceipts(scope: Scope, required: Seat[], rows: Receipt[], live: Snapshot) {
  const { grant, ...target } = scope;
  if (!live.enabled || live.grant !== grant || !live.roleProfile || !live.inputId || rows.length !== required.length) return [];
  const workers = workersById(live);
  const runs = new Set<string>();
  return rows.filter((r, i) => {
    const seat = required[i]; // parallel returns input order, not completion order
    const current = workers.get(seat.worker);
    if (!current || current.deliveryPending || r?.grant !== grant || typeof r.run !== 'string' || !r.run ||
        current.run !== r.run || runs.has(r.run)) return false;
    runs.add(r.run);
    const expected = { ...target, inputId: live.inputId, role: 'secondOpinion', worker: seat.worker, operation: seat.operation };
    return checkpoint(r) && r.status === current.status && r.replyIssue === current.replyIssue &&
      [r, current].every(x => !x.stale && (!x.truncated || x.replyIssue === 'truncated') &&
        Object.entries(expected).every(([key, value]) => x[key] === value));
  });
}

function checkpoint(r: Receipt) {
  return r.status === 'READY_FOR_REVIEW' || r.status === 'QUESTION' || r.status === 'BLOCKED';
}

function covered(scope: Scope, required: Seat[], rows: Receipt[], live: Snapshot) {
  return required.length > 0 && currentReceipts(scope, required, rows, live).length === required.length &&
    rows.every(r => r.status === 'READY_FOR_REVIEW' && !r.truncated && !r.replyIssue);
}

function validBriefs(required: Seat[], live: Snapshot) {
  const limits = live.opinionLimits;
  const token = (v: string) => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(v);
  // In Unicode mode Cs matches only lone surrogates, not valid pairs.
  const text = (v: string) => typeof v === 'string' && !/\p{Cs}/u.test(v) && /[^\s\p{Cc}\p{Cf}]/u.test(v);
  return limits && required.every(s => token(s.worker) && token(s.operation) && text(s.question) && text(s.prompt) &&
    s.question.length <= limits.questionUtf16 && s.question.length + s.prompt.length <= limits.combinedUtf16);
}

// Leave space for formatting under the stock 50,000-character output cap.
const pageChars = 30000;
function report(stage: { covered: boolean; rows: Receipt[]; notStarted: string[]; reason?: string }, page = false) {
  const inline = { ...stage, next: null };
  if (!page && JSON.stringify(inline).length <= pageChars) return inline;
  // Retain status and diagnostics, but page every body, including questions.
  const rows = stage.rows.map(({ text, ...receipt }) => receipt);
  return { ...stage, rows, next: 0 };
}

function sendWave(wave: { scope: Scope; seat: Seat }[]) {
  return workflow.parallel(wave.map(({ scope, seat }) => async (): Promise<Receipt> => {
    try {
      return await fabric.tools.call({ ref: 'intent.assign', args: {
        ...scope, ...seat, role: 'secondOpinion'
      } }) as Receipt;
    } catch { return { worker: seat.worker, operation: seat.operation, status: 'UNVERIFIED' }; }
  }), { concurrency: wave.length });
}

// Mixed models: propose first. Supply the reviewed proposal in a fresh root.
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
  const rows = await sendWave(wave);
  let now:Snapshot;
  try {now=await getLive(seats);} catch {return report({covered:false,rows,notStarted:[],reason:'Reconcile delivery'},true);}
  const ok=wave.map(({scope,seat},i)=>{
    if (now.inputId!==inputId || !currentReceipts(scope,[seat],[rows[i]],now).length) delete rows[i].text;
    return now.inputId===inputId && covered(scope,[seat],[rows[i]],now);
  });
  return report({covered:ok.every(Boolean),rows,notStarted:[]},rows.some(r=>r.status==='UNVERIFIED'));
}

// Single-route groups.
type Parent = { required: Seat[]; stage: ReturnType<typeof report> };
async function collect(scope: Scope, required: Seat[], allowance: number, after?: Parent) {
  // Snapshot before the first await. The same approved fields must reach dispatch.
  required = required.map(({ worker, operation, question, prompt }) => ({ worker, operation, question, prompt }));
  scope = { ...scope };
  const parent = after && { required: after.required.map(s => ({ ...s })),
    stage: { covered: after.stage.covered, rows: after.stage.rows.map(r => ({ ...r })) } };
  const rows: Receipt[] = [];
  let submitted = 0, reserved = false;
  const hold = (reason: string, state?: 'stale' | 'interrupted') => {
    if (state === 'stale') for (const row of rows) delete row.text;
    // Lost acknowledgements do not invalidate earlier checkpoints. Withhold
    // the bodies until a fresh root checks them, and explicitly offer page 0.
    return report({ covered: false, reason, rows, notStarted: required.slice(submitted).map(s => s.operation) },
      state === 'interrupted' && rows.length > 0);
  };
  if (parent && parent.stage.covered !== true) return hold('Incomplete prerequisite');
  if (!required.length || !Number.isSafeInteger(allowance) || required.length > allowance ||
      new Set(required.map(s => s.worker)).size !== required.length ||
      new Set(required.map(s => s.operation)).size !== required.length) return hold('Check plan and allowance');

  for (;;) {
    let live: Snapshot;
    try { live = await getLive(required); }
    catch { return hold('Discovery failed', 'interrupted'); }
    if (!live.enabled || !live.inputId || live.grant !== scope.grant) return hold('Check grant and input', 'stale');
    const missingParent = parent && !covered(scope, parent.required, parent.stage.rows, live);
    if (missingParent || (submitted && !covered(scope, required.slice(0, submitted), rows, live))) {
      const workers = workersById(live);
      let lost = false;
      for (const r of rows) {
        const w = workers.get(r.worker);
        // An assignment can finish even when its acknowledgement is lost.
        // A refusal or uncertain send alone is not a recoverable body.
        if (w && (r.status === 'UNVERIFIED' || w.deliveryPending) && w.inputId === live.inputId && w.operation === r.operation &&
            checkpoint(w) && typeof w.recoveryChars === 'number') lost = true;
        if (r.inputId !== live.inputId || w?.run !== r.run || w?.inputId !== live.inputId) delete r.text;
      }
      return hold(missingParent ? 'Incomplete prerequisite' : 'Incomplete batch', lost ? 'interrupted' : undefined);
    }
    if (submitted === required.length) return report({ covered: true, rows, notStarted: [] });
    if (!reserved && !validBriefs(required, live)) return hold('Check review briefs and host limits');
    const taken = new Set(live.workers.map(w => w.worker));
    if (required.slice(submitted).some(s => taken.has(s.worker))) return hold('Use fresh worker IDs');
    if (!live.roleProfile || !live.reviewAuthorization || live.availability !== 'available' ||
        (live.task && live.task !== scope.task)) return hold('Check grant');
    const route = live.routes.find(r => r.model === scope.model && r.activation === 'auto' &&
      r.roles.includes('secondOpinion') && !r.blocked?.secondOpinion && r.efforts.includes(scope.thinking));
    if (!route) return hold('Route unavailable');
    const busy = live.workers.filter(w => w.status === 'RUNNING').length + (live.heldSlots ?? 0);
    const n = batchSize(required.length - submitted, live.reviewAuthorization.maxParallel,
      busy, live.requestBudget.remaining, route.remaining);
    if (!n) return hold('Insufficient slots or attempts');
    if (!reserved) {
      try {
        const ack = await fabric.tools.call({ ref: 'intent.reserve', args: {
          ...scope, operations: required.map(s => s.operation), workers: required.map(s => s.worker),
          ...(parent && { requires: parent.stage.rows.map(({ worker, operation, run }) => ({ worker, operation, run })) })
        } }) as { reserved: number };
        if (ack.reserved !== required.length) return hold('Reservation unconfirmed');
      } catch { return hold('Plan not reserved'); }
      reserved = true;
      continue; // approval may have changed slot availability
    }
    const proposed = required.slice(submitted, submitted + n);
    const operations = proposed.map(s => s.operation);
    let batch: Seat[];
    try {
      const { admitted } = await fabric.tools.call({ ref: 'intent.admit', args: {
        ...scope, operations
      } }) as { admitted: string[] };
      if (!Array.isArray(admitted) || !admitted.length || admitted.length > n ||
          !admitted.every((id, i) => id === operations[i])) return hold('No confirmed slots', 'interrupted');
      batch = proposed.slice(0, admitted.length);
    } catch { return hold('Wave not admitted', 'interrupted'); }
    submitted += batch.length;
    rows.push(...await sendWave(batch.map(seat => ({ scope, seat }))));
  }
}

// Read only. The cursor counts original seats, including missing results.
async function recoverCompleted(scope: Scope, required: Seat[], start = 0) {
  if (!Number.isSafeInteger(start) || start < 0 || start > required.length) throw Error('Invalid page');
  const live = await getLive(required), workers = workersById(live);
  const rows: Receipt[] = [], seats: Seat[] = [];
  const stopped = () => ({ covered: false, rows: [], unresolved: required.slice(start).map(s => s.operation), next: null });
  if (!live.enabled || live.grant !== scope.grant || !live.inputId) return stopped();
  const end = Math.min(required.length, start + 5);
  // Reserve room for the envelope and every possible unresolved ID.
  let i = start, chars = JSON.stringify({ covered: false, rows, next: null,
    unresolved: required.slice(start, end).map(s => s.operation) }).length;
  for (; i < end; i++) {
    const seat = required[i], { worker, operation } = seat;
    const w = workers.get(worker);
    if (w && w.inputId === live.inputId && w.operation === operation && checkpoint(w)) {
      // Don't fetch and discard the first answer of the next page. Never
      // trust the hint alone: the receipt can change while the read is pending.
      if (rows.length && typeof w.recoveryChars === 'number' &&
          chars + w.recoveryChars + 1 > pageChars) break;
      try {
        const row = await fabric.tools.call({ ref: 'intent.recover', args: {
          ...scope, worker, operation, replyTo: w.run
        } }) as Receipt;
        const size = JSON.stringify(row).length + 1;
        if (typeof row.text !== 'string' || (!rows.length && chars + size > pageChars)) throw Error('Missing or oversized reply');
        if (chars + size > pageChars) break;
        chars += size;
        seats.push(seat);
        rows.push(row);
      } catch {
        // Even the first body can be withdrawn during delivery.
        const now = await getLive(required);
        if (now.inputId !== live.inputId || now.grant !== scope.grant) return stopped();
      }
    }
  }
  const final = rows.length ? await getLive(required) : live;
  if (final.inputId !== live.inputId || final.grant !== scope.grant) return stopped();
  const keep = currentReceipts(scope, seats, rows, final);
  const resolved = new Set(keep.map(r => r.operation));
  const unresolved = required.slice(start, i).map(s => s.operation).filter(id => !resolved.has(id));
  return { covered: false, rows: keep, unresolved, next: i < required.length ? i : null };
}
```

For one exact route, call `return await collect(scope, required, allowance)` in the same `fabric_exec`
program. Keep inputs fixed. A hold retains finished rows and identifies work
not started. Check [recovery](recovery.md) by operation ID for unverified
attempts; never retry automatically. Only this all-required stage stops at an
incomplete batch. Preserve other useful independent work.

For a dependent group on this same scope, first verify all answers and read
any pending pages. In a fresh root pass the original list and complete
report: `return await collect(scope, children, allowance, { required, stage })`.
The fourth argument is essential: without it a new group is independent.
Only `{worker, operation, run}` references go to `intent.reserve` as
`requires`, never the parent bodies. The host inherits the parents’ own
prerequisites and all earlier waves, but not independent siblings. In a
chain A → B → C, pass B’s report to C. Retiring A still blocks C, even
during credential lookup. The host checks exact runs again before spending
and delivering evidence. A new worker with the same name cannot replace A.

`inputId` must match the current input on every reserved receipt and live
worker. A missing or changed ID blocks the join, even after the last reply.
A retired run or lost route cannot satisfy a prerequisite, including when
the change happens during status delivery, approval or credential lookup.

If `next` is 0, the result includes receipts but omits all reply bodies,
including questions and blocks. This also applies when discovery or batch
admission was interrupted after earlier replies, or a lost assignment
acknowledgement left an `UNVERIFIED` row with a matching live checkpoint.
A refusal alone does not trigger a page. Recovered diagnostics never count
as ready. `recoveryChars` estimates the serialized receipt size
before reading. Check the actual size too: receipt flags can change.
Use `return await recoverCompleted(scope, required, next)` in a fresh
root with the same original inputs. Also start at 0 after a timeout. Follow
the returned index until `next === null`, one page per call, before new
input or compaction. Never test the cursor by truthiness. Check every page
for truncation and reconcile unresolved operations by ID. Pages never send,
retry or unlock dependent work. Missing answers do not prove no send.

`covered` describes the join, not permission to run later. It does not verify
answers. Read every pending page. After a pause or another await, recheck
`covered(scope, required, stage.rows, await getLive())` with a fresh
`intent.workers` snapshot before local dependent work. Always check authority
at the effect itself; no snapshot can authorize a future action.
Exhausting the budget on the final seat does not invalidate the results or
permit another send. For
[escalation](workers.md), read `intent.workers` again and verify the latest
eligible run in the same scope; an earlier result cannot tell you what
finished later. Do not reuse this one-shot budget calculation for reusable
workers with paid summaries, Council waves or distinct-model requirements.
