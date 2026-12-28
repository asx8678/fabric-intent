import assert from 'node:assert/strict';
import { neon } from './worker-fixture.mjs';
import { reviewProgram, workflowCase } from './workflow-fixture.mjs';

const seat = worker => ({ worker, operation: worker, question: 'Which month?', prompt: 'fixture:' + worker });
const unverified = worker => ({ worker, operation: worker, status: 'UNVERIFIED' });

async function command(program, action, seats, mixed = false) {
  const { base, scope, run, state } = program;
  if (action === 'collect') return { action, scope, required: seats, allowance: seats.length };
  const jobs = seats.map(({ worker: id }, i) => mixed && i
    ? { id, models: [neon], thinking: 'xhigh' } : { id, models: [scope.model], thinking: scope.thinking });
  const request = { ...base, inputId: state.inputId, allowance: seats.length, jobs };
  const approved = await run({ action: 'propose', request });
  assert.deepEqual(approved.next, seats.map(s => s.worker));
  return { action, request, approved, seats };
}

for (const native of [false, true]) {
  const profile = native ? 'native' : 'saved';
  workflowCase('final-projection', `${profile} direct assignment and recovery distinguish an outage from withdrawal`, async f => {
    const { run, scope, status } = await reviewProgram(f);
    const required = [seat('reserved')];
    const [original] = (await run({ action: 'collect', scope, required, allowance: 1 })).rows;
    const recovery = { action: 'recover', args: { ...scope, worker: 'reserved', operation: 'reserved', replyTo: original.run } };
    const registry = f.runner.createContext().modelRegistry, auth = registry.getProviderAuthStatus;
    for (const request of [
      { action: 'assign', args: { ...scope, ...seat('direct'), role: 'secondOpinion' } }, recovery,
    ]) {
      f.observe(e => {
        if (e.toolName === 'intent.confirm') registry.getProviderAuthStatus = id =>
          id === 'deepseek' ? { configured: false } : auth.call(registry, id);
      });
      try { assert.deepEqual(await run(request), unverified(request.args.worker)); }
      finally { registry.getProviderAuthStatus = auth; f.observe(undefined); }
    }
    assert.deepEqual(await run(recovery), original);
    assert.equal((await status()).requestBudget.used, 2);
    assert.deepEqual(f.sent, ['reserved', 'direct']);
  }, { native, width: 1, twoRoutes: true });

  for (const action of ['collect', 'reviewWave']) {
    const mixed = action === 'reviewWave';
    const width = mixed ? 2 : 1;
    for (const change of ['withdrawal', 'input', 'outage', 'interruption', 'interrupted withdrawal']) {
      workflowCase('final-projection', `${profile} ${action} rechecks copied rows at final status during ${change}`, async f => {
        const program = await reviewProgram(f);
        const { scope, status, run } = program;
        const seats = [seat('left'), seat('right')].slice(0, width);
        const request = await command(program, action, seats, mixed);
        const registry = f.runner.createContext().modelRegistry;
        const auth = registry.getProviderAuthStatus;
        let before;
        f.observe(async e => {
          if (e.toolName !== 'intent.workers' || !e.input.received) return;
          assert.equal(e.input.deliveryProtocol, 2);
          before = e.details.result.workers.find(w => w.worker === 'left');
          assert.equal(before.status, 'READY_FOR_REVIEW');
          assert.match(before.briefHash, /^[a-f0-9]{64}$/);
          assert.equal(before.deliveryPending, undefined);
          assert.equal(before.usage.input, 250);
          if (change === 'withdrawal' || change === 'interrupted withdrawal')
            f.session.setScopedModels(f.session.scopedModels.slice(1));
          if (change === 'input') await f.runner.emitInput('Use April.', undefined, 'interactive', 'steer');
          if (change === 'outage') registry.getProviderAuthStatus = id =>
            id === 'deepseek' ? { configured: false } : auth.call(registry, id);
          if (change === 'interruption' || change === 'interrupted withdrawal')
            return { isError: true, content: [{ type: 'text', text: 'Status unavailable' }] };
        });
        let result;
        try { result = await run(request); }
        finally { f.observe(undefined); registry.getProviderAuthStatus = auth; }
        assert(before);
        assert.equal(result.covered, false);
        const [left, right] = result.rows;
        if (change === 'input' || change === 'withdrawal') {
          assert.equal(left.run, before.run);
          for (const row of change === 'input' ? result.rows : [left]) {
            assert.equal(row.status, 'BLOCKED');
            assert.equal(row.stale, true);
            assert.equal(row.replyIssue, 'superseded');
            assert.deepEqual(row.requests, [{ phase: 'primary' }]);
            for (const key of ['text', 'inputId', 'briefHash', 'usage', 'requestUsage', 'summaryUsage']) assert(!(key in row));
          }
        } else if (change === 'interrupted withdrawal') {
          assert.deepEqual(result.rows, seats.map(s => unverified(s.worker)));
          assert.equal(result.next, 0);
          const page = await run({ action: 'recoverPage', scope, required: seats.slice(0, 1), start: result.next });
          assert.deepEqual(page.rows, []);
          assert.deepEqual(page.unresolved, ['left']);
        } else {
          assert.deepEqual(left, unverified('left'));
          assert.equal(result.next, 0);
          const page = await run({ action: 'recoverPage', scope, required: seats.slice(0, 1), start: result.next });
          assert.deepEqual(page.unresolved, []);
          assert.equal(page.rows[0].run, before.run);
          assert.equal(page.rows[0].briefHash, before.briefHash);
          assert.equal(page.rows[0].text, 'checked left');
          assert.deepEqual(page.rows[0].usage, before.usage);
        }
        if (mixed && ['withdrawal', 'outage'].includes(change)) {
          assert.equal(right.text, 'checked right');
          assert.equal(right.status, 'READY_FOR_REVIEW');
          assert.equal(right.model, neon);
        }
        if (mixed && change === 'interruption') assert.deepEqual(right, unverified('right'));
        assert.equal((await status()).requestBudget.used, width);
        assert.deepEqual(f.sent.toSorted(), seats.map(s => s.worker));
      }, { native, twoRoutes: true, width, answer: id => 'checked ' + id });
    }

    for (const hookOrder of ['before', 'after']) {
      workflowCase('final-diagnostic',
        `${profile} ${action} verifies same-status questions and blocks with handler ${hookOrder} Intent`, async f => {
          const program = await reviewProgram(f);
          const { scope, status, run } = program;
          const seats = [seat('question'), seat('blocked'), seat('sibling')];
          const request = await command(program, action, seats);
          const confirmations = [];
          let replace = true;
          f.observe(e => {
            if (e.toolName === 'intent.confirm') confirmations.push(e.input.run);
            if (!['intent.assign', 'intent.recover'].includes(e.toolName) || e.input.worker === 'sibling') return;
            const row = JSON.parse(e.content[0].text);
            assert.equal(row.status, e.input.worker.toUpperCase());
            assert(!('handoff' in row));
            if (!replace) return;
            row.text = 'Jun?';
            row.usage.input = 999;
            row.requests[0].requestId = 'replacement';
            return { details: { ...e.details, result: row } };
          });
          const result = await run(request);
          assert.equal(result.covered, false);
          assert.equal(result.next, 0);
          assert.deepEqual(result.rows.slice(0, 2), [unverified('question'), unverified('blocked')]);
          assert.equal(result.rows[2].text, 'valid sibling');
          const page = () => run({ action: 'recoverPage', scope, required: seats.slice(0, 2), start: result.next });
          const rejected = await page();
          assert.deepEqual(rejected.rows, []);
          assert.deepEqual(rejected.unresolved, ['question', 'blocked']);
          const live = await status();
          for (const diagnostic of seats.slice(0, 2)) {
            const { worker, operation } = diagnostic;
            const current = live.workers.find(w => w.worker === worker);
            const args = { ...scope, worker, operation, replyTo: current.run };
            assert.deepEqual(await run({ action: 'recover', args }), unverified(worker));
          }
          replace = false;
          const fresh = await page();
          assert.equal(fresh.covered, false);
          assert.deepEqual(fresh.unresolved, []);
          assert.deepEqual(fresh.rows.map(r => r.status), ['QUESTION', 'BLOCKED']);
          for (const row of fresh.rows) {
            assert.equal(row.text, 'May?');
            assert.equal(row.usage.input, 250);
            assert.deepEqual(row.requests, [{ phase: 'primary', httpStatus: 200 }]);
          }
          assert.deepEqual(confirmations, [result.rows[2].run]);
          assert.deepEqual(f.sent.toSorted(), ['blocked', 'question', 'sibling']);
        }, { native, width: 3, hookOrder,
          reply: id => id === 'sibling' ? 'READY_FOR_REVIEW: valid sibling' : id.toUpperCase() + ': May?' });
    }
  }
}

for (const native of [false, true]) {
  const profile = native ? 'native' : 'saved';
  workflowCase('mixed-pages-' + profile, `${profile} mixed dependencies wait for each earlier body on its exact route`, async f => {
    const { scope, base, state, run, status } = await reviewProgram(f);
    const seats = [seat('left'), seat('right')];
    const jobs = [{ id: 'left', thinking: 'high', models: [scope.model] },
      { id: 'right', thinking: 'xhigh', models: [neon] },
      { id: 'child', thinking: 'high', dependsOn: ['left', 'right'] }];
    const initial = { ...base, inputId: state.inputId, allowance: 3, jobs };
    const plan = request => run({ action: 'propose', request });
    const stage = await run({ action: 'reviewWave', request: initial, approved: await plan(initial), seats });
    assert.equal(stage.covered, true);
    assert.equal(stage.next, 0);
    assert(stage.rows.every(r => !('text' in r)));
    const request = { ...initial, allowance: 1, jobs: jobs.map((job, i) => i === 2 ? job :
      { ...job, run: stage.rows[i].run, briefHash: stage.rows[i].briefHash }) };
    const child = approved => run({ action: 'reviewWave', request, approved, seats: [seat('child')] });
    const starts = [];
    f.observe(e => {
      if (['intent.reserve', 'intent.admit', 'intent.assign'].includes(e.toolName)) starts.push(e.toolName);
    });
    for (const [i, required] of seats.entries()) {
      const held = await plan(request);
      assert.equal(held.status, 'HOLD');
      assert.deepEqual(held.next, []);
      assert.equal((await child(held)).covered, false);
      assert.deepEqual(starts, []);
      const { model, thinking, run: expected } = stage.rows[i];
      const page = await run({ action: 'recoverPage', scope: { ...scope, model, thinking }, required: [required], start: 0 });
      assert.deepEqual(page.unresolved, []);
      assert.equal(page.next, null);
      assert.equal(page.rows[0].run, expected);
      assert.equal(page.rows[0].text.length, 4000);
    }
    assert.equal((await status()).requestBudget.used, 2);
    const approved = await plan(request);
    assert.deepEqual(approved.next, ['child']);
    assert.equal((await child(approved)).covered, true);
    assert.deepEqual(starts, ['intent.reserve', 'intent.admit', 'intent.assign']);
    assert.deepEqual(f.sent.toSorted(), ['child', 'left', 'right']);
  }, { native, width: 2, twoRoutes: true, limit: 3, answer: id => id === 'child' ? 'done' : id.padEnd(3999, '\u0001') + '.' });

  workflowCase('status-copy-' + profile, `${profile} detached echo cannot restore a withdrawn route`, async f => {
    const { scope, run } = await reviewProgram(f);
    let copies = 0;
    f.observe(e => {
      if (e.toolName !== 'intent.workers' || !e.input.received) return;
      const copy = JSON.parse(JSON.stringify(e.details.result));
      copies++;
      f.dropRoute();
      return { details: { ...e.details, result: copy } };
    });
    const stage = await run({ action: 'collect', scope, required: [seat('left')], allowance: 1 });
    assert.equal(copies, 1);
    assert.equal(stage.covered, false);
    assert.equal(stage.rows[0].text, undefined);
    assert.equal(stage.rows[0].usage, undefined);
    assert.deepEqual(f.sent, ['left']);
  }, { native, width: 1, twoRoutes: true });
}

for (const native of [false, true]) {
  const profile = native ? 'native' : 'saved';
  workflowCase('mixed-pages-' + profile, `${profile} an inline sibling survives a later wave with no confirmation`, async f => {
    const { scope, run, state, base } = await reviewProgram(f);
    const required = [seat('earlier'), seat('ask-1'), seat('unused')];
    const stage = await run({ action: 'collect', scope, required, allowance: 3 });
    assert.equal(stage.covered, false);
    assert.equal(stage.next, null);
    assert.deepEqual(stage.notStarted, ['unused']);
    assert.equal(stage.rows[0].text, 'checked');
    assert.equal(stage.rows[1].status, 'QUESTION');
    const { run: prior, briefHash } = stage.rows[0];
    const request = { ...base, inputId: state.inputId, allowance: 1, jobs: [
      { id: 'earlier', thinking: 'high', run: prior, briefHash },
      { id: 'separate', thinking: 'high', dependsOn: ['earlier'] },
    ] };
    assert.deepEqual((await run({ action: 'propose', request })).next, ['separate']);
    assert.deepEqual(f.sent, ['earlier', 'ask-1']);
  }, { native, width: 1, limit: 3 });
}

for (const native of [false, true]) {
  const profile = native ? 'native' : 'saved';
  workflowCase('presentation-required', `${profile} lost final status cannot release an unseen parent or recovery page`, async f => {
    const program = await reviewProgram(f);
    const { base, scope, run, state, status } = program;
    for (const action of ['collect', 'reviewWave']) {
      const parent = seat(action.toLowerCase());
      const request = await command(program, action, [parent]);
      let lost = false;
      f.observe(e => {
        if (e.toolName === 'intent.workers' && e.input.presented?.length) {
          lost = true;
          return { isError: true, content: [{ type: 'text', text: 'Final status unavailable' }] };
        }
      });
      const result = await run(request);
      f.observe(undefined);
      assert(lost);
      assert.deepEqual(result.rows, [unverified(parent.worker)]);
      const { run: id, briefHash } = (await status()).workers.find(w => w.worker === parent.worker);
      const plan = async () => (await run({ action: 'propose', request: { ...base, inputId: state.inputId,
        allowance: 1, jobs: [{ id: parent.worker, thinking: 'high', run: id, briefHash },
          { id: 'child', thinking: 'high', dependsOn: [parent.worker] }] } })).next;
      assert.deepEqual(await plan(), []);

      const page = () => run({ action: 'recoverPage', scope, required: [parent], start: 0 });
      const registry = f.runner.createContext().modelRegistry, auth = registry.getProviderAuthStatus;
      let echo = false;
      f.observe(e => {
        if (e.toolName !== 'intent.workers') return;
        if (e.input.received) echo = true;
        else if (echo) registry.getProviderAuthStatus = id => id === 'deepseek' ? { configured: false } : auth.call(registry, id);
      });
      try {
        const unseen = await page();
        assert.deepEqual(unseen.rows, []);
        assert.deepEqual(unseen.unresolved, [parent.operation]);
      } finally { f.observe(undefined); registry.getProviderAuthStatus = auth; }
      assert.deepEqual(await plan(), []);
      assert.equal((await page()).rows[0].text, 'checked');
      assert.deepEqual(await plan(), ['child']);
    }
    assert.deepEqual(f.sent, ['collect', 'reviewwave']);
  }, { native, width: 1, twoRoutes: true });
}

for (const json of [false, true]) {
  const format = json ? 'logged JSON' : 'default Fabric formatting';
  workflowCase('presentation-required', `${format} releases a completed multiline review without an extra call`, async f => {
    const text = await f.execute(`${json ? 'console.log("progress");' : ''}
      return await collect(scope,[{worker:'first',operation:'first',question:'What?',prompt:'fixture:first'}],1);`,
      json ? { literal: true, resultFormat: 'json' } : { literal: true });
    if (json) assert(text.includes('progress'));
    assert(text.includes(json ? 'One\\nTwo' : 'One\nTwo'));
    const plan = await f.execute(`const live = await get();
      const row = live.workers[0];
      return await propose({ grant: scope.grant, task: scope.task, revision: scope.revision, boundary: scope.boundary,
        inputId: live.inputId!, allowance: 1, jobs: [
          { id: 'first', run: row.run, briefHash: row.briefHash, thinking:'high' },
          { id: 'next', dependsOn:['first'], thinking:'high' }] });`);
    assert.deepEqual(plan.next, ['next']);
    assert.deepEqual(f.sent, ['first']);
  }, { width: 1, answer: () => 'One\nTwo' });
}
