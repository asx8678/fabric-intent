"""Restore or verify the exact 1.2.0 source, never a checkout or a version alias."""
import argparse
import hashlib
from io import BytesIO
import json
import os
from pathlib import Path, PurePosixPath
import stat
import subprocess
import zipfile

HERE = Path(__file__).resolve().parent
REV = '2842983e3151ad86ca8300c6c3990a29c76e0adb'
LOCK_SHA = 'e9472b49ed46e6c87c6909c911c4db4a34c0151fb5cf7780fb6247b23a1668b2'


def sha(data):
    return hashlib.sha256(data).hexdigest()


def load_lock():
    data = (HERE / 'Intent-1.2.0-Baseline.json').read_bytes()
    if sha(data) != LOCK_SHA:
        raise ValueError('baseline manifest changed')
    return json.loads(data)


LOCK = load_lock()
FILES = LOCK['files']
DIRS = {str(p) for name in FILES for p in PurePosixPath(name).parents if str(p) != '.'}


def verify(files):
    hashes = {k: sha(v) for k, v in files.items()}
    tree = sha(json.dumps(hashes, sort_keys=True, separators=(',', ':')).encode())
    bad = sorted(k for k in hashes.keys() | FILES.keys() if hashes.get(k) != FILES.get(k))
    if bad or len(files) != LOCK['source_tree']['file_count'] or tree != LOCK['source_tree']['sha256']:
        raise ValueError(f'baseline source mismatch: {bad}')
    entries = LOCK['legacy_package']['entries']
    package = {k: v for k, v in hashes.items() if k in entries or k.split('/')[0] + '/' in entries}
    legacy = sha(json.dumps(package, sort_keys=True, allow_nan=False).encode())
    if len(package) != LOCK['legacy_package']['file_count'] or legacy != LOCK['legacy_package']['sha256']:
        raise ValueError('legacy package mismatch')
    return files


def read_zip(data, *, supplied):
    prefix = LOCK['archive']['root']
    files, names = {}, set()
    with zipfile.ZipFile(BytesIO(data)) as z:
        for item in z.infolist():
            name = item.filename
            if name in names or name != item.orig_filename or '\\' in name or any(
                    s in ('', '.', '..') for s in name.removesuffix('/').split('/')):
                raise ValueError(f'invalid or duplicate entry: {name!r}')
            names.add(name)
            kind = stat.S_IFMT(item.external_attr >> 16)
            if kind not in (0, stat.S_IFDIR if item.is_dir() else stat.S_IFREG):
                raise ValueError(f'non-regular archive entry: {name!r}')
            if supplied and name.startswith('__MACOSX/'):
                continue
            path = name.removeprefix(prefix)
            if not name.startswith(prefix) or (item.is_dir() and path.rstrip('/') not in DIRS | {''}):
                raise ValueError(f'unexpected archive entry: {name!r}')
            if not item.is_dir():
                if path not in FILES:
                    raise ValueError(f'unexpected file: {path!r}')
                files[path] = z.read(item)
    return verify(files)


def add_origins(parser):
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--archive', type=Path, help='pinned ZIP (default: INTENT_BASELINE_ARCHIVE)')
    group.add_argument('--git', type=Path, help='local repository containing the pinned commit')


def origin(archive=None, git=None):
    if git is not None:
        if archive is not None:
            raise ValueError('Choose either --archive or --git')
        return None
    if archive is None:
        archive = os.environ.get('INTENT_BASELINE_ARCHIVE')
    return Path(archive) if archive is not None else None


def source(archive=None, git=None):
    archive = origin(archive, git)
    if archive is not None:
        if archive.is_symlink() or not archive.is_file():
            raise ValueError('expected a regular ZIP')
        data = archive.read_bytes()
        if sha(data) != LOCK['archive']['sha256']:
            raise ValueError('archive SHA-256 mismatch')
    else:
        repo = git if git is not None else HERE.parent
        try:
            data = subprocess.check_output(['git', '--no-replace-objects', '-C', repo, 'archive',
                                            '--format=zip', '--prefix=intent-main/', REV],
                                           env={**os.environ, 'GIT_NO_LAZY_FETCH': '1'})
        except (OSError, subprocess.CalledProcessError) as exc:
            raise ValueError(f'Cannot read pinned Git baseline {REV} at {repo}; supply the original ZIP') from exc
    return read_zip(data, supplied=archive is not None)


def inspect(root):
    files, queue = {}, [root]
    while queue:
        folder = queue.pop()
        if folder.is_symlink() or not folder.is_dir():
            raise ValueError(f'not a plain directory: {folder}')
        for entry in folder.iterdir():
            name = entry.relative_to(root).as_posix()
            info = entry.lstat()
            if name in DIRS and stat.S_ISDIR(info.st_mode):
                queue.append(entry)
            elif name in FILES and stat.S_ISREG(info.st_mode) and info.st_nlink == 1:
                files[name] = entry.read_bytes()
            else:
                raise ValueError(f'unexpected entry or link: {name!r}')
    return verify(files)


def restore(root, files):
    verify(files)
    if root.resolve().is_relative_to(HERE.parent):
        raise ValueError('restore outside the candidate tree')
    root.mkdir()
    for name, data in files.items():
        dest = root / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        with dest.open('xb') as f:
            f.write(data)
    inspect(root)


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    add_origins(parser)
    actions = parser.add_mutually_exclusive_group()
    actions.add_argument('--restore', type=Path, metavar='NEW_DIR')
    actions.add_argument('--verify', type=Path, metavar='DIR')
    args = parser.parse_args()
    try:
        files = source(args.archive, args.git)
        if args.restore:
            restore(args.restore, files)
        if args.verify:
            inspect(args.verify)
    except (OSError, ValueError, zipfile.BadZipFile) as e:
        parser.error(str(e))
    print('Verified', origin(args.archive, args.git) or REV, 'Intent', LOCK['declared_version'])
    for section in ('source_tree', 'legacy_package'):
        print(section, LOCK[section]['file_count'], LOCK[section]['sha256'])
    print('SKILL.md', FILES['SKILL.md'])


if __name__ == '__main__':
    main()
