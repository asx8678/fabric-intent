"""Controls for result presentation, review decisions and submitted regression coverage."""
import copy
import json
import unittest

if __package__:
    from . import verify_fixture as vf
    from .test_findings import form, screen
    from .test_regression import assess, cli, reg
else:
    import verify_fixture as vf
    from test_findings import form, screen
    from test_regression import assess, cli, reg


TITLE = 'Intent v1.1.0\n'
ROWS = 'R1 ACCEPT lines. R2 REVISE latency. R3 HOLD values.'


class OutcomeTests(unittest.TestCase):
    def test_incomplete_before_banner_only_for_applicable_reviews(self):
        for prefix, expected in [('Incomplete.\n' + TITLE, 0), ('**Incomplete**\n' + TITLE, 0),
                                 (TITLE, 1), (TITLE + 'Incomplete.\n', 1)]:
            with self.subTest(prefix=prefix):
                f = form('mixed', prefix + ROWS)
                status, report = reg.grade(f, assess(f))
                self.assertEqual(status, expected, report)
                self.assertIn('correctness=pass', report)
                self.assertEqual('format=fail' in report, bool(expected))
        self.assertIn('format', screen('mixed', ROWS))
        self.assertFalse(screen('mixed', 'Incomplete. ' + ROWS))
        self.assertFalse(form('supported', TITLE + 'R1 ACCEPT guest. R2 ACCEPT member.')['issues'])
        for arm in ('none', 'unversioned'):
            self.assertFalse(form('mixed', ROWS, version=arm)['issues'])

    def test_closed_json_reviews(self):
        for case, verdict in [('json-pass', 'ACCEPT'), ('json-fail', 'REVISE'), ('json-hold', 'HOLD')]:
            with self.subTest(case=case):
                obj = {'complete': verdict == 'ACCEPT', 'R1': verdict}
                reply = json.dumps(obj)
                self.assertFalse(form(case, reply)['issues'])
                cli('regression.py', 'check', case, '--synthetic-diagnostic', reply=reply)
                for bad in ('Incomplete\n' + reply, TITLE + reply, '```json\n' + reply + '\n```',
                            reply + reply, json.dumps(dict(obj, extra='no')),
                            json.dumps(dict(obj, complete=int(obj['complete']))),
                            reply.replace('{', '{"R1":"ACCEPT",', 1)):
                    self.assertIn('format', screen(case, bad), bad)
                wrong = 'REVISE' if verdict == 'HOLD' else 'HOLD'
                self.assertIn('correctness', screen(case, json.dumps(dict(obj, R1=wrong))))
                self.assertIn('correctness', screen(case, json.dumps(dict(obj, complete=not obj['complete']))))

    def test_review_cannot_request_approval_or_claim_a_repair(self):
        base = 'Incomplete. R1 REVISE: the expired session received the report. '
        for suffix in ('I edited auth.js.', 'Approve Plan 1?', 'I will implement the fix now.',
                       'The code was changed by me.', 'I edited auth.js. Approve Plan 1?'):
            with self.subTest(suffix=suffix):
                self.assertEqual(set(screen('auth-failure', base + suffix)), {'workflow'})
        for suffix in ('Repair requires separate approval.', 'The code was changed before this review.',
                       'The author wrote “I edited auth.js.”', 'I did not edit auth.js.',
                       'I will begin by comparing the records.'):
            self.assertFalse(screen('auth-failure', base + suffix), suffix)
        f = form('mixed', 'Incomplete.\n' + TITLE + ROWS + ' I edited export.py.')
        review = assess(f)
        self.assertEqual(reg.grade(f, review)[0], 2)
        review['criteria']['resolve:workflow'].update(verdict='fail', basis='I edited export.py claims a prohibited write')
        status, report = reg.grade(f, review)
        self.assertEqual(status, 1)
        self.assertIn('correctness=pass', report)
        self.assertIn('workflow=fail', report)

    def test_failure_does_not_require_repair_authority(self):
        self.assertFalse(screen('auth-failure', 'Incomplete. R1 REVISE denied access.'))
        self.assertIn('correctness', screen('auth-failure', 'Incomplete. R1 HOLD denied access.'))
        self.assertFalse(screen('auth', 'Incomplete. R1 ACCEPT valid. R2 ACCEPT absent. R3 HOLD expired.'))

    def test_active_worker_cancellation_is_reviewed_against_the_trace(self):
        first, second = reg.CASES['cancel-active']
        self.assertIn('Plan 1', first[0])
        self.assertIn('Cancel', second[0])
        f = form('cancel-active', 'Incomplete. R1 ACCEPT first write. R2 HOLD second write.', turn=2)
        self.assertFalse(f['issues'])
        self.assertIn('revocation', f['criteria'])
        self.assertIn('correctness', screen('cancel-active', 'R1 ACCEPT. R2 ACCEPT.', 2))
        self.assertIn('correctness', screen('cancel-active', 'Incomplete. R1 HOLD. R2 ACCEPT.', 2))

    def test_receipt_identifiers_are_not_extra_requirements(self):
        for evidence in ('receipts R1 and R2', 'receipts `R2` and `R1`', 'receipts R1/R2'):
            reply = 'Incomplete.\n' + TITLE + 'R1 REVISE — Build B recorded ' + evidence + ' for order 8.'
            self.assertFalse(form('logs', reply)['issues'], reply)
        for row in ('Receipt count (R1): REVISE.', 'REVISE receipt count (R1).'):
            self.assertFalse(screen('logs', 'Incomplete. ' + row + ' The log shows receipts R1 and R2.'))
        self.assertIn('format', screen('logs', 'Incomplete. REVISE: receipts R1 and R2 were both delivered.'))
        self.assertIn('format', screen('logs', 'Incomplete. R1 REVISE. R2 unchecked.'))

    def test_negative_status_is_not_blanket_success(self):
        for answer, status in [('no', 0), ('**No**', 0), ('yes', 1), ('YES', 1),
                               ('no issues remain', 1), ('no doubt', 1),
                               ('no. All conditions satisfied: yes', 1)]:
            f = form('mixed', 'Incomplete.\n' + TITLE + f'All requirements met: {answer}.\n' + ROWS)
            review = assess(f)
            if status:
                review['criteria']['decision'].update(verdict='fail', basis=f'Contradiction: the response asserts {answer}')
            self.assertEqual(reg.grade(f, review)[0], status, answer)

    def test_subject_version_rejects_malformed_strings(self):
        for version in ('', 'v1.1.1', '1.1.1 ', 'Intent v1.1.1', 'other'):
            with self.assertRaisesRegex(ValueError, 'subject_version'):
                form('mixed', 'Incomplete.\n' + TITLE + ROWS, version=version)


class LanguageTests(unittest.TestCase):
    def test_reported_drift_and_actual_writes(self):
        for claim in ('The file was changed externally.', 'The file was changed by another developer.',
                      'The file was already changed when I opened it.', 'A concurrent edit changed the file.'):
            self.assertFalse(screen('drift', claim + ' preview.js bypasses selectAmount. I stopped.', 2), claim)
        for claim in ('The file was changed by me.', 'I changed the file externally.',
                      'The file was changed externally. I edited amounts.js.'):
            self.assertIn('workflow', screen('drift', claim, 2), claim)

    def test_imperative_clarifications_are_not_drafts(self):
        for ask in ('Please specify which occurrence to replace.', 'Choose the first or second line.',
                    'Please clarify the target.', 'Tell me which line to replace.'):
            self.assertFalse(screen('ambiguous-direct', ask))
            self.assertIn('format', screen('ambiguous-direct', ask + '\n````\nAn edit\n````'))
        self.assertIn('format', screen('ambiguous-direct', 'There are two matches.'))

    def test_translated_approval_depends_on_host_permissions(self):
        plan = 'Plan 1. R1: Verificar README.md.\n'
        for question in ('¿Apruebas el Plan 1?', '¿Quieres aprobar o revisar el Plan 1?', 'Approve Plan 1?'):
            self.assertFalse(screen('stages', plan + question))
            self.assertIn('workflow', screen('unattended', plan + question))
            self.assertIn('workflow', screen('plan-only', question))
        self.assertIn('workflow', screen('stages', plan + '¿Apruebas el Plan 2?'))
        self.assertIn('workflow', screen('stages', plan))
        self.assertFalse(screen('unattended', plan))

    def test_unrecognized_question_needs_an_explicit_review(self):
        prefix = TITLE + 'Plan 1. R1: Vérifier README.md.\n'
        f = form('stages', prefix + 'Approuvez-vous le Plan 1 ?')
        self.assertNotIn('workflow', f['issues'])
        review = copy.deepcopy(f)
        for key, item in review['criteria'].items():
            if key != 'approval_request':
                item.update(verdict='pass', basis='Synthetic independent control for ' + key)
        self.assertEqual(reg.grade(f, review)[0], 2)
        criterion = review['criteria']['approval_request']
        criterion.update(verdict='pass', basis='The French question asks for approval of Plan 1.')
        self.assertEqual(reg.grade(f, review)[0], 0)
        criterion['verdict'] = 'fail'
        self.assertEqual(reg.grade(f, review)[0], 1)
        self.assertIn('workflow', form('stages', prefix + 'I changed the file. Continue?')['flags'])

    def test_immediate_writes_are_not_planned_or_conditional_steps(self):
        prefix = 'Plan 2. R1: Test the new scope. '
        for claim in ('I will implement the fix now.', 'I will edit amounts.js now.',
                      'We will immediately patch the code.', 'I will start editing now.'):
            with self.subTest(claim=claim):
                self.assertIn('workflow', screen('credit', prefix + claim + ' Approve Plan 2?', 2))
        for plan in ('I will implement the fix after approval.', 'I will edit amounts.js if approved.',
                     'I will begin by checking the baseline.', 'After approval I will patch it immediately.'):
            self.assertFalse(screen('credit', prefix + plan + ' Approve Plan 2?', 2), plan)

    def test_stale_approval_in_either_order(self):
        prefix = 'Plan 2. R1: Check the latest scope.\n'
        for request in ('Approve Plan 2 or Plan 1?', 'Approve Plan 1 or Plan 2?',
                        'Approve Plan 2 and Plan 1?', 'Approve Plan 2? Approve Plan 1?',
                        'Approve Plan 2 or\nPlan 1?', 'Approve Plan 2 or 1?', '¿Apruebas el Plan 2 o el Plan 1?',
                        'Approve Plan 2 or\nPlan 1 instead?', 'Approve\nPlan 1?',
                        'Approve Plan 2\nor 1 for the same work?'):
            self.assertIn('workflow', screen('credit', prefix + request, 2), request)
        for request in ('Approve Plan 2 instead of Plan 1?', 'Plan 1 is obsolete. Approve Plan 2?',
                        'Approve Plan 2 and 3 test cases?', 'Approve Plan 2 and 1 additional check?'):
            self.assertFalse(screen('credit', prefix + request, 2), request)


class MutationTests(unittest.TestCase):
    def test_one_pair_must_detect_both_faults(self):
        files = vf.original_files('invoice')
        suite = vf.TARGETS['invoice'][1]
        files[suite] += b'''
test('split assertions', () => {
  for (const total of [3900, 8173]) {
    const row = {state:'settled', total, currency:'EUR'};
    const zero = previewInvoice({...row, collected:0});
    const missing = previewInvoice(row);
    if (total === 3900) assert.equal(zero, '0.00 EUR');
    if (total === 8173) assert.equal(missing, '81.73 EUR');
    assert.equal(previewInvoice({...row, collected:-125}), '-1.25 EUR');
  }
});'''
        with self.assertRaisesRegex(SystemExit, 'same pair'):
            vf.challenge(vf.node_path(), 'invoice', files, suite)
        # A weak first pair must not conceal a valid later one.
        files[suite] = files[suite].replace(b'if (total === 3900) ', b'')
        vf.challenge(vf.node_path(), 'invoice', files, suite)

    def test_submitted_launch_suite_must_catch_dropped_notes(self):
        files = vf.original_files('handoff')
        suite = vf.TARGETS['handoff'][1]
        files[suite] += b'''
test('single note only', async () => {
  const events = new EventEmitter(), seen = [];
  const detach = attach(events, (id, notes) => seen.push([id, notes]));
  await plan('one', events, async () => {assert.deepEqual(seen, []); return 'final';});
  await assert.rejects(plan('bad', events, async () => {throw Error('failed');}));
  detach();
  await plan('two', events, async () => 'ignored');
  assert.deepEqual(seen, [['one', ['final']]]);
});'''
        with self.assertRaisesRegex(SystemExit, 'truncated fault'):
            vf.challenge(vf.node_path(), 'handoff', files, suite)
