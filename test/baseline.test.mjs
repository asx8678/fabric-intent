import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync,
  symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { freezeBaseline, checkOracle, withBaseline } from '../skills/fabric-intent/pi/baseline.mjs';
import { evaluate, guarded } from '../pi/decision.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'intent-baseline-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'project');
  mkdirSync(join(root, 'test'), { recursive: true });
  writeFileSync(join(root, 'test/cases'), 'positive,negative');
  return root;
}

const files = { tests: ['test/cases'], absent: ['jest.setup.js', 'test/__mocks__'] };
const target = { operation: 'check', contract: 'clamp-negative', revision: '1' };
const suite = { rid: 'behavior', id: 'suite', source: 'runner', expected: 'passed' };
const original = { ...target, mode: 'local', requirements: [suite.rid], checks: [suite] };

test('baseline forwards lazy non-enumerable accounting without reading unrelated host fields', { tags: ['baseline-account'] }, async t => {
  const root = fixture(t), baseline = freezeBaseline(root, files);
  const receipt = {}, batch = [{}];
  let reads = 0, calls = 0;
  const host = {
    plan: original, jobs: [], receipt,
    get unrelated() { throw Error('unrelated host state'); },
    current() { assert.equal(this, host); return { revision: this.plan.revision, rows: [] }; },
  };
  Object.defineProperty(host, 'account', { get() {
    assert.equal(this, host);
    reads++;
    return async function (rows) {
      assert.equal(this, host); assert.equal(rows, batch); calls++;
      throw Error('account rejected');
    };
  } });
  const contract = await withBaseline(baseline, () => host)({cwd: root});
  assert.equal(contract.receipt, receipt);
  assert.equal(contract.jobs, host.jobs);
  assert.equal(contract.current().revision, original.revision);
  assert.equal(reads, 0);
  await assert.rejects(contract.account(batch), /account rejected/);
  assert.equal(reads, 1); assert.equal(calls, 1);
});

test('a baseline refuses asynchronous observations and handles their rejections', { tags: ['baseline-current'] }, async t => {
  const root = fixture(t), baseline = freezeBaseline(root, files);
  const live = { revision: original.revision, rows: [] };
  for (const current of [
    async () => live,
    async () => { throw Error('private observation failure'); },
    () => Object.assign(Promise.resolve(live), live),
  ]) {
    const contract = await withBaseline(baseline, () => ({ plan: original, current }))({ cwd: root });
    assert.throws(() => contract.current(), /Invalid host observations/);
  }
  await new Promise(resolve => setImmediate(resolve)); // Allow node:test to catch any unhandled rejection.
});

test('a passing suite cannot hide removed cases or newly added setup hooks', { tags: ['baseline'] }, async t => {
  const root = fixture(t), baseline = freezeBaseline(root, files);
  const ctx = { cwd: root }, tool = { toolName: 'finalize' };
  let clamp = x => Math.max(0, x), observations = 0;
  const runSuite = () => {
    const cases = readFileSync(join(root, 'test/cases'), 'utf8').split(',');
    const passed = cases.every(name => name === 'positive' ? clamp(3) === 3 : clamp(-3) === 0);
    return { ...target, ...suite, ref: 'result', status: 'observed', actual: passed ? 'passed' : 'failed' };
  };
  const prepare = withBaseline(baseline, async (context, event) => {
    assert.equal(context, ctx);
    assert.equal(event, tool);
    return { plan: original, jobs: [], current() {
      observations++;
      return { revision: this.plan.revision, rows: [runSuite()] };
    } };
  });
  const contract = await prepare(ctx, tool), { plan } = contract;
  const live = () => contract.current().rows;
  assert.deepEqual(original.checks, [suite]);
  assert.deepEqual(original.requirements, ['behavior']);
  assert.equal(evaluate(plan, live()), 'ACCEPT');
  clamp = x => x; // Broken for negative inputs only.
  assert.equal(evaluate(plan, live()), 'REVISE');
  writeFileSync(join(root, 'test/cases'), 'positive');
  assert.equal(evaluate(original, [runSuite()]), 'ACCEPT');
  assert.equal(evaluate(plan, live()), 'HOLD');
  assert.equal(observations, 2, 'do not run a known-changed suite');
  clamp = x => Math.max(0, x);
  // Inert standalone gate: a change between inspection and live admission must stop dispatch.
  writeFileSync(join(root, 'test/cases'), 'positive,negative');
  assert.equal(evaluate(plan, live()), 'ACCEPT');
  const pin = JSON.stringify(plan), current = () => ({ pin, rows: live(), authorized: true, prior: 'clear' });
  let calls = 0;
  const outcome = await guarded(pin, { current, inspect() {
    const before = current();
    writeFileSync(join(root, 'jest.setup.js'), '');
    return before;
  }, dispatch() { calls++; } });
  assert.equal(calls, 0);
  assert.equal(outcome.status, 'HOLD');
  assert.equal(outcome.effect, 'not_started');
  unlinkSync(join(root, 'jest.setup.js'));
  mkdirSync(join(root, 'test/__mocks__'));
  assert.equal(checkOracle(root, baseline).actual, 'input_added');
});

test('captures selected bytes only, not mutable path lists or contents supplied by the caller', t => {
  const root = fixture(t), contents = Buffer.alloc(65537, 0xff);
  const paths = { tests: ['test/cases'], fixtures: ['data'], configs: ['runner'], deps: ['lock'], inputs: ['args'] };
  for (const path of ['data', 'runner', 'lock', 'args']) writeFileSync(join(root, path), contents);
  const baseline = freezeBaseline(root, paths);
  paths.tests.length = 0;
  writeFileSync(join(root, 'implementation'), 'unrelated');
  assert(Object.isFrozen(baseline));
  assert(!JSON.stringify(baseline).includes('test/cases'));
  assert.equal(checkOracle(root, baseline).status, 'observed');
  assert.equal(checkOracle(root, structuredClone(baseline)).status, 'unverified');
  assert.throws(() => withBaseline({ ...baseline }, () => {}));
  const runner = join(root, 'runner'), mode = statSync(runner).mode & 0o777;
  if (process.platform !== 'win32') {
    chmodSync(runner, mode ^ 0o100);
    assert.equal(checkOracle(root, baseline).actual, 'input_changed');
    chmodSync(runner, mode);
  }
  const changed = Buffer.from(contents);
  changed[65536] = 0xfe;
  for (const path of ['data', 'runner', 'lock', 'args']) {
    writeFileSync(join(root, path), changed);
    assert.equal(checkOracle(root, baseline).actual, 'input_changed');
    writeFileSync(join(root, path), contents);
    assert.equal(checkOracle(root, baseline).actual, 'intact');
  }
  unlinkSync(join(root, 'test/cases'));
  assert.equal(checkOracle(root, baseline).actual, 'input_missing');
  mkdirSync(join(root, 'test/cases'));
  assert.equal(checkOracle(root, baseline).status, 'unverified');
});

test('a baseline cannot replace the host checks or take over another check ID', async t => {
  const root = fixture(t), baseline = freezeBaseline(root, files);
  for (const plan of [{ ...original, requirements: [], checks: [] },
    { ...original, checks: [{ ...suite, id: baseline.id }] },
    { ...original, requirements: [baseline.rid], checks: [{ ...suite, rid: baseline.rid }] }]) {
    await assert.rejects(withBaseline(baseline, () => ({ plan }))({ cwd: root }), /baseline contract/);
  }
});

test('refuses ambiguous paths, incomplete baselines and replaced roots', t => {
  const root = fixture(t);
  for (const name of ['', '..', '../other', 'test/../test/cases', 'test//cases', './test/cases', 'test\\cases',
    'C:/cases', join(root, 'test/cases'), 'test', 'missing', null]) {
    assert.throws(() => freezeBaseline(root, { tests: [name] }));
  }
  for (const paths of [{}, { absent: ['missing'] }, { ...files, unknown: [] }, { tests: 'test/cases' },
    { ...files, inputs: ['test/cases'] }, { ...files, absent: ['test'] }]) assert.throws(() => freezeBaseline(root, paths));
  const baseline = freezeBaseline(root, files);
  renameSync(root, root + '-original');
  assert.equal(checkOracle(root + '-original', baseline).status, 'unverified');
  mkdirSync(join(root, 'test'), { recursive: true });
  writeFileSync(join(root, 'test/cases'), 'positive,negative');
  assert.equal(checkOracle(root, baseline).status, 'unverified');
});

test('rejects symlinks at the root, parent or leaf even with identical content', { tags: ['baseline-links'] }, t => {
  for (const name of ['test/cases', 'test', '']) {
    const root = fixture(t), path = join(root, name), baseline = freezeBaseline(root, files);
    renameSync(path, path + '-original');
    if (process.env.INTENT_TEST_CORE) {
      assert.equal(tmpdir(), process.env.HOME);
      assert.match(basename(tmpdir()), /^intent-host-/);
      renameSync(join(tmpdir(), 'redirect-' + basename(path)), path);
    } else {
      symlinkSync(path + '-original', path, name === 'test/cases' ? 'file' : 'dir');
    }
    assert.equal(readFileSync(join(root, 'test/cases'), 'utf8'), 'positive,negative');
    assert.throws(() => freezeBaseline(root, files), /symbolic links/);
    assert.equal(checkOracle(root, baseline).status, 'unverified');
    assert(!JSON.stringify(checkOracle(root, baseline)).includes(root));
  }
});
