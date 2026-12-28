import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deep } from './worker-fixture.mjs';
import { reviewProgram, workflowCase } from './workflow-fixture.mjs';

for (const mode of ['current', 'retired', 'legacy']) workflowCase('confirmation-preflight',
  `the raw worker guide checks the host and final receipt, mode=${mode}`, async f => {
    const doc = readFileSync(new URL('../docs/workers.md', import.meta.url), 'utf8');
    const marker = '// Older extensions can support planning';
    const example = marker + doc.split(marker)[1].split('```')[0];
    // Add the synthetic transport's request label to the example prompt.
    const code = example.replace('Synthetic CSV row:', 'fixture:example Synthetic CSV row:');
    let checked = false;
    f.observe(async event => {
      if (event.toolName !== 'intent.workers' || !event.input.focus?.includes('parser-review')) return;
      assert.equal(event.input.received.length, 1);
      checked = true;
      if (mode === 'retired') {
        const { run } = event.details.result.workers[0];
        await f.execute("return await fabric.tools.call({ref:'intent.retire',args:{grant:scope.grant,worker:'parser-review',replyTo:π.run}});",
          { payloads: { run } });
      }
    });
    const result = f.execute(code, { payloads: { model: deep, thinking: 'high' } });
    if (mode === 'legacy') await assert.rejects(result, /Reload the matching Intent/);
    else if (mode === 'retired') await assert.rejects(result, /Reconcile original operation/);
    else assert.equal((await result).text, 'checked');
    assert.equal(checked, mode !== 'legacy');
    assert.deepEqual(f.sent, mode === 'legacy' ? [] : ['example']);
  }, { width: 1, twoRoutes: true, escalation: true, deliveryContract: mode === 'legacy' ? 'legacy' : 'current',
    expectedPeak: mode === 'legacy' ? 0 : 1 });

for (const native of [false, true]) workflowCase('workflow-paging',
  `${native ? 'native' : 'saved'} dependent review waits for the complete paged parent report`, async f => {
    const { scope, run } = await reviewProgram(f);
    const seat = id => ({ worker: id, operation: id, question: 'Check?', prompt: 'fixture:' + id });
    const required = [seat('one'), seat('two')];
    const stage = await run({ action: 'collect', scope, required, allowance: 2 });
    assert.equal(stage.covered, true);
    assert.equal(stage.next, 0);
    const child = report => run({ action: 'collect', scope, required: [seat('child')], allowance: 1,
      after: { required, stage: report } });
    const started = [];
    f.observe(e => {
      if (['intent.reserve', 'intent.admit', 'intent.assign'].includes(e.toolName)) started.push(e.toolName);
    });
    const { next, ...missing } = stage;
    assert.equal((await child(missing)).reason, 'Incomplete prerequisite');
    assert.equal((await child(stage)).reason, 'Incomplete prerequisite');
    // A cursor edit cannot stand in for an actual read at the host.
    assert.equal((await child({ ...stage, next: null })).reason, 'Plan not reserved');
    assert.deepEqual(started, []);
    assert.equal(f.sent.length, 2);
    const rows = [];
    for (let start = stage.next; start !== null;) {
      const page = await run({ action: 'recoverPage', scope, required, start });
      assert.deepEqual(page.unresolved, []);
      assert.equal(page.rows.length, 1);
      assert.equal(page.rows[0].text.length, 4000);
      assert(!('delivery' in page.rows[0]) && !('handoff' in page.rows[0]));
      rows.push(...page.rows);
      assert(page.next === null || page.next > start);
      start = page.next;
    }
    assert.deepEqual(rows.map(r => r.run), stage.rows.map(r => r.run));
    assert.equal(f.sent.length, 2);
    assert.equal((await child({ ...stage, next: null })).covered, true);
    assert.deepEqual(started, ['intent.reserve', 'intent.admit', 'intent.assign']);
    assert.deepEqual(f.sent.toSorted(), ['child', 'one', 'two']);
  }, { native, width: 2, limit: 3, answer: id => id === 'child' ? 'done' : id.padEnd(3999, '\u0001') + '.' });

workflowCase('packaged-native', 'native profile can run one packaged, confirmed review without copying TypeScript',
  async ({ execute, sent }) => {
    const live = await execute(`return await fabric.tools.call({ref:'intent.workers',args:{}});`);
    const scope = {grant:live.grant,task:'test',revision:'r1',boundary:'fixture',model:'deepseek/deepseek-flash',thinking:'high'};
    const required = [{worker:'native',operation:'native',question:'Check?',prompt:'fixture:native'}];
    const request = JSON.stringify({version:1,action:'collect',scope,required,allowance:1});
    const result = await execute(null, {payloads:{request},resultFormat:'json'});
    assert.equal(result.covered,true);assert.equal(result.rows[0].text,'checked');
    assert.deepEqual(sent,['native']);
  },{native:true,width:1});

workflowCase('packaged-workflow', 'saved TypeScript program pins exact code and preserves each approval, join and recovery',
  async ({execute,programPath,runner,t,sent,observe}) => {
    let approvals=0, reservations=0;
    observe(e => { if (e.toolName === 'intent.reserve') reservations++; });
    t.mock.method(runner.getUIContext(),'custom',async()=>{ approvals++; return 'allow-once'; });
    const ref=await execute(`const code=await pi.read(π.path);
      const saved=await programs.save({name:'intent-reviews-v1',kernel:'typescript',code});
      return saved.digest;`,{payloads:{path:programPath}});
    assert.match(ref,/^[a-f0-9]{64}$/);
    const run=body=>execute(`const run=async (data:Record<string,unknown>)=>await programs.run({ref:'${ref}',input:{version:1,...data}}) as any; ${body}`);
    assert.match(await run(`try { await programs.run({ref:'${ref}',input:{version:2,action:'collect'}}); return ''; } catch (e) { return String(e); }`), /Expected Intent reviews v1/);
    for (const bad of [
      `{action:'unknown'}`, `{action:'toString'}`, `{action:'collect',scope,required:seats('typo',1),allowance:1,requires:[]}`,
      `{action:'collect',scope:null,required:[],allowance:1}`, `{action:'collect',scope,required:'bad',allowance:1}`,
      `{action:'collect',scope,required:seats('bad',1),allowance:1,after:{}}`, `{action:'recoverPage',scope:null,required:[],start:0}`,
    ]) {
      assert.match(await run(`try { await run(${bad}); return ''; } catch (e) { return String(e); }`), /Invalid Intent reviews/);
    }
    assert(await run(`
      const {model,thinking,...pin}=scope;
      const request={...pin,inputId:(await get()).inputId,allowance:1,jobs:[{id:'child',thinking}]};
      const approved=await run({action:'propose',request});
      if (approved.next[0]!=='child') return false;
      const child={worker:'child',operation:'child',question:'Check?',prompt:'fixture:child'};
      const after={required:seats('parent',1),stage:{covered:false,rows:[]}};
      const collectChild={action:'collect',scope,allowance:1};
      for (const command of [
        {...collectChild,required:[{...child,after}]},
        {action:'reviewWave',request,approved,seats:[{...child,dependsOn:['parent']}]}
      ]) {
        try { await run(command); return false; } catch {}
      }
      const held=await run({...collectChild,required:[child],after});
      return !held.covered && held.reason==='Incomplete prerequisite';`));
    assert.match(await run(`try { await programs.run({ref:'${ref}',requirePromoted:true,input:{version:1,action:'collect',scope,required:seats('unapproved',1),allowance:1}}); return ''; } catch (e) { return String(e); }`), /promot|approv|refus/i);
    assert.equal(reservations,0);assert.equal(approvals,0);assert.deepEqual(sent,[]);
    const group=await run(`return await run({action:'collect',scope,required:seats('saved',2),allowance:2});`);
    assert(group.covered);assert.equal(group.next,null);
    assert.equal(approvals,2);
    // Paginated parent stages (next !== null) must not unlock a dependent collect.
    const pagedParent=await run(`return await run({action:'collect',scope,required:seats('child',1),allowance:1,
      after:{required:seats('saved',2),stage:{...${JSON.stringify(group)},next:0}}});`);
    assert.equal(pagedParent.covered,false);assert.equal(pagedParent.reason,'Incomplete prerequisite');
    const page=await run(`return await run({action:'recoverPage',scope,required:seats('saved',2),start:0});`);
    assert.deepEqual(page.rows.map(r=>[r.run,r.text]),group.rows.map(r=>[r.run,r.text]));
    const recovered=await run(`return await run({action:'recover',args:{...scope,worker:'saved-0',operation:'op-saved-0',replyTo:'${group.rows[0].run}'}});`);
    assert.equal(recovered.run,group.rows[0].run);assert.equal(recovered.text,'checked');
    const direct=await run(`return await run({action:'assign',args:{...scope,...seats('direct',1)[0],role:'secondOpinion'}});`);
    assert.equal(direct.status,'READY_FOR_REVIEW');assert.equal(direct.text,'checked');
    const result=await run(`const request={...scope,inputId:(await get()).inputId,allowance:1,jobs:[{id:'next',thinking:'high'}]};
      delete (request as any).model; delete (request as any).thinking;
      const approved=await run({action:'propose',request});
      return await run({action:'reviewWave',request,approved,seats:[{worker:'next',operation:'next',question:'Check?',prompt:'fixture:next'}]});`);
    assert(result.covered);assert.equal(reservations,2);assert.equal(approvals,4);
    assert.deepEqual(sent,['saved-0','saved-1','direct-0','next']);
  }, {askAssignments:true,width:1,limit:4});
