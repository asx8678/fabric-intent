import assert from 'node:assert/strict';
import test from 'node:test';
import reporter, { releaseFailure } from '../scripts/release-reporter.mjs';

const passes = [
    'decision', 'dispatch-local', 'dispatch-shared', 'shared-claim', 'reconcile', 'proof-gate', 'gdp-binding', 'gdp-reuse', 'pi-engineering', 'gdp-progress', 'gdp-acceptance',
    'draft', 'gdp-draft', 'improve', 'pi-improve', 'gdp-improve', 'improve-cancel', 'improve-context', 'improve-lookups',
    'brief', 'gdp-brief', 'post-send', 'gdp-post-send', 'main-compaction', 'gdp-compaction', 'summary-model', 'receipt-scope',
    'pi-sdk', 'pi-fabric', 'pi-profile', 'gdp-profile', 'gdp-scope', 'gdp-send', 'gdp-slot', 'gdp-recovery', 'gdp-reply', 'gdp-availability',
  ].map(tag => ({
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
