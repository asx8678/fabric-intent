import { randomUUID } from 'node:crypto';
import { requireWorker } from './worker-policy.mjs';

// Only private receipts have order. Status snapshots and guest objects cannot
// create evidence. A late recovery keeps the original completion sequence.
const completions = new WeakMap();
const views = new WeakMap();
let sequence = 0;

export function recordResult(pool, slot, receipt) {
  slot.last = structuredClone(receipt);
  if (receipt.status === 'READY_FOR_REVIEW')
    completions.set(slot.last, { pool, slot, order: ++sequence, confirmed: false });
}

export const delivered = last => !last.stale && completions.get(last)?.confirmed === true;

function accept(last) {
  const completion = completions.get(last);
  if (!completion || completion.confirmed || last.stale || last.replyIssue) return;
  completion.confirmed = true;
  // Mark older runs even when they are awaiting recovery. Retirement of the
  // winner must never revive them. An unconfirmed completion displaces nobody.
  const { pool, slot, order } = completion;
  for (const other of pool.values()) {
    const prior = other.last;
    if (other !== slot && other.model === slot.model && other.boundary === slot.boundary &&
        prior?.task === last.task && prior.revision === last.revision && completions.get(prior)?.order < order)
      prior.supersededForEscalation = true;
  }
}

export function deliveryView(result, last, read) {
  const view = { last, read, body: Object.getOwnPropertyDescriptor(result, 'text').get };
  views.set(result, view);
  return () => {
    // Fabric serializes the preview before any result hook runs. Only the
    // host can advance this flag while the unchanged answer is in transit.
    view.previewSuperseded ??= last.supersededForEscalation === true;
    return view.handoff;
  };
}

// Recheck access now, even if a later hook could restore a lost route.
// A changed preview or body getter cannot supply a confirmation predicate.
export function checkPreview(result, content) {
  const view = views.get(result);
  if (!view || view.previewSuperseded === undefined) return;
  const snapshot = result.toJSON();
  if (!view.handoff || Object.getOwnPropertyDescriptor(result, 'text')?.get !== view.body) return;
  if (!view.previewSuperseded && view.last.supersededForEscalation === true)
    delete snapshot.supersededForEscalation;
  if (JSON.stringify(snapshot) !== content) return;
  const { text } = snapshot;
  return () => Object.getOwnPropertyDescriptor(result, 'text')?.get === view.body && view.body.call(result) === text;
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
  Object.defineProperty(result, 'handoff', { value: handoff, enumerable: true });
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
  return { confirmed: run };
}
