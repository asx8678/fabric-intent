import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { version } from '../skills/fabric-intent/pi/version.mjs';
import reporter, { releaseFailure, requiredGroups } from '../scripts/release-reporter.mjs';

const passes = requiredGroups.map(tag => ({
  type: 'test:pass', data: { tags: [tag], details: { type: 'test' } },
}));
const summary = (n, changes = {}) => ({ type: 'test:summary', data: { success: true,
  counts: { tests: n, passed: n, failed: 0, cancelled: 0, skipped: 0, todo: 0, ...changes } } });

test('release requires every check group and a complete successful run', async () => {
  const n = passes.length;
  assert.deepEqual(await Array.fromAsync(reporter([...passes, summary(n)])), ['PASS\n']);
  const failed = summary(n);
  failed.data.success = false;
  assert(await releaseFailure([...passes, failed]));
  assert(await releaseFailure(passes));
  assert(await releaseFailure([summary(0)]));
  for (const pass of passes) {
    const partial = passes.filter(p => p !== pass);
    assert.match(await releaseFailure([...partial, summary(n - 1)]), /Missing required checks/);
    const skip = { ...pass, data: { ...pass.data, skip: 'HOLD' } };
    assert(await releaseFailure([...partial, skip, summary(n, { skipped: 1, passed: n - 1 })]));
  }
  for (const field of ['skipped', 'cancelled', 'failed', 'todo']) {
    assert(await releaseFailure([...passes, summary(n + 1, { passed: n, [field]: 1 })]));
  }
});

test('the package, installed skill and optional commands agree on the release', () => {
  const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  assert.equal(JSON.parse(read('package.json')).version, version);
  const skill = read('skills/fabric-intent/SKILL.md');
  assert(skill.includes(`  version: "${version}"`));
  assert(skill.includes(`# Fabric Intent v${version}\n`));
  assert(skill.includes(`return exactly \`Fabric Intent v${version}\``));
});
