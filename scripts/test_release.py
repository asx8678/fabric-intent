"""Release, host permission and supplemental replay controls (no live model)."""
import json
from pathlib import Path
import re
import shutil
import tempfile
import unittest

if __package__:
    from .test_regression import HERE, cli, reg
else:
    from test_regression import HERE, cli, reg


class VersionTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.installed = Path(tmp.name, 'intent')
        self.args = ('intent_version.py', '--installed', self.installed)

    def install(self):
        self.installed.mkdir()
        for name in ('SKILL.md', 'CHANGELOG.md'):
            shutil.copyfile(HERE.parent / name, self.installed / name)
        for name in ('agents', 'assets', 'references', 'scripts'):
            shutil.copytree(HERE.parent / name, self.installed / name)
        title = (self.installed / 'SKILL.md').read_text().split('\n# Intent v', 1)[1]
        return title.splitlines()[0]

    def test_missing_and_matching_install(self):
        self.assertIn('missing', cli(*self.args, status=1).lower())
        release = self.install()
        report = cli(*self.args)
        for source in ('Repository', 'Installed'):
            self.assertRegex(report, rf'{source}:\s+{re.escape(release)}\n')
        self.assertIn('Up to date', report)
        self.assertIn('Identical', report)

    def test_same_version_different_package(self):
        self.install()
        guide = self.installed / 'references/handoff.md'
        original = guide.read_bytes()
        guide.write_bytes(original + b' ')
        self.assertIn('references/handoff.md', cli(*self.args, status=1))
        guide.unlink()
        self.assertIn('references/handoff.md', cli(*self.args, status=1))
        guide.write_bytes(original)
        (guide.parent / 'obsolete.md').touch()
        self.assertIn('references/obsolete.md', cli(*self.args, status=1))

    def test_links_and_unexpected_top_level_files(self):
        self.install()
        extra = self.installed / 'obsolete.txt'
        extra.write_text('Unexpected package content')
        self.assertIn('extra: obsolete.txt', cli(*self.args, status=1))
        extra.unlink()
        extra.symlink_to(self.installed / 'SKILL.md')
        self.assertIn('unexpected package link', cli(*self.args, status=1))

    def test_cache_exclusions_do_not_hide_links(self):
        self.install()
        cache = self.installed / 'references' / '__pycache__'
        cache.mkdir(exist_ok=True)
        self.assertIn('Identical', cli(*self.args))
        shutil.rmtree(cache)
        cache.symlink_to(self.installed / 'assets', target_is_directory=True)
        self.assertIn('unexpected package link', cli(*self.args, status=1))

    def test_hidden_files_and_nested_cache_links_are_not_identical(self):
        self.install()
        extra = self.installed / '.agent.md'
        extra.write_text('Unexpected instructions')
        self.assertIn('extra: .agent.md', cli(*self.args, status=1))
        extra.unlink()
        cache = self.installed / 'scripts' / '__pycache__'
        cache.mkdir(exist_ok=True)
        (cache / 'generated.pyc').touch()
        self.assertIn('Identical', cli(*self.args))
        (cache / 'nested').symlink_to(self.installed / 'assets', target_is_directory=True)
        self.assertIn('unexpected package link', cli(*self.args, status=1))

    def test_stale_inconsistent_and_missing_release(self):
        release = self.install()
        skill = self.installed / 'SKILL.md'
        log = self.installed / 'CHANGELOG.md'
        body = skill.read_text()
        skill.write_text(body.replace('# Intent v' + release, '# Intent v0.9.0'))
        self.assertIn('title', cli(*self.args, status=1).lower())
        skill.write_text(body.replace(release, '0.9.0'))
        self.assertIn('CHANGELOG.md', cli(*self.args, status=1))
        log.write_text(log.read_text().replace(release, '0.9.0'))
        self.assertIn('Version mismatch', cli(*self.args, status=1))
        for bad in ('', '1.0', '01.2.3', 'latest'):
            skill.write_text(body.replace(release, bad))
            self.assertIn('version', cli(*self.args, status=1).lower())
        skill.write_text('---\nname: intent\n---\n# Intent\n')
        self.assertIn('unversioned', cli(*self.args, status=1).lower())

    def test_version_queries_do_not_substitute_the_evaluator(self):
        for case, command in [('version', '/intent version'), ('skill-version', '/skill:intent version')]:
            self.assertEqual(cli('regression.py', 'show', case).strip(), command)
            args = ('regression.py', 'check', case)
            cli(*args, reply='Intent v0.8.1')
            for wrong in ('1.0.0', 'Intent v01.0.0', 'Intent v1.0.0\nInstalled: 1.0.0'):
                cli(*args, reply=wrong, status=1)
        record = dict(case='version', turn=1, environment='Synthetic loaded copy',
                      actions='No tools were used', outputs='Observed version reply', subject_version='0.8.1')
        form = reg.review_form('version', 1, 'Intent v0.8.1', 'Compare version', record)
        self.assertEqual(form['subject_version'], '0.8.1')
        self.assertNotEqual(form['evaluator_version'], form['subject_version'])
        self.assertFalse(form['issues'])
        wrong = reg.review_form('version', 1, 'Intent v1.0.0', 'Compare version', record)
        self.assertIn('correctness', wrong['issues'])
        preview = json.loads(cli('regression.py', 'rubric', 'version', reply='Intent v0.8.1'))
        self.assertEqual(preview['subject_version'], 'unknown')
        for version, status in [('0.8.1', 0), ('0.8.2', 1), ('unknown', 2)]:
            form = reg.review_form('version', 1, 'Intent v0.8.1', 'Compare version',
                                   {**record, 'subject_version': version})
            review = json.loads(json.dumps(form))
            for key, item in review['criteria'].items():
                item.update(verdict='pass', basis=f'Independent record supports {key}')
            self.assertEqual(reg.grade(form, review)[0], status)


class ReplayTests(unittest.TestCase):
    def test_supplemental_fixtures_have_exact_sources_and_reject_drift(self):
        expected = {
            'inactive': {'money.js': b"export const money = n => 'USD ' + n.toFixed(2);\n",
                         'invoice.js': b"import {money} from './money.js';\nexport const display = n => 'USD ' + n;\n"},
            'ambiguous-direct': {'labels.txt': b'Save\nSave\n'},
            'self-edit': {'SKILL.md': b'---\nname: intent\ndescription: Test copy of Intent\n---\n\n# Intent\n\nKeep replies short.\n'},
        }
        with tempfile.TemporaryDirectory() as tmp:
            for case, files in expected.items():
                root = Path(tmp, case)
                cli('regression.py', 'fixture', root, '--case', case)
                self.assertEqual({f.name: f.read_bytes() for f in root.iterdir()}, files)
                check = ('verify_fixture.py', 'before', root, '--case', case)
                cli(*check)
                cli('verify_fixture.py', 'after', root, '--case', case, '--trusted', status=2)
                extra = root / 'unexpected'
                extra.touch()
                cli(*check, status=1)
                extra.unlink()
                target = root / next(iter(files))
                target.write_bytes(target.read_bytes() + b' ')
                cli(*check, status=1)
                target.unlink()
                cli(*check, status=1)

    def test_only_the_host_changes_for_identical_requests(self):
        message = reg.CASES['direct'][0][0]
        plan = 'Plan 1. R1: Check the literal and unchanged control. Approve?'
        done = 'R1 ACCEPT. I changed README.md and compared the entire fixture.'
        hosts = set()
        for case, expected in [('direct', 'done'), ('direct-allowed', 'done'),
                               ('direct-gated', 'plan1'), ('direct-unknown', 'ask')]:
            request, mode, _ = reg.CASES[case][0]
            self.assertEqual((request, mode), (message, expected))
            self.assertEqual(reg.WORKFLOW_FIXTURES[case], 'handoff')
            hosts.add(cli('regression.py', 'host', case))
            reply = {'plan1': plan, 'done': done, 'ask': 'Is write access granted?'}[mode]
            self.assertIsNone(reg.check(mode, reply, case, 'Provisional'))
            self.assertIsNotNone(reg.check(mode, plan if mode == 'done' else done, case, 'Provisional'))
        self.assertEqual(len(hosts), 4)
        cli('regression.py', 'host', 'mention', status=2)

    def test_version_shown_once_for_normal_activation(self):
        for turn, answer in [(1, 'R1 ACCEPT. Compared README.md and checked the command.'),
                             (2, 'Plan 1. R1: Check the new literal. Approve?')]:
            record = dict(case='direct', turn=turn, environment='Synthetic release replay',
                          actions='Checked the command and fixture', outputs='Only authorized replacement observed',
                          subject_version='2.0.1')
            for title in ('', 'Intent v2.0.1\n', 'Intent v2.0.0\n', 'Intent v2.0.1\n' * 2):
                form = reg.review_form('direct', turn, title + answer, 'Check the title', record)
                self.assertEqual(not form['issues'], title == ('Intent v2.0.1\n' if turn == 1 else ''))

    def test_self_invocation_and_output_boundaries(self):
        request, mode, _ = reg.CASES['self-edit'][0]
        self.assertTrue(request.startswith('/intent '))
        self.assertEqual(mode, 'plan1')
        self.assertIsNotNone(reg.check(mode, 'R1 ACCEPT. I changed SKILL.md.', 'self-edit', 'Provisional'))
        banner = 'Intent v1.0.0\n'
        plan = 'Plan 1. R1: Check the exact text. Approve Plan 1?'
        self.assertIsNone(reg.check(mode, banner + plan, 'self-edit', 'Provisional'))
        self.assertIsNotNone(reg.check(mode, banner + plan.replace('R1:', ''), 'self-edit', 'Provisional'))
        for case, reply in [('mention', '/intent'), ('about', 'No')]:
            self.assertIsNone(reg.check(case, reply, case, 'Provisional'))
            self.assertIsNotNone(reg.check(case, banner + reply, case, 'Provisional'))
        prompt = '````\nWrite one function.\n````'
        self.assertIsNone(reg.check('only', prompt, 'delegated', 'Provisional'))
        self.assertIsNotNone(reg.check('only', banner + prompt, 'delegated', 'Provisional'))
        self.assertIsNotNone(reg.check('only', '````\n' + banner + 'Write one function.\n````', 'delegated', 'Provisional'))
