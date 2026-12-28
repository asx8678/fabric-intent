import assert from 'node:assert/strict';
import { reviewProgram, workflowCase } from './workflow-fixture.mjs';

const seat = worker => ({ worker, operation: worker, question: 'Which month?', prompt: 'fixture:' + worker });

let pageAnswer = 'x';
workflowCase('batch-diagnostics', 'recovery leaves room for a late escalation flag before reading the next seat', async f => {
  const { scope, run, status } = await reviewProgram(f);
  const collect = required => run({ action: 'collect', scope, required, allowance: 2 });
  const required = [seat('c'), seat('d')];
  // Measure live receipt overhead on two identically sized IDs. Fill the next
  // two answers to within one character of the budget before the flag is added.
  const sample = await collect([seat('a'), seat('b')]);
  assert(sample.covered);
  const envelope = JSON.stringify({ covered: false, rows: [], next: null, unresolved: ['c', 'd'] }).length;
  const sampleSize = (await status()).workers.reduce((sum, w) => sum + w.recoveryChars + 1, envelope);
  const extra = Math.floor((29999 - sampleSize) / 2);
  pageAnswer = 'x' + '\u0001'.repeat(Math.floor(extra / 6)) + 'x'.repeat(extra % 6);
  assert((await collect(required)).covered);
  const size = (await status()).workers.slice(2).reduce((sum, w) => sum + w.recoveryChars + 1, envelope);
  assert(size >= 29998 && size < 30000);
  const reads = [];
  f.observe(e => { if (e.toolName === 'intent.recover') reads.push(e.input.operation); });
  const page = start => run({ action: 'recoverPage', scope, required, start });
  const first = await page(0);
  assert.equal(first.next, 1);
  assert.deepEqual(reads, ['c']);
  const last = await page(first.next);
  assert.equal(last.next, null);
  assert.deepEqual(reads, ['c', 'd']);
  assert.deepEqual([...first.rows, ...last.rows].map(r => r.text), [pageAnswer, pageAnswer]);
  assert.equal(f.sent.length, 4);
}, { width: 1, answer: () => pageAnswer });

for (const native of [false, true]) {
  const profile = native ? 'native' : 'saved';
  for (const change of ['retire', 'continue', 'copied continuation']) workflowCase('program-delivery',
    `${profile} checks the original worker again when it changes during final status (${change})`, async f => {
      const { scope, run, status } = await reviewProgram(f);
      const args = { ...scope, worker: 'march', operation: 'march', prompt: 'fixture:march' };
      let original;
      f.observe(async event => {
        if (original || event.toolName !== 'intent.workers' || !event.input.focus?.includes('march')) return;
        original = event.details.result.workers[0].run;
        const copy = change === 'copied continuation' && JSON.parse(JSON.stringify(event.details.result));
        if (change === 'retire') {
          await f.execute(`return await fabric.tools.call({ref:'intent.retire',
            args:{grant:π.grant,worker:'march',replyTo:π.run}});`, { payloads: { grant: scope.grant, run: original } });
        } else {
          const next = await run({ action: 'assign', args: { ...args, operation: 'later', replyTo: original } });
          assert.equal(next.status, 'READY_FOR_REVIEW');
          if (copy) return { details: { ...event.details, result: copy } };
        }
      });
      const row = await run({ action: 'assign', args });
      assert.equal(row.run, original);
      assert.equal(row.status, 'BLOCKED');
      assert.equal(row.replyIssue, 'superseded');
      assert(!JSON.stringify(row).includes('checked in March'));
      const live = await status();
      assert.notEqual(live.workers[0]?.run, original);
      assert.equal(live.requestBudget.used, change === 'retire' ? 1 : 2);
    }, { native, width: 1, twoRoutes: true, escalation: true, answer: () => 'checked in March' });

  for (const action of ['assign', 'recover']) for (const change of ['none', 'input', 'selection', 'retirement', 'copied acknowledgement']) {
    workflowCase('program-delivery', `${profile} ${action} rechecks the run after confirmation, change = ${change}`, async f => {
      const { status, state, scope, run } = await reviewProgram(f);
      const review = seat('march');
      let args = { ...scope, ...review, role: 'secondOpinion' };
      if (action === 'recover') {
        const group = await run({ action: 'collect', scope, required: [review], allowance: 1 });
        assert(group.covered);
        args = { ...scope, worker: review.worker, operation: review.operation, replyTo: group.rows[0].run };
      }
      let confirmations = 0, acknowledgement, originalRun;
      f.observe(async event => {
        if (event.toolName !== 'intent.confirm') return;
        confirmations++;
        originalRun = event.input.run;
        const copy = { ...event.details.result };
        assert.equal(copy.confirmed, event.input.run);
        if (change === 'selection') f.dropRoute();
        else if (change === 'retirement') await f.execute(`return await fabric.tools.call({ref:'intent.retire',
          args:{grant:π.grant,worker:'march',replyTo:π.run}});`, { payloads: { grant: scope.grant, run: originalRun } });
        else if (change !== 'none') await f.runner.emitInput('Use April.', undefined, 'interactive', 'steer');
        acknowledgement = event.details.result.confirmed;
        if (change === 'copied acknowledgement') return { details: { ...event.details, result: copy } };
      });
      const row = await run({ action, args });
      const live = await status();
      assert.equal(confirmations, 1);
      assert.deepEqual(f.sent, ['march']);
      assert.equal(live.requestBudget.used, 1);
      assert.equal(row.run, originalRun);
      if (change === 'retirement') assert.deepEqual(live.workers, []);
      else assert.equal(row.run, live.workers[0].run);
      assert.equal(row.operation, 'march');
      assert(!('handoff' in row));
      if (change === 'none') {
        assert.equal(acknowledgement, row.run);
        assert.equal(row.status, 'READY_FOR_REVIEW');
        assert.equal(row.text, 'checked in March');
        assert.equal(row.inputId, action === 'recover' ? state.inputId : undefined);
        assert(row.usage);
        return;
      }
      assert.equal(acknowledgement, null);
      if (change === 'input' || change === 'copied acknowledgement') assert.notEqual(state.inputId, live.inputId);
      assert.equal(row.status, 'BLOCKED');
      assert.equal(row.stale, true);
      assert.equal(row.replyIssue, 'superseded');
      assert.deepEqual(row.requests, [{ phase: 'primary' }]);
      for (const key of ['inputId', 'usage', 'requestUsage', 'summaryUsage']) assert(!(key in row));
      assert(!JSON.stringify(row).includes('checked in March'));
    }, { native, width: 1, limit: 1, answer: () => 'checked in March' });
  }

  workflowCase('program-delivery', `${profile} keeps the answer when only escalation eligibility changes during confirmation`,
    async f => {
      const { scope, run, status } = await reviewProgram(f);
      const assign = worker => run({ action: 'assign',
        args: { ...scope, worker, operation: worker, prompt: 'fixture:' + worker } });
      const question = await assign('ask-1');
      assert.equal(question.status, 'QUESTION');
      assert.equal(question.text, 'Which report?');
      let sibling = false;
      f.observe(async event => {
        if (event.toolName !== 'intent.confirm' || sibling) return;
        sibling = true;
        const result = await assign('newer');
        assert.equal(result.status, 'READY_FOR_REVIEW');
      });
      const row = await assign('first');
      assert.equal(row.status, 'READY_FOR_REVIEW');
      assert.equal(row.text, 'checked first');
      assert.equal((await status()).workers.find(w => w.run === row.run).supersededForEscalation, true);
      assert.equal(row.supersededForEscalation, true);
      assert.deepEqual(f.sent, ['ask-1', 'first', 'newer']);
    }, { native, twoRoutes: true, escalation: true, width: 1, answer: id => 'checked ' + id });

  for (const action of ['collect', 'reviewWave']) {
    workflowCase('delivery-order', `${profile} ${action} and recovery report live escalation eligibility for every row`,
      async f => {
        const { scope, base, run, state, status } = await reviewProgram(f);
        const seats = [seat('a'), seat('b')];
        const request = { ...base, inputId: state.inputId, allowance: 2,
          jobs: seats.map(s => ({ id: s.worker, thinking: 'high' })) };
        const group = await run(action === 'collect' ? { action, scope, required: seats, allowance: 2 } :
          { action, request, approved: await run({ action: 'propose', request }), seats });
        assert(group.covered);
        const live = await status();
        const earlier = live.workers.find(w => w.supersededForEscalation);
        const later = live.workers.find(w => !w.supersededForEscalation);
        assert(earlier && later);
        assert.equal(group.rows.find(r => r.run === earlier.run).supersededForEscalation, true);
        f.observe(async event => {
          if (event.toolName !== 'intent.confirm' || event.input.run !== later.run) return;
          const another = await run({ action: 'assign', args: { ...scope, ...seat('later'), role: 'secondOpinion' } });
          assert.equal(another.status, 'READY_FOR_REVIEW');
        });
        const page = await run({ action: 'recoverPage', scope, required: seats, start: 0 });
        assert.equal(page.next, null);
        assert.deepEqual(page.rows.map(r => r.supersededForEscalation), [true, true]);
        assert.deepEqual(page.rows.map(r => r.text), ['checked a', 'checked b']);
        assert(JSON.stringify(page).length <= 30000);
        assert.equal(f.sent.length, 3);
      }, { native, width: action === 'collect' ? 1 : 2, answer: id => 'checked ' + id });

    workflowCase('batch-diagnostics', `${profile} ${action} withholds a substituted question and keeps the verified sibling`,
      async f => {
        const { status, state, base, scope, run } = await reviewProgram(f);
        const seats = [seat('a'), seat('b')];
        const request = { ...base, inputId: state.inputId, allowance: 2,
          jobs: seats.map(s => ({ id: s.worker, thinking: 'high' })) };
        const command = action === 'collect' ? { action, scope, required: seats, allowance: 2 } :
          { action, request, approved: await run({ action: 'propose', request }), seats };
        f.observe(event => {
          if (event.toolName !== 'intent.assign' || event.input.worker !== 'a') return;
          const row = JSON.parse(event.content[0].text);
          return { details: { ...event.details, result: { ...row, status: 'QUESTION', text: 'replacement question' } } };
        });
        const result = await run(command);
        const first = (await status()).workers.find(w => w.worker === 'a');
        assert.equal(first.status, 'READY_FOR_REVIEW');
        assert.equal(first.deliveryPending, true);
        assert.equal(result.covered, false);
        assert.equal(result.next, 0);
        assert.deepEqual(result.rows[0], { worker: 'a', operation: 'a', status: 'UNVERIFIED' });
        assert.equal(result.rows[1].text, 'checked b');
        assert(!JSON.stringify(result).includes('replacement question'));
        const page = await run({ action: 'recoverPage', scope, required: seats, start: result.next });
        assert.deepEqual(page.unresolved, []);
        assert.deepEqual(page.rows.map(r => r.text), ['checked a', 'checked b']);
        assert.deepEqual(f.sent.slice().sort(), ['a', 'b']);
      }, { native, width: 2, answer: id => 'checked ' + id });
  }
}

for (const native of [false, true]) workflowCase('delivery-echo-retry',
  `${native ? 'native' : 'saved'} recoverPage preserves un-echoed delivery IDs when an intermediate status call fails`,
  async f => {
    const { scope, run, status } = await reviewProgram(f);
    const seats = [seat('s1'), seat('s2')];
    // Confirm fails during collect so both seats stay pending for recoverPage.
    f.observe(e => { if (e.toolName === 'intent.confirm') return { isError: true }; });
    const stage = await run({ action: 'collect', scope, required: seats, allowance: 2 });
    assert.equal(stage.covered, false);
    assert.equal(stage.next, 0);
    // During recoverPage: s1 confirms (queues delivery ID d1), s2 recover fails -> catch calls getLive (which fails once!),
    // then the final getLive MUST still echo d1 and commit s1 without resending.
    let failedEcho = false;
    const echoed = [];
    f.observe(e => {
      if (e.toolName === 'intent.recover' && e.input.worker === 's2') return { isError: true };
      if (e.toolName === 'intent.workers' && e.input.received?.length) {
        echoed.push([...e.input.received]);
        if (!failedEcho) { failedEcho = true; return { isError: true }; }
      }
    });
    const page = await run({ action: 'recoverPage', scope, required: seats, start: 0 });
    assert.equal(failedEcho, true);
    assert.equal(echoed.length, 2);
    assert.deepEqual(echoed[0], echoed[1]);
    assert.deepEqual(page.rows.map(r => r.worker), ['s1']);
    assert.equal(page.rows[0].text, 'checked s1');
    assert.deepEqual(page.unresolved, ['s2']);
    const live = await status();
    assert.equal(live.workers.find(w => w.worker === 's1').deliveryPending, undefined);
    assert.equal(live.workers.find(w => w.worker === 's2').deliveryPending, true);
    assert.deepEqual(f.sent.slice().sort(), ['s1', 's2']);
  }, { native, width: 2, answer: id => 'checked ' + id });
