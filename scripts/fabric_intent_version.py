"""Check Fabric Intent on disk or create a fresh install. In Pi, ask /intent version for the loaded version."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import zipfile


ROOT = Path(__file__).resolve().parents[1]
RUNTIME = {
    'LICENSE', 'SKILL.md', 'agents/openai.yaml', 'assets/icon.svg',
    'references/handoff.md', 'references/verification.md', 'references/engineering.md', 'references/presentation.md',
    'references/consequential-work.md', 'references/formal-verification.md',
    'references/adapters/pi-fabric.md', 'references/adapters/operations.md',
    'references/adapters/coordination.md', 'references/adapters/guard.md', 'references/adapters/recovery.md',
    'references/adapters/gdp-wired.md', 'references/policies/gdp-wired.md',
}

# The standalone skill must not install executable Pi resources implicitly.
PI_RUNTIME = RUNTIME | {'package.json', 'pi/intent.md', 'pi/intent.ts', 'pi/decision.mjs', 'pi/verifier.mjs'}

# Skills CLI copies the repository-root skill. Only accept its complete release
# inventory, not arbitrary checkout files. Never expose this tree to study arms.
SKILLS_CLI = PI_RUNTIME | set('''
.gitignore CHANGELOG.md README.md
docs/acceptance.md docs/context.json docs/four.example.json docs/four.md docs/runtime.md
docs/synthetic/manifest.json docs/synthetic/events.jsonl.gz docs/synthetic/report.md docs/synthetic/aggregate.json.gz
docs/implementation.md docs/run-manifest.example.json docs/settings.example.json
'''.split()) | {f'docs/images/{name}.svg' for name in '''
approval-loop change-path evidence-results execution-workflow filter-checks gdp-proof gdp-search
intent-banner fabric-intent-cover fabric-intent-routes request-routing verification withdrawal-proof
'''.split()} | {f'scripts/{name}' for name in '''
Intent-1.2.0-Baseline.json baseline.py benchmark.md compare.py fabric_benchmark.mjs fabric_evidence.mjs fabric_pairs.mjs fabric_intent_version.py regression.py
fi_proofs.mjs presentation.mjs presentation_proofs.mjs lab.mjs context.mjs date_check.mjs four.mjs four_child.mjs live.mjs study.mjs workload.mjs archive.mjs validate.mjs
test_boundaries.mjs test_portable.py test_protocol.mjs test_runtime.mjs test_adaptive.mjs test_gate.mjs test_four.mjs test_validation.mjs test_guidance.mjs test_presentation.mjs
test_baseline.py test_compare.py test_docs.py test_fabric.mjs test_findings.py test_histories.py test_laws.py
test_measurement.py test_outcomes.py test_pi.mjs test_proof_routes.py test_proofs.mjs test_regression.py
test_release.py test_studies.py test_variant.py variant.py verify_fixture.py
v1/lab.mjs v1/workload.mjs v1/study.mjs v1/four.mjs.txt v1/four_child.mjs.txt v1/date_check.mjs.txt v1/live.mjs.txt
'''.split()}
SKILL_NAME = 'fabric-intent'
SKILL_DIRS = ('.agents/skills', '.gemini/config/skills', '.gemini/antigravity-cli/skills')
SKILL_LOCATIONS = tuple(f'{directory}/{SKILL_NAME}' for directory in SKILL_DIRS)

# Numeric versions only; experimental builds are distinguished by digest. Keep the metadata, injected title and newest release in sync.
VERSION = r'(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}'


# A closing fence must use the same character and at least as many markers.
# Backtick info strings may contain spaces, but not another backtick.
BACKTICKS = re.compile(r'^ {0,3}(?P<ticks>`{3,})[^`\n]*\n(.*?)^ {0,3}(?P=ticks)`*[ \t]*$', re.M | re.S)
TILDES = re.compile(r'^ {0,3}(?P<tildes>~{3,})(?!~)[^\n]*\n(.*?)^ {0,3}(?P=tildes)~*[ \t]*$', re.M | re.S)
FENCES = re.compile(BACKTICKS.pattern + '|' + TILDES.pattern, re.M | re.S)


def prose(text):
    """Ignore fenced examples when matching the package's release headings."""
    return FENCES.sub('', text.replace('\r\n', '\n'))


def release_version(root=ROOT, *, source=True, skill_bytes=None, legacy=False):
    """Validate the fixed release layout on the exact bytes being packaged or compared."""
    if skill_bytes is None:
        skill_bytes = (root / 'SKILL.md').read_bytes()
    text = skill_bytes.decode('utf-8').replace('\r\n', '\n')
    front, sep, body = text.partition('\n---\n')
    if not text.startswith('---\n') or not sep:
        raise ValueError('invalid SKILL.md frontmatter')
    if not re.search(r'^ *version:', front, re.M):
        raise ValueError('unversioned SKILL.md')
    # Accept only the release's YAML subset, not arbitrary keys interspersed
    # with familiar lines. This also rules out quoted duplicates and aliases.
    name, title = ('intent', 'Intent') if legacy else (SKILL_NAME, 'Fabric Intent')
    match = re.fullmatch(rf'---\nname: {name}\ndescription: >-\n((?:  \S[^\n]*\n)+)'
                         rf'metadata:\n  version: "({VERSION})"', front)
    if not match:
        raise ValueError('invalid or duplicate SKILL.md name, description or metadata.version')
    description = ' '.join(line[2:] for line in match[1].rstrip('\n').split('\n'))
    # Pi counts JavaScript string length (UTF-16 code units) after YAML folding.
    if not description.isprintable() or len(description.encode('utf-16-le')) > 2 * 1024:
        raise ValueError('invalid SKILL.md description (expected 1–1024 printable characters)')
    version = match[2]
    if re.findall(r'^# .+$', prose(body), re.M) != [f'# {title} v{version}']:
        raise ValueError('SKILL.md title disagrees with metadata.version')
    if source:
        log = root / 'CHANGELOG.md'
        if log.is_symlink() or not log.is_file():
            raise ValueError('expected a regular CHANGELOG.md')
        newest = re.search(r'^## (.+)$', prose(log.read_text(encoding='utf-8')), re.M)
        if not newest or newest[1] != version:
            raise ValueError('CHANGELOG.md disagrees with metadata.version')
    return version


def directories(paths):
    return {p.as_posix() for name in paths for p in Path(name).parents if p != Path('.')}


def package_files(root, paths, *, checkout=False):
    """Read exactly the allowlisted regular files. Never skip caches in package trees."""
    dirs = directories(paths)
    if root.is_symlink() or not root.is_dir():
        raise ValueError(f'missing directory or unexpected package link: {root}')
    files, extras, pending = {}, [], [root]
    while pending:
        directory = pending.pop()
        for path in directory.iterdir():
            name = path.relative_to(root).as_posix()
            if checkout and name not in paths and name not in dirs:
                # Ignore local checkout artifacts only, never installed extras or runtime subtrees.
                if directory == root or name == 'scripts/__pycache__':
                    continue
            info = path.lstat()
            if stat.S_ISLNK(info.st_mode) or (stat.S_ISREG(info.st_mode) and info.st_nlink != 1):
                raise ValueError(f'unexpected package link: {name}')
            if stat.S_ISDIR(info.st_mode):
                pending.append(path)
                if name not in dirs:
                    extras.append(name + '/')
            elif not stat.S_ISREG(info.st_mode):
                raise ValueError(f'not a regular file: {name}')
            elif name not in paths:
                extras.append(name)
            else:
                files[name] = path.read_bytes()
    issues = [f'missing: {name}' for name in sorted(paths - files.keys())]
    issues.extend(f'extra: {name}' for name in sorted(extras))
    if issues:
        raise ValueError('\n  '.join(issues))
    return files


def hashes(files):
    return {name: hashlib.sha256(data).hexdigest() for name, data in files.items()}


def package_hashes(root=ROOT):
    """Runtime only, whether from the checkout or an independent installed package."""
    return hashes(package_files(root, RUNTIME, checkout=root.resolve() == ROOT))


def validate_pi_manifest(files, version):
    manifest = json.loads(files['package.json'])
    if not isinstance(manifest, dict) or manifest.get('name') != SKILL_NAME or manifest.get('version') != version:
        raise ValueError('package.json name or version disagrees with SKILL.md')
    if manifest.get('pi') != {'skills': ['./SKILL.md'], 'prompts': ['./pi/intent.md'],
                              'extensions': ['./pi/intent.ts']}:
        raise ValueError('unexpected Pi resources in package.json')


def install(root, files):
    """Use a fresh path in a trusted, private staging area. Never merge or clean up."""
    if root.resolve().is_relative_to(ROOT) or root.parent.is_symlink():
        raise ValueError('use a separate destination under a plain directory')
    root.mkdir(mode=0o700)
    for directory in sorted(directories(files)):
        (root / directory).mkdir()
    # Write the discovery marker last, after the rest of the package is in place.
    for name in sorted(files, key=lambda name: name == 'SKILL.md'):
        with (root / name).open('xb') as out:
            out.write(files[name])


def package(path, files):
    """Stable timestamps and member order; never update an existing archive."""
    with zipfile.ZipFile(path, 'x') as out:
        for name in sorted(files):
            info = zipfile.ZipInfo(f'{SKILL_NAME}/{name}')
            info.create_system = 3
            info.external_attr = (stat.S_IFREG | 0o644) << 16
            out.writestr(info, files[name])
    with zipfile.ZipFile(path) as saved:
        if saved.namelist() != [f'{SKILL_NAME}/{p}' for p in sorted(files)] or any(
                saved.read(f'{SKILL_NAME}/{p}') != data for p, data in files.items()):
            raise ValueError('failed to verify packaged runtime')


def skill_location(root):
    """Recognize project and global layouts without accepting arbitrary linked roots."""
    for relative in SKILL_LOCATIONS:
        if root.match(relative):
            base = root.parents[len(Path(relative).parts) - 1]
            return base, relative
    return None


def discover(roots, *, legacy=False):
    if not roots:
        name = 'intent' if legacy else SKILL_NAME
        roots = [Path.home() / directory / name for directory in SKILL_DIRS]
    found, seen = [], []
    for root in roots:
        raw = root.expanduser().absolute()
        try:
            raw_stat = raw.lstat()
        except FileNotFoundError:
            continue
        if '..' in raw.parts or '.' in raw.parts:
            norm = Path(os.path.abspath(raw))
            try:
                norm_stat = norm.lstat()
                root = norm if (norm_stat.st_dev, norm_stat.st_ino) == (raw_stat.st_dev, raw_stat.st_ino) else raw
            except FileNotFoundError:
                root = raw
        else:
            root = raw
        location = skill_location(root)
        if location and not legacy:
            base, relative = location
            if any(p.is_symlink() for p in root.parents[:len(Path(relative).parts) - 1]):
                raise ValueError(f'unexpected skill directory link: {root}')
            if root.is_symlink() and relative != SKILL_LOCATIONS[0]:
                primary = base / SKILL_LOCATIONS[0]
                target = root.parent / root.readlink()
                if (Path(os.path.abspath(target)) != primary or primary.is_symlink()
                        or primary.parent.is_symlink() or primary.parent.parent.is_symlink()
                        or not primary.is_dir() or not target.samefile(primary)):
                    raise ValueError(f'unexpected skill alias link: {root}')
                root = primary
        info = root.lstat()
        ident = (info.st_dev, info.st_ino)
        if ident not in seen:
            seen.append(ident)
            found.append(root)
    if not found:
        raise ValueError('missing: ' + ', '.join(map(str, roots)))
    if len(found) > 1:
        raise ValueError('duplicate skill locations: ' + ', '.join(map(str, found)))
    return found[0]


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    action = parser.add_mutually_exclusive_group()
    action.add_argument('--installed', type=Path, action='append', metavar='DIR',
                        help='skill directory to check; repeat to detect duplicates (default: Agents and Gemini)')
    action.add_argument('--install', type=Path, metavar='NEW_DIR', help='create a new directory; never overwrite')
    action.add_argument('--package', type=Path, metavar='NEW_ZIP', help='write a deterministic standalone or Pi ZIP')
    parser.add_argument('--pi', action='store_true', help='include and verify the Pi command and extension; explicit target required')
    parser.add_argument('--legacy', action='store_true', help='use the locked 1.2.0 package instead of the checkout')
    parser.add_argument('--from', dest='export', type=Path, metavar='EXPORT',
                        help='verified baseline.py export required for --legacy --install')
    args = parser.parse_args()
    if args.pi and (args.legacy or not (args.installed or args.package or args.install)):
        parser.error('use --pi with an explicit --installed, --install or --package target, not --legacy')
    if args.package and args.legacy:
        parser.error('the experimental ZIP route never repackages the legacy release')
    if bool(args.export) != bool(args.install and args.legacy):
        parser.error('use --from EXPORT exactly with --legacy --install NEW_DIR')
    try:
        dest = args.install.expanduser() if args.install else None
        if args.legacy:
            if __package__:
                from . import baseline
            else:
                import baseline
            entries = baseline.LOCK['legacy_package']['entries']
            expected = {k: v for k, v in baseline.FILES.items()
                        if k in entries or k.split('/')[0] + '/' in entries}
            version = baseline.LOCK['declared_version']
            if dest:
                export = args.export.expanduser()
                if dest.resolve().is_relative_to(export.resolve()):
                    raise ValueError('cannot install inside the baseline export')
                original = baseline.inspect(export)
                files = {k: original[k] for k in expected}
            print(f'Legacy lock: {version}')
        else:
            files = package_files(ROOT, PI_RUNTIME if args.pi else RUNTIME, checkout=True)
            version = release_version(skill_bytes=files['SKILL.md'])
            if args.pi:
                validate_pi_manifest(files, version)
                print('Layout: Pi package')
            expected = hashes(files)
            print(f'Repository: {version}')
        if args.package:
            args.package = args.package.expanduser()
            package(args.package, files)
            label = 'Pi package' if args.pi else 'Runtime package'
            print(label + ' SHA-256:', hashlib.sha256(json.dumps(expected, sort_keys=True).encode()).hexdigest())
            print('ZIP SHA-256:', hashlib.sha256(args.package.read_bytes()).hexdigest())
            return 0
        if dest:
            install(dest, files)
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    try:
        root = dest or discover(args.installed, legacy=args.legacy)
        print(f'Comparing package files: {root}')
        if root.samefile(ROOT):
            raise ValueError('same directory. Run this checker from an independent checkout.')
        full = (not args.pi and not args.legacy and not dest and skill_location(root) is not None and not root.is_symlink()
                and (root / 'README.md').is_file())
        if full:
            print('Layout: Skills CLI (full source, not a runtime-only package)')
            expected = hashes(package_files(ROOT, SKILLS_CLI, checkout=True))
        files = package_files(root, expected.keys())
        actual = hashes(files)
        installed = release_version(root, source=args.legacy or full, skill_bytes=files['SKILL.md'],
                                    legacy=args.legacy)
    except (OSError, ValueError) as exc:
        print(f'Installed: {exc}')
        return 1
    print(f'Installed: {installed}')
    if actual != expected or installed != version:
        print('Content: Different')
        for name in sorted(actual):
            if actual[name] != expected[name]:
                print(f'  changed: {name}')
        print('Status: ' + ('Version mismatch' if installed != version else 'Same version, different files'))
        return 1
    print('Content: Identical')
    print('Source SHA-256:' if full else 'Package SHA-256:',
          hashlib.sha256(json.dumps(actual, sort_keys=True).encode()).hexdigest())
    print('Status: Up to date')
    return 0


if __name__ == '__main__':
    sys.exit(main())
