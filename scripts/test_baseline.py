"""Negative controls for the immutable source identity, not just the legacy runtime."""
from io import BytesIO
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
