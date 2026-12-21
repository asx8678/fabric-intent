"""Documentation integrity only, not a test of model compliance."""
from pathlib import Path
import re
import unittest
from xml.etree import ElementTree

if __package__:
    from . import intent_version as release
else:
    import intent_version as release


class DocumentationTests(unittest.TestCase):
    def test_local_links_and_anchors(self):
        root = release.ROOT
        pages = {p for p in release.RUNTIME if p.endswith('.md')} | {
            'README.md', 'scripts/benchmark.md', 'docs/implementation.md'}
        for name in pages:
            page = root / name
            for link in re.findall(r'\]\(([^) ]+)\)', release.prose(page.read_text(encoding='utf-8'))):
                if '://' in link:
                    continue
                path, _, anchor = link.partition('#')
                target = (page.parent / path).resolve() if path else page
                self.assertTrue(target.is_relative_to(root) and target.exists(), (name, link))
                if name in release.RUNTIME:
                    self.assertIn(target.relative_to(root).as_posix(), release.RUNTIME)
                if anchor:
                    text = release.prose(target.read_text(encoding='utf-8'))
                    headings = re.findall(r'^#+ (.+)$', text, re.M)
                    self.assertIn(anchor, {re.sub(r'[^\w -]', '', h.lower()).replace(' ', '-') for h in headings},
                                  (name, link))

    def test_invocation_and_solver_prerequisites(self):
        readme = (release.ROOT / 'README.md').read_text(encoding='utf-8')
        for token in ('Use intent.', '/skill:intent', '$intent', '@intent', '/intent'):
            self.assertIn(f'`{token}`', readme)
        self.assertNotIn('not just by saying `Use intent.`', readme)
        install = readme.split('## Install\n', 1)[1].split('\n## ', 1)[0]
        self.assertNotRegex(install, r'(?i)\*\*required:.*gdp-wired')
        self.assertNotRegex(readme, r'(?i)\*\*to install:.*gdp-wired')
        self.assertIn('without [gdp-wired]', install)
        self.assertIn('cannot fulfill a required solver run', readme)
        self.assertIn('opt-in dependency policy', readme)
        diagram = (release.ROOT / 'docs/images/withdrawal-proof.svg').read_text(encoding='utf-8')
        self.assertNotRegex(diagram, r'OPTIONAL\s*/\s*gdp-wired')

    def test_host_assets_and_diagrams(self):
        root = release.ROOT
        config = (root / 'agents/openai.yaml').read_text(encoding='utf-8')
        self.assertEqual(re.findall(r'^  allow_implicit_invocation: (.+)$', config, re.M), ['false'])
        self.assertEqual(re.findall(r'^  icon_\w+: (.+)$', config, re.M), ['assets/icon.svg'] * 2)
        for file in [root / 'assets/icon.svg', *(root / 'docs/images').glob('*.svg')]:
            self.assertTrue(ElementTree.parse(file).getroot().tag.endswith('}svg'), file)
