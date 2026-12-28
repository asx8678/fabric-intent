import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { requireWorker } from './worker-policy.mjs';

// Only private receipts have order. Status snapshots and guest objects cannot
// create evidence. A late recovery keeps the original completion sequence.
const completions = new WeakMap();
const superseding = new WeakMap();
const citations = new WeakMap();
const views = new WeakMap();
const acknowledgements = new WeakMap();
let sequence = 0;

export function recordResult(pool, slot, receipt, delivering) {
  slot.last = structuredClone(receipt);
  if (!receipt.stale) delivering?.add(slot.last);
  if (receipt.status === 'READY_FOR_REVIEW')
    completions.set(slot.last, { pool, slot, order: ++sequence, confirmed: false, settled: false,
      superseded: [], owners: new Set(delivering ? [delivering] : []) });
}

export const delivered = last => !last?.stale && completions.get(last)?.confirmed === true;
// The guest can acknowledge a batch while returning only compact receipts.
// Such a run may advance the batch, but cannot fund a new dependent review.
export const pagePending = last => completions.get(last)?.pagePending === true;

function detach(completion, last) {
  for (const owner of completion.owners) owner.delete(last);
  completion.owners.clear();
}

function accept(last, delivering) {
  const completion = completions.get(last);
  if (!completion || completion.settled || last.stale || last.replyIssue) return;
  // A recovery can beat the original assignment. Once a guest receives the
  // answer, only roots with a real receipt can make delivery permanent.
  if (!completion.confirmed) detach(completion, last);
  if (delivering) {
    delivering.add(last);
    completion.owners.add(delivering);
  }
  if (completion.confirmed) return;
  completion.confirmed = true;
  // Mark older runs even when they are awaiting recovery. Retirement of the
  // winner must never revive them. An unconfirmed completion displaces nobody.
  const { pool, slot, order } = completion;
  for (const other of pool.values()) {
    if (other.model !== slot.model || other.boundary !== slot.boundary) continue;
    // A correction can withdraw several continuations in either order. Mark
    // every citation that might resurface, including the last settled one.
    const candidates = new Set(citations.get(other));
    candidates.add(other.last);
    for (const prior of candidates) {
      if (prior && prior !== last && prior.task === last.task && prior.revision === last.revision &&
          completions.get(prior)?.order < order) {
        superseding.set(prior, (superseding.get(prior) ?? 0) + 1);
        completion.superseded.push(prior);
        prior.supersededForEscalation = true;
      }
    }
  }
  // Only slot.last can be used for replyTo. This history holds no bodies.
  const history = citations.get(slot) ?? [];
  history.push(last);
  citations.set(slot, history);
  slot.lastConfirmed = last;
}

// Once a root ends, its confirmed runs cannot be withdrawn. Keep only the
// newest settled receipt and any later continuations still being delivered.
export function settleDelivery(last, delivering) {
  const completion = completions.get(last);
  if (!completion || completion.settled) return;
  if (delivering && !completion.owners.delete(delivering)) return;
  if (!completion.confirmed) return;
  // A single completed delivery suffices. Other roots may still be in
  // result handlers, but a later correction cannot revoke this receipt.
  completion.settled = true;
  detach(completion, last);
  completion.superseded.length = 0;
  const history = citations.get(completion.slot);
  const index = history?.indexOf(last);
  if (index > 0) history.splice(0, index);
}

// In-flight withdrawal revokes a still-delivering root's confirmation; do not
// leave an earlier delivered review disqualified by a withdrawn run.
export function unaccept(last) {
  const completion = completions.get(last);
  if (!completion || completion.settled) return;
  detach(completion, last);
  if (!completion.confirmed) return;
  completion.confirmed = false;
  const history = citations.get(completion.slot);
  const index = history.indexOf(last);
  if (index >= 0) history.splice(index, 1);
  completion.slot.lastConfirmed = history.at(-1);
  for (const prior of completion.superseded) {
    const remaining = superseding.get(prior) - 1;
    if (remaining) superseding.set(prior, remaining);
    else {
      superseding.delete(prior);
      delete prior.supersededForEscalation;
    }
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
    if (view.fields && !view.preview && !state.reply.stale) {
      view.preview = JSON.stringify(snapshot);
      view.supersededForEscalation = snapshot.supersededForEscalation;
    }
    return snapshot;
  };
}

export function unchangedDelivery(result, content) {
  const ack = acknowledgements.get(result);
  if (ack) return content === ack.preview && Object.getPrototypeOf(result) === Object.prototype &&
    isDeepStrictEqual(ack.fields, Object.getOwnPropertyDescriptors(result)) && result.confirmed === ack.reply.run;
  const view = views.get(result);
  if (!view?.preview || view.preview !== content || Object.getPrototypeOf(result) !== Object.prototype ||
      !isDeepStrictEqual(view.fields, Object.getOwnPropertyDescriptors(result))) return false;
  // A withdrawn recovery no longer permits even reading the body.
  const state = view.read();
  if (state.reply !== view.last || state.reply.stale) return false;
  // Compare the live body and receipt to the exact preview. Only the host's
  // escalation flag may advance while another result handler is running.
  const current = view.snapshot(state);
  current.supersededForEscalation = view.supersededForEscalation;
  return JSON.stringify(current) === content;
}

// Direct, trusted in-process consumers can read a body without a bridge. The
// JSON snapshot path never calls this, and the Pi adapter always needs confirm.
export function readDirect(result, delivering) {
  const view = views.get(result);
  if (!view || view.handoff) return;
  accept(view.last, delivering);
  // A trusted reader can consume the reply after invocationEnded.
  if (!delivering) settleDelivery(view.last);
}

export function issueHandoff(root, result) {
  const view = views.get(result);
  if (!view || view.last.stale) return result;
  if (!completions.has(view.last)) {
    // Check the original diagnostic event at the same root's final status
    // read. Even an intact question or block never gets a handoff.
    view.fields = Object.getOwnPropertyDescriptors(result);
    (root.diagnostics ??= new WeakMap()).set(view.last, result);
    return result;
  }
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
export function confirmDelivery(root, { handoff, run }, signal) {
  const view = root.handoffs.get(handoff);
  requireWorker(view && view.last.run === run, 'Unknown or expired handoff.');
  root.handoffs.delete(handoff);
  const { reply, accepted } = view.read();
  requireWorker(reply === view.last && !reply.stale && !reply.replyIssue && accepted(), 'Review not delivered unchanged.');
  // Reading a preview inside a result hook must not authorize another root.
  // The original guest receipt and the acknowledgement must both stay live.
  const result = { get confirmed() {
    const current = view.read();
    return !signal?.aborted && current.reply === reply && !reply.stale && current.accepted() ? run : null;
  } };
  // A concurrent status check cannot know this value until the guest has
  // received the acknowledgement. Never expose it in the worker snapshot.
  const delivery = randomUUID();
  Object.defineProperty(result, 'delivery', { value: delivery, enumerable: true });
  acknowledgements.set(result, { reply, preview: JSON.stringify({ confirmed: run, delivery }),
    fields: Object.getOwnPropertyDescriptors(result) });
  root.confirmations.set(delivery, result);
  return result;
}

// Only the guest's same-root echo establishes receipt. Teardown can also
// follow cancellation or interruption while a result hook is still pending.
export function settleConfirmations(root, canDeliver, received, presented) {
  for (const delivery of received) {
    const result = root.confirmations.get(delivery);
    if (!result || !canDeliver?.(result)) continue;
    const { reply } = acknowledgements.get(result);
    const completion = completions.get(reply);
    // A later assignment echo cannot undo a successful concurrent recovery.
    const needsPage = presented !== undefined || (root.deliveryProtocol === 3 && Boolean(reply.inputId));
    if (!completion.confirmed || !needsPage) completion.pagePending = needsPage;
    accept(reply, root.delivering);
    // Settlement is irreversible, but a later root may acknowledge a page of
    // this same checkpoint. Never add a settled run back to delivering.
    if (delivered(reply) && completion.pagePending)
      (root.pages ??= new Map()).set(reply.run, reply);
    root.confirmations.delete(delivery);
  }
  // Candidate runs can still be dropped by the final status hook, guest,
  // or outer tool. Only Pi's completed turn can establish presentation.
  for (const run of presented ?? []) {
    const last = root.pages?.get(run);
    if (last && delivered(last)) (root.report ??= new Map()).set(run, last);
    root.pages?.delete(run);
  }
}

// Inspect only a completed root with pending pages. Require the original
// checkpoint and its entire body in the tool result that reached Main.
export function presentReport(report, grant, result, parseYaml) {
  if (!report?.size || result.toolName !== 'fabric_exec' || result.role !== 'toolResult' ||
      result.isError || result.content?.length !== 1 || result.content[0]?.type !== 'text') return;
  const text = result.content[0].text;
  if (typeof text !== 'string') return;
  const details = result.details;
  let value;
  try {
    // Fabric can place progress logs and repeat notices outside the value.
    const start = details?.outputFormatStartLine ?? 0;
    const formatted = ['yaml', 'json'].includes(details?.outputFormat) && Number.isInteger(details.outputFormatLines)
      ? text.split('\n').slice(start, start + details.outputFormatLines).join('\n') : text;
    value = details?.outputFormat === 'yaml' ? parseYaml(formatted) : JSON.parse(formatted);
  } catch { return; } // Missing, clipped or ambiguous report. Recovery remains free.
  const stack = [value];
  while (stack.length) {
    const row = stack.pop();
    if (!row || typeof row !== 'object') continue;
    const last = report.get(row.run);
    if (!last) {
      for (const child of Object.values(row)) if (child && typeof child === 'object') stack.push(child);
      continue;
    }
    const slot = grant.pool.get(row.worker);
    if (!delivered(last) || !slot?.answer || slot.last !== last || last.inputId !== grant.inputId ||
        row.grant !== grant.id || row.stale || row.truncated || row.replyIssue ||
        !['status','inputId','operation','task','revision','briefHash','role'].every(k => row[k] === last[k]) ||
        !['model','boundary','thinking'].every(k => row[k] === slot[k])) continue;
    const body = slot.answer.text;
    if (row.text !== body) {
      const section = details?.outputFormat === 'yaml' && typeof row.text === 'string' &&
        /^<multi-line string, see section: (.+)>$/.exec(row.text);
      if (!section || !body.includes('\n')) continue;
      const block = '\n--- ' + section[1] + ' (' + body.length + ' chars) ---\n' + body;
      if (!text.endsWith(block) && !text.includes(block + '\n\n--- ')) continue;
    }
    completions.get(last).pagePending = false;
  }
}

// Both input invalidation and normal teardown discard root-local challenges.
export function clearDeliveryRoot(root) {
  root.delivering.clear();
  root.handoffs.clear();
  root.confirmations.clear();
  delete root.pages;
  delete root.report;
  delete root.diagnostics;
}
