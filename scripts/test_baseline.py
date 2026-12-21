"""Negative controls for the immutable source identity, not just the legacy runtime."""
from io import BytesIO
import os
import subprocess
import sys
from pathlib import Path
import stat
import tempfile
import unittest
from unittest import mock
import zipfile

if __package__:
    from . import baseline
else:
    import baseline


class BaselineTests(unittest.TestCase):
    def test_selection_precedence_and_no_fallback_in_children(self):
        with tempfile.TemporaryDirectory() as tmp:
            bad = Path(tmp, 'not the pinned ZIP.zip')
            bad.write_bytes(b'1.2.0')
            with mock.patch.dict(os.environ, INTENT_BASELINE_ARCHIVE=str(bad)), \
                    mock.patch.object(baseline.subprocess, 'check_output') as git:
                with self.assertRaisesRegex(ValueError, 'SHA-256'):
                    baseline.source()
                with self.assertRaisesRegex(ValueError, 'regular ZIP'):
                    baseline.source(Path(tmp, 'missing.zip'))
                with self.assertRaisesRegex(ValueError, 'either'):
                    baseline.source(bad, Path(tmp))
                git.assert_not_called()
                git.side_effect = FileNotFoundError
                with self.assertRaisesRegex(ValueError, 'pinned Git'):
                    baseline.source(git=Path(tmp))
                self.assertIn(Path(tmp), git.call_args.args[0])
            for args in (['baseline.py'], ['variant.py'], ['compare.py', 'dry-run', Path(tmp, 'never')]):
                command = [sys.executable, '-B', baseline.HERE / args[0], *args[1:]]
                for selection, message in [([], 'SHA-256'), (['--archive', bad], 'SHA-256'),
                                           (['--archive', bad, '--git', tmp], 'not allowed')]:
                    run = subprocess.run(command + selection, capture_output=True, text=True, timeout=10,
                                         env={**os.environ, 'INTENT_BASELINE_ARCHIVE': str(bad)})
                    self.assertEqual(run.returncode, 2, run.stdout)
                    self.assertIn(message, run.stderr)
            self.assertFalse(Path(tmp, 'never').exists())

    def test_restored_export_and_nonruntime_tampering(self):
        files = baseline.source()
        self.assertEqual(len(files), 30)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp, 'original')
            baseline.restore(root, files)
            self.assertEqual(baseline.inspect(root), files)
            name = '.gitignore'
            entry = root / name
            original = files[name]
            entry.write_bytes(bytes([original[0] ^ 1]) + original[1:])
            with self.assertRaisesRegex(ValueError, 'mismatch'):
                baseline.inspect(root)
            entry.unlink()
            with self.assertRaisesRegex(ValueError, 'mismatch'):
                baseline.inspect(root)
            outside = root.parent / name
            outside.write_bytes(original)
            for link in (entry.symlink_to, entry.hardlink_to):
                link(outside)
                with self.assertRaisesRegex(ValueError, 'link'):
                    baseline.inspect(root)
                entry.unlink()
            entry.write_bytes(original)
            (root / 'scripts/extra.pyc').touch()
            with self.assertRaisesRegex(ValueError, 'unexpected'):
                baseline.inspect(root)
            with self.assertRaises(FileExistsError):
                baseline.restore(root, files)

    def test_lock_is_pinned_separately(self):
        with tempfile.TemporaryDirectory() as tmp:
            name = 'Intent-1.2.0-Baseline.json'
            (Path(tmp) / name).write_bytes((baseline.HERE / name).read_bytes() + b' ')
            with mock.patch.object(baseline, 'HERE', Path(tmp)):
                with self.assertRaisesRegex(ValueError, 'manifest changed'):
                    baseline.load_lock()

    def test_zip_traversal_and_supplied_mac_metadata(self):
        source = baseline.source()
        def archive(extra):
            buf = BytesIO()
            with zipfile.ZipFile(buf, 'w') as z:
                for path, data in source.items():
                    z.writestr(baseline.LOCK['archive']['root'] + path, data)
                z.writestr(extra, b'not part of the source')
            return buf.getvalue()
        mac = archive('__MACOSX/._SKILL.md')
        self.assertEqual(baseline.read_zip(mac, supplied=True), source)
        with self.assertRaisesRegex(ValueError, 'unexpected archive entry'):
            baseline.read_zip(mac, supplied=False)
        for extra in ('__MACOSX/../other', 'intent-main/../other', '/absolute'):
            with self.assertRaisesRegex(ValueError, 'invalid or duplicate entry'):
                baseline.read_zip(archive(extra), supplied=True)

    def test_zip_duplicate_and_link_rejected_before_hashing(self):
        path = 'intent-main/SKILL.md'
        for problem in ('duplicate', 'non-regular'):
            buf = BytesIO()
            with zipfile.ZipFile(buf, 'w') as archive:
                if problem == 'duplicate':
                    archive.writestr(path, 'one')
                    with self.assertWarns(UserWarning):
                        archive.writestr(path, 'two')
                else:
                    link = zipfile.ZipInfo(path)
                    link.external_attr = stat.S_IFLNK << 16
                    archive.writestr(link, 'other')
            with self.assertRaisesRegex(ValueError, problem):
                baseline.read_zip(buf.getvalue(), supplied=False)
