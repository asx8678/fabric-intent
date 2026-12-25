import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate, guarded, hasText, isThenable, ownsClaim } from '../pi/decision.mjs';

const target = { operation: 'export', contract: 'march', revision: '1' };
const check = { rid: 'orders', id: 'csv', source: 'file' };
const plan = { ...target, mode: 'local', requirements: ['orders'], checks: [{ ...check, expected: '42' }] };
const row = { ...target, ...check, ref: 'a', status: 'observed', actual: '42' };

test('independent observations must be complete and distinct before a mismatch is decisive', { tags: ['decision'] }, () => {
  const both = { ...plan, checks: [...plan.checks, { ...plan.checks[0], id: 'report' }] };
  const report = { ...row, id: 'report', ref: 'b' };
  const wrong = { ...row, actual: '41' };
  assert.equal(evaluate(both, [report, row]), 'ACCEPT');
  assert.equal(evaluate(both, [wrong, report]), 'REVISE');
  assert.equal(evaluate(both, [wrong, { ...report, status: 'pending' }]), 'HOLD');
  assert.equal(evaluate(both, [row, { ...report, ref: row.ref }]), 'HOLD');
});

test('a changed March cutoff requires current, separate report and CSV observations', () => {
  // 2025-04-01T03:30Z is still March in New York, but not in UTC.
  const utc = { ...plan, contract: 'march-utc', revision: '2', requirements: ['csv', 'report'],
    checks: ['csv', 'report'].map(id => ({ rid: id, id, source: id, expected: 'exclude O17' })) };
  const [csv, report] = utc.checks.map(({ rid, id, source }) => ({ ...row, rid, id, source,
    contract: utc.contract, revision: utc.revision, ref: `r2-${id}`, actual: 'exclude O17' }));
  assert.equal(evaluate(utc, [csv, { ...report, contract: 'march-ny' }]), 'HOLD');
  assert.equal(evaluate(utc, [csv, { ...report, revision: '1' }]), 'HOLD');
  assert.equal(evaluate(utc, [csv]), 'HOLD');
  assert.equal(evaluate({ ...utc, checks: utc.checks.slice(0, 1) }, [csv]), 'HOLD');
  assert.equal(evaluate(utc, [csv, report].map(r => ({ ...r, actual: 'include O17' }))), 'REVISE');
  assert.equal(evaluate(utc, [csv, report]), 'ACCEPT');
});

test('text must contain something besides whitespace, control and format characters', () => {
  for (const value of [null, 42, '', ' \t\u0000\u200b']) assert.equal(hasText(value), false);
  assert.equal(hasText('ok\u0000'), true);
});

test('only objects or functions with a callable then are thenables', () => {
  for (const value of [null, 'then', () => {}, { then: 1 }]) assert.equal(isThenable(value), false);
  assert.equal(isThenable({ then() {} }), true);
  assert.equal(isThenable(Object.assign(() => {}, { then() {} })), true);
});

test('ownsClaim requires a complete, matching claim and nonempty expected identities', () => {
  const key = 'fi/operations/export';
  const value = { contract: 'march', revision: '1', state: 'claimed', owner: 'writer' };
  const claim = { key, version: 2, value };
  const owns = entry => ownsClaim(entry, key, target, 'writer');
  assert.equal(owns(claim), true);
  for (const entry of [null, {}, { ...claim, value: null }, { ...claim, key: 'other' }]) {
    assert.equal(owns(entry), false);
  }
  for (const version of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(owns({ ...claim, version }), false);
  }
  for (const field of ['state', 'owner', 'contract', 'revision']) {
    assert.equal(owns({ ...claim, value: { ...value, [field]: 'other' } }), false, field);
  }
  assert.equal(ownsClaim(claim, key, null, 'writer'), false);
  assert.equal(ownsClaim({ ...claim, value: null }, key, {}, 'writer'), false);
  for (const missing of [undefined, null, '', ' \u200b']) {
    assert.equal(ownsClaim({ ...claim, key: missing }, missing, target, 'writer'), false);
    assert.equal(ownsClaim({ ...claim, value: { ...value, owner: missing } }, key, target, missing), false);
    for (const field of ['contract', 'revision']) {
      const incomplete = { ...claim, value: { ...value, [field]: missing } };
      assert.equal(ownsClaim(incomplete, key, { ...target, [field]: missing }, 'writer'), false);
    }
  }
});

function assertOutcome(result, status, effect, reason) {
  assert.equal(result.action, 'dispatch');
  assert.equal(result.status, status);
  assert.equal(result.effect, effect);
  assert.equal(result.reconcileRequired, effect === 'unknown');
  if (reason !== undefined) assert.equal(result.reason, reason);
}

test('malformed plans fail before binding selection, inspection or live authorization', async () => {
  const calls = [];
  const io = {
    inspect: () => calls.push('inspect'), current: () => calls.push('current'),
    dispatch: () => calls.push('dispatch'),
  };
  const invalidShared = JSON.stringify({ ...plan, mode: 'shared', checks: [] });
  for (const pin of [null, '{', 'null', '{}', invalidShared, JSON.stringify({ ...plan, mode: 'bogus' })]) {
    assertOutcome(await guarded(pin, io), 'HOLD', 'not_started', 'invalid pin');
  }
  const invalid = [
    { operation: ' ' }, { contract: null }, { revision: 1 }, { mode: 'bogus' },
    { requirements: [] }, { requirements: Array(1) }, { requirements: ['orders', 'orders'] },
    { requirements: ['orders', 'uncovered'] }, { checks: null }, { checks: [] }, { checks: Array(1) },
    { checks: [plan.checks[0], plan.checks[0]] },
    ...[{ rid: 'unknown' }, { id: '' }, { source: null }, { expected: ' ' }].map(fields =>
      ({ checks: [{ ...plan.checks[0], ...fields }] })),
  ];
  for (const fields of invalid) {
    const bad = { ...plan, ...fields };
    const pin = JSON.stringify(bad);
    assert.equal(evaluate(bad, bad.checks?.map(() => row) ?? []), 'HOLD', pin);
    assertOutcome(await guarded(pin, io), 'HOLD', 'not_started', 'invalid pin');
    assertOutcome(await guarded(pin, {}), 'HOLD', 'not_started', 'invalid pin');
  }
  assert.deepEqual(calls, []);
});

test('observations must be dense, complete, distinct and bound to the plan', () => {
  for (const rows of [null, [], Array(1), [null]]) assert.equal(evaluate(plan, rows), 'HOLD');
  for (const field of ['operation', 'contract', 'revision', 'rid', 'source', 'id', 'status']) {
    assert.equal(evaluate(plan, [{ ...row, [field]: 'other' }]), 'HOLD', field);
  }
  for (const field of ['ref', 'actual']) {
    assert.equal(evaluate(plan, [{ ...row, [field]: '\u200b' }]), 'HOLD', field);
  }
  const both = { ...plan, checks: [...plan.checks, { ...plan.checks[0], id: 'report' }] };
  assert.equal(evaluate(both, [row, { ...row, ref: 'b' }]), 'HOLD');
});

function fixture(mode, version = 1) {
  const pin = JSON.stringify({ ...plan, mode });
  const live = { pin, rows: [row], authorized: true, coordinate: true, prior: 'clear' };
  let entry = { key: 'fi/operations/export', version, value: { contract: 'march', revision: '1', state: 'open' } };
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
  test(`${mode}: inspection and live verdicts at every resource boundary`, async () => {
    const verdicts = ['ACCEPT', 'REVISE', 'HOLD'];
    // Columns: current() accepts, disagrees, or has incomplete evidence.
    const matrix = [
      [undefined, ['ACCEPT', 'REVISE', 'HOLD']],
      ['ACCEPT',  ['ACCEPT', 'REVISE', 'HOLD']],
      ['REVISE',  ['HOLD',   'REVISE', 'HOLD']],
      ['HOLD',    ['HOLD',   'HOLD',   'HOLD']],
    ];
    for (const stop of expected.keys()) {
      for (const [inspection, outcomes] of matrix) {
        for (const [column, current] of verdicts.entries()) {
          const { pin, io, live, calls } = fixture(mode);
          function snapshot(verdict) {
            if (calls.length !== stop || verdict === 'ACCEPT') return { ...live };
            return { ...live, rows: verdict === 'HOLD' ? [] : [{ ...row, actual: '41' }] };
          }
          if (inspection) io.inspect = async () => snapshot(inspection);
          io.current = () => snapshot(current);
          const result = await guarded(pin, io);
          const verdict = outcomes[column];
          const proceed = verdict === 'ACCEPT';
          assert.deepEqual(calls, proceed ? expected : expected.slice(0, stop),
            `boundary ${stop}, inspect=${inspection}, current=${current}`);
          if (proceed) assertOutcome(result, 'ACCEPT', 'committed');
          else if (stop >= 2) assertOutcome(result, 'HOLD', 'unknown', 'claim written; reconcile');
          else assertOutcome(result, verdict, 'not_started');
        }
      }
    }
  });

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
  io.current = async () => { throw new Error('async failure'); };
  assertOutcome(await guarded(pin, io), 'HOLD', 'not_started');
  await new Promise(resolve => setImmediate(resolve)); // node:test reports any unhandled rejection.
  assert.deepEqual(calls, []);
});

test('invalid bindings and shared coordination never reach a resource', async () => {
  const { pin, io, calls } = fixture('shared');
  for (const [fields, reason] of [
    [{ dispatchIfCurrent: null }, 'missing binding'], [{ current: null }, 'missing synchronous authority'],
    [{ inspect: true }, 'invalid inspection binding'], [{ attempt: '' }, 'coordination'],
    [{ store: {} }, 'coordination'],
  ]) {
    assertOutcome(await guarded(pin, { ...io, ...fields }), 'HOLD', 'not_started', reason);
  }
  const unsafe = JSON.stringify({ ...plan, mode: 'shared', operation: 'not/an/id' });
  assertOutcome(await guarded(unsafe, io), 'HOLD', 'not_started', 'coordination');
  assert.deepEqual(calls, []);
});

test('only open versions with a safe successor can start a claim', async () => {
  for (const version of [0, 1.5, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1]) {
    const { pin, io, calls } = fixture('shared', version);
    const result = await guarded(pin, io);
    assert.deepEqual(calls, ['get']);
    assertOutcome(result, 'HOLD', 'not_started', 'not claimable');
  }
  const { pin, io } = fixture('shared', Number.MAX_SAFE_INTEGER - 1);
  let received;
  io.dispatchIfCurrent = claim => {
    received = claim;
    return { admitted: true, result: { committed: true } };
  };
  assertOutcome(await guarded(pin, io), 'ACCEPT', 'committed');
  assert.deepEqual(received, { ...target, key: 'fi/operations/export', owner: 'writer', version: Number.MAX_SAFE_INTEGER });
});

test('a stale CAS receipt or a changed claim prevents shared dispatch', async () => {
  for (const stage of ['put', 'readback']) {
    for (const field of ['owner', 'version']) {
      const { pin, io, calls } = fixture('shared');
      const method = stage === 'put' ? 'put' : 'get';
      const original = io.store[method];
      io.store[method] = args => {
        const entry = original(args);
        if (entry.value.state === 'open') return entry;
        return field === 'owner' ? { ...entry, value: { ...entry.value, owner: 'other' } }
          : { ...entry, version: stage === 'put' ? 1 : 3 };
      };
      assertOutcome(await guarded(pin, io), 'HOLD', 'unknown');
      assert.deepEqual(calls, stage === 'put' ? ['get', 'put'] : ['get', 'put', 'get']);
    }
  }
});

test('admission and delivery are separate for local and shared dispatch', async () => {
  for (const mode of ['local', 'shared']) {
    for (const reply of [undefined, { committed: false }]) {
      const { pin, io } = fixture(mode);
      io.dispatch = () => reply;
      io.dispatchIfCurrent = () => ({ admitted: true, result: reply });
      assertOutcome(await guarded(pin, io), 'ACCEPT', 'unknown');
    }
  }
  const { pin, io } = fixture('shared');
  io.dispatchIfCurrent = () => ({ admitted: false, result: { committed: true } });
  assertOutcome(await guarded(pin, io), 'HOLD', 'unknown');
});

test('failures require reconciliation only once a write or dispatch has started', async () => {
  const fail = async () => { throw new Error('lost reply'); };
  const local = fixture('local');
  local.io.dispatch = fail;
  assertOutcome(await guarded(local.pin, local.io), 'HOLD', 'unknown', 'dispatch uncertain; reconcile');

  for (const [stage, effect, reason] of [
    ['open', 'not_started', 'inspection or store read failed'],
    ['put', 'unknown', 'claim uncertain; reconcile'],
    ['no receipt', 'unknown', 'claim uncertain; reconcile'],
    ['readback', 'unknown', 'claim written; reconcile'],
    ['dispatch', 'unknown', 'dispatch uncertain; reconcile'],
  ]) {
    const { pin, io, calls } = fixture('shared');
    const get = io.store.get;
    if (stage === 'open') io.store.get = fail;
    if (stage === 'put') io.store.put = fail;
    if (stage === 'no receipt') io.store.put = () => null;
    if (stage === 'readback') io.store.get = () => calls.length ? fail() : get();
    if (stage === 'dispatch') io.dispatchIfCurrent = fail;
    assertOutcome(await guarded(pin, io), 'HOLD', effect, reason);
    assert.ok(!calls.includes('shared'));
  }
});
