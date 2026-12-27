import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { requireWorker } from './worker-policy.mjs';

// Only private receipts have order. Status snapshots and guest objects cannot
// create evidence. A late recovery keeps the original completion sequence.
const completions = new WeakMap();
const superseding = new WeakMap();
const views = new WeakMap();
let sequence = 0;

export function recordResult(pool, slot, receipt) {
  slot.last = structuredClone(receipt);
  if (receipt.status === 'READY_FOR_REVIEW')
    completions.set(slot.last, { pool, slot, order: ++sequence, confirmed: false, superseded: [] });
}

export const delivered = last => !last?.stale && completions.get(last)?.confirmed === true;

function accept(last) {
  const completion = completions.get(last);
  if (!completion || completion.confirmed || last.stale || last.replyIssue) return;
  completion.confirmed = true;
  // Mark older runs even when they are awaiting recovery. Retirement of the
  // winner must never revive them. An unconfirmed completion displaces nobody.
  const { pool, slot, order } = completion;
  for (const other of pool.values()) {
    if (other.model !== slot.model || other.boundary !== slot.boundary) continue;
    // A pending continuation can hide a previously delivered citation. Mark
    // both so retiring a newer sibling cannot bring either one back.
    for (const prior of new Set([other.last, other.lastConfirmed])) {
      if (prior && prior !== last && prior.task === last.task && prior.revision === last.revision &&
          completions.get(prior)?.order < order) {
        let winners = superseding.get(prior);
        if (!winners) superseding.set(prior, winners = new Set());
        winners.add(completion);
        completion.superseded.push(prior);
        prior.supersededForEscalation = true;
      }
    }
  }
  // Keep one receipt, never a body. Only slot.last can be used for replyTo.
  completion.previousConfirmed = slot.lastConfirmed;
  slot.lastConfirmed = last;
}

// In-flight withdrawal revokes a still-delivering root's confirmation; do not
// leave an earlier delivered review disqualified by a withdrawn run.
export function unaccept(last) {
  const completion = completions.get(last);
  if (!completion) return;
  completion.confirmed = false;
  if (completion.slot.lastConfirmed === last) completion.slot.lastConfirmed = completion.previousConfirmed;
  for (const prior of completion.superseded) {
    const winners = superseding.get(prior);
    winners?.delete(completion);
    if (!winners?.size) delete prior.supersededForEscalation;
  }
  completion.superseded.length = 0;
}

export function deliveryView(result, last, read, project) {
  const view = { last, read, snapshot(state) {
    return { ...project(state), ...(view.handoff && !state.reply.stale && { handoff: view.handoff }) };
  } };
  views.set(result, view);
  return () => {
    const state = read();
    const snapshot = view.snapshot(state);
    // Fabric builds tool_result.content from the first serialization. Later
    // reads must still reflect withdrawals and the latest escalation status.
    if (view.handoff && !view.preview && !state.reply.stale) {
      view.preview = JSON.stringify(snapshot);
      view.supersededForEscalation = snapshot.supersededForEscalation;
    }
    return snapshot;
  };
}

export function unchangedDelivery(result, content) {
  const view = views.get(result);
  if (!view?.preview || view.preview !== content || Object.getPrototypeOf(result) !== Object.prototype ||
      !isDeepStrictEqual(view.fields, Object.getOwnPropertyDescriptors(result))) return false;
  // A withdrawn recovery no longer permits even reading the body.
  const state = view.read();
  if (state.reply !== view.last || state.reply.stale || state.reply.replyIssue) return false;
  // Compare the live body and receipt to the exact preview. Only the host's
  // escalation flag may advance while another result handler is running.
  const current = view.snapshot(state);
  current.supersededForEscalation = view.supersededForEscalation;
  return JSON.stringify(current) === content;
}

// Direct, trusted in-process consumers can read a body without a bridge. The
// JSON snapshot path never calls this, and the Pi adapter always needs confirm.
export function readDirect(result) {
  const view = views.get(result);
  if (view && !view.handoff) accept(view.last);
}

export function issueHandoff(root, result) {
  const view = views.get(result);
  if (!view || !completions.has(view.last)) return result;
  const handoff = randomUUID();
  view.handoff = handoff;
  Object.defineProperty(result, 'handoff', {
    enumerable: true,
    get() { return view.read().reply.stale ? undefined : handoff; },
  });
  view.fields = Object.getOwnPropertyDescriptors(result);
  root.handoffs.set(handoff, view);
  return result;
}

// Only an unchanged result supplies this one-use challenge to the guest. It
// never appears in workers(), the checkpoint, sizing or another recovery.
export function confirmDelivery(root, { handoff, run }) {
  const view = root.handoffs.get(handoff);
  requireWorker(view && view.last.run === run, 'Unknown or expired handoff.');
  root.handoffs.delete(handoff);
  const { reply, accepted } = view.read();
  requireWorker(reply === view.last && !reply.stale && !reply.replyIssue && accepted(), 'Review not delivered unchanged.');
  accept(reply);
  // The confirmation itself can pause in tool_result. Recheck the original
  // view at transmission, including unreserved workers on a manual grant.
  return { get confirmed() {
    const current = view.read();
    return current.reply === reply && delivered(reply) && current.accepted() ? run : null;
  } };
}
