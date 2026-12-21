"""Check Intent on disk or create a fresh install. Ask /skill:intent version for the loaded version."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import stat
import sys
import zipfile


ROOT = Path(__file__).resolve().parents[1]
RUNTIME = {
    'SKILL.md', 'agents/openai.yaml', 'assets/icon.svg',
    'references/handoff.md', 'references/verification.md',
    'references/consequential-work.md', 'references/formal-verification.md',
    'references/adapters/gdp-wired.md', 'references/policies/gdp-wired.md',
}

# Numeric versions only; experimental builds are distinguished by digest. Keep the metadata, injected title and newest release in sync.
VERSION = r'(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}'


# A closing fence must use the same character and at least as many markers.
# Backtick info strings may contain spaces, but not another backtick.
BACKTICKS = re.compile(r'^ {0,3}(`{3,})[^`\n]*\n(.*?)^ {0,3}\1`*[ \t]*$', re.M | re.S)
TILDES = re.compile(r'^ {0,3}(~{3,})(?!~)[^\n]*\n(.*?)^ {0,3}\1~*[ \t]*$', re.M | re.S)


def prose(text):
    """Ignore fenced examples when matching the package's release headings."""
    return TILDES.sub('', BACKTICKS.sub('', text))


def release_version(root=ROOT, *, source=True, skill_bytes=None):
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
    match = re.fullmatch(r'---\nname: intent\ndescription: >-\n((?:  \S[^\n]*\n)+)'
                         rf'metadata:\n  version: "({VERSION})"', front)
    if not match:
        raise ValueError('invalid or duplicate SKILL.md name, description or metadata.version')
    description = ' '.join(line[2:] for line in match[1].rstrip('\n').split('\n'))
    # Pi counts JavaScript string length (UTF-16 code units) after YAML folding.
    if not description.isprintable() or len(description.encode('utf-16-le')) > 2 * 1024:
        raise ValueError('invalid SKILL.md description (expected 1–1024 printable characters)')
    version = match[2]
    if re.findall(r'^# .+$', prose(body), re.M) != [f'# Intent v{version}']:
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
            if checkout and directory == root and name not in paths and name not in dirs:
                continue  # Maintainer files are not installed.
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
    return hashes(package_files(root, RUNTIME, checkout=root == ROOT))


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
            info = zipfile.ZipInfo('intent/' + name)
            info.create_system = 3
            info.external_attr = (stat.S_IFREG | 0o644) << 16
            out.writestr(info, files[name])
    with zipfile.ZipFile(path) as saved:
        if saved.namelist() != ['intent/' + p for p in sorted(files)] or any(
                saved.read('intent/' + p) != data for p, data in files.items()):
            raise ValueError('failed to verify packaged runtime')


def discover(roots):
    if not roots:
        roots = [Path.home() / '.agents/skills/intent', Path.home() / '.gemini/antigravity-cli/skills/intent']
    found = []
    for root in roots:
        root = root.expanduser()
        try:
            root.lstat()
        except FileNotFoundError:
            continue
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
    action.add_argument('--package', type=Path, metavar='NEW_ZIP', help='write a deterministic runtime-only ZIP')
    parser.add_argument('--legacy', action='store_true', help='use the locked 1.2.0 package instead of the checkout')
    parser.add_argument('--from', dest='export', type=Path, metavar='EXPORT',
                        help='verified baseline.py export required for --legacy --install')
    args = parser.parse_args()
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
            files = package_files(ROOT, RUNTIME, checkout=True)
            version = release_version(skill_bytes=files['SKILL.md'])
            expected = hashes(files)
            print(f'Repository: {version}')
        if args.package:
            package(args.package, files)
            print('Runtime package SHA-256:', hashlib.sha256(json.dumps(expected, sort_keys=True).encode()).hexdigest())
            print('ZIP SHA-256:', hashlib.sha256(args.package.read_bytes()).hexdigest())
            return 0
        if dest:
            install(dest, files)
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    try:
        root = dest or discover(args.installed)
        print(f'Comparing package files: {root}')
        if root.samefile(ROOT):
            raise ValueError('same directory. Run this checker from an independent checkout.')
        files = package_files(root, expected.keys())
        actual = hashes(files)
        installed = release_version(root, source=args.legacy, skill_bytes=files['SKILL.md'])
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
    print('Package SHA-256:', hashlib.sha256(json.dumps(actual, sort_keys=True).encode()).hexdigest())
    print('Status: Up to date')
    return 0


if __name__ == '__main__':
    sys.exit(main())
