import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, response, sdk } from './worker-fixture.mjs';

// Each call owns its own Fabric root. A rejected assignment must settle before
// we let the other one return, so a lost sibling cannot pass by racing ahead.
test('an output limit leaves an independent review alive and records only the failed operation', {
  tags: ['review-isolation'], skip: sdk ? false : 'HOLD: local Pi SDK required', timeout: 30000,
}, async t => {
  const f = await fixture(t);
  await f.control('enable');
  const started = Promise.withResolvers(), release = Promise.withResolvers();
  f.state.respond = async () => {
    const body = f.sent.at(-1).body;
    if (body.messages.at(-1).content[0].text === 'short') {
      await started.promise;
      return response(body, 'READY_FOR_REVIEW: partial', 200, 'length');
    }
    started.resolve();
    await release.promise;
    return response(body, 'READY_FOR_REVIEW: checked');
  };
  const results = await Promise.allSettled([
    f.ask({ prompt: 'short', operation: 'limited' }).finally(release.resolve),
    f.ask({ worker: 'other', operation: 'independent' }),
  ]);
  assert.equal(results[0].status, 'rejected');
  assert.match(results[0].reason.message, /output_limit/);
  assert.equal(results[1].status, 'fulfilled');
  assert.equal(results[1].value.status, 'READY_FOR_REVIEW');
  assert.equal(f.sent.length, 2);
  const { reconciliation } = await f.status();
  assert.deepEqual(reconciliation.map(r => r.operation), ['limited']);
  assert.equal(reconciliation[0].usage.input, 200);
});
