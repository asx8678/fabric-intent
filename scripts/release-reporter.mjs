// Node counts skipped tests as passes in the event stream. Only real passes provide coverage.
export async function releaseFailure(events) {
  const missing = new Set([
    'decision', 'dispatch-local', 'dispatch-shared', 'shared-claim', 'reconcile', 'proof-gate', 'gdp-binding', 'gdp-reuse', 'pi-engineering', 'gdp-progress', 'gdp-acceptance',
    'draft', 'gdp-draft', 'improve', 'pi-improve', 'gdp-improve', 'improve-cancel', 'improve-context', 'improve-lookups',
    'brief', 'gdp-brief', 'post-send', 'gdp-post-send', 'main-compaction', 'gdp-compaction', 'summary-model', 'receipt-scope',
    'pi-sdk', 'pi-fabric', 'pi-profile', 'gdp-profile', 'gdp-scope', 'gdp-send', 'gdp-slot', 'gdp-recovery', 'gdp-reply', 'gdp-availability',
  ]);
  let summary, passed = 0;
  for await (const { type, data } of events) {
    if (type === 'test:summary' && !data.file) summary = data;
    if (type !== 'test:pass' || data.skip || data.todo || data.details.type !== 'test') continue;
    passed++;
    for (const tag of data.tags) missing.delete(tag);
  }
  const counts = summary?.counts;
  if (summary?.success !== true || !counts || !passed || counts.tests !== passed || counts.passed !== passed ||
      [counts.failed, counts.cancelled, counts.skipped, counts.todo].some(n => n !== 0)) {
    return 'All tests must run and pass with no skips, cancellations or TODOs.';
  }
  if (missing.size) return `Missing required checks: ${[...missing].join(', ')}.`;
}

export default async function* reporter(events) {
  const failure = await releaseFailure(events);
  if (failure) {
    process.exitCode = 1;
    yield `Release blocked: ${failure}\n`;
  } else yield 'PASS\n';
}
