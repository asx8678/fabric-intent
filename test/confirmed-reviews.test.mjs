import assert from 'node:assert/strict';
import { neon } from './worker-fixture.mjs';
import { reviewProgram, workflowCase } from './workflow-fixture.mjs';

const reusable = { width: 1, twoRoutes: true, escalation: true };

async function continued(f, withhold = true) {
  const { scope, run, status } = await reviewProgram(f);
  const assign = (operation, args = {}) => run({ action: 'assign', args: {
    ...scope, worker: 'source', operation, prompt: 'fixture:' + operation, ...args,
  } });
  const first = await assign('first');
  assert.equal(first.status, 'READY_FOR_REVIEW');
  if (withhold) {
    f.observe(e => {
      if (e.toolName === 'intent.assign' && e.input.operation === 'second') return { isError: true };
    });
    await assert.rejects(assign('second', { replyTo: first.run }));
  } else {
    assert.equal((await assign('second', { replyTo: first.run })).status, 'READY_FOR_REVIEW');
  }
  const live = await status();
  const [latest] = live.workers;
  assert.equal(latest.status, 'READY_FOR_REVIEW');
  assert.equal(latest.operation, 'second');
  assert.equal(Boolean(latest.deliveryPending), withhold);
  assert.equal(live.requestBudget.used, 2);
  return { first, latest, live, assign, status };
}

workflowCase('delivery-continuation', 'an unconfirmed ready run cannot fund a same-task or cross-task continuation', async f => {
  const { first, latest, assign, status } = await continued(f);
  for (const task of ['test', 'another']) {
    await assert.rejects(assign('follow-' + task, { task, replyTo: latest.run }), /confirm/i);
  }
  // Retained evidence is for escalation only, not for rewinding the transcript.
  await assert.rejects(assign('rewind', { replyTo: first.run }), /latest run/);
  assert.equal((await status()).requestBudget.used, 2);
  assert.equal(f.sent.length, 2);
}, reusable);

for (const withhold of [true, false]) workflowCase('delivery-retention',
  `a ${withhold ? 'withheld' : 'confirmed'} continuation ${withhold ? 'preserves' : 'replaces'} the previous escalation citation`,
  async f => {
    const { first, latest, live, assign } = await continued(f, withhold);
    assert.equal(live.routes.find(r => r.model === neon).blocked?.council, undefined);
    const escalate = (worker, from) => assign(worker, { worker, model: neon, thinking: 'xhigh',
      role: 'council', question: 'Any issues?', escalateFrom: from.run });
    await assert.rejects(escalate('blocked', withhold ? latest : first), /Escalation/);
    assert.equal((await escalate('allowed', withhold ? first : latest)).status, 'READY_FOR_REVIEW');
    assert.equal(f.sent.length, 3);
  }, reusable);

workflowCase('delivery-retention', 'a newer confirmed sibling supersedes the retained citation even after retirement', async f => {
  const { assign, status } = await continued(f);
  const sibling = await assign('third', { worker: 'new' });
  await f.execute(`return await fabric.tools.call({ref:'intent.retire',args:{grant:scope.grant,worker:'new',replyTo:π.run}});`,
    { payloads: { run: sibling.run } });
  assert.equal((await status()).routes.find(r => r.model === neon).blocked.council, 'prior_required');
  assert.equal(f.sent.length, 3);
}, reusable);

for (const native of [false, true]) for (const deliveryContract of ['absent', 'incompatible']) {
  workflowCase('confirmation-preflight',
    `${native ? 'native' : 'saved'} program rejects ${deliveryContract} confirmation before reservation, admission or assignment`,
    async f => {
      const { state, base, scope, run, status } = await reviewProgram(f);
      assert.equal(state.plannerVersion, 1);
      const seat = { worker: 'one', operation: 'one', question: 'Check?', prompt: 'fixture:one' };
      const request = { ...base, inputId: state.inputId, allowance: 1, jobs: [{ id: seat.worker, thinking: scope.thinking }] };
      const approved = await run({ action: 'propose', request });
      assert.deepEqual(approved.next, ['one']);
      const calls = [];
      f.observe(e => { if (e.toolName !== 'intent.workers') calls.push(e.toolName); });
      for (const command of [
        { action: 'collect', scope, required: [seat], allowance: 1 },
        { action: 'reviewWave', request, approved, seats: [seat] },
        { action: 'assign', args: { ...scope, ...seat, role: 'secondOpinion' } },
        { action: 'recover', args: { ...scope, worker: 'one', operation: 'one', replyTo: 'original' } },
        { action: 'recoverPage', scope, required: [seat], start: 0 },
      ]) await assert.rejects(run(command), /intent\.confirm/);
      assert.deepEqual(calls, []);
      assert.deepEqual(f.sent, []);
      assert.equal((await status()).requestBudget.used, 0);
      assert.deepEqual((await run({ action: 'propose', request })).next, ['one']);
    }, { native, deliveryContract, width: 1, expectedPeak: 0 });
}
