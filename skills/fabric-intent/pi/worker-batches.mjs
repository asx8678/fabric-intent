import { authorized, identifier, requireWorker } from './worker-policy.mjs';

const validId = new RegExp(identifier);
const fields = ['task', 'revision', 'boundary', 'model', 'thinking'];

const matches = (seat, args) => fields.every(k => args[k] === seat[k]);

// Attempt, worker-name and slot holds belong to a live invocation. Invalidation and teardown
// remove them together, without releasing an already active worker slot.
function* pending(calls, budget) {
  for (const root of calls.values()) {
    if (root?.briefs && root.grant.budget === budget) yield* root.pending.values();
  }
}

export function heldSlots(calls, budget) {
  let count = 0;
  if (budget.automatic) for (const seat of pending(calls, budget)) if (seat.admitted) count++;
  return count;
}

// Accounting still charges only at transport. A plan must also fit alongside
// unsent primary requests. Ordinary sends (including summaries) must leave
// every booked seat intact, but otherwise keep their existing first-send race.
export function freeAttempts(calls, budget, model, cap, includePending) {
  let task = budget.snapshot().remaining ?? Infinity;
  let route = cap == null ? Infinity : cap - budget.usedFor(model);
  for (const entry of pending(calls, budget)) {
    if (!includePending && !entry.reserved) continue;
    task--;
    if (entry.model === model) route--;
  }
  return Math.min(task, route);
}

// Only exact, live, verified reviews can justify another spend. A full budget
// or a newer sibling on the same route does not invalidate this evidence.
export function checkRequired(grant, choices, scope, required) {
  for (const { worker, run, operation } of required) {
    const slot = currentOpinion(grant, choices, worker, run), last = slot?.last;
    requireWorker(last?.status === 'READY_FOR_REVIEW' && !last.replyIssue && last.operation === operation &&
      last.task === scope.task && last.revision === scope.revision && slot.boundary === scope.boundary &&
      slot.model === scope.model && slot.thinking === scope.thinking, 'Required review is no longer current.');
  }
}

export function checkBatch(args, choices, root, calls, action) {
  const { budget, task } = root.grant;
  const ids = args.operations;
  requireWorker(budget.automatic && Array.isArray(ids) && ids.length > 0 &&
    ids.length <= budget.automatic.maxRequestsPerTask && new Set(ids).size === ids.length &&
    [...ids, args.task, args.revision, args.boundary].every(x => typeof x === 'string' && validId.test(x)),
    'Expected distinct automatic review operations and a valid scope.');
  const route = authorized(choices, { ...args, role: 'secondOpinion' }, task);
  requireWorker(route.access.activation === 'auto', 'Only automatic second opinions can reserve attempts.');
  if (action === 'admit') {
    const plan = root.pending.get(ids[0])?.plan;
    requireWorker(ids.every(id => {
      const seat = root.pending.get(id);
      return seat?.reserved && seat.plan === plan && !seat.claimed && !seat.admitted && matches(seat, args);
    }), 'Expected unclaimed reviews reserved for this scope and root.');
    return;
  }
  // Optional for operation-only callers. A named plan must acquire every
  // handle together, including against assignments still awaiting approval.
  if (args.workers !== undefined) {
    const names = args.workers;
    requireWorker(Array.isArray(names) && names.length === ids.length && new Set(names).size === ids.length &&
      [...names].every(w => typeof w === 'string' && validId.test(w)), 'Expected distinct worker names in operation order.');
    const wanted = new Set(names);
    requireWorker(!names.some(w => root.grant.pool.has(w)), 'Use fresh worker names.');
    for (const seat of pending(calls, budget))
      requireWorker(!wanted.has(seat.worker), 'A worker name is already reserved.');
  }
  if (args.requires !== undefined) {
    const refs = args.requires;
    requireWorker(Array.isArray(refs) && refs.length > 0 && refs.length <= budget.automatic.maxRequestsPerTask &&
      [...refs].every(r => [r?.worker, r?.operation, r?.run].every(v => typeof v === 'string' && validId.test(v))) &&
      new Set(refs.map(r => r.run)).size === refs.length, 'Expected distinct prerequisite runs.');
    checkRequired(root.grant, choices, args, refs);
  }
  requireWorker(ids.length <= freeAttempts(calls, budget, args.model, route.access.maxRequests, true),
    'Insufficient uncommitted attempts for the required reviews.');
}

// Called synchronously after the final check, with no scheduling gap. Claims
// belong to the current root, not to a caller-supplied task label. Unused
// capacity disappears from the calculation on invalidation or invocation end.
export function reserveBatch(root, recovery, args) {
  recovery.reserve(args.operations);
  const scope = Object.fromEntries(fields.map(k => [k, args[k]]));
  // Parents already passed checkRequired in this synchronous invocation.
  // Inherit exact references, not bodies or slots. Flatten shared ancestors
  // once per plan; all are bound to this same grant, input and scope.
  const prior = new Map();
  for (const { worker, operation, run } of args.requires ?? []) {
    for (const ref of root.grant.pool.get(worker).answer.prior) prior.set(ref.run, ref);
    prior.set(run, { worker, operation, run });
  }
  const plan = { prior: [...prior.values()] };
  for (const [i, op] of args.operations.entries()) {
    root.pending.set(op, { ...scope, plan, worker: args.workers?.[i], reserved: true, claimed: false });
  }
  return { reserved: args.operations.length };
}

// Siblings share the same prerequisites. The next wave waits for every exact
// run in this one, including any claim still waiting for approval.
function holdWave(root, plan, operations) {
  const prior = plan.prior;
  const wave = operations.map(operation => {
    const ref = { operation };
    Object.assign(root.pending.get(operation), { admitted: true, prior, ref });
    return ref;
  });
  plan.prior = prior.concat(wave);
}

// Sample capacity and hold exactly this prefix synchronously after approval.
export function admitWave(root, calls, args, choices) {
  const { budget, pool } = root.grant;
  const admitted = args.operations.slice(0, budget.freeSlots(pool, heldSlots(calls, budget)));
  if (admitted.length) {
    const { plan } = root.pending.get(admitted[0]);
    checkRequired(root.grant, choices, args, plan.prior);
    holdWave(root, plan, admitted);
  }
  return { admitted };
}

export function prepareSeat(root, recovery, args, calls) {
  const seat = root.pending.get(args.operation);
  // An already bound seat is the only claimant. Unnamed operations and
  // ordinary assignments cannot take a name held for a later wave.
  if (seat?.worker !== undefined) requireWorker(seat.worker === args.worker, 'Reserved worker name changed.');
  else if (root.grant.budget.automatic) {
    for (const other of pending(calls, root.grant.budget))
      requireWorker(!other.reserved || other.worker !== args.worker, 'A worker name is already reserved.');
  }
  if (!seat) {
    recovery.reserve([args.operation]);
    root.pending.set(args.operation, { model: args.model, worker: args.worker });
    return;
  }
  requireWorker(seat.reserved && !seat.claimed, 'Unknown or duplicate operation. Reconcile before retrying.');
  requireWorker(args.role === 'secondOpinion' && matches(seat, args), 'Reserved review scope changed.');
  // Direct callers omit admit. Preflight just checked a free slot and the
  // plan's prerequisites synchronously; bind this seat as a one-seat wave.
  if (!seat.admitted) holdWave(root, seat.plan, [args.operation]);
  seat.worker = args.worker;
  seat.claimed = true;
}

// An answer only inherits earlier waves and declared parents, never its
// siblings. Its flattened lineage is bounded by the automatic task cap.
export function prerequisitesLive(grant, choices, slot) {
  return slot.answer.prior.every(({ worker, operation, run }) => {
    const last = liveCheckpoint(grant, choices, worker, run)?.last;
    return last?.status === 'READY_FOR_REVIEW' && !last.replyIssue && last.operation === operation;
  });
}

export function currentOpinion(grant, choices, worker, run) {
  const slot = liveCheckpoint(grant, choices, worker, run);
  if (slot && prerequisitesLive(grant, choices, slot)) return slot;
}

// Exhausting a request cap is not revocation. A lost route or run is.
function liveCheckpoint(grant, choices, worker, run) {
  const slot = grant.pool.get(worker), last = slot?.last;
  if (slot?.answer && !slot.active && !slot.retiring && !slot.uncertain &&
      last?.role === 'secondOpinion' && last.run === run && last.inputId === grant.inputId && !last.stale &&
      ['READY_FOR_REVIEW', 'QUESTION', 'BLOCKED'].includes(last.status) &&
      choices.some(c => c.key === slot.model && c.efforts.includes(slot.thinking))) return slot;
}

function metadata(slot, worker, grant) {
  return { ...slot.last, worker, boundary: slot.boundary, model: slot.model, thinking: slot.thinking,
    grant, truncated: slot.last.replyIssue === 'truncated' };
}

// The private answer belongs to one exact run, worker and grant. Only the
// escalation flag changes after completion. Cache its encoded size, never
// the live eligibility check, receipt, or output of a delivery getter.
export function recoveryChars(slot, worker, grant) {
  const { answer, last } = slot;
  const superseded = last.supersededForEscalation;
  if (!answer.sizing || answer.sizing.superseded !== superseded) {
    const chars = JSON.stringify({ ...metadata(slot, worker, grant), text: '' }).length + answer.escapedChars;
    answer.sizing = { superseded, chars };
  }
  return answer.sizing.chars;
}

export function recoverAnswer(args, choices, grant, liveChoices) {
  const slot = currentOpinion(grant, choices, args.worker, args.replyTo);
  requireWorker(slot && slot.last.operation === args.operation && slot.last.task === args.task &&
    slot.last.revision === args.revision && slot.boundary === args.boundary &&
    slot.model === args.model && slot.thinking === args.thinking, 'No current answer for this review.');
  authorized(choices, { ...args, role: 'secondOpinion' }, grant.task);
  return {
    stale: undefined, replyIssue: undefined, ...structuredClone(metadata(slot, args.worker, grant.id)),
    get text() {
      requireWorker(currentOpinion(grant, liveChoices(), args.worker, args.replyTo) === slot,
        'Review changed before delivery.');
      return slot.answer.text;
    },
  };
}
