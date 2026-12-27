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

for (const hookOrder of ['before','after']) for (const method of ['content', 'details', 'in-place']) workflowCase('delivery-confirmation',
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
      operations:['blocked'], requires:[{worker:'missing-0',operation:'op-missing-0',run:'${missing.run}'}] } }); return false; } catch { return true; }`);
    assert(blocked);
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
  assert.equal(await execute(`try { await fabric.tools.call({ref:'intent.confirm',args:{grant:scope.grant,run:'${row.run}',handoff:'${row.handoff}'}});return false;}catch{return true;}`),true);
  assert.deepEqual(sent,['raw-0']);
}, {width: 1, twoRoutes:true, escalation:true});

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
