// Run only after verifying the current project's local binding. No provisioning.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { proofSpec, runProofs } from '../pi/gdp.mjs';
import { version } from '../pi/version.mjs';

const cwd = process.cwd();
const pkg = JSON.parse(readFileSync(join(cwd, 'node_modules', 'gdp-wired', 'package.json'), 'utf8'));
assert.equal(pkg.name, 'gdp-wired'); assert.equal(pkg.version, '0.75.1');
const local = createRequire(join(cwd, 'package.json'));
const { rule, replayRefutation } = await import(pathToFileURL(local.resolve('gdp-wired')).href);
const increment = current => current + 2;
const executions = new Map();
for (const delta of [2, 1]) {
  const r = rule('counter').state({ n: 0 }).step(x => ({ n: x.n.plus(delta) }));
  const laws = [r.stepLaw('exactly two', (x,y) => y.n.eq(x.n.plus(2)))];
  const jobs = [{ id:'step', method:'proveSteps', args:[r,[],laws], witness:{trace:[{}]} }];
  const pin = JSON.stringify({ operation:'increment', revision:version, contract:'add-two', engineering:true, proofs:jobs.map(proofSpec) });
  const start = performance.now();
  const receipt = await runProofs(pin, jobs);
  const freshMs = performance.now() - start;
  assert.equal(receipt.telemetry.runs, 1);
  for (const execution of receipt.telemetry.executions) executions.set(execution.id, execution);
  assert.equal(replayRefutation(r, [], laws, {}, [r.encodeInput({}, {})], 1), delta !== 2);
  if (delta === 1) {
    assert.equal(receipt.code,'refuted');
    assert.notEqual(0 + delta, increment(0));
    console.log({negative:receipt.code,freshMs});
  } else {
    assert.equal(receipt.status,'PROVEN');
    assert.deepEqual([0,1,9].map(increment), [2,3,11]);
    const then = performance.now();
    const reused = await runProofs(pin,jobs,receipt);
    assert.equal(reused,receipt);
    console.log({healthy:receipt.status,freshMs,reuseMs:performance.now()-then});
  }
}
assert.equal(executions.size, 2);
console.log(JSON.stringify({executions:[...executions.values()]}));
