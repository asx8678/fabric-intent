// Opt-in release checks only. Never load the host fixture into the caller's Pi session.
import { prepareLinks, runTests } from './run-suites.mjs';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { findPackageJSON } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { isCompatibleFabricVersion, SUPPORTED_FABRIC_MIN } from '../skills/fabric-intent/pi/worker-policy.mjs';
import { RELEASE_PI_VERSION as piVersion } from './release-sdk.mjs';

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

function requireVersion(name, version, file = findPackageJSON(name, import.meta.url)) {
  if (!file) throw Error(`Missing required package ${name}@${version}.`);
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  if (pkg.name !== name || pkg.version !== version)
    throw Error(`Release tests require ${name}@${version}; found ${pkg.name}@${pkg.version} at ${file}.`);
}
const fabricPkg = JSON.parse(readFileSync(join(fabric, 'package.json'), 'utf8'));
if (fabricPkg.name !== 'pi-fabric' || !isCompatibleFabricVersion(fabricPkg.version))
  throw Error(`Release tests require pi-fabric >=${SUPPORTED_FABRIC_MIN} (0.154.x); found ${fabricPkg.name}@${fabricPkg.version}.`);
const piPackage = findPackageJSON('@earendil-works/pi-coding-agent', import.meta.url);
requireVersion('@earendil-works/pi-coding-agent', piVersion, piPackage);
requireVersion('@earendil-works/pi-ai', piVersion);
requireVersion('@earendil-works/pi-tui', piVersion);
// Use the exact dependency recorded in this checkout, never a semver range.
const root = resolve(import.meta.dirname, '..');
const gdp = realpathSync(join(root, 'node_modules', 'gdp-wired'));
const requiredGDP = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).dependencies['gdp-wired'];
requireVersion('gdp-wired', requiredGDP, join(gdp, 'package.json'));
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
  prepareLinks(home);
  // Fabric can write project-local state while executing a captured tool.
  // Give that fixture a disposable project with only its verified local SDK.
  cpSync(gdp, join(home, 'project/node_modules/gdp-wired'), { recursive: true, dereference: true });
  cpSync(join(root, 'skills/fabric-intent'), skill, { recursive: true });
  const core = join(home, 'core');
  cpSync(skill, core, { recursive: true,
    filter: path => dirname(path) !== join(skill, 'pi') || !basename(path).startsWith('worker') });
  runTests(home, behavior ? 'behavior' : 'release', behavior ? ['test/behavior.test.mjs', 'test/benchmark.test.mjs'] : [], {
    // Node's in-process test runner has no Pi CLI entry. Bind capture to the checked host SDK.
    PI_PACKAGE_DIR: dirname(piPackage), PI_CODING_AGENT_DIR: agent,
    INTENT_TEST_FABRIC: bootstrap, INTENT_TEST_SKILL: skill, INTENT_TEST_CORE: core,
  });
} finally {
  rmSync(home, { recursive: true, force: true });
}
