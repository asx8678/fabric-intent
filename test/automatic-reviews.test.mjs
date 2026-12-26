import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deep, fixture, neon, response, sdk } from './worker-fixture.mjs';
import { roleReader } from '../skills/fabric-intent/pi/worker-roles.mjs';
import { requestBudget } from '../skills/fabric-intent/pi/worker-policy.mjs';
import { proofSpec, runProofs } from '../pi/decision.mjs';

const limits = { maxParallel: 4, maxRequestsPerTask: 15, maxCouncilRounds: 2 };
const row = (model, roles, thinking) => ({ model, roles, thinking, tier: 'standard', activation: 'auto', maxTokens: 512, maxRequests: null });
const saved = () => ({ version: 1, state: 'ready', revision: 'revision-1', profile: 'Default', reviewAuthorization: { ...limits },
  models: [row(deep, ['worker', 'council'], 'high'), row(neon, ['main', 'secondOpinion'], 'xhigh')] });
const document = p => JSON.stringify({ version: 1, revision: p.revision, active: p.profile,
  profiles: [{ name: p.profile, models: p.models, reviewAuthorization: p.reviewAuthorization }] });
const seat = worker => ({ worker, model: deep, role: 'council', thinking: 'high', question: 'Check the fixture.' });
const review = (name, fn) => test(name, { tags: ['automatic-reviews'], skip: sdk ? false : 'HOLD: local Pi SDK required' }, fn);

review('automatic authority needs the saved profile, not just a change event or bus reply', t => {
  const dir = mkdtempSync(join(tmpdir(), 'intent-saved-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const p = saved(), file = join(dir, 'model-roles.json');
  const events = sdk.createEventBus();
  events.on('pi-model-roles:query:v1', e => e.reply(p));
  const read = roleReader({ events }, dir);
  writeFileSync(file, document({ ...p, reviewAuthorization: null }));
  assert.throws(read, /not current/);
  writeFileSync(file, document(p));
  assert.deepEqual(read(), p);
  p.models[0].roles.push('secondOpinion');
  assert.throws(read, /not current/);
});

review('default grant is session-local, role-bound and prompt-free; new session gets fresh history', async t => {
  const p = saved(), f = await fixture(t, { readPolicy: () => p });
  const confirm = t.mock.method(f.ctx.ui, 'confirm');
  await f.host.start({}, f.ctx);
  const first = await f.status();
  assert.equal(first.availability, 'available');
  assert.deepEqual(first.reviewAuthorization, { ...limits, councilRoundsUsed: 0 });
  assert.deepEqual(first.requestBudget, { limit: 15, used: 0, remaining: 15 });
  assert.equal(f.sent.length, 0);
  await assert.rejects(f.ask({ model: neon, thinking: 'xhigh' }), /role/);
  await assert.rejects(f.ask({ thinking: 'max' }), /effort/);
  const prior = await f.ask(seat('seat'));
  assert.equal(prior.status, 'READY_FOR_REVIEW');
  await f.host.policyChanged({ version: 1, revision: p.revision });
  assert.equal((await f.status()).requestBudget.used, 1);
  await f.host.revoke();
  f.ctx.sessionManager = { getSessionId: () => 'another' };
  await f.host.start({}, f.ctx);
  const next = await f.status();
  assert.notEqual(next.grant, first.grant);
  assert.deepEqual(next.workers, []);
  await assert.rejects(f.ask({ ...seat('seat'), grant: first.grant }), /Stale/);
  assert.equal((await f.ask({ model: neon, thinking: 'xhigh', role: 'secondOpinion', question: 'Any gap?' })).role, 'secondOpinion');
  assert.equal(confirm.mock.callCount(), 0);
  assert.equal(f.sent.length, 2);
});

review('no automatic activation on legacy, manual, invalid, explicit-only or untrusted input', async t => {
  for (const mode of ['legacy', 'manual', 'invalid', 'explicit', 'disabled', 'untrusted', 'headless', 'rpc', 'noScope', 'wrongMain']) {
    const p = saved(), f = await fixture(t, { readPolicy: () => p });
    if (mode === 'legacy') delete p.reviewAuthorization;
    if (mode === 'manual') p.reviewAuthorization = null;
    if (mode === 'invalid') p.reviewAuthorization.maxConcurrent = 999;
    if (mode === 'explicit') p.models.forEach(m => m.activation = 'explicit');
    if (mode === 'disabled') {
      p.models[0].activation = 'disabled';
      p.models[1].roles = ['main'];
    }
    if (mode === 'untrusted') f.ctx.isProjectTrusted = () => false;
    if (mode === 'headless') f.ctx.hasUI = false;
    if (mode === 'rpc') f.ctx.mode = 'rpc';
    if (mode === 'noScope') f.ctx.scopedModels = [];
    if (mode === 'wrongMain') f.ctx.model = f.model(deep);
    const confirm = t.mock.method(f.ctx.ui, 'confirm');
    await f.host.start({}, f.ctx);
    assert.equal((await f.status()).enabled, false, mode);
    assert.equal(confirm.mock.callCount(), 0);
    assert.equal(f.sent.length, 0);
  }
});

review('save activates a matching revision; disable and stop during startup win over automatic activation', async t => {
  const p = saved(), f = await fixture(t, { readPolicy: () => p });
  p.reviewAuthorization = null;
  await f.host.start({}, f.ctx);
  assert.equal((await f.status()).enabled, false);
  p.revision = '2'; p.reviewAuthorization = limits;
  await f.host.policyChanged({ version: 1, revision: 'stale' });
  assert.equal((await f.status()).enabled, false);
  await f.host.policyChanged({ version: 1, revision: '2' });
  assert.equal((await f.status()).enabled, true);
  const previous = await f.args(seat('before'));
  p.revision = '3'; p.reviewAuthorization = null;
  await f.host.policyChanged({ version: 1, revision: '3' });
  await assert.rejects(f.invoke('assign', previous));
  assert.equal((await f.status()).enabled, false);
  p.revision = '4'; p.reviewAuthorization = limits;
  const starting = f.host.policyChanged({ version: 1, revision: '4' });
  await f.control('disable');
  await starting;
  p.revision = '5';
  await f.host.policyChanged({ version: 1, revision: '5' });
  assert.equal((await f.status()).enabled, false);
  assert.equal(f.sent.length, 0);
});

review('four overlapping seats use one round; a fifth active seat and third sequential round cannot start', async t => {
  const p = saved(), f = await fixture(t, { readPolicy: () => p });
  await f.host.start({}, f.ctx);
  const release = Promise.withResolvers(), entered = Promise.withResolvers();
  f.state.respond = async () => {
    const { body } = f.sent.at(-1);
    if (f.sent.length === 4) entered.resolve();
    await release.promise;
    return response(body, 'READY_FOR_REVIEW: independent');
  };
  const group = Promise.all(Array.from({ length: 4 }, (_, i) => f.ask(seat('seat' + i))));
  try {
    await Promise.race([entered.promise, group]);
    await assert.rejects(f.ask(seat('five')), /parallel limit/);
  } finally { release.resolve(); }
  assert.equal((await group).length, 4);
  assert.equal((await f.status()).reviewAuthorization.councilRoundsUsed, 1);
  await f.ask(seat('next'));
  await f.control('refresh');
  await assert.rejects(f.ask({ ...seat('extra'), task: 'renamed' }), /round limit/);
  assert.equal(f.sent.length, 5);
  assert.equal((await f.status()).requestBudget.used, 5);
  f.host.input({ source: 'interactive' }, f.ctx);
  await f.ask(seat('later'));
  assert.equal((await f.status()).requestBudget.used, 1);
});

review('only a fresh interactive task resets the shared window, never model caps or manual grants', async t => {
  const p = saved(), f = await fixture(t, { readPolicy: () => p });
  p.reviewAuthorization.maxRequestsPerTask = 1;
  p.models[0].maxRequests = 1;
  await f.host.start({}, f.ctx);
  await f.ask({ thinking: 'high' });
  for (const interaction of [{ source: 'extension' }, { source: 'rpc' }, { source: 'interactive', streamingBehavior: 'steer' }]) {
    f.host.input(interaction, f.ctx);
    assert.equal((await f.status()).availability, 'exhausted');
  }
  await assert.rejects(f.ask({ ...seat('s'), task: 'renamed' }), /limit/);
  f.host.input({ source: 'interactive' }, f.ctx);
  assert.deepEqual((await f.status()).routes.map(r => r.model), [neon]);
  await assert.rejects(f.ask(seat('s')), /limit/);
  await f.control('disable');
  await f.control('enable --max-requests 1');
  await f.ask({ thinking: 'high' });
  f.host.input({ source: 'interactive' }, f.ctx);
  assert.equal((await f.status()).availability, 'exhausted');
  assert.equal(f.sent.length, 2);
});

const gdp = await import('gdp-wired').catch(e => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; });
test('GDP: standing authorization requires trusted current policy; task, parallel and round caps bind', {
  tags: ['gdp-automatic-reviews'], skip: sdk && gdp ? false : 'HOLD: Pi SDK and GDP-wired required',
}, async t => {
  const { rule, bool, nat, oneOf, all, any, when, auditRule, boundsOf, replayRefutation } = gdp;
  const jobs = [];
  function check(r, laws, trace, broken) {
    const encoded = trace.map(e => r.encodeInput(e, {}));
    assert.equal(encoded.some((_, i) => replayRefutation(r, [], laws, {}, encoded.slice(0, i + 1), 20)), broken);
    if (broken) return;
    assert(auditRule(r, [], { stepLaws: laws }).clean);
    jobs.push({ id: r.machine.name, method: 'proveSteps', args: [r, [], laws, { from: 'any' }], witness: { trace } });
    const vm = r.interpreter();
    let state = vm.init({});
    return input => r.decode(state = vm.step({}, state, r.encodeInput(input, {})));
  }

  // Each save is a new revision. Compare every transition to a real, offline host.
  const event = (kind, patch) => ({ kind, automatic: true, trusted: true, scoped: true, ...patch });
  const changes = [event('start', { automatic: false }), event('save'), event('disable'), event('save'),
    event('start', { trusted: false }), event('start', { scoped: false }), event('start'), event('save', { automatic: false })];
  for (const bug of ['legitimate', 'forget-disable', 'preferences-only']) {
    const r = rule('standing-' + bug).inputs({ kind: oneOf('start', 'save', 'disable'), automatic: bool, trusted: bool, scoped: bool })
      .state({ listening: bool.from(false), enabled: bool.from(false) }).step(x => {
        const listening = any(x.kind.is('start'), all(x.kind.is('save'), bug === 'forget-disable' ? x.kind.is('save') : x.listening));
        return { listening, enabled: all(listening, x.trusted, x.scoped, ...(bug === 'preferences-only' ? [] : [x.automatic])) };
      });
    const laws = [
      r.stepLaw('disable persists until next start', (x, y) => all(y.listening.not(), y.enabled.not()),
        x => any(x.kind.is('disable'), all(x.kind.is('save'), x.listening.not()))),
      r.stepLaw('never active outside saved authority', (x, y) => y.enabled.implies(all(x.automatic, x.trusted, x.scoped))),
      r.stepLaw('valid policy activates without another prompt', (x, y) => all(y.listening, y.enabled),
        x => all(x.automatic, x.trusted, x.scoped, any(x.kind.is('start'), all(x.kind.is('save'), x.listening)))),
    ];
    const predict = check(r, laws, changes, bug !== 'legitimate');
    if (!predict) continue;
    const p = saved(), f = await fixture(t, { readPolicy: () => p });
    const scope = f.ctx.scopedModels;
    for (const [i, x] of changes.entries()) {
      p.revision = 'v' + i;
      p.reviewAuthorization = x.automatic ? limits : null;
      f.ctx.isProjectTrusted = () => x.trusted;
      f.ctx.scopedModels = x.scoped ? scope : [];
      if (x.kind === 'start') await f.host.start({}, f.ctx);
      if (x.kind === 'disable') await f.control('disable');
      if (x.kind === 'save') await f.host.policyChanged({ version: 1, revision: p.revision });
      assert.equal((await f.status()).enabled, predict(x).enabled);
    }
  }

  // A council event here opens a separate wave. Simultaneous seats are tested above.
  const attempt = (kind = 'worker', active = 0) => ({ kind, active });
  const trace = [attempt('worker', 4), attempt('council'), attempt('council'), attempt('council'),
    ...Array.from({ length: 14 }, () => attempt()), attempt('reset'), attempt('council')];
  for (const bug of ['legitimate', 'extra-round', 'extra-call']) {
    const r = rule('review-window-' + bug).inputs({ kind: oneOf('worker', 'council', 'reset'), active: nat })
      .state({ used: 0, rounds: 0, send: bool.from(false) }).step(x => {
        const reset = x.kind.is('reset'), council = x.kind.is('council');
        const send = all(reset.not(), x.active.lt(4), x.used.lt(bug === 'extra-call' ? 16 : 15),
          any(council.not(), x.rounds.lt(bug === 'extra-round' ? 3 : 2)));
        return { send, used: when(reset, 0, when(send, x.used.plus(1), x.used)),
          rounds: when(reset, 0, when(all(send, council), x.rounds.plus(1), x.rounds)) };
      });
    const laws = [
      r.stepLaw('new human window', (x, y) => all(y.send.not(), y.used.eq(0), y.rounds.eq(0)), x => x.kind.is('reset')),
      r.stepLaw('all ceilings apply', (x, y) => all(y.send.not(), y.used.eq(x.used), y.rounds.eq(x.rounds)), x =>
        all(x.kind.is('reset').not(), any(x.active.atLeast(4), x.used.atLeast(15), all(x.kind.is('council'), x.rounds.atLeast(2))))),
      r.stepLaw('exact charge', (x, y) => all(y.send, y.used.eq(x.used.plus(1)),
        y.rounds.eq(when(x.kind.is('council'), x.rounds.plus(1), x.rounds))), x =>
        all(x.active.lt(4), x.used.lt(15), any(x.kind.is('worker'), all(x.kind.is('council'), x.rounds.lt(2))))),
    ];
    const predict = check(r, laws, trace, bug !== 'legitimate');
    if (!predict) continue;
    const upper = boundsOf(r, x => x.rounds, { direction: 'upper', maxConst: 2, witnessDepth: 2 }).upper;
    assert(upper?.checked && upper.proven && upper.text === '2');
    const budget = requestBudget([], undefined, limits);
    for (const x of trace) {
      const expected = predict(x);
      const pool = new Map(Array.from({ length: x.active }, (_, i) => [i, { active: true }]));
      if (x.kind === 'reset') budget.newTask();
      else if (x.active >= 4 || (x.kind === 'council' && budget.rounds === 2)) assert.throws(() => budget.check(x.kind, pool));
      else {
        budget.check(x.kind, pool);
        const seat = budget.claim(x.kind);
        assert.equal(budget.consume(deep, null, seat), expected.send);
        budget.finish(seat);
      }
      assert.equal(budget.snapshot().used, expected.used);
      assert.equal(budget.rounds, expected.rounds);
    }
  }
  const plan = { operation: 'automatic-reviews', revision: 'review-authorization-v1', engineering: true,
    contract: 'Trusted TUI grants on saved policy only; enforce 4 parallel, 15 attempts, 2 rounds', proofs: jobs.map(proofSpec) };
  const receipt = await runProofs(JSON.stringify(plan), jobs);
  t.diagnostic(JSON.stringify(receipt));
  assert.equal(receipt.status, 'PROVEN');
});
