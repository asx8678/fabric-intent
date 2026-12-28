import test from 'node:test';
import assert from 'node:assert/strict';
import { deep, neon, fixture, manualProfile, response, sdk } from './worker-fixture.mjs';
import { workflowCase } from './workflow-fixture.mjs';

// The stock workflow fixture loads the entire published program in one block.
const binding = `
  const info=await get();
  const base={grant:info.grant,task:scope.task,boundary:scope.boundary,revision:scope.revision,inputId:info.inputId!};
  const initial={...base,allowance:3,jobs:[{id:'alpha',thinking:'high'},{id:'beta',thinking:'xhigh'},
    {id:'gamma',thinking:'xhigh',dependsOn:['alpha']}]};
  const brief=(id:string)=>({worker:id,operation:id,prompt:'fixture:'+id,question:'Check this.'});`;
for(const question of [false,true]) workflowCase('planner-fabric',`mixed-model reviewed waves with a declared parent (question=${question})`,
  async ({execute,sent,observe})=>{
    const plans=[];
    observe(e=>{if(e.toolName==='intent.reserve')plans.push(e.input);});
    const run=(s, payloads={})=>execute(binding+s,{payloads});
    const approved=await run('return await propose(initial);');
    assert.deepEqual(approved.next,['alpha','beta']);
    assert.deepEqual(approved.assignments.map(r=>r.model),[deep,neon,neon]);
    const blocked=await run('return await propose({...initial,allowance:2});');
    assert.equal(blocked.status,'HOLD');assert.deepEqual(blocked.next,[]);
    const changed=await run(`return await reviewWave({...initial,maxParallel:1},JSON.parse(π.approved),[brief('alpha'),brief('beta')]);`,{approved:JSON.stringify(approved)});
    assert(!changed.covered);
    // Same first assignments, same capacity, different waiting dependency.
    const rewired=await run(`const jobs=initial.jobs.map(j=>j.id==='gamma'?{...j,dependsOn:['beta']}:j);
      return await reviewWave({...initial,jobs},JSON.parse(π.approved),[brief('alpha'),brief('beta')]);`,{approved:JSON.stringify(approved)});
    assert(!rewired.covered);assert.deepEqual(plans,[]);assert.deepEqual(sent,[]);
    const waveInput = `return await reviewWave(initial,JSON.parse(π.approved),[brief('alpha'),brief('beta')]);`;
    const reordered = await run(waveInput,{approved:JSON.stringify({...approved,next:approved.next.toReversed()})});
    assert(!reordered.covered);assert.deepEqual(plans,[]);assert.deepEqual(sent,[]);
    const sorted=JSON.stringify(approved,(_,v)=>v && typeof v==='object' && !Array.isArray(v) ?
      Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v);
    const wave=await run(waveInput,{approved:sorted});
    assert.equal(wave.covered,!question);
    assert.deepEqual([...sent].sort(),['alpha','beta']);
    const next=await run(`
      const rows:Receipt[]=JSON.parse(π.wave).rows;
      const q={...initial,allowance:1,jobs:initial.jobs.map((j,i)=>i<2?{...j,run:rows[i].run}:j)};
      const plan=await propose(q);
      return {plan,result:plan.next.length?await reviewWave(q,plan,[brief('gamma')]):null};`,{wave:JSON.stringify(wave)});
    if(question){
      assert.equal(next.plan.status,'HOLD');assert.deepEqual(next.plan.next,[]);assert.equal(sent.length,2);
      assert.equal(wave.rows[1].text,'ok');
    }else{
      assert.deepEqual(next.plan.next,['gamma']);assert.equal(next.result.covered,true);
      assert.deepEqual(plans[2].requires,[{worker:'alpha',operation:'alpha',run:wave.rows[0].run,model:deep,thinking:'high',briefHash:wave.rows[0].briefHash}]);
      assert.equal(plans[2].model,neon);assert.equal(sent.at(-1),'gamma');
    }
  },{twoRoutes:true,limit:3,width:2,reply:id=>question&&id==='alpha'?'QUESTION: Which version?':'READY_FOR_REVIEW: ok'});

for (const lost of [false, true]) workflowCase('mixed-recovery', `mixed wave preserves siblings and pages only existing checkpoints: lost=${lost}`,
  async ({ execute, observe, sent, t, runner }) => {
    let approvals = 0;
    t.mock.method(runner.getUIContext(), 'custom', async () => ++approvals === 2 && !lost ? 'deny' : 'allow-once');
    observe(e => { if (lost && e.toolName === 'intent.assign' && e.input.worker === 'beta') return { isError: true }; });
    const wave = await execute(binding + `return await reviewWave(initial,await propose(initial),[brief('alpha'),brief('beta')]);`);
    assert.equal(wave.covered, false);
    assert.equal(wave.next, lost ? 0 : null);
    assert.equal(wave.rows.find(r => r.status === 'READY_FOR_REVIEW').text, 'checked');
    assert.equal(sent.length, lost ? 2 : 1);
  }, { width:2, expectedPeak:1, twoRoutes:true, askAssignments:true, limit:3 });

async function setup(t,limit=5,escalation=false){
  const policy=manualProfile();
  policy.reviewAuthorization={maxParallel:2,maxRequestsPerTask:limit,maxCouncilRounds:1};
  for (const model of policy.models) model.roles.push('secondOpinion','council');
  if(escalation) policy.models[1].activation='escalation';
  policy.models[0].preferences={strengths:['review'],verified:9,passed:8,latencyMs:100};
  policy.models.push({...policy.models[1],model:'not-scoped/other'});
  const f=await fixture(t,{readPolicy:()=>policy});await f.host.start({},f.ctx);
  const {grant,inputId}=await f.status();
  const scope={grant,task:'job',revision:'r1',boundary:'fixture'};
  const a={...scope,model:deep,thinking:'high'},b={...scope,model:neon,thinking:'xhigh'};
  const run=async(c,name,args)=>f.host.provider.invoke(name,f.host.provider.prepareArguments(name,args,c),c);
  const reserve=(c,route,id,requires)=>run(c,'reserve',{...route,operations:[id],workers:[id],...(requires&&{requires})});
  const send=async(c,route,id)=>{
    const row=await run(c,'assign',{...route,worker:id,operation:id,role:'secondOpinion',prompt:'Synthetic',question:'Check?'});
    assert.equal(row.text,'OK');
    return row;
  };
  return {...f,scope,inputId,a,b,run,reserve,send};
}
const hostTest=(name,fn,...tags)=>test(name,{tags:['planner-host',...tags],skip:sdk?false:'HOLD: Pi SDK required'},fn);

async function distinctHost(t,maxParallel,maxRequestsPerTask=2) {
  const policy=manualProfile();
  policy.reviewAuthorization={maxParallel,maxRequestsPerTask,maxCouncilRounds:2};
  for(const model of policy.models) model.roles.push('council','secondOpinion');
  policy.models[0].tier='economy';
  const f=await fixture(t,{readPolicy:()=>policy});
  f.ctx.scopedModels[1].thinkingLevel='high';
  await f.host.start({},f.ctx);
  const {grant,inputId}=await f.status(), scope={grant,task:'job',revision:'r1',boundary:'fixture'};
  return {...f,scope,inputId};
}

for (const role of ['secondOpinion','council']) hostTest(`overlapping ${role} plans exclude held models before the first send`,async t=>{
  const f=await distinctHost(t,2), provider=f.host.provider, owner=f.call();
  const jobs=['left','right'].map(id=>({id,role,thinking:'high'}));
  const plan={...f.scope,inputId:f.inputId,allowance:1,distinctModels:true,jobs};
  const propose=async patch=>(await f.invoke('workers',{plan:{...plan,...patch}})).plan;
  const pin=(id,model)=>({...f.scope,worker:id,operation:id,model,role,thinking:'high',question:'Check?',prompt:'Test'});
  const reserve=(c,id,model)=>provider.invoke('reserve',provider.prepareArguments('reserve',
    {...f.scope,model,thinking:'high',operations:[id],workers:[id]},c),c);
  const first=await propose({allowance:2,maxParallel:1});
  assert.deepEqual(first.next,['left']);
  assert.deepEqual(first.assignments.map(a=>a.model),[deep,neon]);
  const check=async()=>{
    const p=await propose();
    assert.equal(p.status,'HOLD');
    assert.deepEqual(p.next,['right']);
    assert.equal(p.assignments[1].model,neon);
    return p.assignments[1].model;
  };
  if (role==='secondOpinion') {
    await reserve(owner,'left',deep);
    await check();
  }
  const args=provider.prepareArguments('assign',pin('left',deep),owner);
  await check(); // waiting for approval
  const registry=f.ctx.modelRegistry, auth=registry.getApiKeyAndHeaders.bind(registry);
  const started=Promise.withResolvers(), resume=Promise.withResolvers();
  registry.getApiKeyAndHeaders=async model=>{started.resolve(); await resume.promise; return auth(model);};
  const left=provider.invoke('assign',args,owner);
  try {
    await Promise.race([started.promise,left]);
    registry.getApiKeyAndHeaders=auth;
    const model=await check(); // running, with no attempt charged
    const live=await f.status();
    assert.equal(live.requestBudget.used,0);
    assert.equal(live.capacity.remaining,1);
    assert.equal(live.capacity.chargedCouncilRoundOpen,false);
    const other=f.call();
    if (role==='secondOpinion') await reserve(other,'right',model);
    assert.equal((await f.invoke('assign',pin('right',model),other)).text,'OK');
  } finally {
    resume.resolve();
    await left;
    await provider.invocationEnded(owner.parentToolCallId);
  }
  assert.equal((await left).text,'OK');
  assert.deepEqual(f.sent.map(s=>s.body.model),['gemini-4-neon','deepseek-flash']);
  assert.equal((await f.status()).requestBudget.used,2);
},'planner-overlap');

hostTest('unused holds end on rejection, root teardown or changed input without spending',async t=>{
  const f=await setup(t,2), provider=f.host.provider;
  for (const id of ['rejected','ended','corrected']) {
    const c=f.call(), jobs=[{id,thinking:'high'},{id:'next',thinking:'high',models:[deep]}];
    const next=async patch=>(await f.invoke('workers',{plan:{...f.scope,inputId:(await f.status()).inputId,
      allowance:1,distinctModels:true,jobs,...patch}})).plan.next;
    await f.run(c,'reserve',{...f.a,operations:[id]});
    assert.deepEqual(await next(),[]);
    assert.deepEqual(await next({revision:'r2'}),['next']);
    if (id==='rejected') {
      const args=provider.prepareArguments('assign',{...f.a,worker:id,operation:id,role:'secondOpinion',question:'Check?',prompt:'Test'},c);
      await assert.rejects(provider.invoke('assign',{...args,prompt:'changed'},c),/changed/);
    } else if (id==='ended') await provider.invocationEnded(c.parentToolCallId);
    else f.host.invalidateBriefs();
    assert.deepEqual(await next(),['next']);
    assert.equal((await f.status()).capacity.remaining,2);
    await provider.invocationEnded(c.parentToolCallId);
  }
  assert.deepEqual(f.sent,[]);
  assert.equal((await f.status()).requestBudget.used,0);
},'planner-overlap');

hostTest('one Council slot across two rounds never reuses the completed model or admits it as a parent',async t=>{
  const f=await distinctHost(t,1), {scope,inputId}=f, {grant}=scope;
  const jobs=['first','second'].map(id=>({id,role:'council',thinking:'high',models:[deep,neon]}));
  const propose=async(allowance,jobs)=>(await f.invoke('workers',{plan:{...scope,inputId,allowance,jobs,distinctModels:true}})).plan;
  const send=({id,role,model,thinking})=>f.invoke('assign',{...scope,worker:id,operation:id,role,model,thinking,question:'Check?',prompt:'Test'});
  const first=await propose(2,jobs);
  assert.deepEqual(first.next,['first']);assert.deepEqual(first.assignments.map(r=>r.model),[deep,neon]);
  const a=await send(first.assignments[0]);assert.equal(a.text,'OK');
  const next=await propose(1,jobs);
  assert.deepEqual(next.next,['second']);assert.equal(next.assignments[1].model,neon);
  const withRun={...jobs[0],run:a.run};
  assert.equal((await propose(1,[withRun,jobs[1]])).assignments[1].model,neon);
  assert.deepEqual((await propose(1,[withRun,{...jobs[1],models:[deep]}])).next,[]);
  assert.deepEqual((await propose(1,[withRun,{id:'child',thinking:'high',dependsOn:['first']}])).next,[]);
  assert.equal(f.sent.length,1);
  await f.invoke('retire',{grant,worker:'first',replyTo:a.run});
  // Retirement drops evidence, not the fact that this task used the model.
  const after=await propose(1,jobs);
  assert.deepEqual(after.next,['second']);assert.equal(after.assignments[1].model,neon);
  assert.deepEqual((await propose(1,[withRun,{...jobs[1],models:[deep]}])).next,[]);
  assert.equal((await send(after.assignments[1])).text,'OK');
  assert.equal((await f.status()).reviewAuthorization.councilRoundsUsed,2);
  assert.deepEqual(f.sent.map(s=>s.body.model),['deepseek-flash','gemini-4-neon']);
},'planner-distinct-host');

hostTest('a charged open Council round can admit a seat before the last full round', async t => {
  const f = await distinctHost(t, 2, 4);
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  f.state.respond = async () => {
    const { body } = f.sent.at(-1);
    if (f.sent.length === 1) { entered.resolve(); await release.promise; }
    return response(body, 'READY_FOR_REVIEW: OK');
  };
  const ask = id => f.ask({ ...f.scope, worker: id, operation: id, role: 'council', model: deep,
    thinking: 'high', question: 'Check?', prompt: id });
  const propose = ids => f.invoke('workers', { plan: { ...f.scope, inputId: f.inputId, allowance: ids.length,
    jobs: ids.map(id => ({ id, role: 'council', thinking: 'high', models: [deep] })) } });
  const a = ask('a');
  try {
    await Promise.race([entered.promise, a.then(() => assert.fail('Expected an active review'))]);
    const current = await f.status();
    assert.equal(current.reviewAuthorization.councilRoundsUsed, 1);
    assert.equal(current.capacity.freeSlots, 1);
    const proposed = await propose(['b', 'c', 'd']);
    assert.deepEqual(proposed.plan.next, ['b']);
    assert.equal((await ask('b')).text, 'OK');
    // The first finish closes the round even while a is still running.
    assert.deepEqual(proposed.plan.next, []);
    assert.equal((await propose(['c', 'd'])).plan.status, 'BUSY');
  } finally { release.resolve(); await a; }
  assert.deepEqual((await propose(['c', 'd'])).plan.next, ['c', 'd']);
  const last = await Promise.all([ask('c'), ask('d')]);
  assert.deepEqual(last.map(r => r.text), ['OK', 'OK']);
  const end = await f.status();
  assert.equal(end.requestBudget.used, 4);
  assert.equal(end.reviewAuthorization.councilRoundsUsed, 2);
}, 'planner-council');

for (const continued of [false,true]) hostTest(`the last open Council round preserves the exact escalation source (continued=${continued})`, async t => {
  const policy = manualProfile(), alternative = 'deepseek/deepseek-v4-pro';
  const limit = continued ? 5 : 4;
  policy.reviewAuthorization = {maxParallel:3, maxRequestsPerTask:limit, maxCouncilRounds:1};
  policy.models[0].roles.push('secondOpinion','council');
  policy.models[1].roles.push('secondOpinion');
  policy.models[1].activation = 'escalation';
  policy.models.push({...policy.models[0], model:alternative, tier:'premium', maxRequests:2});
  const f = await fixture(t, {readPolicy:() => policy});
  f.ctx.scopedModels.push({model:f.model(alternative)});
  await f.host.start({}, f.ctx);
  const {grant,inputId} = await f.status(), scope = {grant,task:'job',revision:'r1',boundary:'fixture'};
  const send = ({id,model,thinking = 'high',role = 'council',escalateFrom}) =>
    f.invoke('assign', {...scope,worker:id,operation:id,model,thinking,role,question:'Check?',prompt:'Test',
      ...(escalateFrom && {escalateFrom})});
  const prior = continued ? await f.ask({worker:'prior',thinking:'high'})
    : await send({id:'prior',model:deep,role:'secondOpinion'});
  assert.equal(prior.text, 'OK');
  if (continued) {
    f.state.answer = 'QUESTION: Which revision?';
    const question = await f.ask({worker:'prior',thinking:'high',replyTo:prior.run});
    assert.equal(question.status, 'QUESTION');
    assert.equal((await f.status()).workers[0].run, question.run);
  }
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  f.state.respond = async () => {
    const {body} = f.sent.at(-1);
    if (f.sent.length === limit - 2) { entered.resolve(); await release.promise; }
    return response(body, 'READY_FOR_REVIEW: OK');
  };
  const open = send({id:'occupied',model:alternative});
  try {
    await Promise.race([entered.promise, open]);
    const propose = async (allowance,models) => (await f.invoke('workers',{plan:{...scope,inputId,allowance,jobs:[
      {id:'escalate',thinking:'xhigh',models:[neon],escalateFrom:prior.run},
      {id:'seat',role:'council',thinking:'high',models}]}})).plan;
    const conflict = await propose(2,[deep]);
    assert.equal(conflict.status,'HOLD');
    assert.deepEqual(conflict.next,[]);
    assert.equal(f.sent.length,limit - 2);
    const first = await propose(2,[deep,alternative]);
    assert.deepEqual(first.next,['seat']);
    assert.equal(first.assignments[1].model,alternative);
    assert.equal((await send(first.assignments[1])).text,'OK');
    const later = await propose(1,[deep,alternative]);
    assert.deepEqual(later.next,['escalate']);
    assert.equal((await send(later.assignments[0])).text,'OK');
    assert.equal(f.sent.length,limit);
    assert.equal((await f.status()).reviewAuthorization.councilRoundsUsed,1);
  } finally { release.resolve(); await open; }
}, 'planner-escalation-source-host');

hostTest('last Council round waits for a competing hold, then fits both seats in one round',async t=>{
  const f=await setup(t), c=f.call();
  const plan={...f.scope,inputId:f.inputId,allowance:2,jobs:[
    {id:'left',role:'council',thinking:'high',models:[deep]},
    {id:'right',role:'council',thinking:'xhigh',models:[neon]},
  ]};
  const proposed=await f.invoke('workers',{plan});
  assert.deepEqual(proposed.plan.next,['left','right']);
  await f.reserve(c,f.a,'held');
  await f.run(c,'admit',{...f.a,operations:['held']});
  const busy=(await f.invoke('workers',{plan})).plan;
  assert.equal(busy.status,'BUSY');assert.deepEqual(busy.next,[]);
  assert.deepEqual(proposed.plan.next,[]);
  assert.equal((await f.status()).reviewAuthorization.councilRoundsUsed,0);
  assert.deepEqual(f.sent,[]);
  await f.host.provider.invocationEnded(c.parentToolCallId);
  const ready=(await f.invoke('workers',{plan})).plan;
  assert.deepEqual(ready.next,['left','right']);
  const replies=await Promise.all(ready.next.map(id=>{
    const {model,thinking,role}=ready.assignments.find(r=>r.id===id);
    return f.invoke('assign',{...f.scope,model,thinking,role,worker:id,operation:id,prompt:'Synthetic',question:'Check?'});
  }));
  assert.deepEqual(replies.map(r=>r.status),['READY_FOR_REVIEW','READY_FOR_REVIEW']);
  assert.equal((await f.status()).reviewAuthorization.councilRoundsUsed,1);
  assert.equal(f.sent.length,2);
},'planner-council');

for (const closeFirst of [false, true]) hostTest(`four Council seats across two rounds with the first round ${closeFirst ? 'closed' : 'open'}`, async t => {
  const policy = manualProfile();
  policy.reviewAuthorization = {maxParallel:2, maxRequestsPerTask:5, maxCouncilRounds:2};
  const models = [deep, neon, 'deepseek/deepseek-v4-pro', 'google-ai-ultra/gemini-4-hydrogen'];
  policy.models = models.map(model => ({...policy.models[0], model, roles:['main','council']}));
  const f = await fixture(t, {readPolicy:() => policy});
  f.ctx.scopedModels = models.map(key => ({model:f.model(key)}));
  await f.host.start({}, f.ctx);
  const {grant, inputId} = await f.status(), scope = {grant, task:'job', revision:'r1', boundary:'fixture'};
  const jobs = ['a','b','c','d'].map((id,i) => ({id, role:'council', models:[models[i]], thinking:'high'}));
  const propose = allowance => f.invoke('workers', {plan:{...scope, inputId, jobs, allowance, distinctModels:true}});
  const send = id => {
    const {role, models, thinking} = jobs.find(j => j.id === id);
    return f.invoke('assign', {...scope, worker:id, operation:id, model:models[0], thinking, role, prompt:'Test', question:'Check?'});
  };
  assert.deepEqual((await propose(4)).plan.next, ['a','b']);
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  f.state.respond = async () => {
    const {body} = f.sent.at(-1);
    if (f.sent.length === 1) { entered.resolve(); await release.promise; }
    return response(body, 'READY_FOR_REVIEW: OK');
  };
  const first = send('a');
  try {
    await Promise.race([entered.promise, first]);
    const open = await f.status(), delayed = await propose(3);
    assert.equal(open.capacity.chargedCouncilRoundOpen, true);
    assert.equal(open.reviewAuthorization.councilRoundsUsed, 1);
    assert.deepEqual(delayed.plan.next, ['b']);
    if (closeFirst) {
      release.resolve();
      await first;
      assert.equal(JSON.parse(JSON.stringify(delayed)).plan.reason, 'plan_changed');
      assert.deepEqual((await propose(3)).plan.next, []);
    }
    assert.equal((await send('b')).status, 'READY_FOR_REVIEW');
    assert.equal((await f.status()).capacity.chargedCouncilRoundOpen, false);
  } finally { release.resolve(); await first; }
  if (closeFirst) {
    await assert.rejects(send('c'), /round limit/);
    await assert.rejects(send('d'), /round limit/);
  } else {
    const {next} = (await propose(2)).plan;
    assert.deepEqual(next, ['c','d']);
    const last = await Promise.all(next.map(send));
    assert(last.every(row => row.status === 'READY_FOR_REVIEW'));
  }
  const done = await f.status();
  assert.equal(done.requestBudget.used, closeFirst ? 2 : 4);
  assert.equal(done.requestBudget.used, f.sent.length);
  assert.equal(new Set(done.workers.map(row => row.model)).size, f.sent.length);
  assert.equal(done.reviewAuthorization.councilRoundsUsed, 2);
}, 'planner-open-round-host');

hostTest('a prepared Council seat rechecks the last round after approval', async t => {
  const f = await setup(t), c = f.call();
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  f.state.respond = async () => {
    entered.resolve();
    await release.promise;
    return response(f.sent.at(-1).body, 'READY_FOR_REVIEW: OK');
  };
  const args = (route, id) => ({...route, worker:id, operation:id, role:'council', prompt:'Test', question:'Check?'});
  const first = f.invoke('assign', args(f.a, 'first'));
  try {
    await Promise.race([entered.promise, first]);
    const second = f.host.provider.prepareArguments('assign', args(f.b, 'second'), c);
    release.resolve();
    await first;
    await assert.rejects(f.host.provider.invoke('assign', second, c), /round limit/);
    assert.equal(f.sent.length, 1);
  } finally {
    release.resolve();
    await first;
    await f.host.provider.invocationEnded(c.parentToolCallId);
  }
}, 'planner-open-round-host');

hostTest('worker proposals use the remaining model cap and ignore temporary savings from reservations', async t => {
  const policy = manualProfile();
  policy.reviewAuthorization = {maxParallel:2, maxRequestsPerTask:4, maxCouncilRounds:1};
  policy.models[0].maxRequests = 2;
  policy.models[1].roles.push('secondOpinion');
  const f = await fixture(t, {readPolicy:() => policy});
  await f.host.start({}, f.ctx);
  const {grant, inputId} = await f.status(), scope = {grant, task:'job', revision:'r1', boundary:'fixture'};
  const propose = async (model, thinking) => (await f.invoke('workers', {plan:{...scope, inputId, allowance:1,
    jobs:[{id:'review', role:'worker', models:[model], thinking}]}})).plan;
  assert.equal((await propose(deep, 'high')).assignments[0].reason, 'summary_budget');
  await f.ask({worker:'prior', thinking:'high'});
  const c = f.call(), reserve = {...scope, model:neon, thinking:'xhigh', operations:['held1','held2']};
  await f.host.provider.invoke('reserve', f.host.provider.prepareArguments('reserve', reserve, c), c);
  assert.equal((await f.status()).capacity.remaining, 1);
  assert.equal((await propose(neon, 'xhigh')).assignments[0].reason, 'summary_budget');
  const approved = await propose(deep, 'high');
  assert.deepEqual(approved.next, ['review']);
  await f.host.provider.invocationEnded(c.parentToolCallId);
  assert.equal((await f.ask({worker:'review', operation:'review', thinking:'high'})).status, 'READY_FOR_REVIEW');
  await assert.rejects(f.ask({worker:'extra', thinking:'high'}), /Model request limit/);
  assert.equal((await f.status()).requestBudget.remaining, 2);
  assert.equal(f.sent.length, 2);
}, 'planner-summary-host');

hostTest('delayed READY and COMPLETE proposals withdraw after retirement, including at serialization',async t=>{
  const f=await setup(t), c=f.call();
  await f.reserve(c,f.a,'parent');
  const {run}=await f.send(c,f.a,'parent');
  const parent={id:'parent',thinking:'high',run}, child={id:'child',thinking:'xhigh',dependsOn:['parent']};
  const propose=jobs=>f.invoke('workers',{plan:{...f.scope,inputId:f.inputId,allowance:2,jobs}});
  const ready=await propose([parent,child]), complete=await propose([parent]);
  const before=JSON.parse(JSON.stringify(ready)).plan;
  assert.equal(before.status,'READY');assert.deepEqual(before.next,['child']);
  assert.equal(complete.plan.status,'COMPLETE');
  await f.invoke('retire',{grant:f.scope.grant,worker:'parent',replyTo:run});
  for(const result of [ready,complete]) {
    const late=JSON.parse(JSON.stringify(result)).plan;
    assert.equal(late.status,'HOLD');assert.deepEqual(late.next,[]);
    assert(!late.assignments.some(row=>row.state==='verified'));
    assert.equal(result.plan.status,'HOLD');
  }
  const revised=(await propose([parent,child,{id:'independent',thinking:'high'}])).plan;
  assert.deepEqual(revised.next,['independent']);
  await assert.rejects(f.reserve(c,f.b,'child',before.assignments[1].requires),/Required/);
  assert.equal(f.sent.length,1);
  await f.host.provider.invocationEnded(c.parentToolCallId);
},'planner-delivery');

hostTest('delivery never revives an invalidated route or silently replaces a reviewed proposal',async t=>{
  const f=await setup(t), registry=f.ctx.modelRegistry;
  const plan={...f.scope,inputId:f.inputId,allowance:1,jobs:[{id:'fresh',thinking:'high'}]};
  const delayed=await f.invoke('workers',{plan});
  assert.equal(delayed.plan.status,'READY');
  const status=registry.getProviderAuthStatus.bind(registry);
  registry.getProviderAuthStatus=id=>id==='deepseek'?{configured:false}:status(id);
  assert.equal(delayed.plan.status,'HOLD');assert.deepEqual(delayed.plan.next,[]);
  registry.getProviderAuthStatus=status;
  assert.deepEqual(delayed.plan.next,[]);
  const fresh=await f.invoke('workers',{plan});
  assert.deepEqual(fresh.plan.next,['fresh']);
  f.ctx.hasPendingMessages=()=>true;
  assert.equal(fresh.plan.reason,'input_changed');assert.deepEqual(fresh.plan.next,[]);
  assert.deepEqual(f.sent,[]);
},'planner-delivery');

hostTest('read-only proposal, pending competitor and diagnostic report do not consume attempts',async t=>{
  const f=await setup(t,1),c=f.call();
  const plan={...f.scope,inputId:f.inputId,allowance:1,jobs:[{id:'one',thinking:'high',capability:'review'}]};
  const p=await f.invoke('workers',{plan});assert.deepEqual(p.plan.next,['one']);
  await f.control('explain');const report=JSON.parse(f.notices.at(-1));
  assert.equal(report.models.find(r=>r.model==='not-scoped/other').reason,'not_scoped');
  assert(!JSON.stringify(report).includes('synthetic'));
  await f.reserve(c,f.a,'one');const other=await f.status();
  assert.equal(other.availability,'unavailable');assert.equal(other.capacity.remaining,0);
  assert.equal(other.requestBudget.remaining,1);assert.equal(other.capacity.freeSlots,2);
  assert.deepEqual((await f.invoke('workers',{plan})).plan.next,[]);
  assert.equal((await f.run(c,'workers',{})).availability,'available');assert.deepEqual(f.sent,[]);
  await f.send(c,f.a,'one');assert.equal(f.sent.length,1);
  await f.host.provider.invocationEnded(c.parentToolCallId);
});

hostTest('conditional planning uses only the latest eligible source on a different model',async t=>{
  const f=await setup(t,5,true), c=f.call();
  const propose=escalateFrom=>f.invoke('workers',{plan:{...f.scope,inputId:f.inputId,allowance:1,
    jobs:[{id:'resolve',thinking:'xhigh',escalateFrom}]}});
  const next=async escalateFrom=>(await propose(escalateFrom)).plan.next;
  assert.deepEqual(await next('missing'),[]);
  await f.reserve(c,f.a,'original');const original=await f.send(c,f.a,'original');
  const earlier=await propose(original.run);
  assert.deepEqual(earlier.plan.next,['resolve']);
  await f.reserve(c,f.a,'correction');const correction=await f.send(c,f.a,'correction');
  assert.deepEqual(earlier.plan.next,[]);
  assert.deepEqual(await next(original.run),[]);
  assert.deepEqual(await next(correction.run),['resolve']);
  assert.equal(f.sent.length,2);
  await f.host.provider.invocationEnded(c.parentToolCallId);
});

for (const [change, reason] of [['empty scope', 'not_scoped'], ['empty catalog', 'not_available'],
  ['whole catalog', 'explicit_subset_required']]) {
  hostTest(`explain reports exclusions on the first call that revokes a grant for ${change}`, async t => {
    const f = await fixture(t);
    await f.control('enable');
    assert(f.host.enabled());
    const registry = f.ctx.modelRegistry;
    if (change === 'empty scope') f.ctx.scopedModels = [];
    else if (change === 'empty catalog') registry.getAvailable = () => [];
    else f.ctx.scopedModels = registry.getAvailable().map(model => ({ model }));
    f.notices.length = 0;
    await f.control('explain');
    assert.equal(f.host.enabled(), false);
    assert.equal(f.notices.length, 2, 'Expected the revocation warning and the exclusion report');
    if (change === 'empty catalog') assert.doesNotMatch(f.notices[0], /select an explicit subset/i);
    const report = JSON.parse(f.notices[1]);
    assert.deepEqual(report.models.map(m => m.reason), [reason, reason]);
    await f.control('explain');
    assert.deepEqual(JSON.parse(f.notices.at(-1)), report);
    assert.deepEqual(f.sent, []);
  });
}

hostTest('explain identifies provider exclusion without reading credentials or changing grant limits',async t=>{
  const f=await setup(t), registry=f.ctx.modelRegistry;
  const available=registry.getAvailable(), status=registry.getProviderAuthStatus.bind(registry);
  registry.getAvailable=()=>available;
  registry.getProviderAuthStatus=id=>id==='deepseek'?{configured:false}:status(id);
  registry.getApiKeyAndHeaders=()=>assert.fail('explain must not request credentials');
  await f.control('explain');
  const report=JSON.parse(f.notices.at(-1));
  assert.equal(report.models.find(r=>r.model===deep).reason,'provider_unavailable');
  assert.deepEqual(report.models.find(r=>r.model===neon).efforts,['xhigh']);
  assert(!JSON.stringify(report).includes('https://'));
  assert.equal((await f.status()).requestBudget.used,0);
  assert.deepEqual(f.sent,[]);
});

hostTest('proposals reject held names, retrospective parents and unverified capabilities',async t=>{
  const f=await setup(t), c=f.call();
  const propose=async jobs=>(await f.invoke('workers',{plan:{...f.scope,inputId:f.inputId,allowance:3,jobs}})).plan;
  await f.run(c,'reserve',{...f.a,operations:['op'],workers:['held']});
  const busy=await propose([{id:'held',thinking:'high'}]);
  assert.equal(busy.assignments[0].reason,'reconcile_id');
  assert.deepEqual(f.sent,[]);
  const jobs=[];
  for(const id of ['a','b']) {
    await f.reserve(c,f.a,id);
    const {run}=await f.send(c,f.a,id);jobs.push({id,run,thinking:'high'});
  }
  assert.equal((await propose(jobs)).status,'COMPLETE');
  assert.equal((await propose([jobs[0],{...jobs[1],dependsOn:['a']}])).status,'HOLD');
  assert.equal((await propose([{...jobs[0],capability:'unsupported'}])).status,'HOLD');
  assert.equal(f.sent.length,2);
  await f.host.provider.invocationEnded(c.parentToolCallId);
});

hostTest('a mixed parent is pinned to both its original model and effort through the final spend',async t=>{
  const f=await setup(t),c=f.call();
  await f.reserve(c,f.a,'a');const first=await f.send(c,f.a,'a');
  const ref={operation:'a',worker:'a',run:first.run};
  for(const change of [{},{model:deep},{thinking:'high'},{model:deep,thinking:'off'},{model:neon,thinking:'xhigh'}])
    await assert.rejects(f.reserve(c,f.b,'b',[{...ref,...change}]),/Required/);
  await f.reserve(c,f.b,'b',[{...ref,model:deep,thinking:'high'}]);const mid=await f.send(c,f.b,'b');
  await f.reserve(c,f.a,'c',[{worker:'b',operation:'b',run:mid.run,model:neon,thinking:'xhigh'}]);
  const registry=f.ctx.modelRegistry,auth=registry.getApiKeyAndHeaders.bind(registry);
  registry.getApiKeyAndHeaders=async model=>{
    const result=await auth(model);
    await f.invoke('retire',{grant:f.scope.grant,worker:'a',replyTo:first.run});return result;
  };
  await assert.rejects(f.send(c,f.a,'c'),/No request sent|Required/);
  assert.equal(f.sent.length,2);assert.equal((await f.status()).requestBudget.used,2);
  await f.host.provider.invocationEnded(c.parentToolCallId);
});

hostTest('a delayed non-reserved status reflects the superseding run but not a different revision',async t=>{
  const f=await setup(t);
  await f.ask({worker:'old'});const view=await f.status();
  await f.ask({worker:'other',revision:'r2'});assert(!view.workers[0].supersededForEscalation);
  const next = await f.ask({worker:'new'});
  assert(!view.workers[0].supersededForEscalation);
  assert.equal(next.text, 'OK');
  assert.equal(view.workers[0].supersededForEscalation,true);
});
