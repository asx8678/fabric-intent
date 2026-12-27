import assert from 'node:assert/strict';
import test from 'node:test';
import { deep, fixture, manualProfile, neon, sdk } from './worker-fixture.mjs';
import { proofSpec, runProofs } from '../pi/decision.mjs';

const hostTest = (name, fn) => test(name, { tags: ['workflow-admission'], skip: sdk ? false : 'HOLD: local Pi required' }, fn);
async function setup(t, maxRequestsPerTask = 4, maxRequests = null, maxParallel = 2) {
  const policy = manualProfile();
  policy.reviewAuthorization = { maxParallel, maxRequestsPerTask, maxCouncilRounds: 1 };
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

hostTest('duplicate preparation preserves the approved pin; failed invocation releases only its own hold', async t => {
  const f = await setup(t, 3, null, 1), c = f.call();
  await f.reserve(c, 'one', 'two');
  const original = f.prepare(c, 'assign', f.seat('one'));
  assert.throws(() => f.prepare(c, 'assign', { ...original, prompt: 'different' }), /duplicate/i);
  assert.equal((await f.status()).heldSlots, 1);
  const first = await f.provider.invoke('assign', original, c);
  assert.equal(first.text, 'OK');
  const second = f.prepare(c, 'assign', f.seat('two'));
  await assert.rejects(f.provider.invoke('assign', { ...second, prompt: 'changed' }, c), /changed/);
  assert.equal((await f.status()).heldSlots, undefined);
  assert.equal((await f.status()).capacity.remaining, 2);
  await assert.rejects(f.run(c, 'assign', second), /duplicate/);
  assert.equal(f.sent.length, 1);
  await f.end(c);
});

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

hostTest('named plans bind each worker through approval without leaking holds or consuming rejected operation IDs', async t => {
  const f = await setup(t, 8), owner = f.call(), rival = f.call();
  const named = (operations, workers) => ({ ...f.scope, operations, workers });
  const plan = named(['a', 'b'], ['alice', 'bob']);
  for (const workers of [[], ['alice'], ['alice', 'alice'], ['alice', 'bad name'], ['alice', 'bob', 'extra'], 'alice'])
    await assert.rejects(f.run(owner, 'reserve', { ...plan, workers }), /worker names/);
  const pending = f.prepare(rival, 'reserve', named(['c', 'd'], ['carol', 'bob']));
  const changed = f.prepare(owner, 'reserve', plan);
  changed.workers.reverse();
  await assert.rejects(f.provider.invoke('reserve', changed, owner), /changed/);
  await f.run(owner, 'reserve', plan);
  await assert.rejects(f.provider.invoke('reserve', pending, rival), /worker name/);
  await assert.rejects(f.run(owner, 'assign', { ...f.seat('a'), worker: 'bob' }), /worker name/);
  await assert.rejects(f.ask({ worker: 'bob' }), /worker name/);
  await f.reserve(rival, 'plain');
  await assert.rejects(f.run(rival, 'assign', { ...f.seat('plain'), worker: 'bob' }), /worker name/);
  // A rejected reservation did not consume c/d or hold carol. In the opposite
  // order, an assignment awaiting approval already occupies its name.
  const waiting = f.prepare(rival, 'assign', { ...f.seat('plain'), worker: 'carol' });
  await assert.rejects(f.run(owner, 'reserve', named(['c'], ['carol'])), /worker name/);
  assert.equal(f.sent.length, 0);
  assert.equal((await f.run(owner, 'assign', { ...f.seat('a'), worker: 'alice' })).status, 'READY_FOR_REVIEW');
  await f.end(owner);
  await f.end(rival);
  await assert.rejects(f.provider.invoke('assign', waiting, rival), /stale/);
  const fresh = f.call();
  await assert.rejects(f.run(fresh, 'reserve', named(['c'], ['alice'])), /worker name/);
  await f.run(fresh, 'reserve', named(['c', 'd'], ['carol', 'bob']));
  f.host.invalidateBriefs();
  const next = f.call();
  await f.run(next, 'reserve', named(['e'], ['bob']));
  assert.equal((await f.run(next, 'assign', { ...f.seat('e'), worker: 'bob' })).status, 'READY_FOR_REVIEW');
  assert.equal(f.sent.length, 2);
  assert.equal((await f.status()).requestBudget.used, 2);
  await f.end(fresh); await f.end(next);
});

hostTest('an operation-only reservation must respect an ordinary name awaiting approval', async t => {
  const f = await setup(t), first = f.call(), later = f.call();
  const pending = f.prepare(first, 'assign', { ...f.scope, worker: 'alice', operation: 'one', prompt: 'Check this.' });
  await f.reserve(later, 'two');
  assert.throws(() => f.prepare(later, 'assign', { ...f.seat('two'), worker: 'alice' }), /worker name/);
  assert.equal((await f.status()).heldSlots, undefined);
  assert.equal(f.sent.length, 0);
  // The original approval and the still-unclaimed operation both remain usable.
  assert.equal((await f.provider.invoke('assign', pending, first)).status, 'READY_FOR_REVIEW');
  assert.equal((await f.run(later, 'assign', { ...f.seat('two'), worker: 'bob' })).status, 'READY_FOR_REVIEW');
  assert.equal(f.sent.length, 2);
  await f.end(first); await f.end(later);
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
  assert.equal(row.text, 'OK');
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
  for (let i = 0; i < 4; i++) {
    reply = await f.ask({ prompt, replyTo: reply?.run });
    assert.equal(reply.text, f.state.answer.slice('READY_FOR_REVIEW: '.length));
  }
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

hostTest('recovery preserves blocked and clipped diagnostics but never a superseded body', async t => {
  const f = await setup(t, 4, null, 4), c = f.call();
  const replies = ['QUESTION: Which field?', 'BLOCKED: Missing report', 'READY_FOR_REVIEW: ' + 'x'.repeat(4001), 'bad prefix'];
  const ids = replies.map((_,i) => `diag-${i}`);
  await f.reserve(c, ...ids);
  // These four diagnostics are independent siblings, not later waves.
  assert.deepEqual((await f.run(c, 'admit', { ...f.scope, operations: ids })).admitted, ids);
  const saved = [];
  for (const [i, operation] of ids.entries()) {
    f.state.answer = replies[i];
    const row = await f.run(c, 'assign', f.seat(operation));
    assert.equal(row.status, i ? 'BLOCKED' : 'QUESTION');
    assert.equal(row.truncated, i === 2);
    saved.push({ row, key: { ...f.scope, operation, worker: operation, replyTo: row.run } });
  }
  await f.end(c);
  assert.equal((await f.status()).availability, 'exhausted');
  for (const { row, key } of saved) assert.deepEqual(await f.invoke('recover', key), row);
  assert(!JSON.stringify(await f.status()).includes('Missing report'));
  f.host.invalidateBriefs();
  for (const { key } of saved) await assert.rejects(f.invoke('recover', key));
  assert.equal(f.sent.length, 4);
});

hostTest('reject split pairs before preparing a seat; size the exact current recovery without publishing its body', async t => {
  const f = await setup(t, 2), c = f.call();
  await f.reserve(c, 'first', 'second');
  const seat = f.seat('first');
  for (const field of ['question', 'prompt']) for (const half of ['\ud83d','\ude00']) {
    assert.throws(() => f.prepare(c, 'assign', { ...seat, [field]: 'broken' + half }), /text assignment|review question/);
  }
  assert.equal(f.sent.length, 0);
  f.state.answer = 'READY_FOR_REVIEW: private-reply 🧑‍💻 "escaped"\n\u0001.';
  const first = await f.run(c, 'assign', seat);
  const key = { ...f.scope, worker: first.worker, operation: first.operation, replyTo: first.run };
  for (const superseded of [false, true]) {
    if (superseded) assert.match((await f.run(c, 'assign', f.seat('second'))).text, /private-reply/);
    const live = await f.status(), row = await f.invoke('recover', key);
    assert.match(row.text, /private-reply/);
    assert.equal(Boolean(row.supersededForEscalation), superseded);
    assert(!JSON.stringify(live).includes('private-reply'));
    assert.equal(live.workers.find(w => w.run === first.run).recoveryChars, JSON.stringify(row).length);
  }
  await f.end(c);
  assert.equal(f.sent.length, 2);
});

hostTest('a newer completion updates escalation metadata while a review is in flight', async t => {
  const f = await setup(t, 3), c = f.call();
  await f.reserve(c, 'first', 'second');
  const first = await f.run(c, 'assign', f.seat('first'));
  const recovered = await f.run(c, 'recover', { ...f.scope, worker: 'first', operation: 'first', replyTo: first.run });
  const status = await f.run(c, 'workers', {});
  const read = () => [first, recovered, status.workers.find(w => w.run === first.run)];
  // A hook can inspect or serialize a result before pausing delivery.
  for (const row of read()) assert.equal(JSON.parse(JSON.stringify(row)).supersededForEscalation, undefined);
  assert.equal(first.text, 'OK'); // JSON previews above were not delivery
  const second = await f.run(c, 'assign', f.seat('second'));
  assert.equal(second.text, 'OK');
  assert.equal(second.supersededForEscalation, undefined);
  for (const row of read()) {
    assert.equal(row.run, first.run);
    assert.equal(row.supersededForEscalation, true);
    assert.equal(JSON.parse(JSON.stringify(row)).supersededForEscalation, true);
  }
  assert.equal(read()[2].recoveryChars, JSON.stringify(recovered).length);
  assert.equal(recovered.text, 'OK');
  assert.equal(f.sent.length, 2);
  await f.end(c);
});

hostTest('parent references are scope-bound, pinned through approval and checked before every wave', async t => {
  const f = await setup(t, 8), a = f.call(), b = f.call();
  await f.reserve(a, 'parent', 'question');
  const parent = await f.run(a, 'assign', f.seat('parent'));
  assert.equal(parent.text, 'OK');
  const { worker, operation, run } = parent;
  f.state.answer = 'QUESTION: Which month?';
  const q = await f.run(a, 'assign', f.seat('question'));
  await f.end(a);
  const ref = { worker, operation, run };
  const batch = { ...f.scope, operations: ['child'], requires: [ref] };
  for (const requires of [[], [ref, ref], [{ ...ref, worker: 'missing' }], [{ ...ref, operation: 'other' }],
    [{ ...ref, run: q.run }], [{ worker: q.worker, operation: q.operation, run: q.run }]])
    await assert.rejects(f.run(b, 'reserve', { ...batch, requires }), /prerequisite|Required review/);
  for (const field of ['task', 'revision', 'boundary'])
    await assert.rejects(f.run(b, 'reserve', { ...batch, [field]: 'other' }), /Required review/);
  const changed = f.prepare(b, 'reserve', batch);
  changed.requires[0].run = q.run;
  await assert.rejects(f.provider.invoke('reserve', changed, b), /changed/);
  await f.run(b, 'reserve', batch);
  await f.reserve(b, 'other');
  await assert.rejects(f.run(b, 'admit', { ...f.scope, operations: ['child', 'other'] }), /unclaimed/);
  const admission = f.prepare(b, 'admit', { ...f.scope, operations: ['child'] });
  await f.invoke('retire', { grant: f.scope.grant, worker, replyTo: run });
  await assert.rejects(f.provider.invoke('admit', admission, b), /Required review/);
  await assert.rejects(f.run(b, 'assign', f.seat('child')), /Required review/);
  assert.equal(f.sent.length, 2);
  assert.equal((await f.status()).heldSlots, undefined);
  f.state.answer = 'READY_FOR_REVIEW: Independent';
  assert.equal((await f.run(b, 'assign', f.seat('other'))).text, 'Independent');
  await f.end(b);
});

hostTest('transitive ancestry survives shared parents and earlier waves, not retirement and name reuse', async t => {
  const f = await setup(t, 10);
  const link = ({worker, operation, run}) => ({ worker, operation, run });
  const group = async (operations, parents = []) => {
    const c = f.call();
    await f.run(c, 'reserve', { ...f.scope, operations, ...(parents.length && { requires: parents.map(link) }) });
    const rows = [];
    for (const op of operations) {
      const row = await f.run(c, 'assign', f.seat(op));
      assert.equal(row.text, 'OK');
      rows.push(row);
    }
    await f.end(c);
    return rows;
  };
  const [a, b] = await group(['a', 'b']); // direct claims form separate waves
  const [left] = await group(['left'], [b]);
  const [right] = await group(['right'], [b]);
  const [joined] = await group(['joined'], [left, right, b]);
  assert.equal(joined.status, 'READY_FOR_REVIEW');
  const key = { ...f.scope, worker: joined.worker, operation: joined.operation, replyTo: joined.run };
  const reader = f.call(), pending = await f.run(reader, 'recover', key);
  assert.equal(pending.text, 'OK');
  const c = f.call(), plan = { ...f.scope, operations: ['child'], requires: [link(joined)] };
  await f.run(c, 'reserve', plan);
  await f.invoke('retire', { grant: f.scope.grant, worker: a.worker, replyTo: a.run });
  const next = f.call();
  await f.reserve(next, 'replacement');
  const newer = await f.run(next, 'assign', { ...f.seat('replacement'), worker: a.worker });
  assert.notEqual(newer.run, a.run);
  assert.throws(() => pending.text, /changed/);
  await assert.rejects(f.invoke('recover', key), /No current answer/);
  await assert.rejects(f.run(c, 'admit', { ...f.scope, operations: ['child'] }), /Required review/);
  await assert.rejects(f.run(c, 'assign', f.seat('child')), /Required review/);
  await assert.rejects(f.run(next, 'reserve', { ...plan, operations: ['late'] }), /Required review/);
  const live = await f.status();
  assert.equal(live.workers.find(w => w.worker === 'joined').status, 'UNAVAILABLE');
  assert.equal(live.requestBudget.used, 6);
  assert.equal(f.sent.length, 6);
  await f.end(c); await f.end(reader); await f.end(next);
});

test('direct reservation claims bind later assignments and admitted waves before approval', {
  tags: ['workflow-direct'], skip: sdk ? false : 'HOLD: local Pi required',
}, async t => {
  for (const reply of ['QUESTION: Which report?', 'BLOCKED: Missing data', 'READY_FOR_REVIEW: OK']) {
    const f = await setup(t), c = f.call();
    await f.reserve(c, 'first', 'next');
    const admit = () => f.run(c, 'admit', { ...f.scope, operations: ['next'] });
    const first = f.prepare(c, 'assign', f.seat('first'));
    await assert.rejects(admit(), /Required review/);
    assert.equal(f.sent.length, 0);
    f.state.answer = reply;
    const row = await f.provider.invoke('assign', first, c);
    if (row.status === 'READY_FOR_REVIEW') {
      await assert.rejects(admit(), /Required review/); // status alone isn't delivery
      assert.equal(row.text, 'OK');
      assert.deepEqual((await admit()).admitted, ['next']);
      assert.equal((await f.run(c, 'assign', f.seat('next'))).status, 'READY_FOR_REVIEW');
      assert.equal(f.sent.length, 2);
    } else {
      await assert.rejects(admit(), /Required review/);
      await assert.rejects(f.run(c, 'assign', f.seat('next')), /Required review/);
      assert.equal(f.sent.length, 1);
    }
    await f.end(c);
    const live = await f.status();
    assert.equal(live.requestBudget.used, f.sent.length);
    assert.equal(live.heldSlots, undefined);
  }
});

hostTest('a missing earlier run cannot be replaced by a new run with the same worker name', async t => {
  const f = await setup(t, 5), a = f.call(), b = f.call();
  await f.reserve(a, 'first', 'later');
  const wave = operation => f.run(a, 'admit', { ...f.scope, operations: [operation] });
  await wave('first');
  await assert.rejects(wave('later'), /Required review/);
  const first = await f.run(a, 'assign', f.seat('first'));
  assert.equal(first.text, 'OK');
  await wave('later');
  const assignment = f.prepare(a, 'assign', f.seat('later'));
  await f.invoke('retire', { grant: f.scope.grant, worker: first.worker, replyTo: first.run });
  await f.reserve(b, 'replacement');
  const next = await f.run(b, 'assign', { ...f.seat('replacement'), worker: first.worker });
  assert.notEqual(first.run, next.run);
  await assert.rejects(f.provider.invoke('assign', assignment, a), /Required review/);
  await f.end(a); await f.end(b);
  const live = await f.status();
  assert.equal(live.heldSlots, undefined);
  assert.equal(live.requestBudget.used, 2);
  assert.equal(f.sent.length, 2);
});

const gdp = await import('gdp-wired').catch(e => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; });
async function verify(t, r, laws, trace, broken) {
  const inputs = trace.map(x => r.encodeInput(x, {}));
  assert.equal(inputs.some((_, i) => gdp.replayRefutation(r, [], laws, {}, inputs.slice(0, i + 1), inputs.length)), broken);
  const jobs = [{ id: r.machine.name, method: 'proveSteps', args: [r, [], laws, { from: 'any' }], witness: { trace } }];
  const plan = { operation: 'workflow', revision: 'reserved-reviews-v7',
    contract: 'Atomic name claims, direct and admitted waves, exact ancestry, live delivery, focused discovery and sized recovery',
    engineering: true, proofs: jobs.map(proofSpec) };
  const receipt = await runProofs(JSON.stringify(plan), jobs);
  t.diagnostic(JSON.stringify(receipt.telemetry));
  if (broken) assert.equal(receipt.code, 'refuted');
  else assert.equal(receipt.status, 'PROVEN');
}

test('GDP: named reservation exclusion, ancestor checks and exact cached sizes', {
  tags: ['gdp-workflow-lineage'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const { rule, oneOf, bool, nat, all, any, when } = gdp;
  // One later name in a proposed group. The owner's slot need not be admitted
  // yet. A rival can seek that name or an unrelated one with spare capacity.
  const schedule = ['reserve', 'end', 'rival', 'reserve', 'retire', 'reserve', 'other', 'rival'].map(event => ({ event }));
  for (const broken of [false, true]) {
    const r = rule('name-hold-' + broken).inputs({ event: oneOf('reserve', 'rival', 'other', 'end', 'retire') })
      .state({ held: bool.from(false), taken: bool.from(false), sent: bool.from(false) }).step(x => {
        const take = all(x.event.is('rival'), x.taken.not(), broken ? gdp.yes : x.held.not());
        return { held: all(x.event.is('end').not(), any(x.held, all(x.event.is('reserve'), x.taken.not()))),
          taken: all(x.event.is('retire').not(),any(x.taken,take)), sent: any(take, x.event.is('other')) };
      });
    await verify(t, r, [
      r.stepLaw('reserve a free name without spending', (_,y) => all(y.held,y.sent.not()), x => all(x.event.is('reserve'),x.taken.not())),
      r.stepLaw('no new hold for an occupied name', (_,y) => y.held.not(), x => all(x.event.is('reserve'),x.taken,x.held.not())),
      r.stepLaw('never steal or double-assign', (_,y) => y.sent.not(), x => all(x.event.is('rival'),any(x.held,x.taken))),
      r.stepLaw('independent rival progresses', (_,y) => y.sent, x => x.event.is('other')),
      r.stepLaw('release an unused name', (_,y) => y.held.not(), x => x.event.is('end')),
      r.stepLaw('a fresh claimant may use a released name', (_,y) => y.sent, x => all(x.event.is('rival'),x.held.not(),x.taken.not())),
    ], schedule, broken);
  }
  // A -> B -> C. C has already passed admission. A and B each represent an
  // exact current run, not merely a worker with the same name.
  const lineage = [[true,true,true],[true,true,false],[false,true,true],[true,false,true]]
    .map(([ancestor,parent,unrelated]) => ({ancestor,parent,unrelated}));
  for (const broken of [false, true]) {
    const r = rule('lineage-' + broken).inputs({ ancestor:bool, parent:bool, unrelated:bool })
      .state({ allow:bool.from(false) }).step(x => ({ allow: broken ? x.parent : all(x.ancestor,x.parent) }));
    await verify(t, r, [
      r.stepLaw('missing ancestor blocks the child', (_,y) => y.allow.not(), x => all(x.parent,x.ancestor.not())),
      r.stepLaw('missing parent blocks the child', (_,y) => y.allow.not(), x => x.parent.not()),
      r.stepLaw('unrelated retirement cannot block the child', (_,y) => y.allow, x => all(x.parent,x.ancestor)),
    ], lineage, broken);
  }
  // One immutable answer; only the escalation marker can change. The encoded
  // length includes the comma and the actual property name, in UTF-16 units.
  const delta = ',"supersededForEscalation":true'.length;
  const samples = [[true,false,false,false],[true,true,false,false],[false,true,false,false],[true,true,false,true],[true,true,true,true]]
    .map(([live,cached,old,flag]) => ({live,cached,old,flag,base:703}));
  for (const broken of [false, true]) {
    const r = rule('size-cache-' + broken).inputs({ live:bool, cached:bool, old:bool, flag:bool, base:nat })
      .state({ size:0, encode:bool.from(false) }).step(x => {
        const hit = broken ? x.cached : all(x.cached,x.old.iff(x.flag));
        const marker = when(hit,x.old,x.flag);
        return { size:when(x.live,when(marker,x.base.plus(delta),x.base),0), encode:all(x.live,hit.not()) };
      });
    await verify(t, r, [
      r.stepLaw('no hint without live authorization', (_,y) => all(y.size.eq(0),y.encode.not()), x => x.live.not()),
      r.stepLaw('live hint matches the current receipt', (x,y) => y.size.eq(when(x.flag,x.base.plus(delta),x.base)), x => x.live),
      r.stepLaw('reuse the same version', (_,y) => y.encode.not(), x => all(x.live,x.cached,x.old.iff(x.flag))),
      r.stepLaw('measure a new receipt', (_,y) => y.encode, x => all(x.live,x.cached.not())),
    ], samples, broken);
  }
});

test('GDP: outages preserve occupancy, direct claims bind later waves and JSON snapshots recheck', {
  tags: ['gdp-workflow-handoff'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const { rule, bool, all, any, when } = gdp;
  // Two valid seats on a healthy route with one slot. Only the last name
  // might belong to an existing checkpoint on a different route.
  const plans = [true, false].flatMap(taken => [true, false].map(live => ({ taken, live })));
  for (const broken of [false, true]) {
    const r = rule('occupied-name-' + broken).inputs({ taken: bool, live: bool })
      .state({ evidence: bool.from(false), sends: 0 }).step(x => {
        const evidence = all(x.taken, x.live);
        return { evidence, sends: when(broken ? evidence : x.taken, 0, when(x.taken, 1, 2)) };
      });
    await verify(t, r, [
      r.stepLaw('occupied name prevents all sends', (_, y) => y.sends.eq(0), x => x.taken),
      r.stepLaw('unrelated outage allows both sends', (_, y) => y.sends.eq(2), x => x.taken.not()),
      r.stepLaw('only live receipts are evidence', (x, y) => y.evidence.iff(all(x.taken, x.live))),
    ], plans, broken);
  }
  // First claim prepared, second wave proposed. Ready means the exact first
  // result is still current, not pending, withdrawn or a diagnostic.
  const claims = [true, false].flatMap(direct => [true, false].map(ready => ({ direct, ready })));
  for (const broken of [false, true]) {
    const r = rule('direct-wave-' + broken).inputs({ direct: bool, ready: bool })
      .state({ advance: bool.from(false) }).step(x => ({ advance: broken ? any(x.direct, x.ready) : x.ready }));
    await verify(t, r, [
      r.stepLaw('prior required before next wave', (_, y) => y.advance.not(), x => x.ready.not()),
      r.stepLaw('complete prior permits next wave', (_, y) => y.advance, x => x.ready),
    ], claims, broken);
  }
  // A newer review marks the original receipt, then a correction or retirement
  // withdraws it. Overlaying only status and text would retain the old flag.
  const snapshots = [true, true, false, true].map((current, i) => ({ current, marked: i > 0 }));
  for (const rawMerge of [false, true]) {
    const r = rule('receipt-views-' + rawMerge).inputs({ current: bool, marked: bool })
      .state({ withdrawn: bool.from(false), serialized: bool.from(false) }).step(x => {
        const withdrawn = any(x.withdrawn, x.current.not());
        return { withdrawn, serialized: rawMerge ? x.marked : all(x.marked, withdrawn.not()) };
      });
    await verify(t, r, [
      r.stepLaw('JSON agrees with the live getter', (x, y) => y.serialized.iff(all(x.marked, x.current, x.withdrawn.not()))),
    ], snapshots, rawMerge);
  }
  // The original answer was clipped. Withdrawal replaces it with a complete
  // notice; restoring a route cannot restore that same delivery object.
  const clip = [true, false, true].map(current => ({ current }));
  for (const rawClip of [false, true]) {
    const r = rule('receipt-clipping-' + rawClip).inputs({ current: bool })
      .state({ withdrawn: bool.from(false), truncated: bool.from(false) }).step(x => {
        const withdrawn = any(x.withdrawn, x.current.not());
        return { withdrawn, truncated: rawClip ? gdp.yes : withdrawn.not() };
      });
    await verify(t, r, [
      r.stepLaw('only the original answer is clipped', (x, y) => y.truncated.iff(all(x.current, x.withdrawn.not()))),
    ], clip, rawClip);
  }
  // A hook reads the result, the input changes, then delivery serializes it.
  const reads = [true, true, false, true].map(current => ({ current }));
  for (const defect of ['none', 'cached', 'per-field']) {
    const r = rule('json-snapshot-' + defect).inputs({ current: bool })
      .state({ withdrawn: bool.from(false), body: bool.from(false), checks: 0 }).step(x => {
        const check = defect === 'cached' ? all(x.withdrawn.not(), x.body.not()) : x.withdrawn.not();
        const withdrawn = any(x.withdrawn, all(check, x.current.not()));
        return { withdrawn, body: withdrawn.not(), checks: when(check, defect === 'per-field' ? 4 : 1, 0) };
      });
    await verify(t, r, [
      r.stepLaw('one fresh check per live snapshot', (_, y) => y.checks.eq(1), x => x.withdrawn.not()),
      r.stepLaw('withdrawal is sticky', (x, y) => y.withdrawn.iff(any(x.withdrawn, x.current.not()))),
      r.stepLaw('only current answers delivered', (x, y) => y.body.iff(all(x.current, x.withdrawn.not()))),
    ], reads, defect !== 'none');
  }
});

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

test('GDP: live priors, delivery-time joins, whole-plan preflight and bounded diagnostic reports', {
  tags: ['gdp-workflow-guards'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const { all, any, bool, nat, rule, when } = gdp;
  // One latest verified source; the target has a free round and attempts. Only reserved
  // priors carry an input stamp. Removal is evaluated again at the transport boundary.
  const priors = [[true,true,true], [true,true,false], [true,false,true], [false,false,true]]
    .map(([reserved,current,source]) => ({ reserved,current,source }));
  for (const defect of ['old-input', 'lost-source', 'none']) {
    const r = rule('prior-' + defect).inputs({ reserved: bool, current: bool, source: bool })
      .state({ allow: bool.from(false) }).step(x => {
        const fresh = any(x.reserved.not(), x.current);
        return { allow: defect === 'old-input' ? x.source : defect === 'lost-source' ? fresh : all(fresh,x.source) };
      });
    await verify(t, r, [
      r.stepLaw('reject a missing source or stale reservation', (_,y) => y.allow.not(),
        x => any(x.source.not(),all(x.reserved,x.current.not()))),
      r.stepLaw('allow a matching live source', (_,y) => y.allow, x => all(x.source,any(x.current,x.reserved.not()))),
    ], priors, defect !== 'none');
  }
  const handoffs = [[true,false,true], [true,true,true], [true,true,false], [false,false,true], [true,false,false]]
    .map(([sampled,changed,complete]) => ({ sampled,changed,complete }));
  for (const broken of [false,true]) {
    const r = rule('handoff-' + broken).inputs({ sampled: bool, changed: bool, complete: bool })
      .state({ show: bool.from(false), join: bool.from(false) }).step(x => {
        const show = broken ? x.sampled : all(x.sampled,x.changed.not());
        return { show, join: all(show,x.complete) };
      });
    await verify(t, r, [
      r.stepLaw('withhold late results', (_,y) => all(y.show.not(),y.join.not()), x => any(x.changed,x.sampled.not())),
      r.stepLaw('keep current siblings but join only complete sets', (x,y) => all(y.show,y.join.iff(x.complete)),
        x => all(x.sampled,x.changed.not())),
    ], handoffs, broken);
  }
  // All but the final seat are valid. Lengths are UTF-16 units after subtracting framing.
  const plans = [[true,true,10,90], [false,true,10,1], [true,false,10,1], [true,true,10,91], [true,true,21,1]]
    .map(([fresh,text,q,p]) => ({ fresh,text,q,p,limit:100,qMax:20,others:3 }));
  for (const broken of [false,true]) {
    const r = rule('preflight-' + broken).inputs({fresh:bool,text:bool,q:nat,p:nat,limit:nat,qMax:nat,others:nat})
      .state({ spent: 0 }).step(x => ({ spent: when(all(x.fresh,x.text,x.q.atMost(x.qMax),x.q.plus(x.p).atMost(x.limit)),
        x.others.plus(1), broken ? x.others : 0) }));
    const invalid = x => any(x.fresh.not(),x.text.not(),x.qMax.lt(x.q),x.limit.lt(x.q.plus(x.p)));
    await verify(t, r, [
      r.stepLaw('known invalid plan spends nothing', (_,y) => y.spent.eq(0), invalid),
      r.stepLaw('valid plan can complete', (x,y) => y.spent.eq(x.others.plus(1)), x => invalid(x).not()),
    ], plans, broken);
  }
  // Metadata includes the numeric page cursor. Inline `null` takes three more units.
  const reports = [[2050,16000,0], [2050,95580,0], [2500,0,46000]].map(([meta,diagnostics,ready]) =>
    ({ meta,diagnostics,ready,limit:30000 }));
  for (const broken of [false,true]) {
    const full = x => x.meta.plus(x.diagnostics).plus(x.ready).plus(3);
    const r = rule('report-' + broken).inputs({ meta:nat, diagnostics:nat, ready:nat, limit:nat })
      .state({ size:0 }).step(x => ({ size: when(full(x).atMost(x.limit), full(x), broken ? x.meta.plus(x.diagnostics) : x.meta) }));
    await verify(t, r, [
      r.stepLaw('fit when metadata fits', (x,y) => y.size.atMost(x.limit), x => x.meta.atMost(x.limit)),
      r.stepLaw('small replies stay inline', (x,y) => y.size.eq(full(x)), x => full(x).atMost(x.limit)),
      r.stepLaw('page every oversized body', (x,y) => y.size.eq(x.meta), x => x.limit.lt(full(x))),
    ], reports, broken);
  }
});

test('GDP: delivery checks the exact live run, rejected encodings spend nothing and page reads make progress', {
  tags: ['gdp-workflow-delivery'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const { all, any, bool, nat, rule, when } = gdp;
  // A sampled required row may lose scope or be retired independently of input
  // invalidation. Another worker retiring leaves this row's identity intact.
  const delivery = [[true,true,true,true], [true,false,true,true], [true,true,false,true],
    [true,true,true,false], [false,true,true,true]].map(([sampled,input,scope,run]) => ({sampled,input,scope,run}));
  for (const defect of ['frozen', 'input-only', 'none']) {
    const r = rule('delivery-' + defect).inputs({sampled:bool,input:bool,scope:bool,run:bool})
      .state({release:bool.from(false)}).step(x => ({ release: defect === 'frozen' ? x.sampled :
        defect === 'input-only' ? all(x.sampled,x.input) : all(x.sampled,x.input,x.scope,x.run) }));
    await verify(t, r, [
      r.stepLaw('no stale body or prerequisite', (_,y) => y.release.not(),
        x => any(x.sampled.not(),x.input.not(),x.scope.not(),x.run.not())),
      r.stepLaw('an unrelated change does not cancel the current run', (_,y) => y.release,
        x => all(x.sampled,x.input,x.scope,x.run)),
    ], delivery, defect !== 'none');
  }
  // Otherwise valid all-required group; only the last seat could be changed by SDK sanitation.
  const plans = [[true,true],[false,true],[true,false]].map(([question,prompt]) => ({question,prompt,others:3}));
  for (const broken of [false,true]) {
    const r = rule('unicode-' + broken).inputs({question:bool,prompt:bool,others:nat}).state({spent:0})
      .step(x => ({ spent: when(all(x.question,x.prompt), x.others.plus(1), broken ? x.others : 0) }));
    await verify(t, r, [
      r.stepLaw('no partial spend for a split pair', (_,y) => y.spent.eq(0), x => any(x.question.not(),x.prompt.not())),
      r.stepLaw('well-formed pair can pass', (x,y) => y.spent.eq(x.others.plus(1)), x => all(x.question,x.prompt)),
    ], plans, broken);
  }
  const held = [[2,true,false],[2,false,true],[0,true,false],[2,false,false]]
    .map(([rows,lost,large]) => ({rows,lost,large}));
  for (const broken of [false,true]) {
    const r = rule('held-page-' + broken).inputs({rows:nat,lost:bool,large:bool}).state({page:bool.from(false)})
      .step(x => ({ page: all(x.rows.atLeast(1),broken ? x.large : any(x.lost,x.large)) }));
    await verify(t, r, [
      r.stepLaw('signal omitted bodies even when small', (_,y) => y.page, x => all(x.rows.atLeast(1),any(x.lost,x.large))),
      r.stepLaw('no empty or inline reads', (_,y) => y.page.not(), x => any(x.rows.eq(0),all(x.lost.not(),x.large.not()))),
    ], held, broken);
  }
  // Present, stable receipts: room excludes the envelope, cost includes the comma.
  const pages = [[29881,4529],[8521,8521],[4318,8521],[5392,24489]].map(([room,cost]) => ({room,cost}));
  for (const defect of ['lookahead','drop','none']) {
    const r = rule('sized-' + defect).inputs({room:nat,cost:nat}).state({reads:0,advance:0}).step(x => {
      const fits = when(x.cost.atMost(x.room),1,0);
      return {reads:defect === 'lookahead' ? 1 : fits, advance:defect === 'drop' ? 1 : fits};
    });
    await verify(t, r, [
      r.stepLaw('read and consume each fitting row once', (_,y) => all(y.reads.eq(1),y.advance.eq(1)), x => x.cost.atMost(x.room)),
      r.stepLaw('no speculative read or skip', (_,y) => all(y.reads.eq(0),y.advance.eq(0)), x => x.room.lt(x.cost)),
    ], pages, defect !== 'none');
  }
});

test('GDP: exact prerequisites at spend, raw delivery, focused discovery and lost assignment signals', {
  tags: ['gdp-workflow-effects'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const { rule, bool, nat, all, any, when } = gdp;
  // One step at the last synchronous transport check. Targets have enough
  // capacity. Only earlier waves and declared parents count, not siblings.
  const sends = [[true,true,true,2],[true,false,true,2],[true,true,false,1],[false,true,true,1]]
    .map(([authorized,previous,parent,targets]) => ({authorized,previous,parent,targets}));
  for (const defect of ['wave','parent','none']) {
    const r = rule('barrier-' + defect).inputs({authorized:bool,previous:bool,parent:bool,targets:nat})
      .state({spent:0}).step(x => {
        const prior = defect === 'wave' ? x.parent : defect === 'parent' ? x.previous : all(x.previous,x.parent);
        return {spent:when(all(x.authorized,prior),x.targets,0)};
      });
    await verify(t, r, [
      r.stepLaw('no stale prerequisite spend', (_,y)=>y.spent.eq(0), x=>any(x.previous.not(),x.parent.not(),x.authorized.not())),
      r.stepLaw('independent sibling remains eligible', (x,y)=>y.spent.eq(x.targets), x=>all(x.authorized,x.previous,x.parent)),
    ], sends, defect !== 'none');
  }
  // Delivery is after the reply is verified, not the time of a prior hook read.
  const handoff = [[true,true,true],[false,true,true],[true,false,true],[true,true,false]]
    .map(([input,scope,run]) => ({input,scope,run}));
  for (const broken of [false,true]) {
    const r = rule('assignment-body-' + broken).inputs({input:bool,scope:bool,run:bool})
      .state({body:bool.from(false),blocked:bool.from(false)}).step(x => {
        const body = broken ? gdp.yes : all(x.input,x.scope,x.run);
        return {body,blocked:body.not()};
      });
    await verify(t, r, [
      r.stepLaw('hide obsolete body and block', (_,y)=>all(y.body.not(),y.blocked), x=>any(x.input.not(),x.scope.not(),x.run.not())),
      r.stepLaw('deliver current body', (_,y)=>all(y.body,y.blocked.not()), x=>all(x.input,x.scope,x.run)),
    ], handoff, broken);
  }
  // Only inactive, obsolete READY receipts qualify for omission.
  const views = [[true,false,true],[true,true,true],[true,false,false],[false,false,true]]
    .map(([focused,named,oldReady]) => ({focused,named,oldReady}));
  for (const defect of ['history','collision','none']) {
    const r = rule('focus-' + defect).inputs({focused:bool,named:bool,oldReady:bool})
      .state({keep:bool.from(false)}).step(x => {
        const omit = all(x.focused,x.oldReady);
        return {keep:defect === 'history' ? gdp.yes : defect === 'collision' ? omit.not() : any(x.named,omit.not())};
      });
    await verify(t, r, [
      r.stepLaw('preserve full history, requested names and live rows', (_,y)=>y.keep, x=>any(x.focused.not(),x.named,x.oldReady.not())),
      r.stepLaw('omit unrelated obsolete ready rows', (_,y)=>y.keep.not(), x=>all(x.focused,x.named.not(),x.oldReady)),
    ], views, defect !== 'none');
  }
  // Small interrupted group: a refusal has no matching current checkpoint.
  const acks = [[true,true],[true,false],[false,true]].map(([unverified,saved]) => ({unverified,saved}));
  for (const defect of ['silent','uncertain','none']) {
    const r = rule('ack-' + defect).inputs({unverified:bool,saved:bool}).state({offer:bool.from(false)})
      .step(x => ({offer:defect === 'silent' ? false : defect === 'uncertain' ? x.unverified : all(x.unverified,x.saved)}));
    await verify(t, r, [
      r.stepLaw('offer page zero on lost delivery', (_,y)=>y.offer, x=>all(x.unverified,x.saved)),
      r.stepLaw('no speculative recovery on ordinary holds', (_,y)=>y.offer.not(), x=>any(x.unverified.not(),x.saved.not())),
    ], acks, defect !== 'none');
  }
});
