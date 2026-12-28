import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate, proofSpec, runProofs } from '../pi/decision.mjs';
import { validProofs } from '../skills/fabric-intent/pi/gdp.mjs';

const sdk = await import('gdp-wired').catch(e => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; });
const skip = sdk ? false : 'HOLD: local GDP-wired required';
const target = { operation: 'use', contract: 'permits', revision: 'r1' };
const check = { rid: 'balance', id: 'first', source: 'consumer' };
const plan = (jobs, expected = '1') => ({ ...target, mode: 'local', engineering: true, proofs: jobs.map(proofSpec),
  requirements: ['balance'], checks: [{ ...check, expected }] });
const prove = (...jobs) => runProofs(JSON.stringify(plan(jobs)), jobs);
const job = (rule, steps, witness) => ({ id: 'use', method: 'proveSteps', args: [rule, [], steps], witness });

test('GDP: point writes and per-key updates remain pinned across repeated compilation', {
  tags: ['gdp-map-updates'], skip,
}, async () => {
  const writes = (value, useInput) => {
    const r = sdk.rule('writes').inputs({ n: sdk.nat }).maps({ A: 0, B: 0 })
      .step(({ n, A, B }) => ({ A: A.set(n, value), B: B.each(k => B.at(useInput ? n : k)) }));
    const bound = r.law('bound', x => x.A.at(0).atMost(1).and(x.B.at(0).eq(0)));
    return { id: 'writes', method: 'proveRule', args: [r, [bound]] };
  };
  const good = writes(1, false), pin = JSON.stringify(plan([good]));
  const result = await runProofs(pin, [good]);
  assert.equal(result.status, 'PROVEN', result.reason);
  assert.equal(result.telemetry.runs, 1);
  assert.equal(JSON.stringify(plan([writes(1, false)])), pin);
  for (const changed of [writes(2, false), writes(1, true)]) {
    const stale = await runProofs(pin, [changed], result);
    assert.equal(stale.code, 'stale');
    assert.equal(stale.telemetry.runs, 0);
  }
});

test('GDP: quantified decisions reach the prover and still reject changed premises and duplicate laws', {
  tags: ['gdp-binding'], skip,
}, async () => {
  const decision = (id, broken = false) => ({ id, method: 'proveDecision', args: [
    sdk.rule('keys').inputs({ n: sdk.nat }).decide(id, x => broken ? x.n.lt(2) : x.n.eq(0),
      x => sdk.everyKey(k => k.atLeast(x.n))),
  ] });
  const good = decision('lower'), bad = decision('lower', true);
  const pin = JSON.stringify(plan([good]));
  const receipt = await runProofs(pin, [good]);
  assert.equal(receipt.status, 'PROVEN', receipt.reason);
  assert.equal(receipt.telemetry.runs, 1);
  assert.equal(JSON.stringify(plan([decision('lower')])), pin);
  assert.equal((await runProofs(pin, [bad], receipt)).code, 'stale');
  const fault = await prove(bad);
  assert.equal(fault.code, 'refuted');
  assert.equal(fault.telemetry.runs, 1);
  assert.equal(sdk.proveDecision(bad.args[0]).witness.n, 1);
  const duplicate = await prove(good, decision('renamed'));
  assert.equal(duplicate.code, 'invalid_plan');
  assert.equal(duplicate.telemetry.runs, 0);

  const spec = proofSpec(good);
  for (const invalid of [{ flags: [] }, { state: 0 }, { flags: false }]) {
    const parts = JSON.parse(spec.statement);
    Object.assign(parts[0].step, invalid);
    assert(!validProofs([{ ...spec, statement: JSON.stringify(parts) }]));
  }
  const parts = JSON.parse(spec.statement);
  delete parts[4][1].then;
  assert(!validProofs([{ ...spec, statement: JSON.stringify(parts) }]));
});

test('GDP: normalizing bound keys preserves key order, free variables and proof options', {
  tags: ['gdp-binding'], skip,
}, async () => {
  const make = (then, options) => {
    const d = sdk.rule('pairs').inputs({ n: sdk.nat, m: sdk.nat }).decide('order', x => x.n.eq(0), then);
    return { id: 'order', method: 'proveDecision', args: options ? [d, options] : [d] };
  };
  const ordered = () => sdk.everyKey((a, b) => a.lt(b).implies(b.atLeast(a)));
  const pair = make(ordered);
  const original = proofSpec(pair);
  assert.equal((await prove(pair)).status, 'PROVEN');
  assert.deepEqual(proofSpec(make(ordered)), original);
  assert.notDeepEqual(proofSpec(make(() => sdk.everyKey((a, b) => a.lt(b).implies(a.atLeast(b))))), original);
  assert.notDeepEqual(proofSpec(make(x => sdk.everyKey(k => k.atLeast(x.n)))),
    proofSpec(make(x => sdk.everyKey(k => k.atLeast(x.m)))));
  const witnessed = field => proofSpec(make(x => sdk.someKey(k => k.atLeast(x.n), x[field])));
  assert.deepEqual(witnessed('n'), witnessed('n'));
  assert.notDeepEqual(witnessed('n'), witnessed('m'));
  assert.notDeepEqual(proofSpec(make(ordered, { ms: 10 })), proofSpec(make(ordered, { ms: 20 })));
  for (const keys of [false, [''], ['duplicate', 'duplicate']]) {
    const parts = JSON.parse(original.statement);
    parts[3].keys = keys;
    assert(!validProofs([{ ...original, statement: JSON.stringify(parts) }]));
  }
});

test('GDP: a step proof needs the entire legal window, including implicit assumptions', {
  tags: ['gdp-applicability'], skip,
}, async () => {
  for (const start of [0, 1, 2]) {
    const r = sdk.rule('permits').state({ left: start }).assume(x => x.left.gt(0))
      .step(x => ({ left: x.left.minus(1) }));
    const one = r.stepLaw('one', (x, y) => x.left.eq(y.left.plus(1)));
    const two = r.stepsLaw('two', 2, (x, y) => x.left.eq(y.left.plus(2)));
    const first = r.stepLaw('allowed', (x, y) => y.left.lt(x.left), x => x.left.gt(0));
    const guarded = r.stepsLaw('guarded', 2, (x, y) => x.left.eq(y.left.plus(2)),
      (x, i) => i === 0 ? x.left.gt(0) : undefined);
    for (const laws of [[one], [two], [first, two], [guarded]]) {
      const required = laws[0] === one ? 1 : 2;
      for (const witness of [undefined, { trace: Array(required).fill({}) }]) {
        const proof = job(r, laws, witness);
        const pinned = plan([proof], String(start - 1));
        const receipt = await runProofs(JSON.stringify(pinned), [proof]);
        const possible = start >= required;
        assert.equal(receipt.status, possible ? 'PROVEN' : 'HOLD', JSON.stringify({ start, laws, witness }));
        assert.equal(receipt.telemetry.runs, Number(possible));
        // Even a plan observing just the first operation cannot accept an inapplicable second step.
        const rows = start ? [{ ...target, ...check, ref: 'count', status: 'observed', actual: String(start - 1) }] : [];
        assert.equal(evaluate(pinned, rows, receipt), possible ? 'ACCEPT' : 'HOLD');
      }
    }
  }
});

test('GDP: supplied traces respect preconditions, guards, length and every request', { skip }, async () => {
  const r = sdk.rule('restored').params({ start: sdk.nat }).pre(x => x.start.atLeast(2))
    .inputs({ take: sdk.nat }).state({ n: 0 }).assume(x => x.take.eq(1))
    .step(x => ({ n: x.n.plus(x.take) }));
  const step = r.stepLaw('one', (x, y) => y.n.eq(x.n.plus(1)));
  const pair = r.stepsLaw('both', 2, (x, y) => y.n.eq(x.n.plus(2)), (x, i) => x.n.eq(i + 1));
  const check = (laws, start, values) => prove(job(r, laws, { params: { start }, trace: values.map(take => ({ take })) }));
  for (const [laws, start, values] of [[[step], 1, [1]], [[step], 2, []], [[step], 2, [1, 0]], [[step, pair], 2, [1, 1]]]) {
    const blocked = await check(laws, start, values);
    assert.equal(blocked.status, 'HOLD');
    assert.equal(blocked.code, values.includes(0) ? 'invalid_witness' : 'trigger_unconfirmed');
    assert.equal(blocked.telemetry.runs, 0);
  }
  assert.equal((await check([step, pair], 2, [1, 1, 1])).status, 'PROVEN');
});

test('GDP: renamed predicates do not multiply coverage and a reachable fault has a safe diagnostic', {
  tags: ['gdp-diagnostics'], skip,
}, async () => {
  const r = sdk.rule('counter').state({ n: 0 }).step(x => ({ n: x.n.plus(1) }));
  const step = (label, by = 1) => r.stepLaw(label, (x, y) => y.n.eq(x.n.plus(by)));
  assert.throws(() => proofSpec(job(r, [step('one'), step('two')])), /Invalid GDP/);
  const first = job(r, [step('increase')]);
  const renamed = { ...job(r, [step('renamed')]), id: 'other' };
  const duplicate = await prove(first, renamed);
  assert.equal(duplicate.code, 'invalid_plan');
  assert.equal(duplicate.telemetry.runs, 0);
  const bad = { ...job(r, [step('private-label', 2)]), id: 'other' };
  const fault = await prove(first, bad);
  assert.equal(fault.status, 'HOLD');
  assert.equal(fault.code, 'refuted');
  assert.equal(fault.telemetry.runs, 2);
  assert.doesNotMatch(fault.reason, /private-label/);
  const pin = JSON.stringify(plan([first]));
  assert.equal((await runProofs(pin, [bad])).code, 'stale');
  assert.equal((await runProofs('not json', [first])).code, 'invalid_plan');

  // A failed induction step at a state outside the initialized trace is not a reachable fault.
  const steady = sdk.rule('steady').state({ n: 0 }).step(x => ({ n: x.n }));
  const restored = job(steady, [steady.stepLaw('zero', (_, y) => y.n.eq(0))]);
  restored.args.push({ from: 'any' });
  assert.equal((await prove(restored)).code, 'inconclusive');
});
