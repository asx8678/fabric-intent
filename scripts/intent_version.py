"""Compare Intent package files on disk. Ask /skill:intent version for the loaded version."""
import argparse
import hashlib
from pathlib import Path
import re
import sys


ROOT = Path(__file__).resolve().parents[1]
PACKAGE_DIRS = {'agents', 'assets', 'references', 'scripts'}
PACKAGE_ENTRIES = PACKAGE_DIRS | {'SKILL.md', 'CHANGELOG.md'}

# Stable releases only. Keep the metadata, injected title and newest release in sync.
VERSION = r'(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}'


# A closing fence must use the same character and at least as many markers.
# Backtick info strings may contain spaces, but not another backtick.
BACKTICKS = re.compile(r'^ {0,3}(`{3,})[^`\n]*\n(.*?)^ {0,3}\1`*[ \t]*$', re.M | re.S)
TILDES = re.compile(r'^ {0,3}(~{3,})(?!~)[^\n]*\n(.*?)^ {0,3}\1~*[ \t]*$', re.M | re.S)


def prose(text):
    """Ignore fenced examples when matching the package's release headings."""
    return TILDES.sub('', BACKTICKS.sub('', text))


def release_version(root=ROOT):
    """Read the project's fixed frontmatter layout without a YAML dependency."""
    text = (root / 'SKILL.md').read_text(encoding='utf-8')
    front, sep, body = text.partition('\n---\n')
    if not text.startswith('---\n') or not sep:
        raise ValueError('invalid SKILL.md frontmatter')
    declarations = re.findall(r'^ +version:', front, re.M)
    if not declarations:
        raise ValueError('unversioned SKILL.md')
    match = re.search(rf'^metadata:\n  version: "({VERSION})"$', front, re.M)
    if not match or len(declarations) != 1:
        raise ValueError('invalid or duplicate metadata.version')
    version = match[1]
    if re.findall(r'^# .+$', prose(body), re.M) != [f'# Intent v{version}']:
        raise ValueError('SKILL.md title disagrees with metadata.version')
    changelog = (root / 'CHANGELOG.md').read_text(encoding='utf-8')
    newest = re.search(r'^## (.+)$', prose(changelog), re.M)
    if not newest or newest[1] != version:
        raise ValueError('CHANGELOG.md disagrees with metadata.version')
    return version


def package_hashes(root=ROOT):
    """Hash release files by relative path, excluding repo metadata and caches."""
    hashes = {}
    pending = [root]
    while pending:
        directory = pending.pop()
        for path in directory.iterdir():
            # Only the checkout has unrelated top-level project files. Never
            # let an ignored cache name conceal a link inside the package.
            if directory == root == ROOT and path.name not in PACKAGE_ENTRIES:
                continue
            if path.is_symlink():
                raise ValueError(f'unexpected package link: {path.relative_to(root)}')
            # Traverse real cache directories too: ignore bytecode, not links or extra files.
            if path.is_dir():
                if directory == root and path.name not in PACKAGE_DIRS and path.name != '__pycache__':
                    raise ValueError(f'unexpected package directory: {path.name}')
                pending.append(path)
            elif not path.is_file():
                raise ValueError(f'not a regular file: {path.relative_to(root)}')
            elif path.name != '.DS_Store' and path.suffix not in ('.pyc', '.pyo'):
                hashes[path.relative_to(root).as_posix()] = hashlib.sha256(path.read_bytes()).hexdigest()
    return hashes


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument('--installed', type=Path, help='directory to compare (default: ~/.agents/skills/intent, '
                        'then ~/.gemini/antigravity-cli/skills/intent if absent)')
    installed = parser.parse_args().installed
    if installed is None:
        installed = Path.home() / '.agents/skills/intent'
        alternate = Path.home() / '.gemini/antigravity-cli/skills/intent'
        if not installed.exists() and alternate.is_dir():
            installed = alternate
    installed = installed.expanduser()
    print(f'Comparing package files: {installed}')
    try:
        source = package_hashes()
        repo = release_version()
    except (OSError, ValueError) as exc:
        parser.error(f'invalid repository: {exc}')
    print(f'Repository: {repo}')
    if not installed.is_dir():
        print(f'Installed: missing ({installed})')
        return 1
    if installed.samefile(ROOT):
        print('Installed: same directory. Run this checker from an independent checkout.')
        return 1
    try:
        target = package_hashes(installed)
        version = release_version(installed)
    except (OSError, ValueError) as exc:
        print(f'Installed: {exc}')
        return 1
    print(f'Installed: {version}')
    changes = sorted(p for p in source.keys() | target.keys() if source.get(p) != target.get(p))
    if changes or version != repo:
        print('Content: Different')
        for name in changes:
            kind = 'missing' if name not in target else 'extra' if name not in source else 'changed'
            print(f'  {kind}: {name}')
        print('Status: ' + ('Version mismatch' if version != repo else 'Same version, different files'))
        return 1
    print('Content: Identical')
    print('Status: Up to date')
    return 0


if __name__ == '__main__':
    sys.exit(main())
