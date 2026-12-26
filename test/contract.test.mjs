import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, guarded, proofSpec, runProofs } from '../pi/decision.mjs';
import { freezeBaseline, checkOracle } from '../skills/fabric-intent/pi/baseline.mjs';

const sdk = await import('gdp-wired').catch(e => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; });
const skip = sdk ? false : 'HOLD: local GDP-wired required';

test('baseline integrity is required even when the suite passes and the proof is current', {
  tags: ['gdp-baseline'], skip,
}, async t => {
  const { rule, bool } = sdk;
  const root = process.cwd(), baseline = freezeBaseline(root, { tests: ['test/contract.test.mjs'] });
  const target = { operation: 'refactor', contract: 'preserve', revision: 'r1' };
  const suite = { id: 'suite', rid: 'behavior', source: 'runner', expected: 'passed' };
  const row = { ...suite, ...target, status: 'observed', actual: 'passed', ref: 'suite-1' };
  const trace = [{ intact: true, passed: true }, { intact: true, passed: false }, { intact: false, passed: true }];
  for (const enforce of [true, false]) {
    const r = rule('baseline').inputs({ intact: bool, passed: bool })
      .state({ accept: bool.from(false), revise: bool.from(false) })
      .step(x => ({ accept: enforce ? x.intact.and(x.passed) : x.passed, revise: x.intact.and(x.passed.not()) }));
    const steps = [
      r.stepLaw('hold if compromised', (_, y) => y.accept.not().and(y.revise.not()), x => x.intact.not()),
      r.stepLaw('pass', (_, y) => y.accept.and(y.revise.not()), x => x.intact.and(x.passed)),
      r.stepLaw('regression', (_, y) => y.revise.and(y.accept.not()), x => x.intact.and(x.passed.not())),
    ];
    const jobs = [{ id: 'integrity', method: 'proveSteps', args: [r, [], steps], witness: { trace } }];
    const plan = { ...target, mode: 'local', engineering: true, proofs: jobs.map(proofSpec),
      requirements: [suite.rid, baseline.rid], checks: [suite, baseline] };
    const receipt = await runProofs(JSON.stringify(plan), jobs);
    t.diagnostic(JSON.stringify(receipt.telemetry));
    // Unlike the host witness, the independent machine replay takes encoded inputs.
    const requests = trace.map(input => r.encodeInput(input, {}));
    assert.equal(sdk.replayRefutation(r, [], steps, {}, requests, requests.length, steps[0]), !enforce);
    if (!enforce) {
      assert.equal(receipt.code, 'refuted');
      continue;
    }
    assert.equal(receipt.status, 'PROVEN');
    const live = checkOracle(root, baseline, plan);
    assert.equal(evaluate(plan, [row, live], receipt), 'ACCEPT');
    assert.equal(evaluate(plan, [{ ...row, actual: 'failed' }, live], receipt), 'REVISE');
    assert.equal(evaluate(plan, [row], receipt), 'HOLD');
    assert.equal(evaluate(plan, [row, checkOracle(root + '-other', baseline, plan)], receipt), 'HOLD');
    assert.equal(evaluate(plan, [row, checkOracle(root, structuredClone(baseline), plan)], receipt), 'HOLD');
    const other = freezeBaseline(root, { tests: ['test/contract.test.mjs'] });
    assert.equal(evaluate(plan, [row, checkOracle(root, other, plan)], receipt), 'HOLD');
  }
});

// Both callers can observe a clear snapshot. Only the accepting service sees the race.
test('the repeat delivery case distinguishes progress from atomic admission', {
  tags: ['admission'], skip,
}, async () => {
  const { rule, proveSteps, replayRefutation } = sdk;
  const target = { operation: 'publish', contract: 'at-most-once', revision: 'r1' };
  const checks = ['initial', 'retry'].map(id => ({ rid: 'delivery', id, source: 'store', expected: '1' }));
  for (const atomic of [true, false]) {
    const r = rule(atomic ? 'atomic' : 'unprotected').state({ writes: 0 })
      .step(x => ({ writes: atomic ? 1 : x.writes.plus(1) }));
    const weak = r.stepLaw('made_progress', (_, y) => y.writes.gt(0));
    const exact = r.stepLaw('one_effect', (_, y) => y.writes.eq(1));
    const opts = { from: 'any' };
    const jobs = [{ id: 'delivery', method: 'proveSteps', args: [r, [], [exact], opts] }];
    const plan = { ...target, mode: 'local', requirements: ['delivery'], checks, engineering: true,
      proofs: jobs.map(proofSpec) };
    const pin = JSON.stringify(plan);
    const proof = await runProofs(pin, jobs);
    assert.equal(proof.status, atomic ? 'PROVEN' : 'HOLD');
    const weaker = proveSteps(r, [], [weak], opts);
    assert(weaker.proven && weaker.checked && !weaker.assumes);
    assert.equal(replayRefutation(r, [], [exact], {}, [{}, {}], 2), !atomic);

    // Independent fake store. The action records a write and returns its durable result.
    const ids = new Set(), observations = [];
    let writes = 0;
    function dispatch(id) {
      if (!atomic || !ids.has(id)) { ids.add(id); writes++; }
      observations.push(String(writes));
      return { committed: true };
    }
    // Exercise both implementations before evaluating the resulting observations.
    // This disposable service uses a plain eligibility check, never the engineering verdict.
    const ready = { ...target, mode: 'local', requirements: ['ready'],
      checks: [{ rid: 'ready', id: 'r', source: 'fixture', expected: 'yes' }] };
    const key = JSON.stringify(ready);
    const rows = [{ ...target, ...ready.checks[0], ref: 'ready', status: 'observed', actual: 'yes' }];
    const io = { current: () => ({ pin: key, authorized: true, prior: 'clear', rows }), dispatch };
    const calls = await Promise.all([guarded(key, io), guarded(key, io)]);
    assert(calls.every(c => c.effect === 'committed'));
    assert.deepEqual(observations, atomic ? ['1', '1'] : ['1', '2']);
    const seen = checks.map((c, i) => ({ ...target, ...c, ref: c.id, status: 'observed', actual: observations[i] }));
    assert.equal(evaluate(plan, seen.slice(0, 1), proof), 'HOLD');
    assert.equal(evaluate(plan, seen, proof), atomic ? 'ACCEPT' : 'HOLD');
  }
});

test('migration in both directions can preserve state while dropping a transition', {
  tags: ['migration'], skip,
}, () => {
  const { rule, proveMigration, proveSteps, replayRefutation } = sdk;
  const [old, replacement] = ['delivered', 'sent'].map((key, i) => {
    const r = rule(key).state({ [key]: 0 }).step(x => ({ [key]: i ? x[key] : x[key].plus(1) }));
    return { key, r, laws: [r.law('nonnegative', x => x[key].atLeast(0))],
      steps: [r.stepLaw('deliver', (x, y) => y[key].eq(x[key].plus(1)))] };
  });
  for (const [a, b] of [[old, replacement], [replacement, old]]) {
    const mapping = proveMigration(a.r, b.r, {
      v1Laws: a.laws, v2Laws: b.laws,
      migrate: x => ({ [b.key]: x[a.key] }), preserves: (x, y) => x[a.key].eq(y[b.key]),
    });
    assert(mapping.proven && mapping.checked);
    const step = proveSteps(a.r, a.laws, a.steps, { from: 'any' });
    if (a === old) assert(step.checked && step.proven && !step.assumes);
    else assert(!step.proven && replayRefutation(a.r, a.laws, a.steps, {}, [{}], 1));
  }
});

test('binding both writers to the same storage field exposes interference', {
  tags: ['aliases'], skip,
}, () => {
  const owner = sdk.rule('owner').state({ count: 0 }).step(x => ({ count: x.count }));
  const writer = sdk.rule('writer').state({ used: 0 }).step(x => ({ used: x.used.plus(1) }));
  for (const shared of [false, true]) {
    const result = sdk.checkConflicts([
      { rule: owner, laws: [owner.law('cap', x => x.count.atMost(1))] },
      { rule: writer, bindings: shared ? { used: 'count' } : {} },
    ]);
    assert.equal(result.interferenceConflicts.length, Number(shared));
    assert.equal(result.provenConflictFree, !shared);
    if (!shared) assert(result.checked);
  }
});
