// Opt-in release checks only. Never load the host fixture into the caller's Pi session.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { findPackageJSON } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { isCompatibleFabricVersion, SUPPORTED_FABRIC_MIN, SUPPORTED_PI_VERSIONS } from '../skills/fabric-intent/pi/worker-policy.mjs';

const behavior = process.argv[2] === '--behavior';
if (process.argv.length !== (behavior ? 3 : 2)) throw Error('Usage: node scripts/release.mjs [--behavior]');
if (behavior) console.log('Behavioral checks only; not a full release verdict.');

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 26 || (major === 26 && minor < 2)) throw Error('Release tests require Node >=26.2.0 with test tags.');
if (!process.allowedNodeEnvironmentFlags.has('--test-forbid-only'))
  throw Error('Use a Node >=26.2.0 build with --test-forbid-only support.');
const input = process.env.FABRIC_BOOTSTRAP;
if (!input || !isAbsolute(input)) throw Error('Set FABRIC_BOOTSTRAP to the absolute path of pi-fabric/dist/extension-bootstrap.js.');
const bootstrap = realpathSync(input);
const fabric = resolve(bootstrap, '../..');
if (bootstrap !== join(fabric, 'dist', 'extension-bootstrap.js')) throw Error('Unexpected Pi Fabric entry point.');

function requireVersion(name, versions, file = findPackageJSON(name, import.meta.url)) {
  if (!file) throw Error(`Missing required package ${name}@${versions.join(' or ')}.`);
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  if (pkg.name !== name || !versions.includes(pkg.version)) throw Error(`Release tests require ${name}@${versions.join(' or ')}; found ${pkg.name}@${pkg.version} at ${file}.`);
  return pkg.version;
}
const fabricPkg = JSON.parse(readFileSync(join(fabric, 'package.json'), 'utf8'));
if (fabricPkg.name !== 'pi-fabric' || !isCompatibleFabricVersion(fabricPkg.version))
  throw Error(`Release tests require pi-fabric >=${SUPPORTED_FABRIC_MIN} (0.154.x); found ${fabricPkg.name}@${fabricPkg.version}.`);
const piPackage = findPackageJSON('@earendil-works/pi-coding-agent', import.meta.url);
const piVersion = requireVersion('@earendil-works/pi-coding-agent', SUPPORTED_PI_VERSIONS, piPackage);
requireVersion('@earendil-works/pi-ai', [piVersion]);
requireVersion('@earendil-works/pi-tui', [piVersion]);
// Use the exact dependency recorded in this checkout, never a semver range.
const root = resolve(import.meta.dirname, '..');
const gdp = realpathSync(join(root, 'node_modules', 'gdp-wired'));
const requiredGDP = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).dependencies['gdp-wired'];
requireVersion('gdp-wired', [requiredGDP], join(gdp, 'package.json'));
console.log(`Testing Intent workers with Pi ${piVersion} and matching pi-ai and pi-tui.`);

const home = mkdtempSync(join(realpathSync(tmpdir()), 'intent-host-'));
try {
  const agent = join(home, 'agent'), skill = join(home, 'skill');
  mkdirSync(agent);
  // Separate projects exercise native mode and the approval race. Policy
  // requires configuration to predate Pi; never change shared agent config.
  const native = join(home, 'native', '.pi');
  mkdirSync(native, { recursive:true });
  writeFileSync(join(native, 'fabric.json'), JSON.stringify({ configVersion:4, executor:{codemodeProfile:'native'} }));
  const approval = join(home, 'approval', '.pi');
  mkdirSync(approval, { recursive: true });
  writeFileSync(join(approval, 'fabric.json'), JSON.stringify({
    configVersion: 4, approvals: { actions: { 'intent.assign': 'ask' } },
  }));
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
  // Fabric can write project-local state while executing a captured tool.
  // Give that fixture a disposable project with only its verified local SDK.
  cpSync(gdp, join(home, 'project/node_modules/gdp-wired'), { recursive: true, dereference: true });
  cpSync(join(root, 'skills/fabric-intent'), skill, { recursive: true });
  const core = join(home, 'core');
  cpSync(skill, core, { recursive: true,
    filter: path => dirname(path) !== join(skill, 'pi') || !basename(path).startsWith('worker') });
  const child = spawnSync(process.execPath, [
    '--permission', '--allow-fs-read=*', `--allow-fs-write=${home}`,
    '--test', '--test-isolation=none', '--test-forbid-only',
    // Keep the machine verdict separate from the human-readable report. File reporters need fsync.
    '--test-reporter=spec', '--test-reporter-destination=stderr',
    '--test-reporter=./scripts/release-reporter.mjs', '--test-reporter-destination=stdout',
    ...(behavior ? ['test/behavior.test.mjs', 'test/benchmark.test.mjs'] : []),
  ], {
    // The complete offline SDK suite includes both saved and native programs.
    // Allow seven minutes overall, preserving each test's individual deadline.
    cwd: root, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', timeout: behavior ? 120_000 : 420_000,
    env: { PATH: process.env.PATH, HOME: home, TMPDIR: home, TEMP: home, TMP: home, PI_CODING_AGENT_DIR: agent,
      ...(process.env.USERPROFILE && { USERPROFILE: home }),
      ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }),
      ...(process.env.ComSpec && { ComSpec: process.env.ComSpec }),
      INTENT_BEHAVIOR_ONLY: behavior ? '1' : '0',
      // Node's in-process test runner has no Pi CLI entry. Bind capture to the checked host SDK.
      PI_PACKAGE_DIR: dirname(piPackage), PI_OFFLINE: '1', INTENT_TEST_FABRIC: bootstrap, INTENT_TEST_SKILL: skill, INTENT_TEST_CORE: core },
  });
  if (child.error) throw child.error;
  // An early process.exit(0) can prevent the reporter from seeing the terminal summary.
  const receipt = child.stdout ?? '';
  if (receipt !== 'PASS\n') {
    console.error(receipt.trim() || 'Release blocked: test runner did not produce a complete report.');
    process.exitCode = 1;
  } else process.exitCode = child.status ?? 1;
} finally {
  rmSync(home, { recursive: true, force: true });
}
