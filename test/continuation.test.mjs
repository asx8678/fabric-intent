import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture, sdk } from './worker-fixture.mjs';
import { workflowCase } from './workflow-fixture.mjs';

const tag = 'worker-continuation';
const hostCase = (name, check) => test(name, { tags: [tag], skip: sdk ? false : 'HOLD: local Pi SDK required' }, check);

for (const confirmed of [false, true]) {
  workflowCase(tag, `a reusable worker in a new Fabric root after a ${confirmed ? 'confirmed' : 'withheld'} answer`, async f => {
    f.observe(event => {
      if (!confirmed && event.toolName === 'intent.assign' && event.input.operation === 'first')
        return { isError: true, content: [{ type: 'text', text: 'Withheld' }] };
    });
    const before = await f.execute(`
      try { await receive('assign', {...scope, worker:'review', operation:'first', prompt:'fixture:first'}); }
      catch {}
      return await get();`);
    const [first] = before.workers;
    assert.equal(first.status, 'READY_FOR_REVIEW');
    assert.equal(Boolean(first.deliveryPending), !confirmed);
    assert.equal(before.requestBudget.used, 1);
    for (const task of confirmed ? ['another'] : ['another', 'test']) {
      const result = await f.execute(`
        const args = {...scope, worker:'review', operation:'next-' + π.task, task:π.task,
          prompt:'fixture:next', replyTo:π.run};
        try { return await receive('assign', args); } catch { return {status:'REFUSED'}; }
      `, { payloads: { task, run: first.run } });
      const after = await f.execute('return await get();');
      assert.equal(f.sent.length, confirmed ? 2 : 1);
      assert.equal(after.requestBudget.used, f.sent.length);
      assert.equal(result.status, confirmed ? 'READY_FOR_REVIEW' : 'REFUSED');
      if (confirmed) {
        assert.notEqual(result.run, first.run);
        assert.equal(after.workers[0].run, result.run);
        assert.equal(after.workers[0].task, task);
      } else assert.deepEqual(after.workers, before.workers);
    }
  }, { width: 1, twoRoutes: true, escalation: true });
}

hostCase('reading status or serializing a ready reply cannot advance the transcript', async t => {
  const f = await fixture(t);
  await f.control('enable');
  const reply = await f.ask({ prompt: 'original prompt' });
  assert.equal(JSON.parse(JSON.stringify(reply)).text, 'OK');
  const [prior] = (await f.status()).workers;
  assert.equal(prior.deliveryPending, true);
  for (const task of ['next', prior.task]) {
    await assert.rejects(f.ask({ task, replyTo: prior.run, prompt: 'withheld prompt' }), /confirm/i);
    assert.deepEqual((await f.status()).workers, [prior]);
    assert.equal(f.sent.length, 1);
  }
  assert.equal(reply.text, 'OK'); // Trusted, direct host read of the original body.
  const next = await f.ask({ task: 'next', replyTo: prior.run, prompt: 'accepted prompt' });
  assert.equal(next.text, 'OK');
  assert.equal((await f.status()).requestBudget.used, 2);
  const history = JSON.stringify(f.sent[1].body.messages);
  assert.match(history, /original prompt/);
  assert.match(history, /accepted prompt/);
  assert.doesNotMatch(history, /withheld prompt/);
});

hostCase('a delayed focused manual receipt cannot confirm a run while new input is queued', async t => {
  const f = await fixture(t);
  await f.control('enable');
  const first = await f.ask();
  assert.equal(first.text, 'OK');
  const view = await f.invoke('workers', { focus: [first.worker] });
  assert.equal(view.workers[0].run, first.run);
  f.ctx.hasPendingMessages = () => true;
  try { assert.equal(view.workers[0].status, 'UNAVAILABLE'); }
  finally { delete f.ctx.hasPendingMessages; }
  assert.equal((await f.status()).workers[0].run, first.run);
  assert.equal(f.sent.length, 1);
});

hostCase('questions and blocks accept corrections only on their own task', async t => {
  const f = await fixture(t);
  await f.control('enable');
  let replyTo;
  for (const status of ['QUESTION', 'BLOCKED']) {
    f.state.answer = status + ': Need more evidence.';
    const row = await f.ask({ replyTo });
    assert.equal(row.status, status);
    replyTo = row.run;
    await assert.rejects(f.ask({ task: 'other', replyTo }), /question/);
  }
  f.state.answer = 'READY_FOR_REVIEW: Verified';
  assert.equal((await f.ask({ replyTo, revision: 'r2' })).text, 'Verified');
  assert.equal(f.sent.length, 3);
  assert.equal((await f.status()).requestBudget.used, 3);
});

for (const phase of ['approval', 'credentials']) for (const task of ['next', 'job']) {
  hostCase(`a ready reply withdrawn during ${phase} stops a pending ${task === 'job' ? 'same' : 'cross'}-task continuation`, async t => {
    const f = await fixture(t);
    await f.control('enable');
    const first = f.call(), next = f.call(), p = f.host.provider;
    const row = await p.invoke('assign', p.prepareArguments('assign', await f.args(), first), first);
    assert.equal(row.text, 'OK');
    const pin = p.prepareArguments('assign', await f.args({ task, replyTo: row.run }), next);
    // A pending correction is visible to the original result getter before the input event.
    let issue;
    const withdraw = () => {
      f.ctx.hasPendingMessages = () => true;
      try { issue = row.replyIssue; }
      finally { delete f.ctx.hasPendingMessages; }
    };
    if (phase === 'approval') withdraw();
    else {
      const registry = f.ctx.modelRegistry, auth = registry.getApiKeyAndHeaders.bind(registry);
      registry.getApiKeyAndHeaders = async model => {
        const result = await auth(model);
        withdraw();
        return result;
      };
    }
    const refusal = phase === 'credentials' ? /No request sent/ : task === 'job' ? /Confirm/ : /question/;
    try { await assert.rejects(p.invoke('assign', pin, next), refusal); }
    finally {
      await p.invocationEnded(next.parentToolCallId);
      await p.invocationEnded(first.parentToolCallId);
    }
    assert.equal(issue, 'superseded');
    assert.equal(f.sent.length, 1);
    assert.equal((await f.status()).requestBudget.used, 1);
  });
}
