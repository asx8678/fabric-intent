import assert from 'node:assert/strict';
import { reviewProgram, workflowCase } from './workflow-fixture.mjs';

const seat = worker => ({ worker, operation: worker, question: 'Which month?', prompt: 'fixture:' + worker });

// Lose the first acknowledgement after the provider has finished. Only a
// later recovery of the approved brief should commit this delivery.
async function interrupt(f, { scope, run, status }, required) {
  f.observe(e => { if (e.toolName === 'intent.confirm') return { isError: true }; });
  const stage = await run({ action: 'collect', scope, required, allowance: required.length });
  f.observe(undefined);
  assert.equal(stage.covered, false);
  assert.equal(stage.next, 0);
  const live = await status();
  return required.map(({ worker }) => {
    const row = live.workers.find(w => w.worker === worker);
    assert.equal(row.deliveryPending, true);
    return row;
  });
}

for (const native of [false, true]) {
  const profile = native ? 'native' : 'saved', tag = 'recovery-' + profile;

  workflowCase(tag, `${profile} mismatched recovery preserves the prior escalation and the child hold`, async f => {
    const program = await reviewProgram(f);
    const { base, scope, run, state, status } = program;
    const prior = await run({ action: 'collect', scope, required: [seat('prior')], allowance: 1 });
    assert(prior.covered);
    const parent = seat('parent');
    const [pending] = await interrupt(f, program, [parent]);
    const request = { ...base, inputId: state.inputId, allowance: 1, jobs: [
      { id: 'parent', thinking: 'high', run: pending.run, briefHash: pending.briefHash },
      { id: 'child', thinking: 'high', dependsOn: ['parent'] },
    ] };
    const child = () => run({ action: 'propose', request });
    const escalation = () => run({ action: 'propose', request: { ...request, jobs: [
      { id: 'escalate', role: 'council', thinking: 'xhigh', escalateFrom: prior.rows[0].run },
    ] } });
    const held = async () => {
      const live = await status();
      assert.equal(live.workers.find(w => w.run === pending.run).deliveryPending, true);
      assert.equal(live.workers.find(w => w.run === prior.rows[0].run).supersededForEscalation, undefined);
      assert.deepEqual((await escalation()).next, ['escalate']);
      assert.equal((await child()).status, 'HOLD');
      assert.equal(live.requestBudget.used, 2);
    };
    await held();
    const calls = [];
    f.observe(e => {
      if (e.toolName === 'intent.recover' || e.toolName === 'intent.confirm' || e.input.received) calls.push(e.toolName);
    });
    const page = (seat, target = scope) => run({ action: 'recoverPage', scope: target, required: [seat], start: 0 });
    for (const [review, target] of [
      [{ ...parent, prompt: 'fixture:other' }], [{ ...parent, question: 'Which year?' }],
      [parent, { ...scope, revision: 'r2' }], [parent, { ...scope, boundary: 'other' }],
    ]) {
      assert.deepEqual(await page(review, target), { covered: false, rows: [], unresolved: ['parent'], next: null });
    }
    assert.deepEqual(calls, []);
    f.observe(undefined);
    await held();

    const recovered = await page(parent);
    assert.deepEqual(recovered.unresolved, []);
    assert.equal(recovered.rows[0].run, pending.run);
    assert.equal(recovered.rows[0].briefHash, pending.briefHash);
    assert.equal(recovered.rows[0].text, 'checked parent');
    assert.deepEqual(await page(parent), recovered);
    const live = await status();
    assert.equal(live.workers.find(w => w.run === pending.run).deliveryPending, undefined);
    assert.equal(live.workers.find(w => w.run === prior.rows[0].run).supersededForEscalation, true);
    assert.equal((await escalation()).status, 'HOLD');
    assert.deepEqual(f.sent, ['prior', 'parent']);
    const approved = await child();
    assert.deepEqual(approved.next, ['child']);
    assert((await run({ action: 'reviewWave', request, approved, seats: [seat('child')] })).covered);
    assert.deepEqual(f.sent, ['prior', 'parent', 'child']);
  }, { native, width: 1, limit: 3, twoRoutes: true, escalation: true, answer: id => 'checked ' + id });

  workflowCase(tag, `${profile} recovery checks both hashes and the returned scope before confirming intact siblings`, async f => {
    const program = await reviewProgram(f);
    const { scope, run, status } = program;
    const required = ['missing', 'altered', 'moved', 'intact'].map(seat);
    const pending = await interrupt(f, program, required);
    const reads = [], confirmations = [], echoes = [];
    f.observe(e => {
      if (e.toolName === 'intent.workers' && e.input.received) echoes.push(...e.input.received);
      else if (e.toolName === 'intent.workers' && e.input.focus) {
        const result = JSON.parse(JSON.stringify(e.details.result));
        delete result.workers.find(w => w.worker === 'missing').briefHash;
        return { details: { ...e.details, result } };
      } else if (e.toolName === 'intent.recover') {
        reads.push(e.input.worker);
        if (e.input.worker === 'intact') return;
        const result = JSON.parse(e.content[0].text);
        if (e.input.worker === 'altered') result.briefHash = '0'.repeat(64);
        else result.revision = 'r2';
        return { details: { ...e.details, result } };
      } else if (e.toolName === 'intent.confirm') confirmations.push([e.input.run, e.details.result.delivery]);
    });
    const page = () => run({ action: 'recoverPage', scope, required, start: 0 });
    const partial = await page();
    f.observe(undefined);
    assert.deepEqual(reads, ['altered', 'moved', 'intact']);
    assert.deepEqual(partial.unresolved, ['missing', 'altered', 'moved']);
    assert.deepEqual(partial.rows.map(r => r.worker), ['intact']);
    assert.equal(echoes.length, 1);
    assert.deepEqual(confirmations, [[pending[3].run, echoes[0]]]);
    const live = await status();
    for (const { run } of pending.slice(0, 3)) assert.equal(live.workers.find(w => w.run === run).deliveryPending, true);
    const restored = await page();
    assert.deepEqual(restored.rows.map(r => r.run), pending.map(r => r.run));
    assert.deepEqual(restored.unresolved, []);
    assert.deepEqual(f.sent.toSorted(), required.map(s => s.worker).toSorted());
  }, { native, width: 4, limit: 4 });

  workflowCase(tag, `${profile} recovery rejects duplicate workers and operations across the whole page list`, async f => {
    const { scope, run } = await reviewProgram(f);
    const required = [seat('one'), seat('two')];
    const stage = await run({ action: 'collect', scope, required, allowance: 2 });
    assert(stage.covered);
    const calls = [];
    f.observe(e => {
      // The saved fixture's outer root reads its grant without a focus.
      if (e.toolName !== 'intent.workers' || e.input.focus || e.input.received) calls.push(e.toolName);
    });
    const page = (required, start) => run({ action: 'recoverPage', scope, required, start });
    for (const key of ['worker', 'operation']) {
      const duplicate = { ...required[1], [key]: 'one' };
      await assert.rejects(page([required[0], duplicate], 0), /distinct workers and operations/);
      await assert.rejects(page([required[0], duplicate], 1), /distinct workers and operations/);
    }
    assert.deepEqual(calls, []);
    f.observe(undefined);
    const valid = await page(required, 0);
    assert.deepEqual(valid.rows, stage.rows);
    assert.deepEqual(valid.unresolved, []);
    assert.equal(valid.next, null);
    assert.deepEqual(f.sent.toSorted(), ['one', 'two']);
  }, { native, width: 2, limit: 2 });
}
