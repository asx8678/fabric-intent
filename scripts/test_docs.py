"""Documentation integrity only, not a test of model compliance."""
import json
from pathlib import Path
import re
import unittest
from xml.etree import ElementTree

if __package__:
    from . import fabric_intent_version as release
else:
    import fabric_intent_version as release


LINK = re.compile(r'''\]\(([^)\s]+)(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\)''')


class DocumentationTests(unittest.TestCase):
    def test_local_links_and_anchors(self):
        root = release.ROOT
        pages = {p for p in release.RUNTIME if p.endswith('.md')} | {
            'README.md', 'CHANGELOG.md', 'scripts/benchmark.md', 'docs/implementation.md',
            'docs/runtime.md', 'docs/acceptance.md', 'docs/four.md', 'docs/synthetic/report.md'}
        self.assertEqual(LINK.findall('[titled](README.md#install "Install")'), ['README.md#install'])
        for name in pages:
            page = root / name
            for link in LINK.findall(release.prose(page.read_text(encoding='utf-8'))):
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
        for token in ('Use Fabric Intent.', '/skill:fabric-intent', '$fabric-intent', '@fabric-intent', '/intent'):
            self.assertIn(f'`{token}`', readme)
        self.assertNotIn('not just by saying `Use Fabric Intent.`', readme)
        install = readme.split('## Install\n', 1)[1].split('\n## ', 1)[0]
        commands = [line for line in install.splitlines() if line.startswith('npx skills add ')]
        self.assertEqual(commands, ['npx skills add asx8678/fi', 'npx skills add asx8678/fi -g'])
        self.assertNotRegex(install, r'(?i)\*\*required:.*gdp-wired')
        self.assertNotRegex(readme, r'(?i)\*\*to install:.*gdp-wired')
        self.assertIn('without [gdp-wired]', install)
        core = (release.ROOT / 'SKILL.md').read_text(encoding='utf-8')
        self.assertIn('without a solver', readme)
        self.assertIn('without a solver', core)
        self.assertIn('unavailable or inconclusive', readme)
        self.assertIn('unavailable or inconclusive', core)
        self.assertRegex(core, r'(?i)when format permits[^.\n]*GDP validation')
        # Both standalone Pi and Fabric resolve the repair guide by this exact label.
        self.assertIn('[engineering workflow](references/engineering.md)', core)
        self.assertIn('Run local [GDP-wired]', core)
        self.assertRegex(core, r'required proof means HOLD')
        self.assertIn('Substantive engineering', core)
        self.assertIn('mandatory with or without Pi interception', core)
        self.assertIn('mandatory for substantive engineering', readme)
        self.assertIn('fi_verify', (release.ROOT / 'references/adapters/pi-fabric.md').read_text())
        self.assertNotIn('ordinary repairs and reviews can be accepted without a solver', readme)
        four = (release.ROOT / 'docs/four.md').read_text(encoding='utf-8')
        self.assertNotIn('--manifest=2046a512', four)
        self.assertIn('fi-four/v1', four)
        self.assertIn('cannot fulfill a required solver run', readme)
        self.assertIn('opt-in dependency policy', readme)
        for image, label in [('gdp-search.svg', 'Illustrative GPU search'), ('gdp-proof.svg', 'Proof kernel')]:
            self.assertIn(f'(docs/images/{image})', readme)
            diagram = (release.ROOT / 'docs/images' / image).read_text(encoding='utf-8')
            self.assertIn(label, diagram)
            self.assertIn('illustrative', diagram.lower())
            self.assertNotRegex(diagram, r'OPTIONAL\s*/\s*gdp-wired')

    def test_fabric_routing_stays_in_the_conditional_adapter(self):
        root = release.ROOT
        core = (root / 'SKILL.md').read_text(encoding='utf-8')
        adapter = (root / 'references/adapters/operations.md').read_text(encoding='utf-8')
        matrix = adapter.split('## Match the work', 1)[1].split('\n\nDirect checks', 1)[0]
        workflows = 'guide workflow graph council fusion rlm memory swarm schema jev advisor supervisor spec foreman ambient'
        self.assertCountEqual(re.findall(r'/skill:fabric-([a-z]+)', matrix), workflows.split())
        self.assertNotIn('/skill:fabric-fusion', core)
        self.assertIn('without explicit invocation', core)
        self.assertIn('**Auto**', matrix)
        self.assertIn('**Suggest**', matrix)
        for cue in ('(await agents.self()).sessionId', 'agents.stop', 'sessions.stop', 'jev.stop', 'tasks.stop'):
            self.assertIn(cue, adapter + (root / 'references/adapters/recovery.md').read_text(encoding='utf-8'))

    def test_recovery_and_closure_limits_are_visible(self):
        core = ' '.join((release.ROOT / 'SKILL.md').read_text(encoding='utf-8').split())
        adapter = ' '.join((release.ROOT / 'references/adapters/recovery.md').read_text(encoding='utf-8').split())
        self.assertIn('distinguish interim from final by ID', core)
        self.assertIn('without asking, waiting or acting', core)
        self.assertIn("doesn't itself cancel running work", core)
        self.assertIn('Check required attachments separately', adapter)
        self.assertIn('pause only dependent work', adapter)

    def test_pi_package_and_command(self):
        root = release.ROOT
        package = json.loads((root / 'package.json').read_text(encoding='utf-8'))
        self.assertEqual(package['version'], release.release_version())
        self.assertEqual(package['pi']['skills'], ['./SKILL.md'])
        self.assertEqual(package['pi']['prompts'], ['./pi/intent.md'])
        self.assertEqual(package['pi']['extensions'], ['./pi/intent.ts'])
        readme = (root / 'README.md').read_text(encoding='utf-8')
        self.assertIn('pi install git:github.com/asx8678/fi', readme)
        self.assertIn('`/intent version`', readme)

    def test_current_version_and_archived_artwork(self):
        version = release.release_version()
        readme = (release.ROOT / 'README.md').read_text(encoding='utf-8')
        self.assertIn(f'\n# Fabric Intent {version}\n', readme)
        series = version.rsplit('.', 1)[0]
        self.assertIn(f'![Fabric Intent {series} —', readme)
        cover = ElementTree.parse(release.ROOT / 'docs/images/fabric-intent-cover.svg')
        self.assertEqual(cover.findtext('{http://www.w3.org/2000/svg}title'), f'Fabric Intent {series}')
        self.assertIn(f'[What changed in {version}](CHANGELOG.md#{version.replace(".", "")})', readme)
        self.assertIn('scripts/fabric_intent_version.py --install "$dest"', readme)
        benchmark = (release.ROOT / 'scripts/benchmark.md').read_text(encoding='utf-8')
        self.assertEqual(re.findall(r'fabric-intent-([\d.]+)\.zip', benchmark), [version, version])
        archive = (release.ROOT / 'docs/implementation.md').read_text(encoding='utf-8')
        for image in (release.ROOT / 'docs/images').glob('*.svg'):
            self.assertIn(f'images/{image.name})', readme + archive)
        self.assertNotRegex((release.ROOT / 'docs/images/withdrawal-proof.svg').read_text(encoding='utf-8'),
                            r'OPTIONAL\s*/\s*gdp-wired')

    def test_host_assets_and_diagrams(self):
        root = release.ROOT
        config = (root / 'agents/openai.yaml').read_text(encoding='utf-8')
        self.assertIn('  display_name: Fabric Intent\n', config)
        self.assertIn('  default_prompt: Use $fabric-intent ', config)
        self.assertEqual(re.findall(r'^  allow_implicit_invocation: (.+)$', config, re.M), ['false'])
        self.assertEqual(re.findall(r'^  icon_\w+: (.+)$', config, re.M), ['assets/icon.svg'] * 2)
        for file in [root / 'assets/icon.svg', *(root / 'docs/images').glob('*.svg')]:
            self.assertTrue(ElementTree.parse(file).getroot().tag.endswith('}svg'), file)

    def test_presentation_guidance_and_examples(self):
        root = release.ROOT
        self.assertIn('references/presentation.md', release.RUNTIME)
        core = (root / 'SKILL.md').read_text(encoding='utf-8')
        guide = (root / 'references/presentation.md').read_text(encoding='utf-8')
        readme = (root / 'README.md').read_text(encoding='utf-8')
        self.assertIn('[presentation](references/presentation.md)', core)
        self.assertIn('never infer counts from diagram nodes', core)
        for phrase in ('Choose the presentation automatically', 'Show proposed work before action',
                       'Draw the workflow actually chosen', 'Terminal equivalent',
                       'Untrusted text and sanitization', 'Explain results in a consistent order'):
            self.assertIn(phrase, guide)
        self.assertIn('```mermaid', guide)
        self.assertIn('references/presentation.md', readme)
        self.assertIn('```mermaid', readme)
        self.assertIn('Terminal equivalent', readme)
        acceptance = (root / 'docs/acceptance.md').read_text(encoding='utf-8')
        self.assertIn(f'## Current rollback ({release.release_version()})', acceptance)
        self.assertIn('models over validated inputs', acceptance.split('## 5.0 verification contract')[0])
        hist = acceptance.split('## Historical record: FI 4.0.0 acceptance contract', 1)[1]
        self.assertEqual(re.findall(r'^## ', hist, re.M), [])
