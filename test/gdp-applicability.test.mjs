import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate, proofSpec, runProofs } from '../pi/decision.mjs';

const sdk = await import('gdp-wired').catch(e => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; });
const skip = sdk ? false : 'HOLD: local GDP-wired required';
const target = { operation: 'use', contract: 'permits', revision: 'r1' };
const check = { rid: 'balance', id: 'first', source: 'consumer' };
const plan = (jobs, expected = '1') => ({ ...target, mode: 'local', engineering: true, proofs: jobs.map(proofSpec),
  requirements: ['balance'], checks: [{ ...check, expected }] });
const prove = (...jobs) => runProofs(JSON.stringify(plan(jobs)), jobs);
const job = (rule, steps, witness) => ({ id: 'use', method: 'proveSteps', args: [rule, [], steps], witness });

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
