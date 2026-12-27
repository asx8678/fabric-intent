import assert from 'node:assert/strict';
import { workflowCase } from './workflow-fixture.mjs';

// A tool_result hook is not delivery. Even its first successful serialization
// must not let a corrected answer unlock another paid request.
for (const source of ['worker', 'secondOpinion', 'reserved']) for (const correct of [false, true]) {
  workflowCase('withdrawal-escalation', `escalation after ${source} delivery: correction=${correct}`,
    async ({ execute, observe, runner, sent }) => {
      observe(async e => {
        if (!correct || e.toolName !== 'intent.assign' || e.input.worker !== 'first-0') return;
        assert.equal(JSON.parse(JSON.stringify(e.details.result)).status, 'READY_FOR_REVIEW');
        await runner.emitInput('Use April instead.', undefined, 'interactive', 'steer');
      });
      const receipt = await execute(`const seat=seats('first',1)[0];
        if (${source === 'reserved'})
          await fabric.tools.call({ref:'intent.reserve',args:{...scope,operations:[seat.operation]}});
        const args=${source === 'worker'}
          ? {...scope,worker:seat.worker,operation:seat.operation,prompt:seat.prompt}
          : {...scope,...seat,role:'secondOpinion'};
        return await receive('assign',args);`);
      assert.equal(receipt.status, correct ? 'BLOCKED' : 'READY_FOR_REVIEW');
      assert.equal(receipt.requests.length, 1);
      assert.deepEqual(sent, ['first-0']);
      const live = await execute('return await get();');
      assert.equal(live.workers[0].run, receipt.run);
      assert.equal(live.workers[0].status, receipt.status);
      assert.equal(live.workers[0].replyIssue, receipt.replyIssue);
      assert.deepEqual(live.workers[0].requests, receipt.requests);
      assert.equal(live.routes.find(r => r.activation === 'escalation').blocked?.council, correct ? 'prior_required' : undefined);
      const result = await execute(`try {
        return await fabric.tools.call({ref:'intent.assign',args:{...scope,...seats('second',1)[0],
          model:'google-ai-ultra/gemini-4-neon',thinking:'xhigh',role:'council',escalateFrom:π.run}});
      } catch (e) {return {reason:String(e)};}`, {payloads:{run:receipt.run}});
      if (correct) assert.match(result.reason, /Escalation/);
      else assert.equal(result.status, 'READY_FOR_REVIEW');
      assert.deepEqual(sent, correct ? ['first-0'] : ['first-0', 'second-0']);
      assert.equal((await execute('return await get();')).requestBudget.used, sent.length);
    }, { twoRoutes: true, escalation: true, width: 1 });
}


for (const source of ['worker','secondOpinion','reserved']) workflowCase('outage-escalation',
  `withheld ${source} cannot fund escalation on provider restoration`, async ({execute, observe, runner, sent}) => {
    const reg=runner.createContext().modelRegistry, auth=reg.getProviderAuthStatus.bind(reg);
    let offline=false;
    reg.getProviderAuthStatus=id=>offline && id==='deepseek'?{configured:false}:auth(id);
    observe(e=>{
      if(e.toolName!=='intent.assign' || e.input.worker!=='first-0') return;
      // Fabric and middleware can serialize the response before the guest sees it.
      assert.equal(JSON.parse(JSON.stringify(e.details.result)).text,'private answer');
      offline=true;
    });
    const first=await execute(`const seat=seats('first',1)[0];
      if (${source==='reserved'}) await fabric.tools.call({ref:'intent.reserve',args:{...scope,operations:[seat.operation]}});
      const args=${source==='worker'} ? {...scope,worker:seat.worker,operation:seat.operation,prompt:seat.prompt}
        : {...scope,...seat,role:'secondOpinion'};
      return await fabric.tools.call({ref:'intent.assign',args});`);
    assert.equal(first.status,'BLOCKED');assert.equal(first.replyIssue,'superseded');
    assert(!JSON.stringify(first).includes('private answer'));assert.equal(first.requests.length,1);
    const escalate=id=>execute(`try {
      return await fabric.tools.call({ref:'intent.assign',args:{...scope,...seats('${id}',1)[0],role:'council',
        model:'google-ai-ultra/gemini-4-neon',thinking:'xhigh',escalateFrom:π.run}});
    } catch(e){return {reason:String(e)};}`,{payloads:{run:first.run}});
    assert.match((await escalate('outage')).reason,/Escalation/);
    offline=false;
    const restored=await execute('return await get();');
    assert.match((await escalate('early')).reason,/Escalation/);
    assert.equal(restored.routes.find(r=>r.activation==='escalation').blocked.council,'prior_required');
    assert.equal(restored.workers[0].deliveryPending,true);
    assert.deepEqual(sent,['first-0']);assert.equal(restored.requestBudget.used,1);
    assert.equal(restored.reviewAuthorization.councilRoundsUsed,0);
    if(source!=='reserved') return;
    const page=await execute(`return await recoverCompleted(scope,seats('first',1));`);
    assert.equal(page.rows[0].text,'private answer');assert.equal(page.rows[0].run,first.run);
    assert.equal((await execute('return await get();')).requestBudget.used,1);
    assert.equal((await escalate('valid')).status,'READY_FOR_REVIEW');
    assert.deepEqual(sent,['first-0','valid-0']);
  },{twoRoutes:true,escalation:true,width:1,answer:()=> 'private answer'});

workflowCase('outage-escalation','lost assignment and recovery acknowledgements are not body delivery',
  async ({execute,observe,sent})=>{
    let refuse=true;
    const during=[];
    observe(async e=>{
      if(!refuse || !['intent.assign','intent.recover'].includes(e.toolName)) return;
      assert.equal(JSON.parse(JSON.stringify(e.details.result)).text,'checked');
      const concurrent=await execute('return await get();');
      during.push(concurrent.routes.find(r=>r.activation==='escalation').blocked?.council);
      return {isError:true,content:[{type:'text',text:'Lost acknowledgement'}]};
    });
    const stage=await execute(`return await collect(scope,seats('lost',1),1);`);
    assert(!stage.covered);assert.equal(stage.next,0);
    const recover=()=>execute(`return await recoverCompleted(scope,seats('lost',1));`);
    const blocked=async()=>{
      const live=await execute('return await get();');
      assert.equal(live.workers[0].deliveryPending,true);
      assert.equal(live.routes.find(r=>r.activation==='escalation').blocked.council,'prior_required');
      assert.equal(live.requestBudget.used,1);
    };
    await blocked();
    assert.deepEqual((await recover()).rows,[]);
    await blocked();
    assert.deepEqual(during,['prior_required','prior_required']);
    refuse=false;
    assert.equal((await recover()).rows[0].text,'checked');
    const live=await execute('return await get();');
    assert.equal(live.workers[0].deliveryPending,undefined);
    assert.equal(live.routes.find(r=>r.activation==='escalation').blocked?.council,undefined);
    assert.deepEqual(sent,['lost-0']);
  },{twoRoutes:true,escalation:true,width:1});

for (const answer of ['QUESTION: Which month?', 'BLOCKED: Missing statement']) workflowCase('diagnostic-withdrawal',
  `a correction supersedes a delayed ${answer.split(':')[0]} in status too`,async ({execute,observe,runner,sent})=>{
    observe(async e=>{
      if(e.toolName==='intent.assign') await runner.emitInput('Use April.',undefined,'interactive','steer');
    });
    const row=await execute(`return await fabric.tools.call({ref:'intent.assign',args:{...scope,...seats('diag',1)[0],role:'secondOpinion'}});`);
    const [live]=(await execute('return await get();')).workers;
    assert.equal(row.replyIssue,'superseded');assert.equal(live.run,row.run);
    assert.equal(live.status,'BLOCKED');assert.equal(live.replyIssue,'superseded');assert(live.stale);
    assert.deepEqual(live.requests,row.requests);assert.deepEqual(sent,['diag-0']);
  },{width:1,reply:()=>answer});

// Exercise Fabric's actual approval queue. New input must release the name;
// without it the rival must be refused before holding a slot or prompting.
for (const correction of [false, true]) workflowCase('workflow-late-name',
  `late-bound review name during worker approval: correction=${correction}`,
  async ({ execute, observe, runner, sent, t }) => {
    const waiting = Promise.withResolvers(), resume = Promise.withResolvers(), preparing = Promise.withResolvers();
    const prompt = t.mock.method(runner.getUIContext(), 'custom', async () => {
      waiting.resolve();
      await resume.promise;
      return 'allow-once';
    });
    observe(e => {
      if (e.toolName !== 'intent.reserve') return;
      // The next catalog read is in the rival's synchronous prepareArguments.
      // Observe its hold before releasing the first prompt, even if another
      // approval is queued. Waiting for the rival to finish would deadlock.
      const registry = runner.createContext().modelRegistry;
      const available = registry.getAvailable.bind(registry);
      t.mock.method(registry, 'getAvailable', (...args) => {
        preparing.resolve();
        return available(...args);
      }, { times: 1 });
    });
    const first = execute(`const {worker, operation, prompt} = seats('first',1)[0];
      try { return await fabric.tools.call({ref:'intent.assign',args:{...scope,worker,operation,prompt}}); }
      catch { return {status:'refused'}; }`);
    let rival, pending;
    try {
      await Promise.race([waiting.promise, first.then(() => assert.fail('missing approval prompt'))]);
      if (correction) await runner.emitInput('Change the report.', undefined, 'interactive', 'steer');
      rival = execute(`const seat = seats('later',1)[0];
        await fabric.tools.call({ref:'intent.reserve',args:{...scope,operations:[seat.operation]}});
        try { return await fabric.tools.call({ref:'intent.assign',args:{...scope,...seat,worker:'first-0',role:'secondOpinion'}}); }
        catch (error) { return {status:'refused',reason:String(error)}; }`);
      await Promise.race([preparing.promise, rival]);
      pending = await execute('return await get();');
    } finally { resume.resolve(); }
    const [original, later] = await Promise.all([first, rival]);
    assert.equal(pending.requestBudget.used, 0);
    assert.equal(pending.heldSlots, correction ? 1 : undefined);
    assert.equal(prompt.mock.callCount(), correction ? 2 : 1);
    assert.equal(original.status, correction ? 'refused' : 'READY_FOR_REVIEW');
    assert.equal(later.status, correction ? 'READY_FOR_REVIEW' : 'refused');
    if (!correction) assert.match(later.reason, /worker name/);
    assert.deepEqual(sent, [correction ? 'later-0' : 'first-0']);
    const live = await execute('return await get();');
    assert.equal(live.heldSlots, undefined);
    assert.equal(live.requestBudget.used, 1);
  }, { askAssignments: true, width: 2, expectedPeak: 1, limit: 2 });

for (const sameRevision of [true, false]) workflowCase('workflow-late-recovery',
  `a completion during recovery updates only matching receipts: same revision=${sameRevision}`,
  async ({ execute, observe, sent }) => {
    const first = await execute(`return await collect(scope,seats('first',1),1);`);
    assert(first.covered);
    let early;
    observe(async e => {
      if (e.toolName !== 'intent.recover') return;
      early = JSON.parse(JSON.stringify(e.details.result));
      delete early.handoff; // each bridge transfer has its own one-use challenge
      const next = await execute(`return await collect({...scope,revision:'${sameRevision ? 'r1' : 'r2'}'},seats('next',1),1);`);
      assert(next.covered);
    });
    const page = await execute(`return await recoverCompleted(scope,seats('first',1));`);
    assert.deepEqual(page.unresolved, []);
    assert.deepEqual(early, first.rows[0]);
    assert.deepEqual(page.rows, [sameRevision ? { ...early, supersededForEscalation: true } : early]);
    const live = await execute('return await get();');
    const current = live.workers.find(w => w.run === early.run);
    assert.equal(current.supersededForEscalation, page.rows[0].supersededForEscalation);
    assert.equal(current.recoveryChars, JSON.stringify(page.rows[0]).length);
    assert.deepEqual(sent, ['first-0', 'next-0']);
  }, { width: 1, limit: 2 });

for (const change of ['none', 'correction', 'retire']) workflowCase('workflow-receipt-views',
  `direct, JSON and guest views after a newer completion: ${change}`,
  async ({ execute, observe, sent, runner }) => {
    let direct, json;
    observe(async e => {
      if (e.toolName !== 'intent.assign' || e.input.worker !== 'first-0') return;
      const row = e.details.result;
      assert.equal(JSON.parse(JSON.stringify(row)).supersededForEscalation, undefined);
      assert((await execute(`return await collect(scope,seats('next',1),1);`)).covered);
      assert.equal(row.supersededForEscalation, true);
      if (change === 'correction') await runner.emitInput('Change the report.', undefined, 'interactive', 'steer');
      if (change === 'retire') await execute(`return await fabric.tools.call({ref:'intent.retire',
        args:{grant:scope.grant,worker:'first-0',replyTo:'${row.run}'}});`);
      // Spreading the row reads the getters without using the custom toJSON.
      direct = JSON.parse(JSON.stringify({ ...row }));
      json = JSON.parse(JSON.stringify(row));
    });
    const guest = await execute(`const seat = seats('first',1)[0];
      await fabric.tools.call({ref:'intent.reserve',args:{...scope,operations:[seat.operation]}});
      return await fabric.tools.call({ref:'intent.assign',args:{...scope,...seat,role:'secondOpinion'}});`);
    assert.deepEqual(sent, ['first-0', 'next-0']);
    assert.equal(guest.requests.length, 1);
    assert.equal(direct.status, change === 'none' ? 'READY_FOR_REVIEW' : 'BLOCKED');
    assert.equal(direct.supersededForEscalation, change === 'none' ? true : undefined);
    if (change !== 'none') {
      assert.equal(guest.replyIssue, 'superseded');
      assert(!JSON.stringify(guest).includes('private marker'));
    }
    assert.deepEqual(json, direct);
    assert.deepEqual(guest, direct);
  }, { width: 1, limit: 2, answer: () => 'private marker' });

// Recover an already-read parent and an independent sibling while the child's
// approval is open. Only the exact parent can justify the eventual send.
for (const change of ['parent', 'other', 'correction', 'deny']) workflowCase('workflow-pending-recovery',
  `recovery while a dependent review awaits approval: ${change}`,
  async ({ execute, observe, sent, runner, t }) => {
    const waiting = Promise.withResolvers(), resume = Promise.withResolvers();
    let prompts = 0;
    t.mock.method(runner.getUIContext(), 'custom', async () => {
      if (++prompts < 3) return 'allow-once';
      waiting.resolve();
      await resume.promise;
      return change === 'deny' ? 'deny' : 'allow-once';
    });
    const parent = await execute(`return await collect(scope,seats('parent',1),1);`);
    const other = await execute(`return await collect(scope,seats('other',1),1);`);
    assert(parent.covered && other.covered);
    const child = execute(`return await collect(scope,seats('child',1),1,{
      required:seats('parent',1),stage:JSON.parse(π.parent)});`, { payloads: { parent: JSON.stringify(parent) } });
    const reads = [];
    let page;
    try {
      await Promise.race([waiting.promise, child.then(() => assert.fail('missed child approval'))]);
      assert.equal((await execute('return await get();')).heldSlots, 1);
      observe(async e => {
        if (e.toolName !== 'intent.recover') return;
        reads.push(e.input.worker);
        if (reads.length !== 2) return;
        if (change === 'correction') await runner.emitInput('Change the report.', undefined, 'interactive', 'steer');
        if (change === 'parent' || change === 'other') {
          const [row] = change === 'parent' ? parent.rows : other.rows;
          const retired = await execute(`return await fabric.tools.call({ref:'intent.retire',
            args:{grant:scope.grant,worker:'${row.worker}',replyTo:'${row.run}'}});`);
          assert.equal(retired.retired, row.worker);
        }
      });
      page = await execute(`return await recoverCompleted(scope,[...seats('parent',1),...seats('other',1)]);`);
      assert.deepEqual(sent, ['parent-0', 'other-0']);
    } finally { resume.resolve(); }
    const result = await child, live = await execute('return await get();');
    assert.equal(prompts, 3);
    assert.deepEqual(reads, ['parent-0', 'other-0']);
    const keep = [parent.rows[0], other.rows[0]].filter(row => change !== 'correction' && row.worker !== `${change}-0`);
    assert.deepEqual(page.rows.map(r => [r.run, r.text]), keep.map(r => [r.run, r.text]));
    assert.deepEqual(page.unresolved, reads.filter(w => !keep.some(r => r.worker === w)).map(w => 'op-' + w));
    assert.equal(result.covered, change === 'other');
    assert.deepEqual(sent, change === 'other' ? ['parent-0', 'other-0', 'child-0'] : ['parent-0', 'other-0']);
    assert.equal(live.heldSlots, undefined);
    assert.equal(live.requestBudget.used, sent.length);
    assert.deepEqual(live.reconciliation, []);
  }, { askAssignments: true, width: 1, limit: 3 });

// A correction just before completion and one just before delivery must
// produce the same notice, even if the original answer needed clipping.
for (const phase of ['none', 'send', 'delivery', 'outage']) workflowCase('workflow-clip-withdrawal',
  `clipped reply and withdrawal: ${phase}`, async ({ execute, sent, observe, runner, occupied, release }) => {
    const correct = () => runner.emitInput('Use April instead.', undefined, 'interactive', 'steer');
    let direct, json;
    observe(async e => {
      if (e.toolName !== 'intent.assign') return;
      const row = e.details.result;
      if (phase === 'delivery') {
        assert.equal(JSON.parse(JSON.stringify(row)).replyIssue, 'truncated');
        await correct();
      }
      if (phase === 'outage') {
        const registry = runner.createContext().modelRegistry, auth = registry.getProviderAuthStatus;
        registry.getProviderAuthStatus = () => ({ configured: false });
        try { assert.equal(row.replyIssue, 'superseded'); }
        finally { registry.getProviderAuthStatus = auth; }
      }
      direct = JSON.parse(JSON.stringify({ ...row }));
      json = JSON.parse(JSON.stringify(row));
    });
    const work = execute(`const seat=seats('occupied',1)[0];
      await fabric.tools.call({ref:'intent.reserve',args:{...scope,operations:[seat.operation]}});
      return await fabric.tools.call({ref:'intent.assign',args:{...scope,...seat,role:'secondOpinion'}});`);
    try {
      await Promise.race([occupied, work.then(() => assert.fail('missed send'))]);
      if (phase === 'send') await correct();
    } finally { release(); }
    const guest = await work;
    assert.deepEqual(sent, ['occupied-0']);
    assert.deepEqual(guest, direct);
    assert.deepEqual(json, direct);
    assert.equal(guest.requests.length, 1);
    assert.equal(guest.status, 'BLOCKED');
    assert.equal(guest.replyIssue, phase === 'none' ? 'truncated' : 'superseded');
    assert.equal(guest.text.includes('private marker'), phase === 'none');
    if (phase === 'none') assert.equal(guest.text.length, 4000);
    else assert.equal(guest.stale, true);
    assert.equal(guest.truncated, phase === 'none');
    if (phase === 'outage') {
      // The old assignment stays withdrawn even though a fresh recovery is authorized.
      const page = await execute(`return await recoverCompleted(scope,seats('occupied',1));`);
      assert.equal(page.rows[0].run, guest.run);
      assert.equal(page.rows[0].truncated, true);
      assert.equal(page.rows[0].text.length, 4000);
      assert.deepEqual(sent, ['occupied-0']);
    }
  }, { width: 1, limit: 1, answer: () => 'private marker: ' + 'A line of review text. '.repeat(200) });
