// Test against an explicitly supplied, already provisioned SDK, without changing
// which dependencies the user's project or active Pi process resolves.
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { releaseTimeout } from './run-suites.mjs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, resolve } from 'node:path';

const [modules, flag] = process.argv.slice(2);
if (!modules || !isAbsolute(modules) || (flag && flag !== '--behavior') || process.argv.length > 4)
  throw Error('Use test:sdk -- /absolute/path/to/node_modules [--behavior]');
const root = resolve(import.meta.dirname, '..');
const group = realpathSync(join(modules, '@earendil-works'));
for (const pkg of ['pi-ai', 'pi-tui', 'pi-coding-agent']) realpathSync(join(group, pkg, 'package.json'));
const gdp = realpathSync(join(root, 'node_modules', 'gdp-wired'));
const copy = mkdtempSync(join(realpathSync(tmpdir()), 'intent-sdk-'));
try {
  for (const path of ['package.json', 'package-lock.json', 'bun.lock', 'README.md', 'CHANGELOG.md', 'docs', 'examples', 'pi', 'test', 'scripts', 'skills'])
    cpSync(join(root, path), join(copy, path), { recursive: true, filter: p => basename(p) !== 'node_modules' });
  mkdirSync(join(copy, 'node_modules'));
  symlinkSync(group, join(copy, 'node_modules/@earendil-works'), 'dir');
  symlinkSync(gdp, join(copy, 'node_modules/gdp-wired'), 'dir');
  const child = spawnSync(process.execPath, ['scripts/release.mjs', ...(flag ? [flag] : [])], {
    // Keep the 15-second cleanup allowance outside the release runner.
    cwd: copy, stdio: 'inherit', timeout: flag ? 135_000 : releaseTimeout + 15_000,
  });
  if (child.error) throw child.error;
  process.exitCode = child.status ?? 1;
} finally { rmSync(copy, { recursive: true, force: true }); }
