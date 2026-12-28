import assert from 'node:assert/strict';
import test from 'node:test';
import { checkBatch, recoverAnswer } from '../skills/fabric-intent/pi/worker-batches.mjs';
import { confirmDelivery, delivered, issueHandoff, pagePending, recordResult, settleConfirmations,
  settleDelivery, unchangedDelivery } from '../skills/fabric-intent/pi/worker-delivery.mjs';
import { briefHash, checkEscalation, workerRoutes } from '../skills/fabric-intent/pi/worker-roles.mjs';

// No provider or Pi SDK. Use the real private receipt, handoff, confirmation and reservation paths.
function fixture() {
  const scope = { grant: 'g', model: 'test/a', thinking: 'high', task: 't', revision: 'r', boundary: 'b' };
  const choices = ['auto', 'escalation'].map((activation, i) => ({ key: i ? 'test/b' : scope.model, efforts: ['high'],
    access: { roles: ['secondOpinion'], activation, maxRequests: null } }));
  const hash = briefHash('secondOpinion', 'Review?', 'fixture');
  const budget = { automatic: { maxRequestsPerTask: 15 }, snapshot: () => ({ remaining: 5 }), usedFor: () => 0, blockers: () => ({}) };
  const grant = { id: 'g', inputId: 'i', task: 't', pool: new Map(), budget };
  const root = () => ({ grant, handoffs: new Map(), confirmations: new Map(), delivering: new Set() });
  const slot = { ...scope, answer: { text: 'body', briefHash: hash, prior: [] } };
  grant.pool.set('first', slot);
  const original = root();
  recordResult(grant.pool, slot, { task: 't', revision: 'r', operation: 'first', role: 'secondOpinion',
    status: 'READY_FOR_REVIEW', requests: [], inputId: 'i', run: 'run1', briefHash: hash }, original.delivering);
  const intact = result => unchangedDelivery(result, JSON.stringify(result));
  function echo(r, presented) {
    const reply = recoverAnswer({ ...scope, worker: 'first', operation: 'first', replyTo: 'run1' }, choices, r,
      () => ({ choices, current: true, selected: true, bridged: true, accepted: () => true }));
    const view = issueHandoff(r, reply);
    assert(intact(view));
    const ack = confirmDelivery(r, view);
    settleConfirmations(r, intact, [ack.delivery], presented);
  }
  echo(original, []);
  assert(delivered(slot.last) && pagePending(slot.last));
  const reserve = () => checkBatch({ ...scope, operations: ['child'], requires: [
    { worker: 'first', operation: 'first', run: 'run1', briefHash: hash },
  ] }, choices, root(), new Map(), 'reserve', true);
  const escalate = () => checkEscalation(choices[1], { ...scope, model: choices[1].key, escalateFrom: 'run1' }, root(), choices);
  const blocked = () => workerRoutes(choices, root(), 0)[1].blocked?.secondOpinion;
  const end = () => settleDelivery(slot.last, original.delivering);
  return { root, original, echo, end, reserve, escalate, blocked, last: slot.last };
}

test('compact reviews do not qualify for route discovery or escalation until presented', { tags: ['presentation-required'] }, () => {
  const f = fixture();
  assert.throws(f.reserve, /page first/);
  assert.throws(f.escalate, /Escalation needs/);
  assert.equal(f.blocked(), 'prior_required');
  settleConfirmations(f.original, undefined, [], ['run1']);
  assert.equal(f.blocked(), undefined);
  f.reserve(); f.escalate();
  f.last.supersededForEscalation = true;
  assert.throws(f.escalate, /Escalation needs/);
  f.reserve();
});

test('a fresh root can present a settled page only after its own acknowledgement', { tags: ['settled-pages'] }, () => {
  for (const mode of ['split', 'explicit', 'full']) {
    const f = fixture(), page = f.root();
    f.end();
    settleConfirmations(page, undefined, [], ['run1']);
    assert.throws(f.reserve, /page first/);
    if (mode === 'split') {
      f.echo(page, []);
      settleConfirmations(f.root(), undefined, [], ['run1']);
      settleConfirmations(page, undefined, [], ['another']);
      assert.throws(f.reserve, /page first/);
      settleConfirmations(page, undefined, [], ['run1']);
    } else f.echo(page, mode === 'explicit' ? ['run1'] : undefined);
    assert.equal(page.delivering.size, 0, 'do not reopen settlement');
    f.echo(f.root(), []);
    assert.equal(pagePending(f.last), false, mode);
    f.reserve(); f.escalate();
  }
});
