import test from 'node:test';
import assert from 'node:assert/strict';
import { deep, fixture, manualProfile, root } from './worker-fixture.mjs';
import { fixture as editorFixture } from './improve-fixture.mjs';

const check = (tag, name, fn) => test(name, { tags:[tag], timeout:30000,
  skip:process.env.INTENT_TEST_FABRIC ? false : 'HOLD: isolated SDK required' }, fn);

check('route-wire-matrix', 'every advertised effort survives the actual SDK encoder and exact sender', async t => {
  assert(process.permission && !process.permission.has('net'));
  const { getBuiltinProviders, getBuiltinModels, getBuiltinModel } = await import('@earendil-works/pi-ai/providers/all');
  const { catalog, sender, sdkPlaceholder } = await import('../skills/fabric-intent/pi/worker-transport.mjs');
  const { runtime } = await root(t);
  const available = getBuiltinProviders().flatMap(provider => getBuiltinModels(provider));
  const registry = {
    getRegisteredProviderIds: () => [], getAvailable: () => available, find: getBuiltinModel,
    getProviderAuthStatus: () => ({ configured:true, source:'runtime' }),
    isUsingOAuth: m => ['openai-codex-responses','google-interactions'].includes(m.api),
    getApiKeyAndHeaders: async m => ({ok:true,apiKey:sdkPlaceholder(m),headers:{authorization:'Bearer placeholder'}}),
  };
  const routes = catalog({modelRegistry:registry}), failures = [], covered = new Set();
  let pairs = 0;
  for (const route of routes) {
    const {model, efforts} = route;
    assert(!/[{}]/.test(route.endpoint)); assert(efforts.length);
    const base = runtime.getProvider(model.provider);
    for (const thinking of efforts) {
      pairs++;
      const turn = {registry, thinking, requests:[], prompt:'exact', check(){}, maxTokens:512, signal:AbortSignal.timeout(3000)};
      let error, received = 0;
      const transport = sender(turn,route,async () => { received++; return new Response(null,{status:400}); });
      const stream = base.streamSimple(model, {messages:[{role:'user',content:[{type:'text',text:'exact'}],timestamp:0}]}, {
        apiKey:sdkPlaceholder(model),headers:{Authorization:'Bearer intent-placeholder'},cacheRetention:'none',
        reasoning: thinking === 'off' ? undefined : thinking, maxTokens:512, maxRetries:0, transport:'sse', signal:turn.signal,
        fetch: async (...args) => { try { return await transport(...args); } catch (e) { error=e.message; throw e; } },
      });
      const reply = await stream.result();
      if (received !== 1 || turn.requests.length !== 1) failures.push(`${route.key} ${thinking} ${error ?? reply.errorMessage?.slice(0,100)}`);
      else covered.add(model.api);
    }
  }
  t.diagnostic(`wire: ${routes.length}/${available.length} routes; ${pairs} pairs, ${failures.length} failures`);
  assert.deepEqual(failures.slice(0,12),[]);
  assert(routes.length > 200 && covered.size === 4);
});

check('route-ceiling', '4,000 token route caps discovery, new work, delivered checkpoints and wire', async t => {
  const profile = manualProfile();
  profile.reviewAuthorization = {maxParallel:1,maxRequestsPerTask:3,maxCouncilRounds:1};
  const id = 'cohere/command-r-08-2024', model='openrouter/'+id;
  profile.models.push({...profile.models[0],model,roles:['secondOpinion'],thinking:'off'});
  const f = await fixture(t,{router:true,readPolicy:()=>profile});
  const selected = f.ctx.modelRegistry.find('openrouter',id);
  assert.equal(selected.maxTokens,4000);
  f.ctx.scopedModels.push({model:selected});
  await f.host.start({},f.ctx);
  const {grant,inputId,routes}=await f.status();
  assert.equal(routes.find(r=>r.model===model).maxTokens,4000);
  const scope = {grant,revision:'r',task:'job',boundary:'fixture'}, exact={...scope,model,thinking:'off'};
  const plan = async (minTokens,run) => (await f.invoke('workers',{plan:{...scope,inputId,allowance:1,
    jobs:[{id:'seat',thinking:'off',models:[model],minTokens,...(run && {run})}]}})).plan;
  for (const n of [4001,4096]) assert.equal((await plan(n)).status,'HOLD');
  assert.equal(f.sent.length,0);
  assert.equal((await plan(4000)).status,'READY');
  const c=f.call(), p=f.host.provider, send=(name,args)=>p.invoke(name,p.prepareArguments(name,args,c),c);
  await send('reserve',{...exact,operations:['seat']});
  const row=await send('assign',{...exact,worker:'seat',operation:'seat',role:'secondOpinion',question:'Check?',prompt:'test'});
  assert.equal(row.text,'OK'); await p.invocationEnded(c.parentToolCallId);
  assert.equal((await plan(4000,row.run)).status,'COMPLETE');
  for (const n of [4001,4096]) assert.equal((await plan(n,row.run)).status,'HOLD');
  assert.equal(f.sent.length,1);
  assert.equal(f.sent[0].body.max_tokens ?? f.sent[0].body.max_completion_tokens,4000);
});

check('spent-seats', 'retired direct worker occupies its model for this input, not across corrections', async t => {
  const policy=manualProfile();
  policy.reviewAuthorization={maxParallel:2,maxRequestsPerTask:4,maxCouncilRounds:1};
  for (const m of policy.models) m.roles.push('secondOpinion');
  const f=await fixture(t,{readPolicy:()=>policy}); await f.host.start({},f.ctx);
  const {grant}=await f.status();
  const args={worker:'old',operation:'old',thinking:'high'};
  const sent=await f.ask(args); assert.equal(sent.text,'OK');
  await f.invoke('retire',{grant,worker:'old',replyTo:sent.run});
  const plan=async()=> (await f.invoke('workers',{plan:{grant,inputId:(await f.status()).inputId,task:'job',revision:'r1',boundary:'fixture',
    allowance:2,distinctModels:true,jobs:[{id:'old',role:'worker',required:false,thinking:'high'},
      {id:'new',thinking:'high',models:[deep]}]}})).plan;
  assert.deepEqual((await plan()).next,[]);
  f.host.invalidateBriefs();
  assert.deepEqual((await plan()).next,['new']); assert.equal(f.sent.length,1);
  assert.equal((await f.status()).requestBudget.used,1);
});

check('editor-readback', 'Pi Editor preserves an existing draft or refuses normalized characters before writing', async () => {
  const {Editor}=await import('@earendil-works/pi-tui');
  for (const text of ['all:\n\techo hello','a\tb','a\r\nb','a\rb','café 👩🏾‍💻']) {
    const editor=new Editor({requestRender(){}},{borderColor:s=>s});
    editor.setText('draft');
    const f=editorFixture(); let writes=0;
    f.ctx.ui.getEditorText=()=>editor.getExpandedText();
    f.ctx.ui.setEditorText=value=>{writes++;editor.setText(value);};
    const work=f.start(); f.answer(text); f.settle(); await work;
    const exact=!/[\t\r]/.test(text);
    assert.equal(writes,Number(exact));
    assert.equal(editor.getExpandedText(),exact?`${text}\n\ndraft`:'draft');
  }
});
