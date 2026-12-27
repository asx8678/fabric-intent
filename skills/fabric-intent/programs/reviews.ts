// Fabric Intent reviews v1. A Fabric TypeScript function body, not a Node
// module. No ambient provider authority: each operation goes through the
// calling root's approval, disclosure, budget, and cancellation boundaries.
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

// Check the objects we unpack before copying them. A misplaced constraint
// must not disappear when a seat is combined with the approved route.
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
}

function hasFields(value: unknown, required: string[], optional: string[] = []) {
  return isRecord(value) && required.every(k => Object.prototype.hasOwnProperty.call(value, k)) &&
    Object.keys(value).every(k => required.includes(k) || optional.includes(k));
}

function hasStrings(value: object, fields: string[]) {
  return hasFields(value, fields) && Object.values(value).every(v => typeof v === 'string');
}

function copyScope(scope: Scope) {
  if (!hasStrings(scope, ['grant', 'task', 'revision', 'boundary', 'model', 'thinking']))
    throw Error('Invalid Intent reviews scope');
  return { ...scope };
}

function copySeats(seats: Seat[]) {
  if (!Array.isArray(seats) || !seats.every(s => hasStrings(s, ['worker', 'operation', 'question', 'prompt'])))
    throw Error('Invalid Intent reviews seat. Supply only worker, operation, question and prompt as strings.');
  return seats.map(s => ({ ...s }));
}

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
  const text = (v: string) => typeof v === 'string' && !/\p{Cs}/u.test(v) && /[^\s\p{Cc}\p{Cf}\p{M}\p{Default_Ignorable_Code_Point}\u2800]/u.test(v);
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

// Confirm only after the guest has the actual receipt. The challenge is
// single-use and root-local. Never persist or return it as part of evidence.
async function receive(action: 'assign' | 'recover', args: Record<string, unknown>): Promise<Receipt> {
  const value = await fabric.tools.call({ ref: 'intent.' + action, args }) as Receipt;
  if (!value || typeof value.text !== 'string' || value.grant !== args.grant || value.worker !== args.worker ||
      value.operation !== args.operation || typeof value.run !== 'string') throw Error('Missing original receipt');
  const { handoff, ...row } = value;
  if (row.status === 'READY_FOR_REVIEW') {
    if (typeof handoff !== 'string' || row.stale || row.replyIssue) throw Error('Unconfirmed reply');
    const ack = await fabric.tools.call({ ref: 'intent.confirm', args: { grant: row.grant, run: row.run, handoff } }) as Receipt;
    if (ack.confirmed !== row.run) throw Error('Unconfirmed reply');
  }
  return row;
}

function joined(stage: Parameters<typeof report>[0], live: Snapshot) {
  const workers = workersById(live);
  const recoverable = stage.rows.some(r => {
    const w = workers.get(r.worker);
    return w && (r.status === 'UNVERIFIED' || w.deliveryPending) && w.inputId === live.inputId &&
      w.operation === r.operation && checkpoint(w) && typeof w.recoveryChars === 'number';
  });
  const result = report(stage);
  return recoverable ? { ...result, next: 0 } : result;
}

function sendWave(wave: { scope: Scope; seat: Seat }[]) {
  return workflow.parallel(wave.map(({ scope, seat }) => async (): Promise<Receipt> => {
    try {
      return await receive('assign', { ...scope, ...seat, role: 'secondOpinion' });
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
  seats = copySeats(seats);
  const input:RequestPlan = JSON.parse(JSON.stringify(request));
  const pin = JSON.stringify(approved);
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
  return joined({covered:ok.every(Boolean),rows,notStarted:[]}, now);
}

// Single-route groups.
type Parent = { required: Seat[]; stage: ReturnType<typeof report> };
function copyParent(parent: Parent) {
  if (!hasFields(parent, ['required', 'stage']) ||
      !hasFields(parent.stage, ['covered', 'rows'], ['notStarted', 'reason', 'next']))
    throw Error('Invalid Intent reviews prerequisite');
  const { covered, rows, notStarted, reason, next } = parent.stage;
  if (typeof covered !== 'boolean' || !Array.isArray(rows) || !rows.every(isRecord) ||
      (notStarted !== undefined && (!Array.isArray(notStarted) || !notStarted.every(id => typeof id === 'string') ||
        (covered && notStarted.length))) || (reason !== undefined && typeof reason !== 'string') ||
      (next !== undefined && next !== null && next !== 0)) throw Error('Invalid Intent reviews report');
  return { required: copySeats(parent.required), stage: { covered, rows: rows.map(r => ({ ...r })) } };
}

async function collect(scope: Scope, required: Seat[], allowance: number, after?: Parent) {
  // Snapshot before the first await. The same approved fields must reach dispatch.
  required = copySeats(required);
  scope = copyScope(scope);
  const parent = after === undefined ? undefined : copyParent(after);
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
      for (const r of rows) {
        const w = workers.get(r.worker);
        if (r.inputId !== live.inputId || w?.run !== r.run || w?.inputId !== live.inputId) delete r.text;
      }
      return joined({ covered: false, reason: missingParent ? 'Incomplete prerequisite' : 'Incomplete batch',
        rows, notStarted: required.slice(submitted).map(s => s.operation) }, live);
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
  required = copySeats(required);
  scope = copyScope(scope);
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
        const row = await receive('recover', { ...scope, worker, operation, replyTo: w.run });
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

// Entrypoint: structured JSON only. Never evaluate a brief as code.
type ReviewCommand = { version: 1 } & (
  | { action: 'propose'; request: RequestPlan }
  | { action: 'reviewWave'; request: RequestPlan; approved: Proposal; seats: Seat[] }
  | { action: 'collect'; scope: Scope; required: Seat[]; allowance: number; after?: Parent }
  | { action: 'recoverPage'; scope: Scope; required: Seat[]; start: number }
  | { action: 'assign' | 'recover'; args: Record<string, unknown> }
);
const command = input as ReviewCommand;
if (command?.version !== 1) throw Error('Expected Intent reviews v1');
// A misspelled dependency must not silently turn into an independent send.
const fields: Record<string, string[]> = {
  propose:['request'], reviewWave:['request','approved','seats'],
  collect:['scope','required','allowance'], recoverPage:['scope','required','start'],
  assign:['args'], recover:['args'],
};
const needed = fields[command.action];
if (!Array.isArray(needed) || !hasFields(command, ['version', 'action', ...needed], command.action === 'collect' ? ['after'] : []))
  throw Error('Invalid Intent reviews command');
switch (command.action) {
  case 'propose': return await propose(command.request);
  case 'reviewWave': return await reviewWave(command.request, command.approved, command.seats);
  case 'collect': return await collect(command.scope, command.required, command.allowance, command.after);
  case 'recoverPage': return await recoverCompleted(command.scope, command.required, command.start);
  case 'assign': case 'recover': return await receive(command.action, command.args);
  default: throw Error('Unknown Intent reviews action');
}
