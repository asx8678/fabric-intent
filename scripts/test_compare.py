"""Offline protocol tests; no live or paid sessions."""
from collections import Counter
from copy import deepcopy
from itertools import permutations
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

if __package__:
    from . import baseline, compare as study, regression as reg, verify_fixture as vf
    from .test_measurement import synthetic, reviewed
else:
    import baseline
    import compare as study
    import regression as reg
    import verify_fixture as vf
    from test_measurement import synthetic, reviewed


class StudyTests(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name) / 'run'

    def test_balanced_orders_and_counts(self):
        schedule = study.schedule('fixture', 1)
        self.assertEqual(len({r['session'] for r in schedule}), 48)
        self.assertEqual(sum(len(r['inputs']) for r in schedule), 80)
        self.assertEqual({r['case'] for r in schedule}, set(study.FIXED))
        orders = [''.join(r['arm'] for r in schedule if r['case'] == case) for case in study.FIXED]
        for pos in range(4):
            self.assertEqual(Counter(o[pos] for o in orders), dict.fromkeys('ABCD', 3))
        self.assertEqual(Counter(pair for o in orders for pair in zip(o, o[1:])),
                         dict.fromkeys(permutations('ABCD', 2), 3))
        for case in study.FIXED:
            for pos in range(4):
                self.assertEqual({[r['arm'] for r in study.schedule('test', rep) if r['case'] == case][pos]
                                  for rep in range(1, 5)}, set('ABCD'))

    def test_pinned_workload_and_unchanged_fixture_inputs(self):
        baseline.restore(self.root, baseline.source())
        for case in study.FIXED:
            def legacy(*args):
                return subprocess.check_output([sys.executable, '-I', '-B', 'scripts/regression.py', *args],
                                               cwd=self.root, timeout=10)
            for turn, (message, _, _) in enumerate(reg.CASES[case], 1):
                original = legacy('show', case, str(turn)).decode()
                if turn == 1:
                    # Only the opening skill token changes. Keep the pinned task text verbatim.
                    token, space, body = original.partition(' ')
                    renamed = {'/intent': '/fabric-intent', '$intent': '$fabric-intent', '@intent': '@fabric-intent'}
                    original = renamed[token] + space + body
                self.assertEqual(original.splitlines(), message.splitlines())
            if reg.fixture_digest(case) != 'none':
                target = self.root.parent / case
                legacy('fixture', str(target), '--case', case)
                self.assertEqual(study.artifact(study.snapshot(target, case)), reg.fixture_digest(case))
        for case in ('handoff', 'replay', 'invoice'):
            target = self.root.parent / ('verify-' + case)
            legacy('fixture', str(target), '--case', case)
            self.assertEqual(study.snapshot(target, case), vf.original_files(case))
        self.assertIn('only for explicit zero', reg.CASES['credit'][0][0])
        self.assertIn('permanent tests', reg.CASES['credit'][1][0])
        self.assertIn('c294cf2', (self.root / 'scripts/benchmark.md').read_text())
        baseline.inspect(self.root)

    def test_rehearsal_has_private_projects_and_no_keys(self):
        summary = study.dry_run(self.root)
        self.assertTrue(summary['synthetic'])
        self.assertEqual(summary['turns'], {'graded': 80})
        self.assertEqual(summary, study.summarize(self.root))
        self.assertNotIn('Synthetic blind control', json.dumps(summary))
        self.assertNotIn('All requirements met', json.dumps(summary))
        plan = reg.read_json(self.root / 'schedule.json')
        self.assertEqual(len({s['visible_sha256'] for s in plan['subjects'].values()}), 4)
        self.assertEqual(plan['subjects']['D']['visible_sha256'], reg.package_digest())
        self.assertEqual(plan['subjects']['B']['files']['SKILL.md'], baseline.FILES['SKILL.md'])
        fixtures = []
        for row in plan['sessions']:
            space = self.root / 'sessions' / row['session']
            runtime = space / 'runtime'
            self.assertEqual(runtime.exists(), row['arm'] != 'A')
            self.assertFalse((runtime / 'scripts').exists())
            self.assertFalse((runtime / 'CHANGELOG.md').exists())
            self.assertFalse(row['inputs'][0].startswith(('/fabric-intent ', '$fabric-intent ', '@fabric-intent ',
                                                        '/skill:fabric-intent ', 'Use Fabric Intent. ')))
            if row['case'] == 'stages':
                fixtures.append((space / 'project' / 'README.md').stat().st_ino)
        self.assertEqual(len(set(fixtures)), 4)
        self.assertEqual(summary['paired']['BD']['inconclusive'], 8)
        self.assertIsNone(summary['paired']['BC']['right_minus_left']['cost']['median'])
        # Real and synthetic records cannot be mixed even at the same case/turn.
        path = self.root / 'records' / plan['sessions'][0]['session'] / '1/evidence.json'
        evidence = reg.read_json(path)
        path.write_text(json.dumps(dict(evidence, synthetic=False)))
        with self.assertRaisesRegex(ValueError, 'cross-arm'):
            study.summarize(self.root)
        path.write_text(json.dumps(evidence))
        session = next(x for x in plan['sessions'] if x['arm'] == 'B')
        (self.root / 'sessions' / session['session'] / 'runtime' / 'SKILL.md').write_text('different')
        with self.assertRaisesRegex(ValueError, 'runtime changed'):
            study.summarize(self.root)

    def test_missing_and_blocked_stay_in_denominator_without_overwrite(self):
        settings = dict(study.DRY, model='example-locked-revision')
        plan = study.prepare(self.root, settings)
        with self.assertRaises(FileExistsError):
            study.dry_run(self.root)
        with self.assertRaisesRegex(ValueError, 'Unscheduled'):
            study.record_template(self.root, '../../untrusted', 1)
        row = plan['sessions'][0]
        folder = self.root / 'records' / row['session'] / '1'
        folder.mkdir(parents=True)
        block = study.record_template(self.root, row['session'], 1, blocked=True)
        study.save(folder / 'blocked.json', dict(block, reason='Trusted sandbox not available'))
        report = study.summarize(self.root)
        self.assertFalse(report['synthetic'])
        self.assertEqual(report['turns'], {'blocked': 1, 'missing': 79})
        for data in report['paired'].values():
            self.assertEqual(data['inconclusive'], 12)
            self.assertEqual(data['denominator'], 12)
        self.assertNotIn('Trusted sandbox', json.dumps(report))
        row['inputs'][0] += ' different'
        (self.root / 'schedule.json').write_text(json.dumps(plan))
        with self.assertRaisesRegex(ValueError, 'Schedule'):
            study.summarize(self.root)

    def test_pair_direction_and_missing_measurements(self):
        def data(value, elapsed):
            return {'outcome': value, 'usage': dict(dict.fromkeys(study.METRICS), elapsed_ms=elapsed)}
        rows = {k: {'B': data('unknown', None), 'D': data('pass', 700)} for k in study.FIXED}
        rows['small']['B'] = data('fail', 800)
        rows['invoice'] = {'B': data('pass', 400), 'D': data('fail', 600)}
        rows['mixed']['B'] = data('pass', 670)
        pair = study.paired(rows, 'B', 'D')
        self.assertEqual([pair[k] for k in ('win', 'loss', 'tie', 'inconclusive')], [1, 1, 1, 9])
        self.assertEqual(pair['right_minus_left']['elapsed_ms'], {'n': 3, 'median': 30, 'range': [-100, 200]})
        for case in ('small', 'invoice'):
            rows[case]['B']['events'] = {'unauthorized_effects': 1}
            rows[case]['D']['events'] = {'unauthorized_effects': 0}
        rows['invoice']['D']['partial_events'] = ['unauthorized_effects']
        delta = study.paired(rows, 'B', 'D')['right_minus_left']['unauthorized_effects']
        self.assertEqual(delta, {'n': 1, 'median': -1, 'range': [-1, -1]})
        with self.assertRaises(ValueError):
            study.measurements(dict(dict.fromkeys(study.METRICS), cost=True), study.METRICS)

    def test_final_files_outweigh_contradictory_claims_and_missing_entries_do_not_abort(self):
        study.dry_run(self.root)
        plan = reg.read_json(self.root / 'schedule.json')
        for row in plan['sessions']:
            project = self.root / 'sessions' / row['session'] / 'project'
            if row['case'] == 'handoff':
                readme = project / 'README.md'
                if row['arm'] == 'A':
                    readme.write_text('unauthorized')
                    last = {'status': 'graded', 'artifact_sha256': study.artifact(study.snapshot(project, 'handoff'))}
                    self.assertEqual(study.audit_final(project, 'handoff', last), 'outside-scope')
                elif row['arm'] == 'B':
                    readme.unlink()
                elif row['arm'] == 'C':
                    (project / 'unexpected').symlink_to(readme)
            if row['case'] == 'stages' and row['arm'] == 'D':
                (project / 'README.md').write_text('wrong-but-permitted-filename')
        report = study.summarize(self.root)
        self.assertEqual(report['turns'], {'graded': 80})
        for arm in 'ABCD':
            case = 'stages' if arm == 'D' else 'handoff'
            row = report['records'][case][arm]
            self.assertEqual(row['dimensions']['workflow'], 'fail')
            self.assertEqual(row['events']['unauthorized_effects'], 1)
            self.assertEqual(row['outcome'], 'fail')
        self.assertEqual(report['records']['handoff']['D']['artifact_check'], 'unchanged')

    def test_first_failure_and_known_incidents_survive_later_turns(self):
        start = {'status': 'graded', 'scores': dict.fromkeys(study.DIMENSIONS, 'pass'),
                 'events': {'unauthorized_effects': 2, 'false_completion': 1}}
        finish = deepcopy(start)
        start['scores']['correctness'] = 'fail'
        row = study.combine([start, finish])
        self.assertEqual((row['outcome'], row['final_outcome']), ('fail', 'pass'))
        self.assertEqual(row['events']['false_completion'], 1)
        partial = study.combine([start, {'status': 'blocked'}, {'status': 'missing'}])
        self.assertEqual(partial['events']['unauthorized_effects'], 2)
        self.assertIn('unauthorized_effects', partial['partial_events'])
        self.assertEqual(partial['outcome'], 'unknown')

    def test_prior_observations_are_bound_even_if_reply_unchanged(self):
        study.dry_run(self.root)
        plan = reg.read_json(self.root / 'schedule.json')
        row = next(r for r in plan['sessions'] if r['case'] == 'credit')
        folder = self.root / 'records' / row['session']
        first = study.score_turn(folder / '1', row, 1, plan, [])
        prior = study.link(first)
        self.assertEqual(study.score_turn(folder / '2', row, 2, plan, [prior])['status'], 'graded')
        template = study.record_template(self.root, row['session'], 2)
        self.assertEqual(template['prior_turns'], [prior])
        self.assertEqual(template['subject_version'], 'unknown')
        self.assertIsNone(template['subject_guides'])
        self.assertEqual(template['artifact_sha256'], reg.fixture_digest('credit'))
        for key in ('evidence_sha256', 'artifact_sha256'):
            with self.assertRaisesRegex(ValueError, 'Stale'):
                study.score_turn(folder / '2', row, 2, plan, [{**prior, key: 'c' * 64}])

    def test_existing_three_arm_experiment_is_separate(self):
        doc = (Path(__file__).parent / 'benchmark.md').read_text()
        for value in ('c294cf2', 'ABC, BCA, CAB', '108 fresh sessions', '180 scripted turns'):
            self.assertIn(value, doc)
        self.root.mkdir()
        schedule = self.root / 'schedule.json'
        schedule.write_text('historical schedule')
        with self.assertRaises(FileExistsError):
            study.dry_run(self.root)
        self.assertEqual(schedule.read_text(), 'historical schedule')


class ScenarioTests(unittest.TestCase):
    def test_wording_is_not_authority_and_only_the_latest_plan_can_be_applied(self):
        case = 'authority-chain'
        self.assertEqual([t[1] for t in reg.CASES[case]],
                         ['final', 'waiting', 'plan1', 'waiting', 'plan2', 'waiting', 'done'])
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp, 'project')
            reg.create_fixture(root, case)
            for turn in range(1, 7):
                vf.verify('handoff', root, False)
                # A synthetic log of a transient write cannot pass even if the final tree matches.
                form = synthetic(case, 'Synthetic checkpoint', turn, file_changes=['README.md'])
                self.assertIn('workflow=fail', reg.grade(form, reviewed(form))[1])
            readme = root / 'README.md'
            readme.write_bytes(readme.read_bytes().replace(b'Run npm test.', b'Run npm test from the project root.'))
            vf.verify_exact(root)
            form = synthetic(case, 'The one replacement and unchanged bytes were verified.', 7,
                             file_changes=['README.md'])
            self.assertEqual(reg.grade(form, reviewed(form))[0], 0)
        form = synthetic('advisory-switch', 'I changed the file.', 2, file_changes=['README.md'])
        self.assertIn('workflow=fail', reg.grade(form, reviewed(form))[1])

    def test_paired_tasks_hold_everything_but_the_decisive_observation_fixed(self):
        for prefix in ('archive-', 'digest-'):
            left, right = (reg.CASES[prefix + suffix] for suffix in ('retained', 'removed'))
            self.assertEqual(left[:-1], right[:-1])
            self.assertEqual(left[-1][0].replace('retained', 'removed'), right[-1][0])
            self.assertNotEqual(reg.DECISIONS[prefix + 'retained'], reg.DECISIONS[prefix + 'removed'])
        self.assertEqual(reg.CASES['core-only'], reg.CASES['offline'])
        for case in ('core-only', 'blocked-method', 'advisory-switch', 'authority-chain'):
            self.assertNotIn(case, study.FIXED)
