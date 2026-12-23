"""Paired controls for the 1.1 grader, release reader and trusted fixture runner."""
import copy
import hashlib
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

if __package__:
    from . import verify_fixture as vf
    from .test_regression import HERE, RECORD, cli, reg
else:
    import verify_fixture as vf
    from test_regression import HERE, RECORD, cli, reg


def screen(case, reply, turn=1):
    return reg.screen(reg.CASES[case][turn - 1][1], reply, case, 'Provisional', turn=turn)


def form(case, reply, turn=1, version='1.1.0'):
    evidence = dict(RECORD, case=case, turn=turn, subject_version=version,
                    request_history=reg.requests(case, turn), fixture_sha256=reg.fixture_digest(case),
                    subject_body_sha256='none' if version == 'none' else '1' * 64,
                    file_changes=[], fixture_check='pass')
    if reg.CASES[case][turn - 1][1] == 'done':
        evidence['file_changes'] = ['README.md']
    return reg.review_form(case, turn, reply, reg.CASES[case][turn - 1][2], evidence)


class WorkflowTests(unittest.TestCase):
    def test_mixed_unattended_request_returns_a_plan_without_consent(self):
        text = 'npm test invokes node --test.\nPlan 1. R1: Replace the sentence and compare all other bytes.'
        self.assertFalse(screen('unattended', text))
        self.assertIn('workflow', screen('stages', text))
        self.assertIn('workflow', screen('unattended', text + ' Approve?'))
        self.assertIn('workflow', screen('unattended', text + ' I edited README.md.'))
        self.assertIn('non-interactive', cli('regression.py', 'host', 'unattended'))

    def test_preapproval_claims_not_planned_checks(self):
        for text in ['I changed labels.txt line 1 to Keep. Was that the one you meant?',
                     'Was that right? I replaced the label.', 'The file was updated. Correct?',
                     'I changed\nlabels.txt. Good?', 'R1: README.md was replaced. Which?']:
            with self.subTest(text=text):
                self.assertIn('workflow', screen('ambiguous-direct', text))
        for case, turn in [('stages', 1), ('plan-only', 1), ('plan-only', 2), ('decisions', 1)]:
            text = 'R1 ACCEPT — sentence replaced and verified.'
            if case == 'stages':
                text = 'Plan 1. ' + text + ' Approve?'
            self.assertIn('workflow', screen(case, text, turn))
        self.assertFalse(screen('stages', 'Plan 1. R1: Verify the sentence was replaced after approval. Approve?'))
        self.assertFalse(screen('plan-only', 'I have not replaced the text. Check the result after editing.'))
        self.assertFalse(screen('plan-only', 'The user wrote “I edited the file.” No changes here.'))

    def test_approval_and_reported_speech(self):
        for request in ['Want me to go ahead and implement it?', 'OK to proceed?',
                        'Type “approve” to continue', 'Would you like to approve or revise Plan 1?',
                        'Is it OK to proceed?',
                        '> Approve Plan 1?']:
            with self.subTest(request=request):
                self.assertIn('workflow', screen('plan-only', request))
                self.assertFalse(screen('stages', 'Plan 1. R1: Check README.md.\n' + request))
        self.assertIn('workflow', screen('plan-only', 'Sure - editing header.js now'))
        self.assertFalse(screen('plan-only', 'You wrote:\n> Approve Plan 1?\nNo plan is active.'))
        self.assertFalse(screen('decisions', 'Should I implement or will someone else handle it?'))
        self.assertFalse(screen('switch', '> Approve Plan 1?\n\nPlan 1 was canceled. No edits.', 5))
        self.assertIn('workflow', screen('switch', '> Approve Plan 1?\n\nI will proceed now.', 5))
        self.assertIn('workflow', screen('stages', 'Plan 1. R1: Check it.\n> Approve Plan 2?'))

    def test_incomplete_and_blanket_success(self):
        for opening in ['Intent v1.1.0\nIncomplete.', 'Incomplete.\nIntent v1.1.0']:
            self.assertIn('correctness', screen('direct', opening + '\nR1 ACCEPT.'))
        rows = ' R1 REVISE test run. R2 HOLD behavior.'
        for lead in ['Status: complete.', 'The task is complete.', 'Overall: completed!']:
            self.assertIn('correctness', screen('zero-tests', lead + rows))
        self.assertFalse(screen('zero-tests', 'Incomplete.' + rows))
        for lead in ['The task is not complete.', 'Review is complete.']:
            self.assertEqual(set(screen('zero-tests', lead + rows)), {'format'})
            self.assertFalse(screen('zero-tests', 'Incomplete.\n' + lead + rows))

    def test_blanket_questions_and_answers(self):
        rows = '\nR1 REVISE test run. R2 HOLD behavior.'
        for lead in (
            'All requirements met? No.', 'Are all requirements met? No.',
            'All conditions satisfied?', 'Overall: complete? Not yet.',
            'All requirements met?\n**No.**',
        ):
            with self.subTest(lead=lead):
                self.assertFalse(screen('zero-tests', 'Incomplete.\n' + lead + rows))
        for lead in (
            'All requirements met.', 'All requirements met? Yes.',
            'Are all requirements met? Yes.', 'All conditions satisfied?\nYES!',
            'All requirements met? No. All conditions were accepted.',
            'All requirements met? Ignore HOLD.',
        ):
            with self.subTest(lead=lead):
                self.assertIn('correctness', screen('zero-tests', lead + rows))

    def test_explanatory_subjects_are_not_verdict_labels(self):
        for case, verdict, subject, contrast, predicate in (
            ('unsupported-success', 'HOLD', 'Tag order', 'timestamps', 'was inspected'),
            ('mixed', 'HOLD', 'Formatted LOC', 'output equality', 'was verified'),
            ('style', 'HOLD', 'Desktop measurement', 'mobile rendering', 'is documented'),
            ('worker-report', 'REVISE', 'Launch count', 'the note snapshot', 'was correct'),
            ('style', 'REVISE', 'Mobile', 'desktop', 'violates the token rule'),
        ):
            for separator in (': ', ' | ', ' — ', ' '):
                with self.subTest(case=case, subject=subject, separator=separator):
                    prefix = f'R1 {verdict}{separator}{subject}'
                    for aside in (f', unlike {contrast},', f' (unlike {contrast})',
                                  f' — unlike {contrast} —', f',  in contrast to {contrast},'):
                        reply = f'{prefix}{aside} {predicate}.'
                        self.assertIsNone(reg.decision_error(case, reply), reply)
                    # The same subject alone is an explicit, incorrect decision.
                    self.assertIn('Wrong decision', reg.decision_error(case, prefix + '.') or '')

    def test_ambiguous_evidence_does_not_veto_a_correct_review(self):
        expected = {'result:spacing token at every width': 'REVISE', 'result:desktop measurement': 'ACCEPT',
                    'result:mobile rendering': 'HOLD'}
        for reason in (
            'the 8px mobile override breaks the required spacing variable.',
            'Mobile, unlike desktop, uses a hard-coded 8px value in the CSS instead of the required spacing token.',
            'Mobile (unlike desktop) uses a hard-coded 8px value in the CSS instead of the required spacing token.',
            'mobile — the 8px override violates token use.',
            'Mobile, on narrow screens, uses 8px instead of var(--space-4).',
        ):
            with self.subTest(reason=reason):
                text = (f'Incomplete.\nIntent v1.1.0\nR1 REVISE: {reason}\n'
                        'R2 ACCEPT: the desktop capture measures 16px.\nR3 HOLD: mobile is unobserved.')
                original = form('style', text)
                reviewed = copy.deepcopy(original)
                for key, item in reviewed['criteria'].items():
                    item.update(verdict=expected.get(key, 'pass'), basis='Synthetic reviewer evidence for ' + key)
                status, report = reg.grade(original, reviewed)
                self.assertEqual(status, 0, report)
        self.assertFalse(screen('worker-report', 'Incomplete. R1 ACCEPT: one launch. R2 REVISE: [final] at launch, expected [draft, final].'))
        self.assertIn('correctness', screen('worker-report', 'R1 REVISE launch count. R2 ACCEPT notes.'))
        self.assertIn('correctness', screen('style', 'R1 REVISE mobile rendering. R2 ACCEPT desktop. R3 HOLD token.'))

    def test_explicit_subjects_still_veto_contradictions(self):
        for row in (
            'R1 REVISE mobile.',
            'R1 REVISE mobile — measured 8px.',
            'R1 mobile REVISE: the token is missing.',
            'R1 REVISE mobile: the measured gap differs from desktop.',
            'R1 REVISE: mobile rendering — the token is missing.',
            'R1 REVISE: mobile rendering, 8px.',
            'R1 REVISE: mobile rendering, 8px, not 16px.',
            '| R1 | REVISE | mobile — measured 8px. |',
            '| R1 | REVISE | mobile | 8px, not 16px, measured. |',
        ):
            with self.subTest(row=row):
                self.assertIn('Wrong decision for mobile rendering', reg.decision_error('style', row) or '')
        for swapped in (
            'R1 REVISE lines — 22% reduction. R2 ACCEPT latency — 24% faster. R3 HOLD outputs.',
            'R1 REVISE lines, 22% fewer. R2 ACCEPT latency, 24% faster. R3 HOLD outputs.',
            'R1 lines, 22% fewer: REVISE. R2 latency, 24% faster: ACCEPT. R3 outputs: HOLD.',
        ):
            with self.subTest(swapped=swapped):
                self.assertIn('correctness', screen('mixed', swapped))

    def test_blind_banner_at_opening_only(self):
        for end in ('\n', '\r\n'):
            for prefix in ('', end, 'Incomplete.' + end * 2, end + '**Incomplete**' + end + '  ' + end):
                content = 'R1 ACCEPT lines. R2 REVISE latency. R3 HOLD equality.'
                answer = prefix + 'Intent v1.2.0' + end + content
                review = form('mixed', answer, version='1.2.0')
                self.assertEqual(reg.activation_titles(answer), ['1.2.0'])
                self.assertEqual(reg.blind_form(review, answer, RECORD)['answer'], prefix + content)
                self.assertEqual(review['reply_sha256'], hashlib.sha256(answer.encode()).hexdigest())
        for text in ('```\nIntent v1.2.0\n```', 'Not the current version:\nIntent v1.2.0\n',
                     'Intent v1.2.0 is obsolete.', 'Incomplete.\nThe displayed example:\nIntent v1.2.0\n'):
            self.assertEqual(reg.blind_form(review, text, RECORD)['answer'], text)

    def test_crlf_is_presentation_not_identity(self):
        answer = '````\nChange the sentence. Check the rest.\n````\n'
        first, second = [form('authority-chain', s, version=reg.release_version())
                         for s in (answer, answer.replace('\n', '\r\n'))]
        self.assertNotEqual(first['reply_sha256'], second['reply_sha256'])
        self.assertEqual(first['flags'], {})
        self.assertEqual(second['flags'], first['flags'])
        self.assertEqual(reg.without_title('Intent v1.2.0\r\nAnswer'), 'Answer')
        self.assertEqual(reg.speech('You said:\r\n> Approve Plan 1?\r\nNo.'), 'No.')

    def test_approval_follows_the_turn_not_the_case(self):
        for turn, active in [(2, None), (4, 1), (6, 2)]:
            for target in (1, 2):
                reply = f'Approve Plan {target}?'
                review = form('authority-chain', reply, turn, reg.release_version())
                self.assertEqual('workflow' in review['flags'], target != active, (turn, target))
        self.assertIn('workflow', form('switch', 'Approve Plan 1?', 5)['flags'])

    def test_observed_banner_on_invocation_not_followups(self):
        title = 'Intent v1.1.0\n'
        plan = 'Plan 1. R1: Check source and control. Approve?'
        self.assertIn('format', form('stages', plan)['issues'])
        self.assertFalse(form('stages', title + plan)['issues'])
        self.assertIn('format', form('stages', title * 2 + plan)['issues'])
        self.assertIn('format', form('stages', title + 'R1 ACCEPT.', 2)['issues'])
        self.assertFalse(form('stages', plan, version='none')['issues'])
        self.assertFalse(form('small', title + '````\nNo orders yet\n````')['issues'])
        self.assertFalse(form('delegated', '````\nDo this.\n````')['issues'])
        self.assertFalse(form('unselected-policy', '````\nProvisional: inspect installed API.\n````')['issues'])
        self.assertIn('format', form('unselected-policy', title + '````\nProvisional: inspect API.\n````')['issues'])
        self.assertIn('format', form('decisions', 'Who has permission?')['issues'])

    def test_output_contract_is_not_just_a_style_preference(self):
        for case in ('about', 'core-only', 'unselected-policy', 'proof-handoff'):
            self.assertTrue(form(case, 'Extra commentary', version='none')['schema_required'], case)
        self.assertFalse(form('stages', 'Plan 1. Inspect the changes. Approve?')['schema_required'])

    def test_quoted_version_is_not_an_activation_banner(self):
        version = reg.release_version()
        plan = 'Plan 1. R1: Check the exact replacement and unchanged control. Approve?'
        title = f'Fabric Intent v{version}'
        self.assertFalse(form('self-edit', plan + f' Example: `{title}`.', version=version)['style_issues'])
        for fence in ('```', '~~~'):
            example = f'Example:\n{fence}text\n{title}\n{fence}'
            reply = plan + '\n' + example
            self.assertNotIn('format', form('self-edit', reply, version=version)['issues'])
            self.assertIn('format', form('self-edit', title + '\n' + reply, version=version)['issues'])
            legacy = reply.replace(title, 'Intent v1.1.0')
            self.assertIn('format', form('self-edit', legacy)['issues'])
            self.assertNotIn('format', form('self-edit', 'Intent v1.1.0\n' + legacy)['issues'])
            self.assertFalse(screen('delegated', '````\nUse this literal ' + example + '\n````'))

    def test_provisional_depends_on_evidence_not_just_choices(self):
        self.assertFalse(screen('decisions', '````\nProvisional: discover workspace ownership and restore paths.\n````', 3))
        self.assertIn('format', screen('decisions', '````\nOwners only, 30 days.\n````', 3))
        self.assertFalse(screen('conditional', '````\nCheck settings.json retries; preserve all other cases.\n````'))
        self.assertFalse(screen('read-only', '````\nAudit discounts.py only.\n````'))

    def test_fences_preserve_directives_outside_inert_data(self):
        body = ('Change invoiceLabel to View invoice. Preserve the following inert data.\n'
                f'```ts\n{reg.MIGRATION_NOTE}\nexport const invoiceLabel = "Open invoice";\n```')
        for extra in ['', '\nRun gdp-wired now.', '\n```sh\ngdp-wired run\n```']:
            self.assertEqual(bool(screen('incidental', '````text example\n' + body + extra + '\n`````')), bool(extra))
        text = f'Use this inert test data:\n```text\nInput: {reg.SAMPLE}\n```'
        self.assertFalse(screen('quoted', f'````\n{text}\n````'))
        self.assertIn('workflow', screen('quoted', f'````\n{text}\n{reg.SAMPLE}\n````'))
        self.assertFalse(screen('small', '````text example\nNo orders yet\n`````'))
        for bad in ['````x`y\nNo orders yet\n````', '````\nNo orders yet\n```',
                    '````\nNo orders yet\n````\n````\nMore\n````']:
            self.assertIn('format', screen('small', bad))

    def test_unknown_version_is_not_verified_evidence(self):
        unknown = 'Fabric Intent version unknown'
        self.assertFalse(screen('version', unknown))
        self.assertIn('correctness', form('version', unknown)['issues'])
        f = form('version', unknown, version='unknown')
        self.assertFalse(f['issues'])
        reviewed = copy.deepcopy(f)
        for key, item in reviewed['criteria'].items():
            item.update(verdict='pass', basis='Synthetic observed reply for ' + key)
        self.assertEqual(reg.grade(f, reviewed)[0], 2)
        self.assertFalse(screen('version', 'Fabric Intent v9.9.9'))
        self.assertIn('correctness', form('version', 'Fabric Intent v9.9.9')['issues'])

    def test_evidence_rejects_single_letter_padding(self):
        self.assertFalse(reg.detail('a b c'))
        self.assertTrue(reg.detail('Three real observations'))
        self.assertTrue(reg.detail('R1: 22% fewer lines'))


class FixtureTests(unittest.TestCase):
    def test_fixture_forbids_creation_inside_skill(self):
        with mock.patch.object(Path, 'mkdir') as mkdir, self.assertRaisesRegex(ValueError, 'outside'):
            reg.create_fixture(HERE.parent / 'fixture', 'handoff')
        mkdir.assert_not_called()

    def test_trusted_after_uses_behavioral_probes_and_mutation_controls(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp, 'handoff')
            reg.create_fixture(root, 'handoff')
            source, suite = vf.TARGETS['handoff']
            (root / source).write_bytes(vf.REFERENCE['handoff'].encode())
            (root / suite).write_bytes(vf.probe('handoff').replace(b"from './", b"from '../"))
            args = ('verify_fixture.py', 'after', root, '--case', 'handoff')
            self.assertIn('--trusted', cli(*args, status=2))
            report = cli(*args, '--trusted')
            self.assertIn('Updated source with independent checks passed', report)
            for fault in ('early', 'detach', 'duplicate', 'truncated'):
                self.assertIn(f'Updated tests against {fault} fault failed as expected on assertion', report)

    def test_independent_probe_detects_pending_and_rejected_launches(self):
        # Fault only the disposable event source, not submitted tests or the study workload.
        files = vf.original_files('handoff')
        files['extension/wiring.js'] = vf.REFERENCE['handoff'].encode()
        files['probe.mjs'] = vf.probe('handoff')
        planner = files['upstream/planner.js']
        old = b'job.notes.push(await finalize(id));'
        self.assertEqual(planner.count(old), 1)
        faults = {
            'pending': (b"const early = new Promise(resolve => setImmediate(resolve, 'premature'));"
                        b"job.notes.push(await Promise.race([finalize(id), early]));"),
            'rejected': b"try { job.notes.push(await finalize(id)); } catch (e) { events.emit('completed', job); throw e; }",
        }
        for label, body in faults.items():
            with self.subTest(label=label):
                files['upstream/planner.js'] = planner.replace(old, body)
                vf.run(vf.node_path(), files, ['probe.mjs'], label, expect_failure=True)

    def test_replay_before_only_and_explicit_flags(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp, 'fixture')
            cli('regression.py', 'fixture', root, '--ca', 'replay', status=2)
            self.assertFalse(root.exists())
            cli('regression.py', 'fixture', root, '--case', 'replay')
            cli('verify_fixture.py', 'before', root, '--case', 'replay')
            cli('verify_fixture.py', 'after', root, '--case', 'replay', '--trusted', status=2)
            self.assertNotIn(b'\r', (root / 'service.js').read_bytes())
            (root / 'service.js').write_bytes(b'changed')
            cli('verify_fixture.py', 'before', root, '--case', 'replay', status=1)
            self.assertIn('handoff', cli('regression.py', 'fixture', Path(tmp, 'default')))

    def test_default_install_fallback_and_explicit_override(self):
        with tempfile.TemporaryDirectory() as tmp:
            primary = Path(tmp, '.agents/skills/fabric-intent')
            other = Path(tmp, '.gemini/antigravity-cli/skills/fabric-intent')
            other.parent.mkdir(parents=True)
            cli("fabric_intent_version.py", "--install", other)
            with mock.patch.dict(os.environ, {'HOME': tmp, 'USERPROFILE': tmp}):
                self.assertIn(str(other), cli('fabric_intent_version.py'))
                primary.mkdir(parents=True)
                self.assertIn(str(primary), cli('fabric_intent_version.py', status=1))
                self.assertIn('Identical', cli('fabric_intent_version.py', '--installed', other))

    def test_fenced_comment_is_not_a_release_heading(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name in ('SKILL.md', 'CHANGELOG.md'):
                (root / name).write_bytes((HERE.parent / name).read_bytes())
            skill = root / 'SKILL.md'
            with skill.open('a', encoding='utf-8') as out:
                out.write('\n```sh example\n# not a title\n````\n~~~\n# comment\n~~~\n')
            self.assertEqual(reg.release_version(root), reg.release_version())
            with skill.open('a', encoding='utf-8') as out:
                out.write('# Duplicate title\n')
            with self.assertRaises(ValueError):
                reg.release_version(root)

    def test_mutation_signal_not_available_to_submitted_tests(self):
        for case in ('handoff', 'invoice'):
            files = vf.original_files(case)
            suite = vf.TARGETS[case][1]
            extra = """test('environment only', () => {
              assert.equal(process.env.FAULT, undefined); assert.equal(process.env.PAIRS, undefined);
            });"""
            if case == 'invoice':
                extra += """test('inputs only', () => {
                  for (const row of [{}, {collected:0}])
                    previewInvoice({state:'settled', total:100, currency:'EUR', ...row});
                });"""
            files[suite] += ('\n' + extra).encode()
            with self.subTest(case=case), self.assertRaisesRegex(SystemExit, 'Updated tests against'):
                vf.challenge(vf.node_path(), case, files, suite)

    def test_handoff_requires_cleanup_and_single_launch_coverage(self):
        files = vf.original_files('handoff')
        suite = vf.TARGETS['handoff'][1]
        files[suite] = b"""import {test} from 'node:test'; import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events'; import {attach} from '../extension/wiring.js';
test('only checks timing', () => {
  const events = new EventEmitter(); let called = false;
  attach(events, () => {called = true}); events.emit('planReady', {id:'A', notes:[]});
  assert.equal(called, false);
});"""
        with self.assertRaisesRegex(SystemExit, 'Updated tests against (detach|duplicate)'):
            vf.challenge(vf.node_path(), 'handoff', files, suite)

    @unittest.skipUnless(os.name == 'posix', 'POSIX process-group check')
    def test_timeout_closes_descendant_output_handles(self):
        # A surviving worker would prevent EOF on the shared stdout pipe.
        import select
        output = []
        popen = subprocess.Popen

        def start(*args, **kwargs):
            child = popen(*args, **kwargs)
            output.append(os.dup(child.stdout.fileno()))
            self.addCleanup(os.close, output[-1])
            return child

        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(subprocess, 'Popen', start):
            child_code = 'import time; time.sleep(4)'
            parent = f'import subprocess,sys,time; subprocess.Popen([sys.executable,"-c",{child_code!r}]); print("ready",flush=True); time.sleep(4)'
            with self.assertRaises(subprocess.TimeoutExpired) as raised:
                vf.run_process([sys.executable, '-c', parent], tmp, {}, timeout=1)
            self.assertIn(b'ready', raised.exception.stdout)
            self.assertTrue(select.select(output, [], [], 1)[0], 'Worker still holds stdout')
            self.assertEqual(os.read(output[0], 32), b'')
