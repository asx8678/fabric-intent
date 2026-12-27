import assert from 'node:assert/strict';
import test from 'node:test';
import { proofSpec, runProofs } from '../pi/decision.mjs';
import { deep, fixture, neon, response, sdk } from './worker-fixture.mjs';

const reviewer = 'openrouter/openai/gpt-4o';
const row = (model, roles, thinking) => ({ model, roles, thinking, tier: 'standard', activation: 'auto', maxTokens: 512, maxRequests: null });
const source = (worker, extra) => ({ worker, thinking: 'high', ...extra });
const seat = (worker, escalateFrom) => ({ worker, role: 'council', question: 'Any unresolved issue?',
  model: reviewer, thinking: 'off', escalateFrom });
const review = (name, fn) => test(name, { tags: ['escalation-order'], skip: sdk ? false : 'HOLD: Pi SDK required', timeout: 30000 }, fn);

async function setup(t, { stranded = false, roles = ['council'], activation = 'escalation', parallel = 4, rounds = 2 } = {}) {
  const policy = { version: 1, state: 'ready', revision: 'v1', profile: 'Reviews',
    reviewAuthorization: { maxParallel: parallel, maxRequestsPerTask: 15, maxCouncilRounds: rounds },
    models: [row(neon, stranded ? ['main'] : ['main', 'secondOpinion'], 'xhigh'),
      ...(stranded ? [] : [row(deep, ['worker'], 'high')]),
      { ...row(reviewer, roles, 'off'), activation, tier: 'premium', maxRequests: 4 }] };
  const f = await fixture(t, { router: true, readPolicy: () => policy });
  f.ctx.scopedModels.push({ model: f.ctx.modelRegistry.find('openrouter', 'openai/gpt-4o') });
  await f.host.start({}, f.ctx);
  // Normal direct-host calls consume the body as the guest would. Tests of
  // pending delivery use the raw provider to control the handoff explicitly.
  const ask = async options => {
    const reply = await f.ask(options);
    assert.equal(typeof reply.text, 'string');
    return reply;
  };
  return { ...f, ask };
}

for (const change of ['correction', 'compaction', 'remove', 'credentials', 'none']) {
  test(`reserved prior at escalation: ${change}`, { tags: ['workflow-escalation'], skip: sdk ? false : 'Pi SDK required' }, async t => {
    const f = await setup(t), call = f.call(), p = f.host.provider;
    const run = (name, args) => p.invoke(name, p.prepareArguments(name, args, call), call);
    const scope = { grant: (await f.status()).grant, task: 'job', revision: 'r1', boundary: 'fixture', model: neon, thinking: 'xhigh' };
    const plan = { ...scope, operations: ['review'] };
    await run('reserve', plan);
    assert.deepEqual((await run('admit', plan)).admitted, plan.operations);
    const a = await run('assign', { ...scope, worker: 'A', operation: 'review', role: 'secondOpinion', question: 'Any issue?', prompt: 'fixture' });
    await p.invocationEnded(call.parentToolCallId);
    assert.equal(a.status, 'READY_FOR_REVIEW');
    assert.equal(a.text, 'OK');
    assert.equal(a.inputId, (await f.status()).inputId);
    const remove = () => { f.ctx.scopedModels = f.ctx.scopedModels.filter(s => s.model.provider !== 'google-ai-ultra'); };
    if (change === 'correction') f.host.input({ source: 'interactive', streamingBehavior: 'steer' }, f.ctx);
    if (change === 'compaction') f.host.invalidateBriefs();
    if (change === 'remove') remove();
    if (change === 'credentials') {
      const reg = f.ctx.modelRegistry, auth = reg.getApiKeyAndHeaders.bind(reg);
      reg.getApiKeyAndHeaders = async m => { const result = await auth(m); remove(); return result; };
    }
    const escalation = f.ask(seat('council', a.run)); // fresh root, same revision and boundary
    if (change === 'none') assert.equal((await escalation).status, 'READY_FOR_REVIEW');
    else await assert.rejects(escalation, /Escalation|No request sent/);
    const state = await f.status();
    assert.equal(state.routes.find(r => r.model === reviewer).blocked?.council, change === 'none' ? undefined : 'prior_required');
    assert.equal(state.reviewAuthorization.councilRoundsUsed, Number(change === 'none'));
    assert.equal(state.requestBudget.used, 1 + Number(change === 'none'));
    assert.equal(f.sent.length, state.requestBudget.used);
  });
}

review('status, sizing and failed or unread recovery cannot deliver a reserved answer', async t => {
  const f=await setup(t), c=f.call(), p=f.host.provider;
  const {grant,inputId}=await f.status();
  const scope={grant,task:'job',revision:'r1',boundary:'fixture',model:neon,thinking:'xhigh'};
  const run=(name,args)=>p.invoke(name,p.prepareArguments(name,args,c),c);
  await run('reserve',{...scope,operations:['a']});
  const first=await run('assign',{...scope,worker:'a',operation:'a',role:'secondOpinion',question:'Check?',prompt:'review'});
  const reg=f.ctx.modelRegistry, auth=reg.getProviderAuthStatus.bind(reg);
  const offline=()=>{reg.getProviderAuthStatus=id=>id==='google-ai-ultra'?{configured:false}:auth(id);};
  offline();
  assert.equal(first.replyIssue,'superseded');
  reg.getProviderAuthStatus=auth;
  const [row]=JSON.parse(JSON.stringify(await f.status())).workers;
  assert(row.recoveryChars>0);
  const args={...scope,worker:'a',operation:'a',replyTo:row.run};
  const ref={worker:'a',operation:'a',run:row.run};
  const child={...scope,requires:[ref],operations:['child']};
  const propose=async()=> (await f.invoke('workers',{plan:{grant,inputId,task:'job',revision:'r1',boundary:'fixture',allowance:1,
    jobs:[{id:'a',run:row.run,thinking:'xhigh'},{id:'b',dependsOn:['a'],thinking:'xhigh'}]}})).plan.next;
  const lost=await run('recover',args);
  offline();assert.throws(()=>lost.text,/changed/);reg.getProviderAuthStatus=auth;
  const next=await run('recover',args);
  assert.equal(next.status,'READY_FOR_REVIEW');
  await assert.rejects(f.ask(seat('early',row.run)),/Escalation/);
  await assert.rejects(f.invoke('reserve',child),/Required review/);
  assert.deepEqual(await propose(),[]);
  assert.equal(f.sent.length,1);
  assert.equal(next.text,'OK');
  assert.equal(first.replyIssue,'superseded'); // a stale view cannot revoke the successful recovery
  assert.deepEqual(await propose(),['b']);
  await f.invoke('reserve',child);
  assert.equal(f.sent.length,1);
  await p.invocationEnded(c.parentToolCallId);
  assert.equal((await f.ask(seat('allowed',row.run))).status,'READY_FOR_REVIEW');
  assert.equal(f.sent.length,2);
});

review('a trusted direct recovery can settle while the original assignment is still in flight', async t => {
  const f = await setup(t), call = f.call(), provider = f.host.provider;
  const run = (name, args) => provider.invoke(name, provider.prepareArguments(name, args, call), call);
  const scope = { grant: (await f.status()).grant, task: 'job', revision: 'r1', boundary: 'fixture', model: neon, thinking: 'xhigh' };
  const seat = { ...scope, worker: 'one', operation: 'one' };
  await run('reserve', { ...scope, operations: [seat.operation] });
  const first = await run('assign', { ...seat, role: 'secondOpinion', question: 'Review?', prompt: 'fixture' });
  assert(!('handoff' in first));
  assert.equal(first.text, 'OK');
  const second = await f.invoke('recover', { ...seat, replyTo: first.run });
  assert(!('handoff' in second));
  assert.equal(second.text, 'OK');
  f.host.invalidateBriefs();
  await provider.invocationEnded(call.parentToolCallId);
  const [row] = (await f.status()).workers;
  assert.equal(row.status, 'READY_FOR_REVIEW');
  assert.equal(row.deliveryPending, undefined);
  assert.equal(row.recoveryChars, undefined);
  assert.equal(f.sent.length, 1);
});

review('delivery withdrawal binds the exact run, not prior history or a replacement worker', async t => {
  const f = await setup(t);
  const prior = await f.ask(source('delivered', { revision: 'r0' }));
  assert.equal(prior.status, 'READY_FOR_REVIEW');
  const c = f.call(), p = f.host.provider;
  const args = await f.args(source('changing'));
  const result = await p.invoke('assign', p.prepareArguments('assign', args, c), c);
  const held = await f.status();
  f.host.input({ source: 'interactive', streamingBehavior: 'steer' }, f.ctx);
  // Do not access the guest's reply until after checking the live predicate.
  await assert.rejects(f.ask(seat('tooEarly', result.run)), /Escalation/);
  const stale = held.workers.find(w => w.run === result.run);
  assert.equal(stale.replyIssue, 'superseded');
  assert.equal(stale.requests.length, 1);
  assert.equal(f.sent.length, 2);
  await p.invocationEnded(c.parentToolCallId);
  const replacement = await f.ask(source('changing', {replyTo:result.run, prompt:'Now check April.'}));
  assert.equal(JSON.parse(JSON.stringify(result)).status, 'BLOCKED');
  assert.equal((await f.ask(seat('latest', replacement.run))).status, 'READY_FOR_REVIEW');
  assert.equal((await f.ask({...seat('history', prior.run), revision:'r0'})).status, 'READY_FOR_REVIEW');
  assert.equal(f.sent.length, 5);
});

review('transitive escalation source loses eligibility when an earlier required wave retires', async t => {
  const f = await setup(t), c = f.call(), p = f.host.provider;
  const run = (name, args) => p.invoke(name, p.prepareArguments(name, args, c), c);
  const scope = { grant: (await f.status()).grant, task: 'job', revision: 'r1', boundary: 'fixture', model: neon, thinking: 'xhigh' };
  await run('reserve', { ...scope, operations: ['one', 'two'] });
  const assign = operation => run('assign', { ...scope, worker: operation, operation, role:'secondOpinion', question:'Review?', prompt:'fixture' });
  const a = await assign('one');
  assert.equal(a.text, 'OK');
  const b = await assign('two');
  assert.equal(b.text, 'OK');
  await p.invocationEnded(c.parentToolCallId);
  const route = async () => (await f.status()).routes.find(r => r.model === reviewer);
  assert(!((await route()).blocked?.council));
  await f.invoke('retire', { grant:scope.grant, worker:a.worker, replyTo:a.run });
  assert.equal((await route()).blocked.council, 'prior_required');
  await assert.rejects(f.ask(seat('escalate', b.run)), /Escalation/);
  assert.equal(f.sent.length, 2);
});

for (const count of [1, 2, 3]) for (const sibling of [false, true]) review(
  `withdraw ${count} continuations and keep the latest settled citation, sibling=${sibling}`, async t => {
    const f = await setup(t), provider = f.host.provider;
    const settled = await f.ask(source('A'));
    const root = f.call();
    let replyTo = settled.run;
    for (let i = 0; i < count; i++) {
      const args = await f.args(source('A', { replyTo }));
      const pin = provider.prepareArguments('assign', args, root);
      const reply = await provider.invoke('assign', pin, root);
      assert.equal(reply.text, 'OK');
      replyTo = reply.run;
    }
    const winner = sibling ? await f.ask(source('B')) : settled;
    f.host.invalidateBriefs();
    await provider.invocationEnded(root.parentToolCallId);
    const live = await f.status();
    assert.equal(live.workers.find(w => w.worker === 'A').stale, true);
    await assert.rejects(f.ask(seat('withdrawn', replyTo)), /Escalation/);
    if (sibling) await assert.rejects(f.ask(seat('displaced', settled.run)), /Escalation/);
    assert.equal((await f.ask(seat('current', winner.run))).status, 'READY_FOR_REVIEW');
    assert.equal(f.sent.length, 2 + count + Number(sibling));
  });

review('only the latest verified completion per source model can escalate; retirement cannot revive a prior', async t => {
  const f = await setup(t);
  const a = await f.ask(source('A'));
  const b = await f.ask(source('B'));
  await assert.rejects(f.ask(seat('oldA', a.run)), /Escalation/);
  assert.equal(f.sent.length, 2);
  assert.equal((await f.ask(seat('currentB', b.run))).status, 'READY_FOR_REVIEW');
  const a2 = await f.ask(source('A', { replyTo: a.run })); // supersession does not break continuation
  await assert.rejects(f.ask(seat('oldB', b.run)), /Escalation/);
  const state = await f.status();
  assert.equal(state.workers.find(w => w.worker === 'B').supersededForEscalation, true);
  await f.invoke('retire', { grant: state.grant, worker: 'A', replyTo: a2.run });
  await assert.rejects(f.ask(seat('retired', a2.run)), /Escalation/);
  await assert.rejects(f.ask(seat('stillOld', b.run)), /Escalation/);
  assert.equal((await f.status()).routes.find(r => r.model === reviewer).blocked.council, 'prior_required');
  assert.deepEqual(f.sent.map(x => x.body.model), ['deepseek-flash', 'deepseek-flash', 'openai/gpt-4o', 'deepseek-flash']);
});

review('completion order wins over start order across concurrent source handles', async t => {
  const f = await setup(t);
  const entered = Promise.withResolvers(), resume = Promise.withResolvers();
  f.state.respond = async () => {
    const body = f.sent.at(-1).body;
    if (f.sent.length === 1) { entered.resolve(); await resume.promise; }
    return response(body, 'READY_FOR_REVIEW: checked');
  };
  const first = f.ask(source('startedFirst'));
  let b;
  try {
    await Promise.race([entered.promise, first]);
    b = await f.ask(source('finishedFirst'));
  } finally { resume.resolve(); }
  const a = await first;
  await assert.rejects(f.ask(seat('wrong', b.run)), /Escalation/);
  assert.equal(f.sent.length, 2);
  assert.equal((await f.ask(seat('right', a.run))).status, 'READY_FOR_REVIEW');
  assert.equal(f.sent.length, 3);
});

review('a different source, task, revision, boundary or non-ready result does not supersede evidence', async t => {
  const f = await setup(t);
  const a = await f.ask(source('A'));
  await f.ask(source('otherTask', { task: 'next' }));
  await f.ask(source('otherRevision', { revision: 'v2' }));
  await f.ask(source('otherBoundary', { boundary: 'other' }));
  await f.ask({ worker: 'otherModel', role: 'secondOpinion', question: 'Any issue?', model: neon, thinking: 'xhigh' });
  f.state.answer = 'BLOCKED: no evidence';
  await f.ask(source('blocked'));
  f.state.respond = () => {
    f.host.invalidateBriefs();
    return response(f.sent.at(-1).body, 'READY_FOR_REVIEW: obsolete');
  };
  assert.equal((await f.ask(source('stale'))).replyIssue, 'superseded');
  delete f.state.respond;
  f.state.answer = 'READY_FOR_REVIEW: checked';
  assert.equal((await f.ask(seat('allowed', a.run))).status, 'READY_FOR_REVIEW');
  assert.equal(f.sent.length, 8);
});

for (const phase of ['approval', 'credentials']) review(`newer source evidence during ${phase} blocks the send without charging`, async t => {
  const f = await setup(t);
  const a = await f.ask(source('A'));
  const call = f.call(), provider = f.host.provider;
  const pin = provider.prepareArguments('assign', await f.args(seat('pending', a.run)), call);
  let b;
  if (phase === 'approval') b = await f.ask(source('B'));
  else {
    const reg = f.ctx.modelRegistry, auth = reg.getApiKeyAndHeaders.bind(reg);
    reg.getApiKeyAndHeaders = async m => {
      const result = await auth(m);
      if (m.provider === 'openrouter' && !b) b = await f.ask(source('B'));
      return result;
    };
  }
  try { await assert.rejects(provider.invoke('assign', pin, call), /Escalation|No request sent/); }
  finally { await provider.invocationEnded(call.parentToolCallId); }
  const state = await f.status();
  assert.equal(b.status, 'READY_FOR_REVIEW');
  assert.equal(state.requestBudget.used, 2);
  assert.equal(state.reviewAuthorization.councilRoundsUsed, 0);
  assert.equal(f.sent.length, 2);
  assert.equal((await f.ask(seat('fresh', b.run))).status, 'READY_FOR_REVIEW');
  assert.equal(f.sent.length, 3);
});

review('discovery keeps conditional routes but distinguishes missing evidence and exhausted rounds', async t => {
  const f = await setup(t, { stranded: true });
  const s = await f.status();
  assert.equal(s.availability, 'unavailable');
  assert.deepEqual(s.routes[0].blocked, { council: 'prior_required' });
  assert.equal(s.requestBudget.remaining, 15);
  await assert.rejects(f.ask(seat('cannotStart')), /Escalation/);
  assert.equal(f.sent.length, 0);
  const g = await setup(t, { stranded: true, activation: 'auto', rounds: 1 });
  await g.ask(seat('onlyRound'));
  const after = await g.status();
  assert.equal(after.availability, 'unavailable');
  assert.deepEqual(after.routes[0].blocked, { council: 'round_limit' });
  assert.equal(after.requestBudget.remaining, 14);
  await assert.rejects(g.ask(seat('extra')), /round limit/);
  assert.equal(g.sent.length, 1);
  g.host.input({ source: 'interactive' }, g.ctx);
  assert.equal((await g.status()).availability, 'available');
  assert.equal((await g.status()).routes[0].blocked, undefined);
});

review('busy slots and open waves agree with dispatch, and a blocked council does not hide another role', async t => {
  const f = await setup(t, { stranded: true, roles: ['council', 'secondOpinion'], activation: 'auto', parallel: 2, rounds: 1 });
  const entered = Promise.withResolvers(), full = Promise.withResolvers(), resume = Promise.withResolvers();
  f.state.respond = async () => {
    const body = f.sent.at(-1).body;
    (f.sent.length === 1 ? entered : full).resolve();
    await resume.promise;
    return response(body, 'READY_FOR_REVIEW: ok');
  };
  const first = f.ask(seat('one'));
  let second;
  try {
    await Promise.race([entered.promise, first]);
    assert.equal((await f.status()).routes[0].blocked, undefined); // the last permitted wave is open
    second = f.ask(seat('two'));
    await Promise.race([full.promise, second]);
    const busy = await f.status();
    assert.equal(busy.availability, 'unavailable');
    assert.deepEqual(busy.routes[0].blocked, { council: 'parallel_limit', secondOpinion: 'parallel_limit' });
    await assert.rejects(f.ask(seat('three')), /parallel limit/);
  } finally { resume.resolve(); await Promise.all([first, second]); }
  const open = await f.status();
  assert.equal(open.availability, 'available');
  assert.deepEqual(open.routes[0].blocked, { council: 'round_limit' });
  assert.equal((await f.ask({ ...seat('opinion'), role: 'secondOpinion' })).status, 'READY_FOR_REVIEW');
  assert.equal(f.sent.length, 3);
});

// One source model, two handles in a fixed evidence domain, and one sequential
// Council round per task. The oracle uses completion ordinals, not slot flags.
const gdp = await import('gdp-wired').catch(error => { if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error; });
test('GDP: latest verified evidence and an open round are both required, including after retirement', {
  tags: ['gdp-escalation'], skip: sdk && gdp ? false : 'HOLD: local Pi SDK and GDP-wired required',
}, async t => {
  const { rule, oneOf, bool, all, any, when, yes, replayRefutation } = gdp;
  const trace = ['askA', 'A', 'B', 'askA', 'askB', 'askB', 'reset', 'A', 'askB', 'askA', 'reset',
    'retireA', 'askB', 'B', 'askB'].map(event => ({ event }));
  for (const defect of ['per-handle', 'catalog-only', 'none']) {
    const id = 'escalation-' + defect;
    const r = rule(id).inputs({ event: oneOf('A', 'B', 'askA', 'askB', 'reset', 'retireA') })
      .state({ tick: 0, a: 0, b: 0, retired: bool.from(false), spent: bool.from(false),
        available: bool.from(false), send: bool.from(false) }).step(x => {
        const a = x.event.is('A'), b = x.event.is('B'), next = x.tick.plus(1);
        const currentA = all(x.retired.not(), defect === 'per-handle' ? x.a.atLeast(1) : x.b.lt(x.a));
        const currentB = defect === 'per-handle' ? x.b.atLeast(1) : x.a.lt(x.b);
        const send = all(x.spent.not(), any(all(x.event.is('askA'), currentA), all(x.event.is('askB'), currentB)));
        return { tick: when(any(a, b), next, x.tick), a: when(a, next, x.a), b: when(b, next, x.b),
          retired: any(x.event.is('retireA'), all(a.not(), x.retired)),
          spent: all(x.event.is('reset').not(), any(x.spent, send)), send,
          available: defect === 'catalog-only' ? yes : all(x.spent.not(), any(currentA, currentB)) };
      });
    const laws = [
      r.stepLaw('A must be current and live', (x,y) => y.send.iff(all(x.b.lt(x.a), x.retired.not(), x.spent.not())), x => x.event.is('askA')),
      r.stepLaw('B must be current even after A retires', (x,y) => y.send.iff(all(x.a.lt(x.b), x.spent.not())), x => x.event.is('askB')),
      r.stepLaw('no candidate before evidence', (_,y) => y.available.not(), x => all(x.a.eq(0), x.b.eq(0))),
      r.stepLaw('no new wave when spent', (_,y) => all(y.available.not(), y.send.not()), x => x.spent),
      r.stepLaw('advertise every legal send', (_,y) => y.send.implies(y.available)),
      r.stepLaw('retirement cannot restore an older B', (_,y) => y.available.not(), x => all(x.retired, x.b.lt(x.a))),
    ];
    const inputs = trace.map(e => r.encodeInput(e, {}));
    const bad = inputs.some((_,i) => replayRefutation(r, [], laws, {}, inputs.slice(0, i + 1), trace.length));
    assert.equal(bad, defect !== 'none');
    const jobs = [{ id, method: 'proveSteps', args: [r, [], laws, { from: 'any' }], witness: { trace } }];
    const plan = { operation: 'escalation', revision: 'v1', contract: 'current evidence and round', engineering: true, proofs: jobs.map(proofSpec) };
    const receipt = await runProofs(JSON.stringify(plan), jobs);
    t.diagnostic(JSON.stringify(receipt.telemetry));
    if (defect !== 'none') { assert.equal(receipt.code, 'refuted'); continue; }
    assert.equal(receipt.status, 'PROVEN');

    const f = await setup(t, { rounds: 1 }), vm = r.interpreter(), runs = {};
    let state = vm.init({});
    for (const [i, { event }] of trace.entries()) {
      const expected = r.decode(state = vm.step({}, state, inputs[i]));
      const route = (await f.status()).routes.find(route => route.model === reviewer);
      assert.equal(!route.blocked?.council, expected.available, `route at step ${i + 1}`);
      if (event === 'reset') f.host.input({ source: 'interactive' }, f.ctx);
      else if (event === 'retireA') await f.invoke('retire', { grant: (await f.status()).grant, worker: 'A', replyTo: runs.A });
      else if (event.startsWith('ask')) {
        const before = f.sent.length, attempt = f.ask(seat('seat' + i, runs[event.at(-1)]));
        if (expected.send) assert.equal((await attempt).status, 'READY_FOR_REVIEW');
        else await assert.rejects(attempt, /Escalation|round limit/);
        assert.equal(f.sent.length - before, Number(expected.send));
      } else runs[event] = (await f.ask(source(event, { replyTo: runs[event] }))).run;
    }
  }
});
