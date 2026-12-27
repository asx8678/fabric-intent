import assert from 'node:assert/strict';
import test from 'node:test';
import { deep, fixture, manualProfile, neon, sdk } from './worker-fixture.mjs';
import { proofSpec, runProofs } from '../pi/decision.mjs';

const hostTest = (name, fn) => test(name, { tags: ['workflow-admission'], skip: sdk ? false : 'HOLD: local Pi required' }, fn);
async function setup(t, maxRequestsPerTask = 4, maxRequests = null) {
  const policy = manualProfile();
  policy.reviewAuthorization = { maxParallel: 2, maxRequestsPerTask, maxCouncilRounds: 1 };
  policy.models[0].roles.push('secondOpinion');
  policy.models[0].maxRequests = maxRequests;
  const f = await fixture(t, { readPolicy: () => policy });
  await f.host.start({}, f.ctx);
  const scope = { grant: (await f.status()).grant, task: 'job', revision: 'r1', boundary: 'fixture', model: deep, thinking: 'high' };
  const seat = operation => ({ ...scope, role: 'secondOpinion', operation, worker: operation, question: 'Any issue?', prompt: 'synthetic' });
  const provider = f.host.provider;
  const prepare = (c, name, args) => provider.prepareArguments(name, args, c);
  const run = async (c, name, args) => provider.invoke(name, prepare(c, name, args), c);
  const reserve = (c, ...operations) => run(c, 'reserve', { ...scope, operations });
  const end = c => provider.invocationEnded(c.parentToolCallId);
  return { ...f, scope, seat, provider, prepare, run, reserve, end };
}

hostTest('reservation admission rechecks both caps after approval, protects held attempts, and releases unused capacity', async t => {
  for (const [task, model] of [[2, null], [4, 2]]) {
    const f = await setup(t, task, model), a = f.call(), b = f.call();
    const plan = f.prepare(b, 'reserve', { ...f.scope, operations: ['b1', 'b2'] });
    await f.reserve(a, 'a1');
    // Leave one attempt free so a cross-root ID collision, not the budget, must reject this seat.
    await assert.rejects(f.run(b, 'assign', f.seat('a1')), /duplicate/);
    await f.reserve(a, 'a2');
    await assert.rejects(f.provider.invoke('reserve', plan, b), /uncommitted/);
    await assert.rejects(f.run(a, 'assign', { ...f.seat('a1'), revision: 'r2' }), /scope changed/);
    await assert.rejects(f.ask({ worker: 'other', thinking: 'high' }), /reserved/);
    assert.equal((await f.status()).requestBudget.used, 0);
    assert.equal(f.sent.length, 0);
    assert.equal((await f.run(a, 'assign', f.seat('a1'))).status, 'READY_FOR_REVIEW');
    await assert.rejects(f.reserve(b, 'b1'), /uncommitted/);
    await f.end(a);
    await assert.rejects(f.reserve(b, 'a2'), /duplicate/);
    await f.reserve(b, 'b1');
    await f.run(b, 'assign', f.seat('b1'));
    await f.end(b);
    assert.equal(f.sent.length, 2);
    assert.equal((await f.status()).requestBudget.used, 2);
  }
});

hostTest('pending ordinary sends count once; mutation, duplicate IDs and stale roots cannot open reservations', async t => {
  const f = await setup(t, 2), a = f.call(), b = f.call();
  await assert.rejects(f.reserve(a, 'same', 'same'), /distinct/);
  const prepared = f.prepare(a, 'reserve', { ...f.scope, operations: ['one', 'two'] });
  prepared.operations[1] = 'substitute';
  await assert.rejects(f.provider.invoke('reserve', prepared, a), /changed/);
  const pending = f.prepare(b, 'assign', f.seat('ordinary'));
  await assert.rejects(f.reserve(a, 'one', 'two'), /uncommitted/);
  await f.reserve(a, 'one');
  assert.equal((await f.provider.invoke('assign', pending, b)).status, 'READY_FOR_REVIEW');
  f.host.invalidateBriefs();
  await assert.rejects(f.run(a, 'assign', f.seat('one')), /Input changed/);
  const fresh = f.call();
  await f.reserve(fresh, 'two');
  await f.run(fresh, 'assign', f.seat('two'));
  assert.equal(f.sent.length, 2);
});

hostTest('admission pins the scope, rechecks capacity, and protects slots through approval until transfer or release', async t => {
  const f = await setup(t, 6), a = f.call(), b = f.call();
  const wave = (...operations) => ({ ...f.scope, operations });
  await f.reserve(a, 'a1', 'a2');
  await f.reserve(b, 'b1', 'b2');
  await assert.rejects(f.run(b, 'admit', wave('a1')), /unclaimed/);
  await assert.rejects(f.run(a, 'admit', { ...wave('a1'), revision: 'wrong' }), /unclaimed/);
  const altered = f.prepare(a, 'admit', wave('a1', 'a2'));
  altered.operations.pop();
  await assert.rejects(f.provider.invoke('admit', altered, a), /changed/);
  const prepared = f.prepare(a, 'admit', wave('a1', 'a2'));
  assert.deepEqual(await f.run(b, 'admit', wave('b1')), { admitted: ['b1'] });
  assert.deepEqual(await f.provider.invoke('admit', prepared, a), { admitted: ['a1'] });
  await assert.rejects(f.run(a, 'admit', wave('a1')), /unclaimed/);
  const approved = f.prepare(a, 'assign', f.seat('a1'));
  assert.deepEqual(await f.run(b, 'admit', wave('b2')), { admitted: [] });
  await assert.rejects(f.ask({ worker: 'other' }), /parallel limit/);
  await assert.rejects(f.run(b, 'assign', f.seat('b2')), /parallel limit/);
  const busy = await f.status();
  assert.equal(busy.heldSlots, 2);
  assert.equal(busy.routes[0].blocked.secondOpinion, 'parallel_limit');
  assert.equal(busy.requestBudget.used, 0);
  assert.equal(f.sent.length, 0);
  const row = await f.provider.invoke('assign', approved, a);
  assert.equal(row.inputId, busy.inputId);
  assert.equal((await f.status()).heldSlots, 1);
  await f.end(b);
  assert.equal((await f.status()).heldSlots, undefined);
  await f.run(a, 'admit', wave('a2'));
  f.host.invalidateBriefs();
  const fresh = await f.status();
  assert(fresh.inputId && fresh.inputId !== row.inputId);
  assert.equal(fresh.heldSlots, undefined);
  assert.equal((await f.run(a, 'workers', {})).inputId, undefined);
  await assert.rejects(f.run(a, 'assign', f.seat('a2')), /Input changed/);
  assert.equal(f.sent.length, 1);
});

hostTest('a reusable worker cannot spend a required seat on automatic summaries', async t => {
  const f = await setup(t, 6), c = f.call();
  const prompt = 'p'.repeat(24200);
  f.state.answer = 'READY_FOR_REVIEW: ok'.padEnd(2400, 'x');
  let reply;
  for (let i = 0; i < 4; i++) reply = await f.ask({ prompt, replyTo: reply?.run });
  await f.reserve(c, 'remaining');
  f.state.tokens = f.model(deep).contextWindow - 100;
  const last = await f.ask({ prompt, replyTo: reply.run });
  assert.equal(last.summaryBlocked, true);
  assert.deepEqual(last.requests.map(r => r.phase), ['primary']);
  assert.equal((await f.status()).requestBudget.remaining, 1);
  f.state.tokens = 200;
  assert.equal((await f.run(c, 'assign', f.seat('remaining'))).status, 'READY_FOR_REVIEW');
  assert.equal(f.sent.length, 6);
});

hostTest('model holds do not block another route with spare task capacity', async t => {
  const f = await setup(t, 2, 1), c = f.call();
  await f.reserve(c, 'held');
  await assert.rejects(f.ask({ worker: 'also-deep' }), /reserved/);
  assert.equal((await f.ask({ model: neon, thinking: 'xhigh' })).status, 'READY_FOR_REVIEW');
  await assert.rejects(f.ask({ worker: 'extra', model: neon, thinking: 'xhigh' }), /reserved/);
  assert.equal((await f.run(c, 'assign', f.seat('held'))).status, 'READY_FOR_REVIEW');
  assert.equal(f.sent.length, 2);
});

hostTest('only the exact live reserved review can be recovered, never through status, after a reset or after retirement', async t => {
  for (const lose of ['retire', 'scope', 'compaction', 'disable']) {
    const f = await setup(t), c = f.call();
    f.state.answer = 'READY_FOR_REVIEW: sensitive-fixture';
    await f.reserve(c, 'chosen');
    const row = await f.run(c, 'assign', f.seat('chosen'));
    await f.end(c);
    const args = { ...f.scope, operation: row.operation, worker: row.worker, replyTo: row.run };
    assert.deepEqual(await f.invoke('recover', args), row);
    assert(!JSON.stringify(await f.status()).includes('sensitive-fixture'));
    await f.control('status');
    assert(!f.notices.at(-1).includes('sensitive-fixture'));
    for (const key of Object.keys(args)) await assert.rejects(f.invoke('recover', { ...args, [key]: 'different' }));
    const pending = f.call(), prepared = f.prepare(pending, 'recover', args);
    if (lose === 'retire') await f.invoke('retire', { grant: args.grant, worker: args.worker, replyTo: args.replyTo });
    if (lose === 'scope') f.ctx.scopedModels = [{ model: f.model(neon), thinkingLevel: 'xhigh' }];
    if (lose === 'compaction') f.host.invalidateBriefs();
    if (lose === 'disable') await f.control('disable');
    await assert.rejects(f.provider.invoke('recover', prepared, pending));
    await assert.rejects(f.invoke('recover', args));
    assert.equal(f.sent.length, 1);
  }
});

const gdp = await import('gdp-wired').catch(e => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; });
async function verify(t, r, laws, trace, broken) {
  const inputs = trace.map(x => r.encodeInput(x, {}));
  assert.equal(inputs.some((_, i) => gdp.replayRefutation(r, [], laws, {}, inputs.slice(0, i + 1), inputs.length)), broken);
  const jobs = [{ id: r.machine.name, method: 'proveSteps', args: [r, [], laws, { from: 'any' }], witness: { trace } }];
  const plan = { operation: 'workflow', revision: 'reserved-reviews-v2', contract: 'atomic admission, current joins and scoped recovery',
    engineering: true, proofs: jobs.map(proofSpec) };
  const receipt = await runProofs(JSON.stringify(plan), jobs);
  t.diagnostic(JSON.stringify(receipt.telemetry));
  if (broken) assert.equal(receipt.code, 'refuted');
  else assert.equal(receipt.status, 'PROVEN');
}

test('GDP: admission protects whole plans; checkpoints survive timeout, not invalidation', {
  tags: ['gdp-workflow-reliability'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const { all, any, bool, nat, rule, when } = gdp;
  // Task and route availability are net of actual sends. Other-model holds count only against the task.
  const cases = [[6,6,1,0,6],[8,6,1,0,6],[6,8,0,1,6],[6,6,1,0,5],[1,1,1,0,1]]
    .map(([task,model,same,other,need]) => ({task,model,same,other,need}));
  for (const defect of ['ignore-held', 'steal', 'none']) {
    const r = rule('batch-capacity-' + defect).inputs({ task: nat, model: nat, same: nat, other: nat, need: nat })
      .state({ admit: bool.from(false), spare: bool.from(false) }).step(x => {
        const task = x.task.minus(x.same.plus(x.other)), model = x.model.minus(x.same);
        return { admit: defect === 'ignore-held' ? all(x.need.atMost(x.task), x.need.atMost(x.model))
          : all(x.need.atMost(task), x.need.atMost(model)),
          spare: defect === 'steal' ? all(x.task.atLeast(1), x.model.atLeast(1)) : all(task.atLeast(1), model.atLeast(1)) };
      });
    const fit = x => all(x.need.plus(x.same).plus(x.other).atMost(x.task), x.need.plus(x.same).atMost(x.model));
    await verify(t, r, [
      r.stepLaw('refuse known shortfall', (_, y) => y.admit.not(), x => all(x.need.atLeast(1), fit(x).not())),
      r.stepLaw('admit complete plan', (_, y) => y.admit, x => all(x.need.atLeast(1), fit(x))),
      r.stepLaw('ordinary request cannot displace a seat', (_, y) => y.spare.not(), x => any(x.task.atMost(x.same.plus(x.other)), x.model.atMost(x.same))),
      r.stepLaw('uncommitted capacity remains usable', (_, y) => y.spare, x => all(x.same.plus(x.other).lt(x.task), x.same.lt(x.model))),
    ], cases, defect !== 'none');
  }
  const trace = [[2,false,false],[2,false,false],[0,true,false],[0,false,true]].map(([ready,timeout,reset]) => ({ready,timeout,reset}));
  for (const defect of ['volatile', 'stale', 'none']) {
    const r = rule('batch-checkpoint-' + defect).inputs({ ready: nat, timeout: bool, reset: bool }).state({ held: 0 })
      .step(x => {
        const kept = x.held.plus(x.ready);
        const clear = defect === 'volatile' ? any(x.reset, x.timeout) : x.reset;
        return { held: defect === 'stale' ? kept : when(clear, 0, kept) };
      });
    await verify(t, r, [
      r.stepLaw('keep completed answers on root timeout', (x,y) => y.held.eq(x.held), x => all(x.timeout, x.held.atLeast(1), x.ready.eq(0), x.reset.not())),
      r.stepLaw('checkpoint verified answers', (x,y) => y.held.eq(x.held.plus(x.ready)), x => all(x.ready.atLeast(1), x.reset.not())),
      r.stepLaw('clear on authority or input change', (_,y) => y.held.eq(0), x => x.reset),
    ], trace, defect !== 'none');
  }
});

test('GDP: require current input at join, fit live slots and preserve the page cursor', {
  tags: ['gdp-workflow-join'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const { all, any, bool, min, nat, rule, when } = gdp;
  // The old root loses its input ID. A fresh root has a different ID than its old receipts.
  const joins = [[true,true,true],[true,false,false],[true,true,false],[false,true,true]]
    .map(([matched,live,same]) => ({ matched,live,same }));
  for (const defect of ['receipt-only', 'current-root-only', 'none']) {
    const r = rule('join-input-' + defect).inputs({ matched: bool, live: bool, same: bool })
      .state({ advance: bool.from(false) }).step(x => ({ advance: defect === 'receipt-only' ? x.matched
        : defect === 'current-root-only' ? all(x.matched,x.live) : all(x.matched,x.live,x.same) }));
    await verify(t, r, [
      r.stepLaw('no stale or incomplete join', (_, y) => y.advance.not(), x => any(x.live.not(),x.same.not(),x.matched.not())),
      r.stepLaw('current complete join succeeds', (_, y) => y.advance, x => all(x.live,x.same,x.matched)),
    ], joins, defect !== 'none');
  }
  const waves = [[2,2,1,0],[2,2,0,1],[2,2,1,1],[2,2,0,0],[1,4,1,1]]
    .map(([proposed,slots,active,held]) => ({ proposed,slots,active,held }));
  for (const defect of ['snapshot-only', 'ignore-holds', 'none']) {
    const r = rule('wave-' + defect).inputs({ proposed: nat, slots: nat, active: nat, held: nat })
      .state({ n: 0 }).step(x => {
        const busy = defect === 'ignore-holds' ? x.active : x.active.plus(x.held);
        return { n: defect === 'snapshot-only' ? x.proposed : min(x.proposed, x.slots.minus(busy)) };
      });
    const busy = x => x.active.plus(x.held);
    await verify(t, r, [
      r.stepLaw('hold when full', (_,y) => y.n.eq(0), x => x.slots.atMost(busy(x))),
      r.stepLaw('take exactly the proposal if it fits', (x,y) => y.n.eq(x.proposed), x => busy(x).plus(x.proposed).atMost(x.slots)),
      r.stepLaw('fill only remaining slots', (x,y) => busy(x).plus(y.n).eq(x.slots),
        x => all(busy(x).lt(x.slots), x.slots.lt(busy(x).plus(x.proposed)))),
    ], waves, defect !== 'none');
  }
  const pages = [[0,0,4500],[2,9000,0],[4,18000,4500],[5,22500,4500],[4,26000,6500],[4,24000,6000]]
    .map(([seen,chars,size]) => ({ seen,chars,size,limit:30000 }));
  for (const defect of ['skip-missing', 'ignore-size', 'none']) {
    // One step considers the next seat. Missing seats contribute no text but advance the cursor.
    const r = rule('page-' + defect).inputs({ seen: nat, chars: nat, size: nat, limit: nat }).state({ cursor: 0 }).step(x => {
      const fits = defect === 'ignore-size' ? x.seen.lt(5) : all(x.seen.lt(5),x.chars.plus(x.size).atMost(x.limit));
      const consume = defect === 'skip-missing' ? all(fits,x.size.atLeast(1)) : fits;
      return { cursor: when(consume, x.seen.plus(1), x.seen) };
    });
    await verify(t, r, [
      r.stepLaw('advance once for each seat that fits', (x,y) => y.cursor.eq(x.seen.plus(1)),
        x => all(x.seen.lt(5),x.chars.plus(x.size).atMost(x.limit))),
      r.stepLaw('leave the first overflow seat for the next page', (x,y) => y.cursor.eq(x.seen),
        x => any(x.seen.atLeast(5),x.limit.lt(x.chars.plus(x.size)))),
    ], pages, defect !== 'none');
  }
});
