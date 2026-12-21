"""Offline controls for arm C's provenance and isolation, not agent behavior."""
import difflib
import unittest
from unittest.mock import patch

if __package__:
    from . import baseline, variant
else:
    import baseline
    import variant


class VariantTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.original = baseline.source()

    def test_only_reviewed_hunks(self):
        before = self.original.copy()
        after = variant.derive(self.original)
        self.assertEqual(self.original, before)
        self.assertEqual(after.keys(), before.keys())
        self.assertEqual(variant.derive(self.original), after)

        # (first original line, removed lines, inserted lines), independent
        # of how the generator applies the patch or hashes the result.
        changes = {}
        for path in before:
            if before[path] != after[path]:
                diff = difflib.SequenceMatcher(None, before[path].splitlines(True),
                                               after[path].splitlines(True), autojunk=False)
                changes[path] = [(i + 1, j - i, end - start)
                                 for op, i, j, start, end in diff.get_opcodes() if op != 'equal']
        self.assertEqual(changes, {
            'SKILL.md': [(112, 3, 8), (117, 1, 1)],
            'references/formal-verification.md': [(32, 1, 5), (37, 0, 4)],
            'references/handoff.md': [(75, 1, 4)],
            'references/verification.md': [(44, 1, 1)],
        })

    def test_verify_even_bytes_the_patch_would_overwrite(self):
        files = self.original.copy()
        files['SKILL.md'] = files['SKILL.md'].replace(b'by default**', b'by Default**', 1)
        with self.assertRaisesRegex(ValueError, 'baseline source mismatch'):
            variant.derive(files)

    def test_reject_patch_drift_even_inside_an_allowed_hunk(self):
        path = 'references/verification.md'
        first, last, text = variant._EDITS[path][0]
        with patch.dict(variant._EDITS, {path: [(first, last, 'X' + text[1:])]}):
            with self.assertRaisesRegex(ValueError, 'unreviewed'):
                variant.derive(self.original)
