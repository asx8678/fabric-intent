import assert from 'node:assert/strict';
import { workflowCase } from './workflow-fixture.mjs';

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
    assert(await run(`try { await run({action:'unknown'}); return false; } catch {return true;}`));
    assert(await run(`try { await run({action:'collect',scope,required:seats('typo',1),allowance:1,requires:[]}); return false; } catch {return true;}`));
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
    assert(await run(`try { await programs.run({ref:'${ref}',requirePromoted:true,input:{version:1,action:'collect',scope,required:seats('unapproved',1),allowance:1}}); return false; } catch {return true;}`));
    assert.equal(reservations,0);assert.equal(approvals,0);assert.deepEqual(sent,[]);
    const group=await run(`return await run({action:'collect',scope,required:seats('saved',2),allowance:2});`);
    assert(group.covered);assert.equal(group.next,null);
    assert.equal(approvals,2);
    const page=await run(`return await run({action:'recoverPage',scope,required:seats('saved',2),start:0});`);
    assert.deepEqual(page.rows.map(r=>[r.run,r.text]),group.rows.map(r=>[r.run,r.text]));
    const result=await run(`const request={...scope,inputId:(await get()).inputId,allowance:1,jobs:[{id:'next',thinking:'high'}]};
      delete (request as any).model; delete (request as any).thinking;
      const approved=await run({action:'propose',request});
      return await run({action:'reviewWave',request,approved,seats:[{worker:'next',operation:'next',question:'Check?',prompt:'fixture:next'}]});`);
    assert(result.covered);assert.equal(reservations,2);assert.equal(approvals,3);
    assert.deepEqual(sent,['saved-0','saved-1','next']);
  }, {askAssignments:true,width:1,limit:3});
