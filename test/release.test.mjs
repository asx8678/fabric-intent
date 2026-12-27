import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { WORKER_LIMITS, SUPPORTED_PI_VERSIONS } from '../skills/fabric-intent/pi/worker-policy.mjs';
import { nativeGuest } from '../scripts/build-guest.mjs';
import { cases } from '../scripts/benchmark.mjs';
import { version } from '../skills/fabric-intent/pi/version.mjs';
import reporter, { releaseFailure, requiredGroups, requiredCases } from '../scripts/release-reporter.mjs';

const tagged = requiredGroups.map(tag => ({
  type: 'test:pass', data: { tags: [tag], details: { type: 'test' } },
}));
const passes = [...tagged, ...requiredCases.map(name => ({
  type: 'test:pass', data: { name, tags: [], details: { type: 'test' } },
}))];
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
  for (const pass of tagged) {
    const partial = passes.filter(p => p !== pass);
    assert.match(await releaseFailure([...partial, summary(n - 1)]), /Missing required checks/);
    const skip = { ...pass, data: { ...pass.data, skip: 'HOLD' } };
    assert(await releaseFailure([...partial, skip, summary(n, { skipped: 1, passed: n - 1 })]));
  }
  for (const field of ['skipped', 'cancelled', 'failed', 'todo']) {
    assert(await releaseFailure([...passes, summary(n + 1, { passed: n, [field]: 1 })]));
  }
});

test('release catches a lost case even with every group and an unchanged count', async () => {
  const name = 'serializing a result without guest confirmation never delivers it';
  const index = passes.findIndex(e => e.data.name === name);
  assert(index >= 0);
  const replaced = passes.with(index, passes.at(-1));
  assert.match(await releaseFailure([...replaced, summary(replaced.length)]), /Missing release cases: serializing/);
  assert.equal(await releaseFailure([...passes, tagged[0], summary(passes.length + 1)]), undefined);
});

test('candidate publishes coherent version, API, limits, links and benchmark coverage', {tags:['candidate-contract']}, () => {
  const root = new URL('../',import.meta.url);
  const read = file => readFileSync(new URL(file,root),'utf8');
  const lock=JSON.parse(read('package-lock.json'));
  assert.equal(lock.version, version); assert.equal(lock.packages[''].version, version);
  const gdpVersion = JSON.parse(read('package.json')).dependencies['gdp-wired'];
  assert.equal(lock.packages['node_modules/gdp-wired'].version, gdpVersion);
  for (const name of ['pi/gdp.mjs', 'examples/local-proof.mjs', 'references/gdp-wired.md'])
    assert(read(`skills/fabric-intent/${name}`).includes(gdpVersion), `Check GDP compatibility in ${name}`);
  const skill='skills/fabric-intent/', dir=skill+'references/';
  const files=readdirSync(new URL(dir, root)).filter(f=>f.endsWith('.md')).map(f=>dir+f);
  for (const file of [skill+'SKILL.md', ...files]) {
    const doc=read(file);
    for (const [,path,anchor] of doc.matchAll(/\]\(([^)#]+)(?:#([^)]+))?\)/g)) {
      const url=new URL(path,new URL(file,root));
      assert(url.href.startsWith(new URL(skill,root).href) && existsSync(url),`${file}: ${path}`);
      if (anchor) assert(readFileSync(url,'utf8').split('\n').some(line=>line.startsWith('#') &&
        line.replace(/^#+ /,'').toLowerCase().replaceAll(' ','-')===anchor),`${file}: ${anchor}`);
    }
  }
  const guide=read(dir+'workers.md'), recovery=read(dir+'recovery.md');
  for (const n of Object.values(WORKER_LIMITS)) assert(guide.includes(n.toLocaleString('en-US')));
  for (const code of ['output_limit','invalid_format','truncated','deliveryPending','RECONCILE','credentials','startup','http_error','unexpected_tool',
    'unverified_reply','unconfirmed_stop','compaction','empty_reply','response_error','scope_lost','request_limit']) assert(recovery.includes(code));
  const workflows=read(dir+'workflows.md'), program=read(skill+'programs/reviews.ts');
  assert.equal(read(skill+'programs/reviews.native.js'),nativeGuest(program),'Run npm run build:guest');
  for (const action of ['propose','reviewWave','collect','recoverPage','assign','recover']) {
    assert(workflows.includes('`'+action+'`') && program.includes(`case '${action}'`));
  }
  assert(!workflows.includes('function sendWave'));assert(workflows.includes('requirePromoted:true'));
  assert(read('README.md').includes('Fabric Intent v'+version));
  const verification=read('docs/verification.md');
  assert(verification.includes(`prints ${cases.length} task IDs`));
  for (const v of SUPPORTED_PI_VERSIONS) assert(read('docs/workers.md').includes(v));
  assert(read('docs/workers.md').includes('intent.confirm'));
  for (const method of ['proveDecision','proveSteps','proveRule','proveLeadsTo']) assert(verification.includes(method));
});

test('the package, installed skill and optional commands agree on the release', () => {
  const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  assert.equal(JSON.parse(read('package.json')).version, version);
  const skill = read('skills/fabric-intent/SKILL.md');
  assert(skill.includes(`  version: "${version}"`));
  assert(skill.includes(`# Fabric Intent v${version}\n`));
  assert(skill.includes(`return exactly \`Fabric Intent v${version}\``));
});
