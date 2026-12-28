import { spawnSync } from 'node:child_process';
import { mkdirSync, realpathSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
// Allow the complete serial SDK suite to run on slower hosts. Per-case
// deadlines and the release reporter's coverage requirements still apply.
export const releaseTimeout = 16 * 60_000;

export function prepareLinks(home) {
  // The sandbox may move these fixture links within its temp tree but cannot
  // create symlinks without granting it write access to the entire machine.
  for (const name of ['project', 'test', 'cases'])
    symlinkSync(name + '-original', join(home, 'redirect-' + name), name === 'cases' ? 'file' : 'dir');
  // The install test moves these relative links into its disposable copy.
  const links = join(home, 'install', 'links');
  mkdirSync(links, { recursive: true });
  symlinkSync(join('skills', 'fabric-intent'), join(links, 'symlink-target'), 'dir');
  symlinkSync(join('..', '..', 'fake-sdk', 'pi-ai'), join(links, 'pi-ai'), 'dir');
  symlinkSync(join('..', '..', 'fake-sdk', 'other'), join(links, 'pi-tui'), 'dir');
  symlinkSync(join('..', '..', '..', '..', 'host', 'pi-coding-agent'), join(links, 'pi-coding-agent'), 'dir');
}

// Only the baseline fixtures and SDK suite inspect ancestors of the project
// and temp root. Node grants directories recursively, even for a single lstat.
// Keep ordinary unit tests read-only and limited to the checkout and local GDP.
export function runTests(home, suite, files, bindings = {}) {
  const unit = suite === 'unit', development = unit || suite === 'fixtures';
  const permissions = unit
    ? [`--allow-fs-read=${root}`, `--allow-fs-read=${realpathSync(join(root, 'node_modules/gdp-wired'))}`]
    : ['--allow-fs-read=*', `--allow-fs-write=${home}`];
  const child = spawnSync(process.execPath, [
    '--permission', ...permissions, ...(development ? ['--import=gdp-wired'] : []),
    '--test', '--test-isolation=none', '--test-forbid-only',
    '--test-reporter=spec', '--test-reporter-destination=stderr',
    '--test-reporter=./scripts/release-reporter.mjs', '--test-reporter-destination=stdout', ...files,
  ], {
    cwd: root, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', timeout: suite === 'release' ? releaseTimeout : 120_000,
    env: { PATH: process.env.PATH, HOME: home, TMPDIR: home, TEMP: home, TMP: home,
      ...(process.env.USERPROFILE && { USERPROFILE: home }),
      ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }),
      ...(process.env.ComSpec && { ComSpec: process.env.ComSpec }),
      ...bindings, PI_OFFLINE: '1', INTENT_TEST_SUITE: suite },
  });
  if (child.error) throw child.error;
  // Even a zero exit is not proof the reporter received a complete summary.
  if (child.stdout !== 'PASS\n') {
    console.error(child.stdout?.trim() || `${suite}: test runner did not produce a complete report.`);
    process.exitCode = 1;
  } else if (child.status !== 0) process.exitCode = child.status ?? 1;
}
