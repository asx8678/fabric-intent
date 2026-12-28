import { readFileSync } from 'node:fs';

// Freeze prior cases and the new release contract independently of the run.
// Exclude the three empty fixture modules reported by Node as tests.
function manifest(file, count) {
  const names = readFileSync(new URL(file, import.meta.url), 'utf8').trim().split(/\r?\n/);
  if (names.length !== count || names.some(name => !name.trim())) throw Error(`Invalid release manifest: ${file}`);
  return Object.freeze(names);
}
export const baselineCases = manifest('./release-cases.txt', 518);
export const requiredCases = Object.freeze([...baselineCases, ...manifest('./release-cases-6.8.0.txt', 44),
  ...manifest('./release-cases-6.8.1.txt', 11), ...manifest('./release-cases-6.9.0.txt', 14),
  ...manifest('./release-cases-6.9.1.txt', 16)]);
if (new Set(requiredCases).size !== requiredCases.length) throw Error('Duplicate release case.');

// Only actual passes in every group qualify. Node emits test:pass even on a skip.
export const behaviorGroups = Object.freeze([
  'behavior-plain', 'behavior-quoted', 'behavior-transcript', 'behavior-join', 'behavior-partial',
  'behavior-width-1', 'behavior-width-2', 'behavior-width-3', 'behavior-width-4',
  'behavior-ancestor', 'behavior-control', 'gdp-behavior', 'benchmark', 'benchmark-activation', 'benchmark-effects', 'benchmark-order', 'benchmark-grounding', 'trial-lineage', 'trial-preamble',
  'trial-location-saved', 'trial-location-native', 'benchmark-turns',
]);
export const requiredGroups = Object.freeze([
  ...behaviorGroups,
  'rewrite-modes', 'rewrite-grounding', 'rewrite-budget', 'rewrite-progress', 'pi-rewrite-modes',
  'rewrite-evaluation', 'recipient-brief', 'gdp-rewrite',
  'release-current', 'presentation-required', 'settled-pages', 'planner-safe-wave', 'plan-binding',
  'plan-preflight', 'evidence-text', 'grounded-coverage', 'gdp-remediation',
  'planner-escalation-source', 'planner-escalation-source-host', 'recovery-saved', 'recovery-native', 'mixed-pages-saved', 'mixed-pages-native',
  'status-copy-saved', 'status-copy-native', 'gdp-review-677', 'gdp-map-updates', 'gdp-decision-law', 'release-final-saved', 'release-final-native',
  'gdp-hardening', 'delivery-echo-retry', 'delivery-negotiation', 'brief-binding',
  'final-projection', 'final-diagnostic', 'role-capabilities', 'planner-capability', 'planner-open-round', 'planner-open-round-host', 'planner-summary-budget',
  'planner-summary-host', 'gdp-review-676', 'release-confirmation', 'gdp-declaration', 'baseline-current', 'engineering-current',
  'guest-preflight', 'planner-overlap', 'planner-ready-order', 'delivery-order', 'delivery-accounting', 'gdp-review-lifecycle',
  'delivery-confirmation', 'mixed-recovery', 'witness-data', 'literal-editor', 'planner-stable', 'gdp-integrity',
  'worker-continuation', 'program-input', 'program-delivery', 'batch-diagnostics', 'gdp-confirmation',
  'confirmation-preflight', 'confirmation-result', 'delivery-continuation', 'delivery-retention', 'gdp-confirmed-reviews', 'gdp-confirmation-result',
  'route-wire-matrix', 'route-ceiling', 'spent-seats', 'editor-readback', 'packaged-workflow', 'packaged-native', 'candidate-contract',
  'ground-truth', 'gdp-ground-truth', 'ground-truth-host',
  'decision', 'dispatch-local', 'dispatch-shared', 'shared-claim', 'reconcile', 'proof-gate', 'gdp-binding', 'gdp-reuse', 'pi-engineering', 'gdp-progress', 'gdp-acceptance',
  'editor', 'gdp-editor', 'improve', 'pi-improve', 'gdp-improve', 'improve-interrupt', 'improve-context', 'improve-lookups',
  'brief', 'gdp-brief', 'post-send', 'gdp-post-send', 'main-compaction', 'gdp-compaction', 'summary-model', 'receipt-scope',
  'profile-routing', 'main-switch', 'gdp-main-switch',
  'workflow-bounds', 'workflow-busy', 'workflow-stop', 'workflow-join', 'gdp-workflow',
  'workflow-contention', 'workflow-recovery', 'workflow-admission', 'gdp-workflow-reliability',
  'workflow-input', 'workflow-slots', 'workflow-paging', 'gdp-workflow-join',
  'workflow-escalation', 'workflow-delivery', 'workflow-preflight', 'workflow-diagnostics', 'gdp-workflow-guards',
  'workflow-live', 'workflow-interrupted', 'workflow-sized', 'gdp-workflow-delivery',
  'workflow-barrier', 'workflow-assignment', 'workflow-focus', 'workflow-ack', 'gdp-workflow-effects',
  'workflow-outage', 'workflow-direct', 'workflow-serialization', 'gdp-workflow-handoff',
  'workflow-names', 'workflow-ancestry', 'workflow-size-cache', 'gdp-workflow-lineage',
  'workflow-late-name', 'workflow-late-recovery', 'workflow-receipt-views',
  'workflow-pending-recovery', 'workflow-clip-withdrawal', 'withdrawal-escalation', 'delivery-scope', 'gdp-delivery-accounting',
  'install-drift', 'planner-graph', 'planner-matching', 'planner-fabric', 'planner-host', 'gdp-planner',
  'planner-rounds', 'planner-council', 'planner-delivery', 'planner-distinct-waves', 'planner-distinct-host',
  'outage-escalation', 'diagnostic-withdrawal', 'assignment-scope', 'gdp-replanning',
  'role-policy', 'gdp-roles', 'escalation-order', 'gdp-escalation', 'automatic-reviews', 'gdp-automatic-reviews', 'pi-sdk', 'pi-fabric', 'pi-profile', 'gdp-profile', 'gdp-scope', 'gdp-send', 'gdp-slot', 'gdp-recovery', 'gdp-reply', 'gdp-availability',
  'gdp-applicability', 'gdp-diagnostics', 'observation-identity', 'admission', 'migration', 'aliases',
  'baseline', 'baseline-links', 'baseline-account', 'gdp-baseline',
  'pi-finalizers', 'pi-session-revocation', 'worker-budget', 'gdp-budget', 'summary-usage', 'review-isolation', 'worker-isolation',
]);

export async function releaseFailure(events, groups = requiredGroups, names = requiredCases) {
  const missing = new Set(groups), absent = new Set(names);
  let summary, passed = 0;
  for await (const { type, data } of events) {
    if (type === 'test:summary' && !data.file) summary = data;
    if (type !== 'test:pass' || data.skip || data.todo || data.details.type !== 'test') continue;
    passed++;
    absent.delete(data.name);
    for (const tag of data.tags ?? []) missing.delete(tag);
  }
  const counts = summary?.counts;
  if (summary?.success !== true || !counts || !passed || counts.tests !== passed || counts.passed !== passed ||
      [counts.failed, counts.cancelled, counts.skipped, counts.todo].some(n => n !== 0)) {
    return 'All tests must run and pass with no skips, cancellations or TODOs.';
  }
  if (missing.size) return `Missing required checks: ${[...missing].join(', ')}.`;
  if (absent.size) return `Missing release cases: ${[...absent].join(', ')}.`;
}

export default async function* reporter(events) {
  const mode = process.env.INTENT_TEST_SUITE;
  const failure = mode === 'unit' || mode === 'fixtures' ? await releaseFailure(events, [], [])
    : mode === 'behavior' ? await releaseFailure(events, behaviorGroups, [])
    : await releaseFailure(events);
  if (failure) {
    process.exitCode = 1;
    yield `Release blocked: ${failure}\n`;
  } else yield 'PASS\n';
}
