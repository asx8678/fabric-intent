import { authorized, identifier, requireWorker } from './worker-policy.mjs';

const validId = new RegExp(identifier);
const fields = ['task', 'revision', 'boundary', 'model', 'thinking'];

const matches = (seat, args) => fields.every(k => args[k] === seat[k]);

// Both kinds of hold belong to a live invocation. Invalidation and teardown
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
    requireWorker(ids.every(id => {
      const seat = root.pending.get(id);
      return seat?.reserved && !seat.claimed && !seat.admitted && matches(seat, args);
    }), 'Expected unclaimed reviews reserved for this scope and root.');
    return;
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
  for (const op of args.operations) root.pending.set(op, { ...scope, reserved: true, claimed: false });
  return { reserved: args.operations.length };
}

// Sample capacity and hold exactly this prefix synchronously after approval.
// Unadmitted operations stay reserved for a later wave, never submitted.
export function admitWave(root, calls, { operations }) {
  const { budget, pool } = root.grant;
  const admitted = operations.slice(0, budget.freeSlots(pool, heldSlots(calls, budget)));
  for (const id of admitted) root.pending.get(id).admitted = true;
  return { admitted };
}

export function prepareSeat(root, recovery, args) {
  const seat = root.pending.get(args.operation);
  if (!seat) {
    recovery.reserve([args.operation]);
    root.pending.set(args.operation, { model: args.model });
    return;
  }
  requireWorker(seat.reserved && !seat.claimed, 'Unknown or duplicate operation. Reconcile before retrying.');
  requireWorker(args.role === 'secondOpinion' && matches(seat, args), 'Reserved review scope changed.');
  seat.claimed = true;
}

// Text is private to the live one-shot slot. It is never returned by status,
// copied into the reconciliation journal, or carried over to the next input.
export function recoverAnswer(slot, args, choices, task) {
  const last = slot?.last;
  requireWorker(slot?.answer && !slot.active && !slot.retiring && !slot.uncertain &&
    last?.status === 'READY_FOR_REVIEW' && !last.stale && !last.replyIssue &&
    last.run === args.replyTo && last.operation === args.operation && last.task === args.task &&
    last.revision === args.revision && slot.boundary === args.boundary &&
    slot.model === args.model && slot.thinking === args.thinking, 'No current answer for this review.');
  authorized(choices, { ...args, role: 'secondOpinion' }, task);
  return { ...structuredClone(last), worker: args.worker, boundary: slot.boundary, model: slot.model,
    thinking: slot.thinking, grant: args.grant, text: slot.answer, truncated: false };
}
