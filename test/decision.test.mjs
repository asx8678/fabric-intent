import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate, guarded, hasText, isThenable, ownsClaim, proofSpec, runProofs } from '../pi/decision.mjs';
import { validProofs } from '../skills/fabric-intent/pi/gdp.mjs';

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
    ...[Array(1), [{}], [{ id: 'proof', method: 'proveRule', subject: 'subject', statement: '[]' }]]
      .map(proofs => ({ engineering: true, proofs })),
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

test('GDP step state and flags must be records before any host observation', { tags: ['gdp-declaration', 'gdp-decision-law'] }, async () => {
  const zero = { op: 'const', value: 0 }, holds = { op: '=', a: { op: 'var', name: 'n' }, b: zero };
  const machine = step => ({ name: 'counter', params: [], inputs: [], state: { n: zero }, maps: { count: 0 }, step });
  const proof = step => ({ id: 'check', method: 'proveRule', subject: 'counter',
    statement: JSON.stringify([machine(step), [{ name: 'zero', holds }]]) });
  const law = { name: 'zero', then: holds };
  const decision = (step, nested = law) => ({ id: 'check', method: 'proveDecision', subject: 'counter',
    statement: JSON.stringify([machine({}), { name: 'zero', hyps: [holds] }, [holds], holds,
      [machine(step), nested]]) });
  const calls = [];
  const io = { inspect: () => calls.push('inspect'), current: () => calls.push('current'),
    dispatch: () => calls.push('dispatch') };
  const reject = async declaration => {
    const pin = JSON.stringify({ ...plan, engineering: true, proofs: [declaration] });
    assertOutcome(await guarded(pin, io), 'HOLD', 'not_started', 'invalid pin');
  };
  const point = { key: zero, value: zero }, each = { each: 'k', value: { op: 'var', name: 'k' } };
  for (const declare of [proof, decision]) {
    for (const step of [{}, { state: {}, flags: {}, maps: {} }, { state: { n: zero }, flags: { ok: holds } },
      { maps: { count: point } }, { maps: { count: each } }])
      assert(validProofs([declare(step)]));
    for (const [field, value] of [['state', zero], ['flags', holds], ['maps', point]]) {
      for (const invalid of [123, false, null, '', [], [value], { invalid: 123 }])
        await reject(declare({ [field]: invalid }));
    }
    for (const count of [null, [], {}, { key: zero }, { value: zero }, { ...point, key: holds },
      { ...point, value: holds }, { ...each, each: ' ' }, { ...each, value: 0 }, { ...each, key: zero }])
      await reject(declare({ maps: { count } }));
  }
  for (const nested of [null, {}, { name: 'zero' }, { ...law, name: '' }, { ...law, then: zero },
    { ...law, when: [zero] }, { ...law, steps: 0 }]) await reject(decision({}, nested));
  assert.deepEqual(calls, []);
});

const identityFields = ['operation', 'contract', 'revision', 'rid', 'source', 'id', 'status'];

test('observations must be dense, complete, distinct and bound to the plan', () => {
  for (const rows of [null, [], Array(1), [null]]) assert.equal(evaluate(plan, rows), 'HOLD');
  for (const field of identityFields) {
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
  test(`${mode}: inspection and live verdicts at every resource boundary`, { tags: [`dispatch-${mode}`] }, async () => {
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

test('a stale CAS receipt or a changed claim prevents shared dispatch', { tags: ['shared-claim'] }, async () => {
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

test('failures require reconciliation only once a write or dispatch has started', { tags: ['reconcile'] }, async () => {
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

test('engineering cannot use an ordinary row, copied verdict or downgraded plan as proof', { tags: ['proof-gate'] }, async () => {
  for (const source of ['gdp-wired', 'GDP-Wired\u200b', 'gdp_wired', 'GDP wired', 'GDP‑wired', 'GDP‐wired', 'GDP–wired']) {
    const labelled = { ...plan, checks: [{ ...plan.checks[0], source }] };
    assert.equal(evaluate(labelled, [{ ...row, source }]), 'HOLD');
  }
  for (const mode of ['local', 'shared']) {
    const { pin, io, calls, live } = fixture(mode);
    io.engineering = true;
    assert.equal((await guarded(pin, io)).status, 'HOLD');
    for (const proofs of [undefined, [], [{}]]) {
      const target = { ...plan, mode, engineering: true, proofs };
      live.pin = JSON.stringify(target);
      live.receipt = { status: 'PROVEN', checked: true, proven: true };
      assert.equal(evaluate(target, live.rows, live.receipt), 'HOLD');
      assert.equal((await guarded(live.pin, io)).status, 'HOLD');
    }
    assert.deepEqual(calls, []);
  }
});

const gdp = await import('gdp-wired').catch(e => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; });
test('GDP witness rejects nested lossy values before serialization without calling getters', {
  tags: ['witness-data'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, () => {
  const r = gdp.rule('literal').state({n:0}).step(x=>({n:x.n.plus(1)}));
  const create = value => proofSpec({id:'exact',method:'proveSteps',args:[r,[],[r.stepLaw('more',(x,y)=>y.n.gt(x.n))]],
    witness:{trace:[{nested:value}]}});
  let reads=0;
  const cycle={}; cycle.self=cycle;
  const taggedArr = Object.assign([1], { extra: 2 });
  for (const value of [1n,NaN,Infinity,-0,Number.MAX_SAFE_INTEGER+1,Number.MIN_SAFE_INTEGER-1,undefined,()=>1,Symbol(),new Date(),
    Array(1),taggedArr,[undefined],{x:undefined},cycle,{[Symbol()]:true},Object.defineProperty({},'hidden',{value:1}),
    {get changing(){reads++;return 1;}},{toJSON(){reads++;return 3;}}]) assert.throws(()=>create(value));
  assert.equal(reads,0);
  const input=Object.assign(Object.create(null),{value:'0.000000001',values:[0,true,null,'✓']});
  const spec=create(input);
  assert.deepEqual(JSON.parse(JSON.stringify(spec)),spec);
  input.value='changed';
  assert.equal(spec.witness.trace[0].nested.value,'0.000000001');
  const d1 = gdp.rule('dup').inputs({ n: gdp.nat }).decide('a', x => x.n.lt(1), x => x.n.eq(0));
  const d2 = gdp.rule('dup').inputs({ n: gdp.nat }).decide('b', x => x.n.lt(1), x => x.n.eq(0));
  assert.equal(validProofs([proofSpec({id:'d1',method:'proveDecision',args:[d1]}),
    proofSpec({id:'d2',method:'proveDecision',args:[d2]})]), false);
  const l = gdp.rule('prog').state({ n: 1 }).step(x => ({ n: x.n.minus(1) }));
  const g1 = l.leadsTo('g1', { from: x => x.n.gt(0), to: x => x.n.eq(0), rank: x => x.n, helpful: () => ({}) });
  const g2 = l.leadsTo('g2', { from: x => x.n.gt(0), to: x => x.n.eq(0), rank: x => x.n, helpful: () => ({}) });
  assert.equal(validProofs([proofSpec({id:'p1',method:'proveLeadsTo',args:[l,[],g1]}),
    proofSpec({id:'p2',method:'proveLeadsTo',args:[l,[],g2]})]), false);
});

test('real GDP receipts bind all law bodies to the exact revision and every dispatch boundary', {
  tags: ['gdp-binding'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async () => {
  // The export fixture counts rows in batches, including an empty batch.
  const rule = gdp.rule('export').inputs({ delta: gdp.nat }).state({ n: 0 }).step(x => ({ n: x.n.plus(x.delta) }));
  const step = (strict = false) => ({ id: 'increase', method: 'proveSteps', args: [rule, [],
    [rule.stepLaw('batch', (x, y) => strict ? y.n.gt(x.n) : y.n.eq(x.n.plus(x.delta)))], { from: 'any' }] });
  const decision = gdp.rule('export').inputs({ n: gdp.nat }).decide('empty', x => x.n.lt(1), x => x.n.eq(0));
  const jobs = [step(), { id: 'domain', method: 'proveDecision', args: [decision] }];
  const engineering = { ...plan, engineering: true, proofs: jobs.map(proofSpec) };
  const pin = JSON.stringify(engineering);
  for (const bad of [{ method: 'proveRule', args: [rule, Array(1)] },
    { method: 'proveSteps', args: [rule, [], Array(1)] }]) {
    assert.throws(() => proofSpec({ id: 'sparse', ...bad }));
  }
  const pretty = JSON.stringify(engineering, null, 2);
  assert.equal((await runProofs(pretty, jobs)).status, 'HOLD');
  assertOutcome(await guarded(pretty, {}), 'HOLD', 'not_started', 'invalid pin');
  const ordered = Object.fromEntries(Object.entries(engineering).reverse());
  const reserialized = JSON.stringify(ordered);
  const reorderedReceipt = await runProofs(reserialized, jobs);
  assert.equal(evaluate(ordered, [row], reorderedReceipt), 'ACCEPT');
  assert.equal(evaluate(engineering, [row], reorderedReceipt), 'HOLD');
  const receipt = await runProofs(pin, jobs);
  assert.equal(receipt.status, 'PROVEN', receipt.reason);
  assert.equal(receipt.telemetry.runs, 2);
  assert.equal(new Set(receipt.telemetry.executions.map(x => x.id)).size, 2);
  assert(receipt.telemetry.executions.every(x => x.backend === 'unknown' && x.outcome === 'proved'));
  assert.equal(evaluate(engineering, [row], receipt), 'ACCEPT');
  assert.equal(evaluate(engineering, [row], structuredClone(receipt)), 'HOLD');
  assert.equal(evaluate(engineering, [], receipt), 'HOLD');
  assert.equal(evaluate(engineering, [{ ...row, actual: '41' }], receipt), 'REVISE');
  assert.equal(evaluate({ ...engineering, revision: '2' }, [{ ...row, revision: '2' }], receipt), 'HOLD');
  for (const bad of [[], [step()], [step(), step()], [step(true), jobs[1]]]) {
    assert.equal((await runProofs(pin, bad)).status, 'HOLD');
  }
  const bad = [step(true)];
  const failing = runProofs(JSON.stringify({ ...engineering, proofs: bad.map(proofSpec) }), bad);
  bad.length = 0; // Mutating the caller's array during an import cannot erase a required check.
  const rejected = await failing;
  assert.equal(rejected.status, 'HOLD');
  assert.equal(rejected.telemetry.executions[0].outcome, 'unproved');
  const vacuous = { ...step(), args: [rule, [], [
    rule.stepLaw('impossible', (x, y) => y.n.lt(0), x => x.delta.lt(0))]] };
  const unreachable = decision.rule.decide('impossible', x => x.n.lt(0), x => x.n.gt(0));
  for (const job of [vacuous, { ...jobs[1], args: [unreachable] }]) {
    const empty = await runProofs(JSON.stringify({ ...engineering, proofs: [proofSpec(job)] }), [job]);
    assert.equal(empty.status, 'HOLD');
    assert.equal(empty.telemetry.runs, 0);
  }
  const substituted = { ...decision, steps: { rule, law: step().args[2][0] } };
  assert.equal((await runProofs(pin, [step(), { ...jobs[1], args: [substituted] }])).status, 'HOLD');
  // Both versions satisfy the law. A proof of the second cannot certify the first.
  let reads = 0;
  const changing = gdp.rule('changing').state({ n: 0 }).step(x => ({ n: ++reads <= 2 ? x.n : x.n.plus(1) }));
  const drift = { ...step(), args: [changing, [], [
    changing.stepLaw('nondecreasing', (x, y) => y.n.atLeast(x.n))], { from: 'any' }] };
  assert.equal((await runProofs(JSON.stringify({ ...engineering, proofs: [proofSpec(drift)] }), [drift])).status, 'HOLD');
  const laws = [rule.law('nonnegative', x => x.n.atLeast(0))];
  const duplicate = [1000, 2000].map(ms =>
    ({ id: String(ms), method: 'proveRule', args: [rule, laws, { ms }] }));
  const repeated = JSON.stringify({ ...engineering, proofs: duplicate.map(proofSpec) });
  const rejectedDuplicate = await runProofs(repeated, duplicate);
  assert.equal(rejectedDuplicate.status, 'HOLD');
  assert.equal(rejectedDuplicate.telemetry.runs, 0);
  const calls = [];
  const io = { dispatch: () => calls.push('dispatch'), current: () => calls.push('current'),
    inspect: () => calls.push('inspect') };
  assertOutcome(await guarded(repeated, io), 'HOLD', 'not_started', 'invalid pin');
  for (const holds of [{}, { op: 'nonsense' }, { op: '=', a: {}, b: {} }, { op: 'and', xs: [{}] }]) {
    const spec = proofSpec(duplicate[0]);
    spec.statement = JSON.stringify([rule.machine, [{ name: 'empty', holds }]]);
    assertOutcome(await guarded(JSON.stringify({ ...engineering, proofs: [spec] }), io), 'HOLD', 'not_started', 'invalid pin');
  }
  assert.deepEqual(calls, []);
  const progress = rule.leadsTo('leave_zero', { from: x => x.n.eq(0), to: x => x.n.gt(0),
    rank: x => x.n.plus(1), helpful: () => ({ delta: 1 }) });
  const other = [{ id: 'state', method: 'proveRule', args: [rule, laws] },
    { id: 'progress', method: 'proveLeadsTo', args: [rule, laws, progress] }];
  const more = { ...engineering, proofs: other.map(proofSpec) };
  assert.equal(evaluate(more, [row], await runProofs(JSON.stringify(more), other)), 'ACCEPT');
  for (const mode of ['local', 'shared']) {
    const currentPin = JSON.stringify({ ...engineering, mode });
    const confirmed = await runProofs(currentPin, jobs);
    const good = fixture(mode);
    Object.assign(good.live, { pin: currentPin, receipt: confirmed });
    assert.equal((await guarded(currentPin, good.io)).effect, 'committed');
    const { io, calls, live } = fixture(mode);
    Object.assign(live, { pin: currentPin, receipt: confirmed });
    io.engineering = true;
    io.inspect = async () => ({ ...live });
    io.current = () => ({ ...live, receipt: mode === 'shared' && calls.length < 2 ? live.receipt : undefined });
    const result = await guarded(live.pin, io);
    assert.equal(result.status, 'HOLD');
    assert.equal(result.reconcileRequired, mode === 'shared');
    assert.deepEqual(calls, mode === 'shared' ? ['get', 'put'] : []);
  }
});

test('GDP: reuse needs an original receipt for the same plain jobs, plan and revision', {
  tags: ['gdp-reuse'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async () => {
  const rule = gdp.rule('export').state({ n: 0 }).step(x => ({ n: x.n.plus(2) }));
  const step = n => rule.stepLaw('increment', (x, y) => y.n.eq(x.n.plus(n)));
  const jobs = [{ id: 'increment', method: 'proveSteps', args: [rule, [], [step(2)]] },
    { id: 'domain', method: 'proveRule', args: [rule, [rule.law('nonnegative', x => x.n.atLeast(0))]] }];
  const target = { ...plan, engineering: true, proofs: jobs.map(proofSpec) };
  const pin = JSON.stringify(target);
  const receipt = await runProofs(pin, jobs);
  assert.equal(receipt.status, 'PROVEN');
  assert.equal(await runProofs(pin, jobs, receipt), receipt);
  // A stale second job prevents reuse. The fresh attempt records only its verified prefix.
  const changed = [jobs[0], { ...jobs[1], id: 'another-obligation' }];
  const stale = await runProofs(pin, changed, receipt);
  assert.equal(stale.code, 'stale');
  assert.deepEqual(stale.telemetry.executions.map(run => run.proof), ['increment']);
  for (const prior of [undefined, structuredClone(receipt), { status: 'PROVEN' }]) {
    const fresh = await runProofs(pin, jobs, prior);
    assert.equal(fresh.status, 'PROVEN');
    assert.notEqual(fresh.telemetry.executions[0].id, receipt.telemetry.executions[0].id);
  }
  const revised = await runProofs(JSON.stringify({ ...target, revision: '2' }), jobs, receipt);
  assert.equal(revised.status, 'PROVEN');
  assert.notEqual(revised, receipt);
  jobs[0].args[2] = [step(1)];
  assert.equal((await runProofs(pin, jobs, receipt)).status, 'HOLD');
  jobs[0].args[2] = [step(2)];
  // The SDK can track native source correspondence outside the serialized statement.
  Object.defineProperty(rule, Symbol.for('gdp-wired.source-proof.v1'), { value: true });
  assert.equal(JSON.stringify(jobs.map(proofSpec)), JSON.stringify(target.proofs));
  assert.equal((await runProofs(pin, jobs, receipt)).status, 'HOLD');
});

test('GDP: legal step triggers and compatible progress interpreters', {
  tags: ['gdp-progress'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async () => {
  const prove = job => runProofs(JSON.stringify({ ...plan, engineering: true, proofs: [proofSpec(job)] }), [job]);
  for (const [name, start] of [['big', 9007199254740993n], ['decimal', 0], ['helper', 0]]) {
    let r = gdp.rule(name);
    if (name === 'helper') r = r.fns({ twice: gdp.fn(1, x => 2 * x) });
    if (name === 'decimal') r = r.params({ cost: gdp.decimal(9) });
    r = r.state({ n: start }).step(x => ({ n: (name === 'helper' ? x.twice(x.n) : x.n).plus(1) }));
    const from = x => x.n.eq(start);
    const goal = r.leadsTo('advance', { from, to: x => x.n.gt(start), rank: x => x.n.plus(1), helpful: () => ({}) });
    const witness = name === 'decimal' ? { params: { cost: '0.000001' } } : {};
    assert.equal((await prove({ id: name, method: 'proveLeadsTo', args: [r, [], goal], witness })).status, 'PROVEN');
    const legal = r.stepLaw('move', (x, y) => y.n.gt(x.n), from);
    assert.equal((await prove({ id: name, method: 'proveSteps', args: [r, [], [legal]],
      witness: { ...witness, trace: [{}] } })).status, 'PROVEN');
  }
  const r = gdp.rule('even').state({ n: 0 }).step(x => ({ n: x.n.plus(2) }));
  const at = n => r.stepLaw('at_' + n, (_, y) => y.n.eq(n + 2), x => x.n.eq(n));
  const steps = (...laws) => ({ id: 'even', method: 'proveSteps', args: [r, [], laws] });
  for (const witness of [undefined, { trace: [{}, {}] }]) {
    const absent = await prove({ ...steps(at(0), at(1)), witness });
    assert.equal(absent.status, 'HOLD');
    assert.equal(absent.telemetry.runs, 0);
    assert.equal((await prove({ ...steps(at(0), at(2)), witness })).status, 'PROVEN');
  }
  const far = steps(at(20));
  for (const count of [10, 11])
    assert.equal((await prove({ ...far, witness: { trace: Array(count).fill({}) } })).status, count === 11 ? 'PROVEN' : 'HOLD');
});

test('GDP: reach a pending trigger and distinguish eventual progress from an exact step', {
  tags: ['gdp-progress'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async () => {
  const { rule, nat, when, replayRefutation } = gdp;
  const target = { operation: 'increment', contract: 'add-two', revision: '1' };
  const checks = ['2', '4'].map((expected, i) => ({ rid: 'count', id: String(i), source: 'counter', expected }));
  const planFor = (job, n = 2) => ({ ...target, mode: 'local', requirements: ['count'],
    checks: checks.slice(0, n), engineering: true, proofs: [proofSpec(job)] });
  const prove = (job, plan = planFor(job)) => runProofs(JSON.stringify(plan), [job]);
  for (const mode of ['normal', 'pause', 'wrong', 'stuck']) {
    const counter = rule(mode).state({ n: 0, waited: 0 }).step(({ n, waited }) => {
      const next = n.plus(2);
      const atTwo = mode === 'stuck' ? n : mode === 'wrong' ? n.plus(1)
        : mode === 'pause' ? when(waited.eq(0), n, next) : next;
      return { n: when(n.eq(2), atTwo, next), waited: when(n.eq(2), 1, 0) };
    });
    const progress = from => ({ id: 'advance', method: 'proveLeadsTo',
      args: [counter, [], counter.leadsTo('advance', { from, to: x => x.n.gt(2),
        rank: x => when(x.waited.eq(0), 2, 1), helpful: () => ({}) })], witness: { trace: [{}] } });
    const exact = [counter.stepLaw('add_two', (x, y) => y.n.eq(x.n.plus(2)))];
    const job = progress(x => x.n.eq(2)), both = planFor(job), receipt = await prove(job, both);
    assert.equal(receipt.status, mode === 'stuck' ? 'HOLD' : 'PROVEN', mode);
    assert.equal((await prove({ id: 'increment', method: 'proveSteps', args: [counter, [], exact] })).status,
      mode === 'normal' ? 'PROVEN' : 'HOLD', mode);
    // Replay each prefix: a later valid step can hide a single pause or incorrect increment.
    const runner = counter.interpreter();
    let state = runner.init({});
    // Independent fixture observations for the evaluator. Never derive a consumer row from the model.
    const observed = { normal: [2, 4], stuck: [2, 2], pause: [2, 2], wrong: [2, 3] }[mode];
    const rows = checks.map(({ rid, id, source }, i) => {
      const before = state.scalars.n;
      state = runner.step({}, state, {});
      assert.equal(state.scalars.n, observed[i]);
      assert.equal(replayRefutation(counter, [], exact, {}, Array(i + 1).fill({}), 8), state.scalars.n !== before + 2);
      return { ...target, rid, id, source, ref: id, status: 'observed', actual: String(observed[i]) };
    });
    if (mode === 'normal') {
      const fulfilled = { ...progress(x => x.n.eq(4)), witness: { trace: [{}, {}] } };
      for (const invalid of [progress(x => x.n.lt(0)), progress(x => x.n.eq(1)), fulfilled]) {
        const result = await prove(invalid);
        assert.equal(result.status, 'HOLD');
        assert.equal(result.telemetry.runs, 0);
      }
      assert.equal((await prove({ ...job, witness: { trace: [] } }, both)).status, 'HOLD');
    }
    if (mode === 'wrong') {
      const first = planFor(job, 1), old = await prove(job, first);
      assert.equal(evaluate(first, rows.slice(0, 1), old), 'ACCEPT');
      assert.equal(evaluate(both, rows.slice(0, 1), receipt), 'HOLD');
      assert.equal(evaluate(both, rows, old), 'HOLD');
    }
    assert.equal(evaluate(both, rows, receipt),
      mode === 'normal' ? 'ACCEPT' : mode === 'stuck' ? 'HOLD' : 'REVISE', mode);
  }
  const keyed = rule('keyed').params({ base: nat }).pre(x => x.base.gt(0)).inputs({ by: nat })
    .assume(x => x.by.atMost(1)).state({ n: 0 }).step(x => ({ n: x.n.plus(x.by) }));
  const step = keyed.leadsTo('advance', { from: (x, k) => x.n.eq(k), to: (x, k) => x.n.gt(k),
    rank: x => x.n.plus(1), helpful: () => ({ by: 1 }) });
  for (const [base, by, ok] of [[1, 1, true], [0, 1, false], [1, 2, false]]) {
    const result = await prove({ id: 'key', method: 'proveLeadsTo', args: [keyed, [], step],
      witness: { params: { base }, key: by, trace: [{ by }] } });
    assert.equal(result.status, ok ? 'PROVEN' : 'HOLD');
  }
});

test('a finalizer refuses an asynchronous current observation even when it carries matching rows', {
  tags: ['engineering-current'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async () => {
  const { engineering } = await import('../skills/fabric-intent/pi/engineering.ts');
  const r = gdp.rule('rows').state({ count: 41 }).step(x => ({ count: x.count.plus(1) }));
  const step = r.stepLaw('one_row', (x, y) => y.count.eq(x.count.plus(1)));
  const jobs = [{ id: 'count', method: 'proveSteps', args: [r, [], [step]] }];
  const live = { revision: plan.revision, rows: [row] }, handlers = {};
  let current = () => live;
  engineering(() => ({ plan, jobs, current }), ['finalize'])({
    on(name, fn) { handlers[name] = fn; }, getActiveTools: () => ['fabric_exec'],
  });
  const ctx = { isProjectTrusted: () => true, cwd: process.cwd(), hasPendingMessages: () => false };
  const finalize = () => handlers.tool_call({ toolName: 'finalize', input: {} }, ctx);
  assert.equal(await finalize(), undefined);
  current = async () => { throw Error('private observation failure'); };
  const failure = await finalize();
  assert(failure.block);
  assert.doesNotMatch(failure.reason, /private observation failure/);
  await new Promise(resolve => setImmediate(resolve));
  current = () => Object.assign(Promise.resolve(live), live);
  assert((await finalize()).block);
});

test('every observation must match, even with an authentic proof and a clear service snapshot', {
  tags: ['observation-identity'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async () => {
  const r = gdp.rule('rows').state({ count: 41 }).step(x => ({ count: x.count.plus(1) }));
  const step = r.stepLaw('one_row', (x, y) => y.count.eq(x.count.plus(1)));
  const jobs = [{ id: 'count', method: 'proveSteps', args: [r, [], [step]] }];
  for (const mode of ['local', 'shared']) {
    const contract = { ...plan, mode, engineering: true, proofs: jobs.map(proofSpec) };
    const pin = JSON.stringify(contract);
    const receipt = await runProofs(pin, jobs);
    assert.equal(receipt.status, 'PROVEN');
    for (const field of [...identityFields, null]) {
      const { io, calls, live } = fixture(mode);
      io.engineering = true;
      Object.assign(live, { pin, receipt, rows: [field ? { ...row, [field]: 'different' } : row] });
      const expected = field ? 'HOLD' : 'ACCEPT';
      assert.equal(evaluate(contract, live.rows, receipt), expected, field);
      assert.equal((await guarded(pin, io)).status, expected, field);
      assert.deepEqual(calls, field ? [] : mode === 'local' ? ['dispatch'] : ['get', 'put', 'get', 'shared']);
    }
  }
});
