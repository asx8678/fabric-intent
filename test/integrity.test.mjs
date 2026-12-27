import assert from 'node:assert/strict';
import { workflowCase } from './workflow-fixture.mjs';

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
