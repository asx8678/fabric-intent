import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate, guarded, proofSpec, runProofs } from '../pi/decision.mjs';
import { engineering } from '../skills/fabric-intent/pi/engineering.ts';
import { freezeBaseline, withBaseline } from '../skills/fabric-intent/pi/baseline.mjs';
import { all, bool, replayRefutation, rule, yes } from 'gdp-wired';

const target = { operation: 'export', contract: 'march-2025', revision: 'exporter-1' };
const count = { rid: 'orders', id: 'count', source: 'csv', expected: '3' };
const original = { ...target, mode: 'local', requirements: ['orders'], checks: [count] };
// Policy examples specified independently of either calendar implementation.
const ids = { rid: 'orders', id: 'membership', source: 'csv', expected: 'B C D' };
const truth = { authority: 'billing/NY', revision: 'policy-1', observerRevision: 'reader-1', checks: [ids] };
const plan = { ...original, groundTruth: truth };
const observe = ({ rid, id, source }, actual) => ({ ...target, rid, id, source, ref: 'run-' + id, status: 'observed', actual });
const rows = (names, policy = truth) => [observe(count, String(names.length)), {
  ...observe(ids, [...names].sort().join(' ')), authority: policy.authority,
  authorityRevision: policy.revision, observerRevision: policy.observerRevision,
}];
const healthy = rows(['B','C','D']);
const stale = { ...truth, revision: 'policy-2' };

test('ground truth distinguishes equal counts, omitted interior IDs and changed authority', { tags: ['ground-truth'] }, () => {
  const times = { A: '2025-03-01T04:59Z', B: '2025-03-01T05:00Z', C: '2025-03-15T16:00Z',
    D: '2025-04-01T03:59Z', E: '2025-04-01T04:00Z' };
  function actual(timeZone) {
    const fmt = new Intl.DateTimeFormat('en-US', { timeZone, month: '2-digit', year: 'numeric' });
    return Object.keys(times).filter(id => fmt.format(Date.parse(times[id])) === '03/2025');
  }
  const utc = rows(actual('UTC')), ny = rows(actual('America/New_York'));
  assert.deepEqual(ny, healthy);
  assert.equal(evaluate(original, [utc[0]]), 'ACCEPT'); // the old comparison only covers the count
  assert.equal(evaluate(plan, ny, undefined, structuredClone(truth)), 'ACCEPT');
  for (const wrong of [utc, rows(actual('-04:00')), rows(['B','B','D'])])
    assert.equal(evaluate(plan, wrong, undefined, truth), 'REVISE');
  // Changing the governing rule (not the candidate) must change the expected result.
  const utcPolicy = { ...truth, authority: 'billing/UTC', checks: [{ ...ids, expected: 'A B C' }] };
  const utcPlan = { ...original, groundTruth: utcPolicy };
  for (const [zone, verdict] of [['UTC', 'ACCEPT'], ['America/New_York', 'REVISE']])
    assert.equal(evaluate(utcPlan, rows(actual(zone), utcPolicy), undefined, utcPolicy), verdict);
  for (const change of [undefined, null, stale, { ...truth, authority: 'other' }, { ...truth, observerRevision: 'reader-2' },
    { ...truth, checks: [{ ...ids, expected: 'A B C' }] }])
    assert.equal(evaluate(plan, utc, undefined, change), 'HOLD', 'never diagnose a stale mismatch');
  assert.equal(evaluate(original, [utc[0]], undefined, truth), 'HOLD');
  for (const field of ['authority','authorityRevision','observerRevision']) {
    for (const value of [undefined, 'other'])
      assert.equal(evaluate(plan, [utc[0], { ...utc[1], [field]: value }], undefined, truth), 'HOLD');
  }
  for (const missing of [[utc[0]], [utc[0], { ...utc[1], ref: utc[0].ref }], [utc[0], { ...utc[1], status: 'pending' }]])
    assert.equal(evaluate(plan, missing, undefined, truth), 'HOLD');
});

test('invalid or stripped ground truth blocks before any resource callback', async () => {
  const bad = [null, {}, { ...truth, checks: [] }, { ...truth, checks: Array(1) }, { ...truth, checks: [count] },
    { ...truth, checks: [ids, ids] }, { ...truth, status: 'unresolved' }, { ...truth, authority: ' ' },
    { ...truth, observerRevision: '' }, { ...truth, revision: 1 },
    ...[{ rid: 'unknown' }, { expected: ' ' }, { source: 'GDP-wired' }, { id: '' }].map(change =>
      ({ ...truth, checks: [{ ...ids, ...change }] }))];
  let observed = 0;
  const io = { requireGroundTruth: true, current() { observed++; }, dispatch() { observed++; } };
  for (const groundTruth of bad) {
    const invalid = { ...original, groundTruth };
    assert.equal(evaluate(invalid, healthy, undefined, groundTruth), 'HOLD');
    assert.equal((await guarded(JSON.stringify(invalid), io)).status, 'HOLD');
  }
  assert.equal((await guarded(JSON.stringify(original), io)).status, 'HOLD');
  assert.equal(observed, 0);
  const accessor = { ...truth, get checks() { observed++; return [ids]; } };
  assert.equal(evaluate(plan, healthy, undefined, accessor), 'HOLD');
  assert.equal(observed, 0);
});

test('ground truth is checked again after inspection and after a shared claim', async () => {
  for (const mode of ['local', 'shared']) {
    const pin = JSON.stringify({ ...plan, mode }), calls = [];
    const live = { pin, rows: healthy, authorized: true, prior: 'clear', coordinate: true, groundTruth: truth };
    let value = { contract: target.contract, revision: target.revision, state: 'open' };
    const io = { requireGroundTruth: true, attempt: 'writer', inspect: async () => live,
      current: () => ({ ...live, groundTruth: mode === 'local' || calls.includes('put') ? stale : truth }),
      store: { get({ key }) { calls.push('get'); return { key, version: 1, value }; },
        put(row) { calls.push('put'); value = row.value; return { ...row, version: 2 }; } },
      dispatch() { calls.push('dispatch'); }, dispatchIfCurrent() { calls.push('shared'); } };
    const result = await guarded(pin, io);
    assert.equal(result.status, 'HOLD');
    assert.equal(result.reconcileRequired, mode === 'shared');
    assert.deepEqual(calls, mode === 'shared' ? ['get', 'put'] : []);
  }
});

// Model the additional verdict condition with all ordinary checks satisfied.
// Each mutation removes one prerequisite. Replay the same decisions on the real gate.
const flags = ['current', 'present', 'bound', 'matches'];
const trace = flags.reduce((cases, key) => cases.flatMap(x => [{ ...x, [key]: true }, { ...x, [key]: false }]), [{}]);
function policy(ignore) {
  const r = rule('grounded').inputs({ current: bool, present: bool, bound: bool, matches: bool })
    .state({ accept: bool.from(false), revise: bool.from(false) }).step(x => {
      const valid = all(ignore === 'current' ? yes : x.current, ignore === 'present' ? yes : x.present,
        ignore === 'bound' ? yes : x.bound);
      return { accept: ignore === 'matches' ? valid : valid.and(x.matches), revise: valid.and(x.matches.not()) };
    });
  const laws = [
    r.stepLaw('only complete agreement', (x, y) => y.accept.iff(all(x.current, x.present, x.bound, x.matches))),
    r.stepLaw('only current contradictions', (x, y) => y.revise.iff(all(x.current, x.present, x.bound, x.matches.not()))),
  ];
  return { id: 'grounded', method: 'proveSteps', args: [r, [], laws, { from: 'any' }], witness: { trace } };
}

test('GDP: grounded verdicts require a current policy, an observation and agreement', { tags: ['gdp-ground-truth'] }, async t => {
  for (const ignore of [...flags, null]) {
    const job = policy(ignore), [r, , laws] = job.args;
    const contract = { ...plan, engineering: true, proofs: [proofSpec(job)] };
    const pin = JSON.stringify(contract), receipt = await runProofs(pin, [job]);
    t.diagnostic(JSON.stringify(receipt.telemetry));
    if (ignore) {
      assert.equal(receipt.code, 'refuted');
      const input = r.encodeInput({ ...trace[0], [ignore]: false }, {});
      assert(replayRefutation(r, [], laws, {}, [input], 1, laws[0]));
      continue;
    }
    assert.equal(receipt.status, 'PROVEN', receipt.reason);
    const machine = r.interpreter();
    for (const x of trace) {
      const result = r.decode(machine.step({}, machine.init({}), r.encodeInput(x, {})));
      const expected = result.accept ? 'ACCEPT' : result.revise ? 'REVISE' : 'HOLD';
      const live = { pin, receipt, authorized: true, prior: 'clear', groundTruth: x.current ? truth : stale,
        rows: !x.present ? [healthy[0]] : rows(x.matches ? ['B','C','D'] : ['A','B','C'], x.bound ? truth : stale) };
      assert.equal(evaluate(contract, live.rows, receipt, live.groundTruth), expected);
      let sent = 0;
      const verdict = await guarded(pin, { engineering: true, requireGroundTruth: true, current: () => live,
        dispatch() { sent++; return { committed: true }; } });
      assert.equal(verdict.status, expected);
      assert.equal(sent, Number(result.accept));
    }
    const next = { ...contract, groundTruth: stale };
    assert.equal(evaluate(next, healthy, receipt, stale), 'HOLD');
    const fresh = await runProofs(JSON.stringify(next), [job], receipt);
    t.diagnostic(JSON.stringify(fresh.telemetry));
    assert.notEqual(fresh, receipt);
    assert.equal(evaluate(next, healthy, fresh, stale), 'HOLD', 'old observation under a new plan');
    assert.equal(evaluate(next, rows(['B','C','D'], stale), fresh, stale), 'ACCEPT');
  }
});

test('strict Pi contracts preflight grounding and recheck fresh evidence even on proof reuse', { tags: ['ground-truth-host'] }, async t => {
  const handlers = {}, jobs = [policy()], ctx = { cwd: process.cwd(), isProjectTrusted: () => true, hasPendingMessages: () => false };
  const baseline = freezeBaseline(ctx.cwd, { tests: ['test/ground-truth.test.mjs'] });
  let prepared = original, liveTruth = truth, actual = healthy, prior, observations = 0, executions = 0;
  const prepare = withBaseline(baseline, () => ({ plan: prepared, jobs, receipt: prior,
    account(batch) { executions += batch.length; t.diagnostic(JSON.stringify(batch)); },
    current(receipt) { prior = receipt; observations++; return { revision: target.revision, groundTruth: liveTruth, rows: actual }; } }));
  engineering(prepare, ['publish'], { requireGroundTruth: true })({
    on(name, fn) { handlers[name] = fn; }, getActiveTools: () => ['fabric_exec'],
  });
  const finish = () => handlers.tool_call({ toolName: 'publish', input: {} }, ctx);
  const answer = () => handlers.message_end({ message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: 'Done' }] } }, ctx);
  assert.match((await finish()).reason, /HOLD.*ground truth/);
  prepared = { ...plan, groundTruth: { ...truth, checks: [] } };
  assert.match((await answer()).message.content[0].text, /HOLD.*ground truth/);
  assert.equal(observations + executions, 0);
  prepared = plan;
  assert.equal(await finish(), undefined);
  liveTruth = stale;
  assert.match((await answer()).message.content[0].text, /HOLD/);
  assert.equal(executions, 1);
  liveTruth = truth; actual = rows(['A','B','C']);
  assert.match((await answer()).message.content[0].text, /REVISE/);
  assert.equal(executions, 1);
  assert.match((await finish()).reason, /REVISE/);
  assert.equal(executions, 2);
  assert.equal(observations, 4);
});
