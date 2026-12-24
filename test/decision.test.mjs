import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate, guarded } from '../pi/decision.mjs';

const target = { operation: 'export', contract: 'march', revision: '1' };
const check = { rid: 'orders', id: 'csv', source: 'file' };
const plan = { ...target, mode: 'local', requirements: ['orders'], checks: [{ ...check, expected: '42' }] };
const row = { ...target, ...check, ref: 'a', status: 'observed', actual: '42' };

test('independent observations must be complete and distinct before a mismatch is decisive', () => {
  const both = { ...plan, checks: [...plan.checks, { ...plan.checks[0], id: 'report' }] };
  const report = { ...row, id: 'report', ref: 'b' };
  const wrong = { ...row, actual: '41' };
  assert.equal(evaluate(both, [report, row]), 'ACCEPT');
  assert.equal(evaluate(both, [wrong, report]), 'REVISE');
  assert.equal(evaluate(both, [wrong, { ...report, status: 'pending' }]), 'HOLD');
  assert.equal(evaluate(both, [row, { ...report, ref: row.ref }]), 'HOLD');
});

function fixture(mode) {
  const pin = JSON.stringify({ ...plan, mode });
  const live = { pin, rows: [row], authorized: true, coordinate: true, prior: 'clear' };
  let entry = { key: 'fi/operations/export', version: 1, value: { contract: 'march', revision: '1', state: 'open' } };
  const calls = [];
  const io = {
    current: () => ({ ...live }),
    attempt: 'writer',
    store: {
      get() { calls.push('get'); return entry; },
      put({ ifVersion, value }) {
        calls.push('put');
        if (ifVersion !== entry.version) return null;
        entry = { ...entry, version: entry.version + 1, value };
        return entry;
      },
    },
    dispatch() { calls.push('dispatch'); return { committed: true }; },
    dispatchIfCurrent() { calls.push('shared'); return { admitted: true, result: { committed: true } }; },
  };
  return { pin, io, live, calls };
}

for (const [mode, expected] of [['local', ['dispatch']], ['shared', ['get', 'put', 'get', 'shared']]]) {
  for (const inspect of [false, true]) {
    test(`${mode}, inspect=${inspect}: each call starts before the next microtask`, async () => {
      const { pin, io, live, calls } = fixture(mode);
      if (inspect) io.inspect = async () => ({ ...live });
      io.current = () => {
        calls.push('check');
        queueMicrotask(() => calls.push('yield'));
        return { ...live };
      };
      const result = await guarded(pin, io);
      assert.equal(result.effect, 'committed');
      assert.deepEqual(calls, expected.flatMap(call => ['check', call, 'yield']));
    });
  }
  test(`${mode}: revocation during inspection prevents the next call`, async () => {
    for (const stop of expected.keys()) {
      const { pin, io, live, calls } = fixture(mode);
      io.inspect = async () => {
        const snapshot = { ...live };
        if (calls.length === stop) live[mode === 'shared' ? 'coordinate' : 'authorized'] = false;
        return snapshot;
      };
      const result = await guarded(pin, io);
      assert.deepEqual(calls, expected.slice(0, stop));
      assert.equal(result.status, 'HOLD');
      assert.equal(result.reconcileRequired, stop >= 2);
      assert.equal(result.effect, stop >= 2 ? 'unknown' : 'not_started');
    }
  });
}

test('a stale mismatch or asynchronous current() cannot authorize dispatch', async () => {
  const { pin, io, live, calls } = fixture('local');
  io.inspect = async () => ({ ...live, rows: [{ ...row, actual: '41' }] });
  assert.equal((await guarded(pin, io)).status, 'HOLD');
  delete io.inspect;
  io.current = async () => live;
  assert.equal((await guarded(pin, io)).status, 'HOLD');
  assert.deepEqual(calls, []);
});

test('an uncertain claim or dispatch needs reconciliation', async () => {
  for (const mode of ['local', 'shared']) {
    const { pin, io, calls } = fixture(mode);
    io.store.put = () => null;
    io.dispatch = async () => { throw new Error('lost reply'); };
    const result = await guarded(pin, io);
    assert.equal(result.status, 'HOLD');
    assert.equal(result.effect, 'unknown');
    assert.equal(result.reconcileRequired, true);
    assert.ok(!calls.includes('shared'));
  }
});
