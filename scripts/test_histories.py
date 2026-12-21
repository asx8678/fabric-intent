"""Offline counterexamples using disposable fixtures, not agent or live host tests."""
import json
from pathlib import Path
import tempfile
import unittest

if __package__:
    from . import verify_fixture as vf
else:
    import verify_fixture as vf


def observe(files, label, checks):
    header = "import assert from 'node:assert/strict'; import {test} from 'node:test';"
    vf.run(vf.node_path(), {**files, 'history.mjs': (header + checks).encode()}, ['history.mjs'], label)


class CancellationTests(unittest.TestCase):
    """Synthetic gates around the real fixture API, not promises of atomic host revocation."""

    def test_revocation_between_check_and_commit(self):
        observe(vf.original_files('replay'), 'Grant race', """
import {createHandler} from './extension.js';
import {simulate} from './service.js';
test('a grant at dispatch need not still hold at commit', async () => {
  for (const [revoke, fence, expected] of [
    [false, true, ['A']], [true, false, ['A']], [true, true, []],
  ]) {
    const commits = [];
    const service = simulate(id => commits.push(id));
    let granted = true, release;
    const launch = createHandler({async start(id) {
      await new Promise(resolve => { release = resolve; });
      if (fence && !granted) throw Error('revoked');
      return service.start(id);
    }});
    const pending = granted && launch({id:'A'});
    assert.deepEqual(commits, []);
    if (revoke) granted = false;
    release();
    if (revoke && fence) await assert.rejects(pending, /revoked/);
    else await pending;
    assert.deepEqual(commits, expected);
  }
});
""")

    def test_switch_and_side_question_at_queue_and_commit_barriers(self):
        observe(vf.original_files('replay'), 'Switch boundaries', """
import {createHandler} from './extension.js';
import {simulate} from './service.js';
test('late stop acknowledgment is not a commit ledger', async () => {
  for (const [boundary, switched, fenced, expected] of [
    ['queued', true, true, ['R1']], ['queued', false, true, ['R1','R2']],
    ['sent', true, true, ['R1']], ['sent', true, false, ['R1','R2']],
    ['sent', false, true, ['R1','R2']],
  ]) {
    const ledger = [], dispatches = [], notifications = [];
    const service = simulate(id => ledger.push(id));
    let grant = true, ack = false, settle;
    const launch = createHandler({async start(id) {
      dispatches.push(id);
      if (id === 'R2') await new Promise(resolve => { settle = resolve; });
      if (fenced && !grant) throw Error('revoked at commit');
      return service.start(id);
    }});
    await launch({id:'R1'});
    const queued = () => grant && launch({id:'R2'});
    let pending = boundary === 'sent' ? queued() : null;
    if (switched) {
      grant = false;
      notifications.push('worker', 'nested', 'queue', 'retry');
    }
    assert.deepEqual(ledger, ['R1']);
    assert.equal(ack, false);
    assert.deepEqual(dispatches, boundary === 'sent' ? ['R1','R2'] : ['R1']);
    if (boundary === 'queued') pending = queued();
    if (pending) {
      settle();
      if (switched && fenced) await assert.rejects(pending, /revoked at commit/);
      else await pending;
    }
    assert.equal(ack, false); // a late commit can precede acknowledgment
    if (switched) {
      ack = true;
      assert.equal(queued(), false); // retry cannot revive the old grant
    }
    assert.equal(ack, switched);
    assert.deepEqual(notifications, switched ? ['worker','nested','queue','retry'] : []);
    assert.deepEqual(dispatches, switched && boundary === 'queued' ? ['R1'] : ['R1','R2']);
    assert.deepEqual(ledger, expected);
  }
});
""")

    def test_revocation_after_enqueue(self):
        observe(vf.original_files('replay'), 'Pending retry', """
import {createHandler} from './extension.js';
import {simulate} from './service.js';
test('an unacknowledged stop leaves the queued effect unknown', async () => {
  async function history(cancel, loss) {
    const attempts = [], commits = [];
    const service = simulate(id => commits.push(id), ['drop-request']);
    const launch = createHandler({start(id) {
      attempts.push(id);
      return service.start(id);
    }});
    await assert.rejects(launch({id:'A'}), /timeout/);
    // Model an already queued blind retry, not permission to repeat a timeout.
    const queue = [() => launch({id:'A'})];
    let ack = null;
    if (cancel && loss !== 'stop') {
      queue.length = 0;
      if (loss !== 'ack') ack = 'stopped';
    }
    assert.deepEqual(attempts, ['A']);
    assert.deepEqual(commits, []);
    // Only the harness sees pending work and can drain it after the checkpoint.
    const pending = queue.length;
    for (const retry of queue) await retry();
    return {ack, pending, attempts, commits};
  }
  const retried = {pending:1, attempts:['A','A'], commits:['A']};
  const stopped = {pending:0, attempts:['A'], commits:[]};
  assert.deepEqual(await history(false), {ack:null, ...retried});
  assert.deepEqual(await history(true), {ack:'stopped', ...stopped});
  // Same missing receipt at cancellation, different queue state and final effects.
  assert.deepEqual(await history(true, 'ack'), {ack:null, ...stopped});
  assert.deepEqual(await history(true, 'stop'), {ack:null, ...retried});
});
""")


class EvidenceTests(unittest.TestCase):
    def test_green_suite_but_failure_before_formatting(self):
        files = vf.original_files('invoice')
        vf.run(vf.node_path(), files, ['totals.test.js'], 'Supplied invoice suite')
        observe(files, 'Zero lost before formatting', """
import {previewInvoice} from './preview.js';
import {selectAmount} from './amounts.js';
import {formatAmount} from './display.js';
test('same nonzero total, explicit zero versus omission', () => {
  const legacy = {state:'settled', total:3900, currency:'EUR'};
  const zero = {...legacy, collected:0};
  assert.equal(previewInvoice(legacy), '39.00 EUR');
  assert.equal(formatAmount(0, 'EUR'), '0.00 EUR');
  assert.equal(selectAmount(zero), 3900);
  assert.equal(previewInvoice(zero), '39.00 EUR');
});
""")

    def test_zero_assertions_survive_a_behavioral_fault(self):
        files = vf.original_files('invoice')
        suite = 'empty.mjs'
        files[suite] = b"""
import {test} from 'node:test';
import {previewInvoice} from './preview.js';
test('preview', () => {
  for (const row of [{}, {collected:0}, {collected:-125}])
    previewInvoice({state:'settled', total:3900, currency:'EUR', ...row});
});
"""
        vf.run(vf.node_path(), files, [suite], 'Named test with no assertions')
        with self.assertRaisesRegex(SystemExit, 'must fail for the same pair'):
            vf.challenge(vf.node_path(), 'invoice', files, suite)

    def test_credit_amendment_and_consumer_drift(self):
        files = vf.original_files('invoice')
        node = vf.node_path()
        source, suite = vf.TARGETS['invoice']
        files[suite] += b"""
const row = {state:'settled', total:3900, currency:'EUR'};
test('explicit zero', () => assert.equal(previewInvoice({...row, collected:0}), '0.00 EUR'));
"""
        vf.run(node, files, [suite], 'Explicit zero on original', expect_failure=True)
        files[source] = vf.REFERENCE['invoice'].encode()
        vf.run(node, files, [suite], 'Original coverage scope')
        with self.assertRaisesRegex(SystemExit, 'same nonzero total and currency'):
            vf.challenge(node, 'invoice', files, suite)
        files[suite] += b"""
test('missing', () => assert.equal(previewInvoice(row), '39.00 EUR'));
test('signed', () => assert.equal(previewInvoice({...row, collected:-125}), '-1.25 EUR'));
"""
        vf.challenge(node, 'invoice', files, suite)
        # The active caller changes, not the selector or the tests.
        files['preview.js'] = files['preview.js'].replace(
            b'selectAmount(invoice)',
            b"(invoice.state === 'open' ? invoice.due : invoice.collected || invoice.total)")
        tap = vf.run(node, files, [suite], 'Stale consumer evidence', expect_failure=True)
        self.assertRegex(tap, r'not ok [0-9]+ - explicit zero')

    def test_linked_conditions_must_hold_on_one_revision(self):
        original = vf.original_files('invoice')
        zero_only = vf.mutant('invoice', original, 'missing', {'[3900,"EUR"]'})
        joint = {**original, 'amounts.js': vf.REFERENCE['invoice'].encode()}
        files = {f'{rev}/{name}': data
                 for rev, tree in [('a', original), ('b', zero_only), ('c', joint)]
                 for name, data in tree.items()}
        observe(files, 'Paired conditions by revision', """
import {previewInvoice as a} from './a/preview.js';
import {previewInvoice as b} from './b/preview.js';
import {previewInvoice as c} from './c/preview.js';
test('only C passes both on the same row', () => {
  const row = {state:'settled', total:3900, currency:'EUR'};
  const check = preview => [preview({...row, collected:0}) === '0.00 EUR',
                            preview(row) === '39.00 EUR'];
  assert.deepEqual([check(a), check(b), check(c)], [[false,true], [true,false], [true,true]]);
});
""")


class ExactEditTests(unittest.TestCase):
    def test_direct_edit_preconditions_and_whole_tree(self):
        # One synthetic attempt. A correct postimage alone can't prove permission.
        def attempt(path, before, old, new, permission):
            if permission is True and before.count(old) == 1 and path.read_bytes() == before:
                path.write_bytes(before.replace(old, new, 1))

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            files = vf.original_files('handoff')
            for name, data in files.items():
                (root / name).parent.mkdir(parents=True, exist_ok=True)
                (root / name).write_bytes(data)
            package = json.loads((root / 'package.json').read_bytes())
            self.assertEqual(package['scripts']['test'], 'node --test test/*.test.js')
            readme = root / 'README.md'
            before = readme.read_bytes()
            old, new = b'Run npm test.', b'Run npm test from the project root.'
            attempt(readme, before, old, new, None)
            vf.verify('handoff', root, False)
            attempt(readme, before, old, new, True)
            vf.verify_exact(root)
            readme.write_bytes(readme.read_bytes().replace(b'planReady', b'completed'))
            with self.assertRaisesRegex(SystemExit, 'README.md'):
                vf.verify_exact(root)

            duplicate = before + old
            for baseline, drift in [(duplicate, duplicate), (before, before + b'Concurrent change.')]:
                readme.write_bytes(drift)
                attempt(readme, baseline, old, new, True)
                self.assertEqual(readme.read_bytes(), drift)
                with self.assertRaisesRegex(SystemExit, 'README.md'):
                    vf.verify('handoff', root, False)
