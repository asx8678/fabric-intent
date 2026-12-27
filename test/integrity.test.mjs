import assert from 'node:assert/strict';
import { workflowCase } from './workflow-fixture.mjs';

for (const hookOrder of ['before', 'after']) {
  workflowCase('delivery-order', `a newer review during a pause ${hookOrder} Intent preserves the older body only`,
    async ({ execute, observe, sent }) => {
      const page = () => execute(`return await recoverCompleted(scope,seats('page',1));`);
      assert((await execute(`return await collect(scope,seats('page',1),1);`)).covered);
      observe(async e => {
        if (!['intent.assign', 'intent.recover'].includes(e.toolName) || e.input.worker.startsWith('next-')) return;
        assert.equal(JSON.parse(e.content[0].text).supersededForEscalation, undefined);
        const newer = await execute(`return await collect(scope,seats('next-${e.input.worker}',1),1);`);
        assert(newer.covered);
      });
      const recovered = await page();
      const direct = await execute(`return await receive('assign',{...scope,...seats('direct',1)[0],role:'secondOpinion'});`);
      const batch = await execute(`return await collect(scope,seats('batch',1),1);`);
      assert(batch.covered);
      const live = await execute('return await get();');
      for (const row of [recovered.rows[0], direct, batch.rows[0]]) {
        assert.equal(row.text, 'checked');
        assert.equal(row.supersededForEscalation, true);
        const current = live.workers.find(w => w.run === row.run);
        assert.equal(current.deliveryPending, undefined);
        assert.equal(current.supersededForEscalation, true);
      }
      // This recovery already had the flag when previewed. Removing it is a rewrite.
      observe(e => {
        if (e.toolName !== 'intent.recover') return;
        const preview = JSON.parse(e.content[0].text);
        delete preview.supersededForEscalation;
        e.content[0].text = JSON.stringify(preview);
      });
      assert.deepEqual((await page()).rows, []);
      assert.deepEqual(sent, ['page-0', 'next-page-0-0', 'direct-0', 'next-direct-0-0', 'batch-0', 'next-batch-0-0']);
    }, { width: 1, hookOrder });

  workflowCase('delivery-accounting', `receipt edits ${hookOrder} Intent cannot change confirmed or recovered accounting`,
    async ({ execute, observe, sent }) => {
      const seen = [];
      observe(e => {
        if (!['intent.assign', 'intent.recover'].includes(e.toolName)) return;
        seen.push(e.toolName);
        const row = e.details.result;
        for (const copy of [row, row.toJSON()]) {
          copy.usage.input = 999;
          copy.requests[0].requestId = 'changed';
          copy.requests.push({ phase: 'summary' });
        }
      });
      const batch = await execute(`return await collect(scope,seats('original',1),1);`);
      const page = await execute(`return await recoverCompleted(scope,seats('original',1));`);
      const [live] = (await execute('return await get();')).workers;
      assert(batch.covered);
      assert.equal(live.usage.input, 250);
      assert.deepEqual(live.requests, [{ phase: 'primary', httpStatus: 200 }]);
      assert.deepEqual(batch.rows[0].usage, live.usage);
      assert.deepEqual(batch.rows[0].requests, live.requests);
      assert.deepEqual(page.rows, batch.rows);
      assert.deepEqual(seen, ['intent.assign', 'intent.recover']);
      assert.deepEqual(sent, ['original-0']);
    }, { width: 1, hookOrder });
}

// Leave the assignment pending so that recovery must complete its own handoff.
async function pendingAssignment(execute) {
  await execute(`const seat = seats('first',1)[0];
    await fabric.tools.call({ref:'intent.reserve',args:{...scope,operations:[seat.operation]}});
    return await fabric.tools.call({ref:'intent.assign',args:{...scope,...seat,role:'secondOpinion'}});`);
  assert.equal((await execute('return await get();')).workers[0].deliveryPending, true);
}

for (const hookOrder of ['before', 'after']) {
  for (const action of ['assign', 'recover']) workflowCase('delivery-order',
    `a newer review during ${action} leaves the earlier answer usable with observer ${hookOrder} Intent`,
    async ({ execute, observe, sent }) => {
      if (action === 'recover') await pendingAssignment(execute);
      let original;
      observe(async event => {
        if (event.toolName !== 'intent.' + action || event.input.worker !== 'first-0') return;
        original = JSON.parse(event.content[0].text);
        assert.equal(original.supersededForEscalation, undefined);
        const next = await execute(`return await collect(scope,seats('next',1),1);`);
        assert(next.covered);
        assert.equal(JSON.parse(JSON.stringify(event.details.result)).supersededForEscalation, true);
      });
      const first = await execute(action === 'assign' ? `return await collect(scope,seats('first',1),1);`
        : `return await recoverCompleted(scope,seats('first',1));`);
      if (action === 'assign') assert(first.covered);
      else assert.deepEqual(first.unresolved, []);
      assert.equal(first.next, null);
      delete original.handoff;
      assert.deepEqual(first.rows, [{ ...original, supersededForEscalation: true }]);
      const live = await execute('return await get();');
      assert(live.workers.every(w => !w.deliveryPending));
      assert.equal(live.workers[0].supersededForEscalation, true);
      assert.equal(live.workers[1].supersededForEscalation, undefined);
      const blocked = await execute(`try {
        await fabric.tools.call({ref:'intent.assign',args:{...scope,...seats('council',1)[0],role:'council',
          model:'google-ai-ultra/gemini-4-neon',thinking:'xhigh',escalateFrom:π.run}});
        return false;
      } catch (error) { return String(error); }`, { payloads: { run: original.run } });
      assert.match(blocked, /Escalation/);
      assert.deepEqual(sent, ['first-0', 'next-0']);
    }, { width: 1, twoRoutes: true, escalation: true, hookOrder, answer: id => 'checked ' + id });

  for (const change of ['content', 'identity', 'correction', 'recovery correction']) workflowCase('delivery-order',
    `a newer review cannot mask edits or withdrawal ${hookOrder} Intent (${change})`, async ({ execute, observe, runner, sent }) => {
      const recovering = change === 'recovery correction';
      if (recovering) await pendingAssignment(execute);
      observe(async event => {
        if (event.toolName !== (recovering ? 'intent.recover' : 'intent.assign') || event.input.worker !== 'first-0') return;
        assert((await execute(`return await collect(scope,seats('next',1),1);`)).covered);
        if (recovering || change === 'correction') await runner.emitInput('Change the report.', undefined, 'interactive', 'steer');
        // Replacing the preview with even the latest JSON is still a content edit.
        if (change === 'content') return { content: [{ type: 'text', text: JSON.stringify(event.details.result) }] };
        if (change === 'identity') event.details.result.run = 'replacement';
      });
      const first = await execute(recovering ? `return await recoverCompleted(scope,seats('first',1));`
        : `return await collect(scope,seats('first',1),1);`);
      assert(!first.covered);
      assert(!JSON.stringify(first).includes('checked first-0'));
      const [live] = (await execute('return await get();')).workers;
      if (recovering) assert.deepEqual(first.unresolved, ['op-first-0']);
      else if (change === 'correction') assert.equal(live.replyIssue, 'superseded');
      else {
        assert.equal(live.deliveryPending, true);
        assert.equal(first.next, 0);
      }
      assert.deepEqual(sent, ['first-0', 'next-0']);
    }, { width: 1, hookOrder, answer: id => 'checked ' + id });
}

for (const hookOrder of ['before','after']) for (const method of ['content', 'details', 'in-place', 'in-place-getter', 'in-place-field']) workflowCase('delivery-confirmation',
  `withheld ${method} ${hookOrder} Intent cannot deliver assignment or recovery or displace an earlier review`,
  async ({ execute, observe, sent }) => {
    const prior = await execute(`return await collect(scope,seats('good',1),1);`);
    assert(prior.covered);
    let replace = true;
    observe(e => {
      if (!replace || !['intent.assign', 'intent.recover'].includes(e.toolName)) return;
      const copy = JSON.parse(JSON.stringify(e.details.result));
      assert.equal(copy.text, 'checked');
      if (method === 'in-place') {
        Object.defineProperty(e.details.result, 'text', { value: 'not the body', enumerable: true });
        return;
      }
      if (method === 'in-place-getter') {
        Object.defineProperty(e.details.result, 'text', { get: () => 'REDACTED', enumerable: true });
        return;
      }
      if (method === 'in-place-field') {
        Object.defineProperty(e.details.result, 'status', { value: 'BLOCKED', enumerable: true });
        return;
      }
      if (method === 'content') return { content: [{ type: 'text', text: 'Review withheld' }] };
      return { details: { ...e.details, result: { ...copy, text: 'substituted' } } };
    });
    const lost = await execute(`return await collect(scope,seats('missing',1),1);`);
    assert(!lost.covered); assert.equal(lost.next, 0);
    const page = () => execute(`return await recoverCompleted(scope,seats('missing',1));`);
    assert.deepEqual((await page()).rows, []);
    const state = async () => (await execute('return await get();')).workers;
    const [good, missing] = await state();
    assert.equal(good.supersededForEscalation, undefined);
    assert.equal(missing.deliveryPending, true);
    const blocked = await execute(`try { await fabric.tools.call({ ref:'intent.reserve', args:{ ...scope,
      operations:['blocked'], requires:[{worker:'missing-0',operation:'op-missing-0',run:'${missing.run}'}] } }); return ''; } catch (e) { return String(e); }`);
    assert.match(blocked, /Required review/);
    replace = false;
    assert.equal((await page()).rows[0].text, 'checked');
    assert.equal((await state())[0].supersededForEscalation, true);
    assert.deepEqual(sent, ['good-0', 'missing-0']);
  }, { width: 1, twoRoutes: true, escalation: true, hookOrder });

workflowCase('delivery-confirmation', 'serializing a result without guest confirmation never delivers it', async ({execute, sent}) => {
  const row = await execute(`return await fabric.tools.call({ref:'intent.assign',args:{...scope,...seats('raw',1)[0],role:'secondOpinion'}});`);
  const live = await execute('return await get();');
  assert.equal(live.workers[0].deliveryPending, true);
  assert.equal(live.routes.find(r => r.activation === 'escalation').blocked.council, 'prior_required');
  assert(!JSON.stringify(live).includes(row.handoff));
  const wrongRoot = await execute(`try { await fabric.tools.call({ref:'intent.confirm',args:{grant:scope.grant,run:'${row.run}',handoff:'${row.handoff}'}});return '';}catch(e){return String(e);}`);
  assert.match(wrongRoot, /Unknown or expired handoff/);
  const replay = await execute(`const r = await fabric.tools.call({ref:'intent.assign',args:{...scope,...seats('once',1)[0],role:'secondOpinion'}}) as any;
    const ack = await fabric.tools.call({ref:'intent.confirm',args:{grant:scope.grant,run:r.run,handoff:r.handoff}}) as any;
    let err = '';
    try { await fabric.tools.call({ref:'intent.confirm',args:{grant:scope.grant,run:r.run,handoff:r.handoff}}); } catch (e) { err = String(e); }
    return { confirmed: ack.confirmed === r.run, err };`);
  assert.equal(replay.confirmed, true);
  assert.match(replay.err, /Unknown or expired handoff/);
  assert.deepEqual(sent,['raw-0','once-0']);
}, {width: 1, twoRoutes:true, escalation:true, limit: 2});

workflowCase('delivery-confirmation','late recovery never outranks a newer confirmed run, even after retirement', async ({execute, sent})=>{
  await execute(`const seat=seats('old',1)[0];
    await fabric.tools.call({ref:'intent.reserve',args:{...scope,operations:[seat.operation]}});
    return await fabric.tools.call({ref:'intent.assign',args:{...scope,...seat,role:'secondOpinion'}});`);
  const current=await execute(`return await collect(scope,seats('new',1),1);`);
  assert(current.covered);
  await execute(`return await fabric.tools.call({ref:'intent.retire',args:{grant:scope.grant,worker:'new-0',replyTo:'${current.rows[0].run}'}});`);
  const page=await execute(`return await recoverCompleted(scope,seats('old',1));`);
  assert.equal(page.rows[0].text,'checked');assert.equal(page.rows[0].supersededForEscalation,true);
  const live=await execute('return await get();');
  assert.equal(live.routes.find(r=>r.activation==='escalation').blocked.council,'prior_required');
  assert.deepEqual(sent,['old-0','new-0']);
}, {width: 1, twoRoutes:true, escalation:true});
