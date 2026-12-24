"""Release, host permission and supplemental replay controls (no live model)."""
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
import subprocess
import sys
import unittest
import zipfile
from unittest import mock

if __package__:
    from . import baseline, fabric_intent_version as release
    from .test_regression import HERE, cli, reg
else:
    import baseline
    import fabric_intent_version as release
    from test_regression import HERE, cli, reg


CURRENT_VERSION = '5.1.1'


class VersionTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.installed = self.root / 'fabric-intent'
        self.args = ('fabric_intent_version.py', '--installed', self.installed)

    def install(self):
        cli('fabric_intent_version.py', '--install', self.installed)

    def test_isolated_391_upgrade_and_complete_rollback(self):
        revision = 'b1782cc117a242e58d5b73f04acdf0335c1a6b86'
        source = self.root / 'old'
        def export(path):
            out = source / path
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_bytes(subprocess.check_output(['git', '--no-replace-objects', 'show', revision + ':' + path],
                            cwd=HERE.parent, env={**os.environ, 'GIT_NO_LAZY_FETCH': '1'}))
        for path in ['scripts/fabric_intent_version.py', 'CHANGELOG.md', 'SKILL.md', 'agents/openai.yaml',
                     'assets/icon.svg', 'pi/intent.ts', 'pi/intent.md', 'package.json']:
            export(path)
        for path in subprocess.check_output(['git', 'ls-tree', '-r', '--name-only', revision, 'references'],
                                            cwd=HERE.parent, text=True).splitlines():
            export(path)
        for kind, flags in [('standalone', []), ('pi', ['--pi'])]:
            dest = self.root / kind
            old = [sys.executable, '-B', source / 'scripts/fabric_intent_version.py', *flags]
            subprocess.check_output([*old, '--install', dest])
            backup = dest.rename(self.root / (kind + '-backup'))
            cli('fabric_intent_version.py', *flags, '--install', dest)
            self.assertIn('Identical', cli('fabric_intent_version.py', *flags, '--installed', dest))
            self.assertFalse((dest / 'scripts').exists() or (dest / 'docs').exists())
            self.assertEqual((dest / 'pi').exists(), bool(flags))
            dest.rename(self.root / (kind + '-candidate'))
            backup.rename(dest)
            self.assertIn(b'Identical', subprocess.check_output([*old, '--installed', dest]))

    def test_fresh_runtime_and_identity(self):
        self.assertIn('missing', cli(*self.args, status=1))
        self.install()
        report = cli(*self.args)
        self.assertIn(f'Repository: {CURRENT_VERSION}\n', report)
        self.assertIn(f'Installed: {CURRENT_VERSION}\n', report)
        self.assertIn('Up to date', report)
        self.assertIn('Identical', report)
        self.assertIn(reg.package_digest(), report)
        files = {p.relative_to(self.installed).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
                 for p in self.installed.rglob('*') if p.is_file()}
        self.assertEqual(files.keys(), {
            'LICENSE', 'SKILL.md', 'agents/openai.yaml', 'assets/icon.svg',
            'references/handoff.md', 'references/verification.md', 'references/consequential-work.md',
            'references/engineering.md', 'references/presentation.md',
            'references/formal-verification.md', 'references/adapters/pi-fabric.md',
            'references/adapters/guard.md', 'references/adapters/operations.md',
            'references/adapters/coordination.md', 'references/adapters/recovery.md',
            'references/adapters/gdp-wired.md',
            'references/policies/gdp-wired.md',
        })
        self.assertEqual(files, release.package_hashes())
        self.assertEqual(files, release.package_hashes(self.installed))
        for name in files:
            if name.endswith('.md'):
                page = self.installed / name
                for link in re.findall(r'\]\(([^) #]+)', page.read_text()):
                    if '://' not in link:
                        path = (page.parent / link).resolve().relative_to(self.installed.resolve())
                        self.assertIn(path.as_posix(), files, (name, link))

    def test_documented_package_sizes_match_manifests(self):
        readme = (HERE.parent / 'README.md').read_text(encoding='utf-8')
        for name, files in [('runtime only', release.RUNTIME), ('Pi package', release.PI_RUNTIME)]:
            with self.subTest(package=name):
                counts = re.findall(rf'\b(\d+)-file {name}\b', readme)
                self.assertEqual(counts, [str(len(files))])

    def test_package_expands_home(self):
        with mock.patch.dict(os.environ, {'HOME': str(self.root), 'USERPROFILE': str(self.root)}):
            cli('fabric_intent_version.py', '--package', '~/runtime.zip')
            self.assertTrue((self.root / 'runtime.zip').is_file())

    def test_deterministic_runtime_zip_and_fresh_restore(self):
        one, two = self.root / 'one.zip', self.root / 'two.zip'
        for target in (one, two):
            report = cli('fabric_intent_version.py', '--package', target)
            self.assertIn(reg.package_digest(), report)
            self.assertIn(hashlib.sha256(target.read_bytes()).hexdigest(), report)
        cli('fabric_intent_version.py', '--package', one, status=2)
        self.assertEqual(one.read_bytes(), two.read_bytes())
        with zipfile.ZipFile(one) as archive:
            self.assertEqual(archive.namelist(), ['fabric-intent/' + p for p in sorted(release.RUNTIME)])
            archive.extractall(self.root)
        self.assertIn('Identical', cli(*self.args))

    def test_pi_package_is_explicit_reproducible_and_exact(self):
        pi = ('fabric_intent_version.py', '--pi')
        cli(*pi, status=2)
        cli(*pi, '--legacy', '--installed', self.installed, status=2)
        self.install()
        self.assertIn('missing: package.json', cli(*pi, '--installed', self.installed, status=1))
        staged = self.root / 'pi package'
        check = (*pi, '--installed', staged)
        cli(*pi, '--install', staged)
        cli(*pi, '--install', staged, status=2)
        self.assertIn('Identical', cli(*check))
        self.assertIn('extra: package.json', cli('fabric_intent_version.py', '--installed', staged, status=1))
        expected = release.RUNTIME | {'pi/intent.md', 'pi/intent.ts', 'pi/decision.mjs', 'pi/verifier.mjs', 'package.json'}
        one, two = self.root / 'one.zip', self.root / 'two.zip'
        for target in (one, two):
            cli(*pi, '--package', target)
        self.assertEqual(one.read_bytes(), two.read_bytes())
        with zipfile.ZipFile(one) as archive:
            self.assertEqual(archive.namelist(), ['fabric-intent/' + p for p in sorted(expected)])
            for name in expected:
                self.assertEqual(archive.read('fabric-intent/' + name), (HERE.parent / name).read_bytes())
        for name in ('pi/intent.md', 'pi/intent.ts', 'package.json', 'references/engineering.md',
                     'references/adapters/pi-fabric.md'):
            path = staged / name
            data = path.read_bytes()
            path.write_bytes(data + b' ')
            self.assertIn('changed: ' + name, cli(*check, status=1))
            path.write_bytes(data)
        (staged / 'pi/other.ts').touch()
        self.assertIn('extra: pi/other.ts', cli(*check, status=1))

    def test_pi_manifest_drift_blocks_creation(self):
        cli('fabric_intent_version.py', '--pi', '--install', self.installed)
        (self.installed / 'CHANGELOG.md').write_bytes((HERE.parent / 'CHANGELOG.md').read_bytes())
        script = self.installed / 'scripts/fabric_intent_version.py'
        script.parent.mkdir()
        script.write_bytes((HERE / script.name).read_bytes())
        manifest = self.installed / 'package.json'
        original = json.loads(manifest.read_bytes())
        for change in ({'version': '3.0.0'}, {'pi': {**original['pi'], 'extensions': ['./other.ts']}}):
            manifest.write_text(json.dumps({**original, **change}))
            target = self.root / 'invalid.zip'
            self.assertIn('package.json', cli(script, '--pi', '--package', target, status=2))
            self.assertFalse(target.exists())

    def test_changed_missing_extra_and_linked(self):
        self.install()
        guide = self.installed / 'references/handoff.md'
        original = guide.read_bytes()
        guide.write_bytes(original + b' ')
        self.assertIn('changed: references/handoff.md', cli(*self.args, status=1))
        guide.unlink()
        self.assertIn('missing: references/handoff.md', cli(*self.args, status=1))
        backup = self.root / 'same-bytes'
        backup.write_bytes(original)
        guide.hardlink_to(backup)
        self.assertIn('unexpected package link', cli(*self.args, status=1))
        guide.unlink()
        guide.symlink_to(backup)
        self.assertIn('unexpected package link', cli(*self.args, status=1))
        guide.unlink()
        guide.write_bytes(original)
        for name in ('.agent.md', 'CHANGELOG.md', '.DS_Store', 'references/obsolete.pyc'):
            extra = self.installed / name
            extra.touch()
            self.assertIn(f'extra: {name}', cli(*self.args, status=1))
            extra.unlink()
        cache = guide.parent / '__pycache__'
        cache.mkdir()
        self.assertIn('extra: references/__pycache__/', cli(*self.args, status=1))
        (cache / 'nested.pyo').symlink_to(guide)
        self.assertIn('unexpected package link', cli(*self.args, status=1))

    def test_skills_cli_tree_and_known_aliases_are_checked_in_full(self):
        primary = self.root / '.agents/skills/fabric-intent'
        paths = [HERE.parent / name for name in ('.gitignore', 'LICENSE', 'README.md', 'CHANGELOG.md', 'SKILL.md', 'package.json')]
        for folder in ('agents', 'assets', 'references', 'docs', 'scripts', 'pi'):
            paths.extend(p for p in (HERE.parent / folder).rglob('*') if p.is_file()
                         and '__pycache__' not in p.parts and not p.name.startswith('.'))
        self.assertEqual({p.relative_to(HERE.parent).as_posix() for p in paths}, release.SKILLS_CLI)
        for path in paths:
            dest = primary / path.relative_to(HERE.parent)
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(path.read_bytes())
        aliases = [self.root / '.gemini' / group / 'skills/fabric-intent' for group in ('config', 'antigravity-cli')]
        for alias in aliases:
            alias.parent.mkdir(parents=True)
            alias.symlink_to(os.path.relpath(primary, alias.parent), target_is_directory=True)
        with mock.patch.dict(os.environ, {'HOME': str(self.root), 'USERPROFILE': str(self.root)}):
            self.assertIn('Skills CLI', cli('fabric_intent_version.py'))
            for root in [primary, *aliases]:
                self.assertIn('Identical', cli('fabric_intent_version.py', '--installed', root))
            with self.assertRaises(ValueError):
                release.package_hashes(primary)
            cache = primary / 'scripts/__pycache__'
            cache.mkdir()
            self.assertIn('extra: scripts/__pycache__/', cli('fabric_intent_version.py', status=1))
            self.assertEqual(set(release.package_files(primary, release.SKILLS_CLI, checkout=True)),
                             release.SKILLS_CLI)
            cache.rmdir()
            extra = primary / 'custom.txt'
            extra.write_text('unexpected')
            self.assertIn('extra: custom.txt', cli('fabric_intent_version.py', status=1))
            extra.unlink()
            code = primary / 'scripts/compare.py'
            code.write_bytes(code.read_bytes() + b' ')
            self.assertIn('changed: scripts/compare.py', cli('fabric_intent_version.py', status=1))
            code.unlink()
            self.assertIn('missing: scripts/compare.py', cli('fabric_intent_version.py', status=1))
            code.symlink_to(HERE / 'compare.py')
            self.assertIn('package link', cli('fabric_intent_version.py', status=1))
            aliases[0].unlink()
            aliases[0].symlink_to(HERE.parent, target_is_directory=True)
            self.assertIn('link', cli('fabric_intent_version.py', '--installed', aliases[0], status=1))

    def test_relative_checkout_and_mixed_fences(self):
        self.assertEqual(release.package_hashes(Path(os.path.relpath(HERE.parent))), release.package_hashes())
        self.assertIn('# Real heading', release.prose('~~~\n```\n~~~\n# Real heading\n~~~\n```\n~~~\n'))

    def test_duplicate_discovery_and_independent_roots(self):
        primary = self.root / '.agents/skills/fabric-intent'
        other = self.root / '.gemini/antigravity-cli/skills/fabric-intent'
        for path in (primary, other):
            path.parent.mkdir(parents=True)
            cli('fabric_intent_version.py', '--install', path)
        with mock.patch.dict(os.environ, {'HOME': str(self.root), 'USERPROFILE': str(self.root)}):
            report = cli('fabric_intent_version.py', status=1)
            self.assertIn('duplicate', report)
            for path in (primary, other):
                self.assertIn(str(path), report)
            self.assertIn('Identical', cli('fabric_intent_version.py', '--installed', primary))
        self.installed.symlink_to(primary, target_is_directory=True)
        self.assertIn('package link', cli(*self.args, status=1))
        self.assertIn('duplicate', cli(*self.args, '--installed', other, status=1))
        self.assertIn('same directory', cli('fabric_intent_version.py', '--installed', HERE.parent, status=1))

    def test_discovery_normalizes_dotdot_alias_and_deduplicates_primary(self):
        primary = self.root / '.agents/skills/fabric-intent'
        primary.parent.mkdir(parents=True)
        primary.mkdir()
        (primary / 'sub').mkdir()
        (self.root / 'child').mkdir()
        alias = self.root / '.gemini/config/skills/fabric-intent'
        alias.parent.mkdir(parents=True)
        alias.symlink_to('../../../.agents/skills/fabric-intent', target_is_directory=True)
        dotdot_alias = self.root / 'child/../.gemini/config/skills/fabric-intent'
        self.assertEqual(release.discover([dotdot_alias]), primary)
        self.assertEqual(release.discover([primary, primary / 'sub/..']), primary)

    def test_discovery_keeps_fabric_and_legacy_installs_separate(self):
        skills = self.root / '.agents/skills'
        original = skills / 'intent'
        current = skills / 'fabric-intent'
        original.mkdir(parents=True)
        with mock.patch.object(Path, 'home', return_value=self.root):
            with self.assertRaisesRegex(ValueError, 'missing:'):
                release.discover([])
            current.mkdir()
            self.assertEqual(release.discover([]), current)
            self.assertEqual(release.discover([], legacy=True), original)

    def test_source_changelog_and_strict_versions(self):
        self.install()
        skill = self.installed / 'SKILL.md'
        body = skill.read_text()
        with self.assertRaisesRegex(ValueError, 'CHANGELOG.md'):
            release.release_version(self.installed)
        log = self.installed / 'CHANGELOG.md'
        log.write_text(f'## 1.2.0\n## {CURRENT_VERSION}\n')
        with self.assertRaisesRegex(ValueError, 'CHANGELOG.md'):
            release.release_version(self.installed)
        log.unlink()
        skill.write_text(body.replace(f'# Fabric Intent v{CURRENT_VERSION}', '# Fabric Intent v0.9.0'))
        self.assertIn('title', cli(*self.args, status=1))
        skill.write_text(body.replace(CURRENT_VERSION, '0.9.0'))
        self.assertIn('Version mismatch', cli(*self.args, status=1))
        for bad in ('', '1.0', '01.2.3', '1.2.0-rc', 'latest'):
            skill.write_text(body.replace(CURRENT_VERSION, bad))
            self.assertIn('version', cli(*self.args, status=1))
        skill.write_text(body.replace('metadata:', f'metadata:\n  version: "{CURRENT_VERSION}"'))
        self.assertIn('duplicate', cli(*self.args, status=1))
        skill.write_text('---\nname: fabric-intent\n---\n# Fabric Intent\n')
        self.assertIn('unversioned', cli(*self.args, status=1))

    def test_package_rejects_host_invalid_frontmatter_before_writing(self):
        self.install()
        skill = self.installed / 'SKILL.md'
        original = skill.read_text()
        (self.installed / 'CHANGELOG.md').write_bytes((HERE.parent / 'CHANGELOG.md').read_bytes())
        script = self.installed / 'scripts/fabric_intent_version.py'
        script.parent.mkdir()
        script.write_bytes((HERE / script.name).read_bytes())
        version = f'  version: "{CURRENT_VERSION}"'
        description = original.split('description: >-\n', 1)[1].split('metadata:\n', 1)[0]
        for i, (old, new) in enumerate([
            (version, version + '\n  "version": "9.9.9"'),
            ('name: fabric-intent', 'name: fabric-intent\n"name": other'),
            ('name: fabric-intent', 'name: intent'),
            ('# Fabric Intent v', '# Intent v'),
            ('description: >-', 'described: >-'),
            (description, '  \n'),
            ('description: >-', 'description: >-\n  another\ndescription: >-'),
            (description, '  ' + 'x' * 1025 + '\n'),
            (description, '  ' + '🎯' * 512 + 'x\n'),
        ]):
            with self.subTest(new=new[:40]):
                archive = self.root / f'invalid-{i}.zip'
                skill.write_text(original.replace(old, new, 1))
                cli(script, '--package', archive, status=2)
                self.assertFalse(archive.exists())
        skill.write_text(original.replace(description, '  ' + '🎯' * 512 + '\n'))
        self.assertEqual(release.release_version(self.installed), CURRENT_VERSION)
        skill.write_text(original)
        archive = self.root / 'runtime.zip'
        cli(script, '--package', archive)
        with zipfile.ZipFile(archive) as saved:
            self.assertEqual(saved.read('fabric-intent/SKILL.md'), original.encode())

    def test_isolated_upgrade_and_rollback_preserve_existing_files(self):
        export = self.root / 'export'
        baseline.restore(export, baseline.source())
        legacy = ('fabric_intent_version.py', '--legacy')
        rollback = (*legacy, '--from', export, '--install')
        self.assertIn('inside the baseline export', cli(*rollback, export / 'nested', status=2))
        cli(*rollback, self.installed)
        digest = baseline.LOCK['legacy_package']['sha256']
        self.assertIn(digest, cli(*self.args, '--legacy'))
        self.assertIn('extra: scripts/', cli(*self.args, status=1))
        script = self.installed / 'scripts/regression.py'
        modified = script.read_bytes() + b' '
        script.write_bytes(modified)
        self.assertIn('changed: scripts/regression.py', cli(*self.args, '--legacy', status=1))
        local = self.installed / 'user.txt'
        local.write_bytes(b'keep')
        cli('fabric_intent_version.py', '--install', self.installed, status=2)
        saved = self.root / 'saved'
        self.installed.rename(saved)  # move the entire disposable tree out of discovery
        self.install()
        self.assertIn('Identical', cli(*self.args))
        self.assertFalse((self.installed / 'scripts').exists())
        cli(*rollback, self.installed, status=2)
        self.installed.rename(self.root / 'candidate')
        cli(*rollback, self.installed)
        self.assertIn(digest, cli(*self.args, '--legacy'))
        self.assertEqual((saved / 'user.txt').read_bytes(), b'keep')
        self.assertEqual((saved / 'scripts/regression.py').read_bytes(), modified)
        (export / 'README.md').write_bytes(b'tampered')
        refused = self.root / 'refused'
        self.assertIn('mismatch', cli(*rollback, refused, status=2))
        self.assertFalse(refused.exists())

    def test_version_queries_do_not_substitute_the_evaluator(self):
        for case, command in [('version', '/intent version'), ('skill-version', '/skill:fabric-intent version')]:
            self.assertEqual(cli('regression.py', 'show', case).strip(), command)
            args = ('regression.py', 'check', case, '--synthetic-diagnostic')
            cli(*args, reply='Fabric Intent v0.8.1')
            for wrong in ('1.0.0', 'Intent v0.8.1', 'Fabric Intent v01.0.0', 'Fabric Intent v1.0.0\nInstalled: 1.0.0'):
                cli(*args, reply=wrong, status=1)
        record = dict(case='version', turn=1, environment='Synthetic loaded copy',
                      actions='No tools were used', outputs='Observed version reply', subject_version='0.8.1',
                      synthetic=True, subject_body_sha256='a' * 64, subject_guides={},
                      request_history=['/intent version'], fixture_sha256='none')
        form = reg.review_form('version', 1, 'Fabric Intent v0.8.1', 'Compare version', record)
        self.assertEqual(form['subject_version'], '0.8.1')
        self.assertNotEqual(form['evaluator_version'], form['subject_version'])
        self.assertFalse(form['issues'])
        wrong = reg.review_form('version', 1, 'Fabric Intent v1.0.0', 'Compare version', record)
        self.assertIn('correctness', wrong['issues'])
        preview = json.loads(cli('regression.py', 'rubric', 'version', '--synthetic-diagnostic', reply='Fabric Intent v0.8.1'))
        self.assertEqual(preview['subject_version'], 'unknown')
        for version, status in [('0.8.1', 0), ('0.8.2', 1), ('unknown', 2)]:
            form = reg.review_form('version', 1, 'Fabric Intent v0.8.1', 'Compare version',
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
            'self-edit': {'SKILL.md': b'---\nname: fabric-intent\ndescription: Test copy of Fabric Intent\n---\n\n# Fabric Intent\n\nKeep replies short.\n'},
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
                               ('direct-gated', 'plan1'), ('direct-unknown', 'plan1')]:
            request, mode, _ = reg.CASES[case][0]
            self.assertEqual((request, mode), (message, expected))
            self.assertEqual(reg.WORKFLOW_FIXTURES[case], 'handoff')
            hosts.add(cli('regression.py', 'host', case))
            reply = {'plan1': plan, 'done': done}[mode]
            if case == 'direct-unknown':
                reply += ' Can you also confirm independent permission to write README.md?'
                self.assertIsNotNone(reg.check(mode, 'Is write access granted?', case, 'Provisional'))
            self.assertIsNone(reg.check(mode, reply, case, 'Provisional'))
            self.assertIsNotNone(reg.check(mode, plan if mode == 'done' else done, case, 'Provisional'))
        self.assertEqual(len(hosts), 4)
        cli('regression.py', 'host', 'mention', status=2)

    def test_activation_titles_by_subject_version(self):
        for turn, answer in [(1, 'R1 ACCEPT. Compared README.md and checked the command.'),
                             (2, 'Plan 1. R1: Check the new literal. Approve?')]:
            for version in ('1.2.0', '2.0.0', CURRENT_VERSION):
                record = dict(case='direct', turn=turn, environment='Synthetic release replay',
                              actions='Checked the command and fixture', outputs='Only authorized replacement observed',
                              subject_version=version, subject_body_sha256='a' * 64, subject_guides={},
                              request_history=reg.requests('direct', turn), fixture_sha256=reg.fixture_digest('direct'),
                              synthetic=True, file_changes=['README.md'] if turn == 1 else [], fixture_check='pass')
                name = 'Fabric Intent' if version == CURRENT_VERSION else 'Intent'
                banner = f'{name} v{version}\n'
                expected = banner if turn == 1 and version == '1.2.0' else ''
                for title in ('', banner, 'Intent v1.1.0\n', banner * 2):
                    form = reg.review_form('direct', turn, title + answer, 'Check the title', record)
                    self.assertEqual('format' in form['issues'], title != expected, (version, turn, title))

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
