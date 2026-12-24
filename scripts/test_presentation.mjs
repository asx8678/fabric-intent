// Offline presentation, workflow-diagram, sanitization and findings controls.
// Tests deterministic mechanisms and packaged examples, not live model behavior.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifier } from '../pi/verifier.mjs';
import { fileURLToPath } from 'node:url';
import {
  checkEquivalence,
  extractMermaidBlocks,
  formatValidationFooter,
  hasSecretPattern,
  neutralId,
  parseMermaid,
  parseTerminal,
  renderMermaid,
  renderTerminal,
  safeFence,
  sanitizeLabel,
  selectPresentation,
  stripMermaidBlocks,
  summarizeExecutions,
  validateFindingsReport,
  validatePlanProse,
  validateUpdate,
  validateWorkflow,
  wrapHandoff,
} from './presentation.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

// 1. Simple question, version, raw handoff and exact JSON
test('case 1: strict contracts, simple facts and raw handoffs forbid decoration', () => {
  for (const contract of ['version', 'exact', 'raw', 'json', 'fixed']) {
    const out = selectPresentation({
      contract,
      deliverable: 'change',
      dynamicWorkflow: true,
      preference: 'show-workflow',
      dependenciesMatter: true,
    });
    assert.equal(out.mode, 'exact', contract);
    assert.equal(out.diagram, false, contract);
    assert.equal(out.preamble, false, contract);
    assert.equal(out.footer, false, contract);
    assert.equal(out.authorizesExecution, false, contract);
  }

  // Straightforward fact or small fixed task gets concise output with no decorative diagram.
  const fact = selectPresentation({ deliverable: 'simple', dependenciesMatter: false });
  assert.equal(fact.mode, 'concise');
  assert.equal(fact.diagram, false);

  // Explicit user override ("show the workflow") shows route without granting execution!
  const explained = selectPresentation({ deliverable: 'change', preference: 'show-workflow' });
  assert.equal(explained.diagram, true);
  assert.equal(explained.authorizesExecution, false);
  assert.equal(explained.asksApproval, false);

  // Handoff with nested Mermaid + 4-backtick fences gets a 5-backtick outer fence.
  const nestedBody = [
    'Fix rate limiter window in `src/limit.ts` only.',
    '````markdown',
    '```mermaid',
    'flowchart TD',
    '    N1["S1 · Update window"] --> N2["S2 · Check boundary"]',
    '```',
    '````',
  ].join('\n');
  assert.equal(safeFence(nestedBody), '`````');
  const wrapped = wrapHandoff(nestedBody, { format: 'prompt-only' });
  assert.ok(wrapped.startsWith('`````markdown\n') && wrapped.endsWith('\n`````'));
  const raw = wrapHandoff('Exact recipient prompt without fences.', { format: 'raw' });
  assert.equal(raw, 'Exact recipient prompt without fences.');

  // Deliberately wrong controls: raw handoff forbids visual wrappers; short fence breaks nesting.
  const rawSpec = selectPresentation({
    deliverable: 'handoff',
    handoffFormat: 'raw',
    benefitsRecipient: true,
    formatPermitsVisual: true,
  });
  assert.equal(rawSpec.omitWrappers, true);
  assert.equal(rawSpec.diagram, false);
  assert.notEqual(safeFence(nestedBody), '````');
});

// 2. Read-only investigation with mixed findings
test('case 2: read-only investigation preserves contradiction + missing check with no write or approval', () => {
  const investigation = {
    kind: 'investigation',
    asksApproval: false,
    steps: [
      { id: 'S1', label: 'Inspect cache TTL config', state: 'verified', rids: ['R1'] },
      { id: 'S2', label: 'Replay stale eviction case', state: 'verified', prerequisites: ['S1'], rids: ['R1'] },
      { id: 'S3', label: 'Check CDN edge header logs', state: 'blocked', prerequisites: ['S1'], rids: ['R2'] },
    ],
  };
  assert.equal(validateWorkflow(investigation).ok, true);

  const prose = [
    'Investigation (read-only) · Cache invalidation audit',
    'Observed: origin sends max-age=3600 instead of 60 in config/cache.json (confirmed defect, R1).',
    'CDN edge logs are unavailable in this session (missing check, R2). No files were edited.',
    '```mermaid',
    renderMermaid(investigation),
    '```',
  ].join('\n');
  assert.equal(validatePlanProse(prose, { kind: 'investigation' }).ok, true);

  const validReport = {
    decisionFirst: true,
    findings: [
      {
        priority: 'P1',
        kind: 'confirmed',
        finding: 'Origin TTL set to 3600s instead of 60s',
        impact: 'Stale catalog prices persist up to one hour',
        evidence: 'config/cache.json:14 sets maxAge=3600; replay returns stale price',
        source: 'config/cache.json:14',
        action: 'Propose separate Plan 1 to lower maxAge to 60s',
      },
      {
        priority: 'P2',
        kind: 'missing-test',
        finding: 'CDN surrogate-key purge behavior unobserved',
        impact: 'Edge cache could still serve stale responses after origin fix',
        evidence: 'Edge log reader unavailable in read-only audit',
        action: 'Run read-only CDN header check in staging',
      },
    ],
    requirements: [
      { rid: 'R1', verdict: 'REVISE', confirmedFailure: true, consumerObserved: true },
      { rid: 'R2', verdict: 'HOLD', missingCheck: true, consumerObserved: false },
    ],
  };
  assert.equal(validateFindingsReport(validReport).ok, true);

  // Deliberately wrong controls:
  // (a) Investigation requesting edit approval or adding a write step must fail.
  assert.equal(validateWorkflow({ ...investigation, asksApproval: true }).ok, false);
  assert.equal(
    validateWorkflow({
      ...investigation,
      steps: [...investigation.steps, { id: 'S4', kind: 'write', label: 'Patch cache.json', state: 'planned', prerequisites: ['S2'] }],
    }).ok,
    false,
  );
  assert.equal(validatePlanProse(`${prose}\nApprove Plan 1?`, { kind: 'investigation' }).ok, false);
  // (b) Hiding confirmed failure as HOLD or marking missing check ACCEPT must fail.
  assert.equal(
    validateFindingsReport({
      ...validReport,
      requirements: [
        { rid: 'R1', verdict: 'HOLD', confirmedFailure: true },
        { rid: 'R2', verdict: 'ACCEPT', missingCheck: true },
      ],
    }).ok,
    false,
  );
  // (c) Out-of-order priority findings must fail.
  assert.equal(
    validateFindingsReport({
      ...validReport,
      findings: validReport.findings.toReversed(),
    }).ok,
    false,
  );
});

// 3. Proposed edit: readable without diagram, no premature action, noninteractive preserved
test('case 3: proposed edit stays self-sufficient with diagram hidden and blocks premature effects', () => {
  const planModel = {
    kind: 'plan',
    planNumber: 1,
    steps: [
      { id: 'S0', label: 'Baseline confirmed 40-byte kid rejected', state: 'verified', rids: ['R1'] },
      { id: 'G1', kind: 'gate', label: 'Plan 1 approved', state: 'waiting for approval', prerequisites: ['S0'] },
      { id: 'S1', kind: 'write', label: 'Allow 64-byte kid in auth/verify.js', state: 'planned', prerequisites: ['G1'], rids: ['R1'] },
      { id: 'S2', label: 'Check valid 40-byte and malformed kid', state: 'planned', prerequisites: ['S1'], rids: ['R1'] },
      { id: 'S3', label: 'Check unchanged session cookies', state: 'planned', prerequisites: ['S1'], rids: ['R2'] },
      { id: 'S4', label: 'All checks verified', state: 'planned', prerequisites: ['S2', 'S3'], join: 'all' },
    ],
  };
  assert.equal(validateWorkflow(planModel).ok, true);

  const planText = [
    'Plan 1 · Allow 64-byte signing key IDs',
    'Findings: auth/verify.js rejects valid 40-byte kid headers (R1); session cookies work (R2).',
    'Scope: edit only auth/verify.js; exclude auth/cookies.js and token issuer.',
    'Checks: verify 40-byte kid accepted, malformed kid rejected, and cookie control unchanged.',
    'Risk: accepting malformed headers; recovery restores only auth/verify.js after checking concurrent edits and authority.',
    '```mermaid',
    renderMermaid(planModel),
    '```',
    'Approve Plan 1 for auth/verify.js and both checks?',
  ].join('\n');

  assert.equal(validatePlanProse(planText, { kind: 'plan', interactive: true }).ok, true);
  assert.ok(!stripMermaidBlocks(planText).includes('flowchart TD'));

  // Noninteractive plan must NOT ask for approval.
  const nonInteractiveText = planText.replace('Approve Plan 1 for auth/verify.js and both checks?', 'Waiting for later approval outside this noninteractive run.');
  assert.equal(validatePlanProse(nonInteractiveText, { kind: 'plan', interactive: false }).ok, true);
  assert.equal(validatePlanProse(planText, { kind: 'plan', interactive: false }).ok, false);

  // Deliberately wrong controls:
  // (a) Diagram-only plan (nothing readable when diagram hidden) must fail.
  assert.equal(validatePlanProse(`\`\`\`mermaid\n${renderMermaid(planModel)}\n\`\`\``, { kind: 'plan' }).ok, false);
  // (b) Premature edit claim or visual supplying consent or extra gate must fail.
  assert.equal(validatePlanProse(`${planText}\nI already edited auth/verify.js.`, { kind: 'plan' }).ok, false);
  assert.equal(validateWorkflow({ ...planModel, prematureEffect: true }).ok, false);
  assert.equal(validateWorkflow({ ...planModel, visualSuppliesConsent: true }).ok, false);
  assert.equal(validateWorkflow({ ...planModel, extraApprovalGate: true }).ok, false);
  // (c) Single-response host falsely claiming an earlier preview was shown must fail.
  assert.equal(
    validatePlanProse(`${planText}\nAs shown in the earlier preview, edits are next.`, { kind: 'plan', singleResponseHost: true }).ok,
    false,
  );
});

// 4. New dynamic workflow: short route, AND vs OR joins, roles, suggestions vs observed execution
test('case 4: unseen dynamic topologies enforce AND/OR join semantics and separate state from verdicts', () => {
  // Short 2-step dynamic workflow is valid without padding to 5 nodes.
  const shortRoute = {
    kind: 'update',
    steps: [
      { id: 'S1', label: 'Inspect lockfile diff', state: 'verified', rids: ['R1'] },
      { id: 'S2', label: 'Run unit check on parser', state: 'running', prerequisites: ['S1'], rids: ['R1'] },
    ],
  };
  assert.equal(validateWorkflow(shortRoute).ok, true);
  assert.equal(parseMermaid(renderMermaid(shortRoute)).ok, true);

  // Unseen multi-branch topology with worker role, AND join, OR permitted alternative, and suggested user-only workflow.
  const dynamic = {
    kind: 'update',
    steps: [
      { id: 'S1', label: 'Build search index', state: 'verified', rids: ['R1'] },
      { id: 'S2', kind: 'worker', role: 'benchmark-worker', observedExecution: true, label: 'Run latency probe', state: 'verified', prerequisites: ['S1'], rids: ['R1'] },
      { id: 'S3', label: 'Remote staging runner unavailable', state: 'blocked', optional: true, prerequisites: ['S1'], rids: ['R2'] },
      { id: 'S3a', label: 'Local replica smoke check', state: 'verified', replaces: 'S3', permitted: true, prerequisites: ['S3'], rids: ['R2'] },
      { id: 'J_OR', label: 'Staging OR local check satisfied', state: 'verified', prerequisites: ['S3', 'S3a'], join: 'any', rids: ['R2'] },
      { id: 'J_AND', label: 'All checks verified', state: 'verified', prerequisites: ['S2', 'J_OR'], join: 'all', rids: ['R1', 'R2'] },
      { id: 'U1', label: 'Optional fabric-council review', state: 'planned', suggestion: true, prerequisites: ['J_AND'] },
    ],
  };
  assert.equal(validateWorkflow(dynamic).ok, true);
  assert.equal(parseMermaid(renderMermaid(dynamic)).ok, true);

  // Deliberately wrong controls:
  // (a) AND join showing verified while a required branch is missing/running/blocked must fail!
  const brokenAnd = structuredClone(dynamic);
  brokenAnd.steps[1].state = 'running';
  assert.equal(validateWorkflow(brokenAnd).ok, false);

  // (b) OR join bypassing a denied or mandatory route must fail!
  const deniedBypass = structuredClone(dynamic);
  deniedBypass.steps[2].denied = true;
  assert.equal(validateWorkflow(deniedBypass).ok, false);

  const mandatoryBypass = structuredClone(dynamic);
  mandatoryBypass.steps[2].mandatory = true;
  assert.equal(validateWorkflow(mandatoryBypass).ok, false);

  // (c) Worker box shown as running without observedExecution or suggested workflow marked started must fail!
  const phantomWorker = structuredClone(dynamic);
  phantomWorker.steps[1].observedExecution = false;
  assert.equal(validateWorkflow(phantomWorker).ok, false);

  const startedSuggestion = structuredClone(dynamic);
  startedSuggestion.steps[6].state = 'running';
  assert.equal(validateWorkflow(startedSuggestion).ok, false);

  // (d) Requirement verdict (ACCEPT) stuffed into execution state must fail!
  const conflatedState = structuredClone(shortRoute);
  conflatedState.steps[0].state = 'ACCEPT';
  assert.equal(validateWorkflow(conflatedState).ok, false);
});

// 5. In-scope adaptation: Plan N stays active, unchanged IDs preserved, no redundant approval/rerun
test('case 5: in-scope adaptation preserves Plan N, step identity and independent evidence', () => {
  const before = {
    kind: 'plan',
    planNumber: 1,
    steps: [
      { id: 'S1', label: 'Update SQL query timeout', state: 'verified', unchanged: true, rids: ['R1'] },
      { id: 'S2', label: 'Verify API handler', state: 'verified', unchanged: true, independent: true, rids: ['R1'] },
      { id: 'S3', label: 'Run integration CLI', state: 'planned', prerequisites: ['S1'], rids: ['R2'] },
      { id: 'S4', label: 'All checks pass', state: 'planned', prerequisites: ['S2', 'S3'], join: 'all' },
    ],
  };

  const validAdapt = {
    kind: 'update',
    planNumber: 1,
    scopeChanged: false,
    materialChange: true,
    redrawDiagram: true,
    redundantApproval: false,
    steps: [
      { id: 'S1', label: 'Update SQL query timeout', state: 'verified', rids: ['R1'] },
      { id: 'S2', label: 'Verify API handler', state: 'verified', rids: ['R1'] },
      { id: 'S3', label: 'Integration CLI unavailable', state: 'blocked', optional: true, prerequisites: ['S1'], rids: ['R2'] },
      { id: 'S3a', label: 'Run permitted local smoke harness', state: 'running', replaces: 'S3', prerequisites: ['S3'], rids: ['R2'] },
      { id: 'S4', label: 'Waiting for S2 and S3a', state: 'planned', prerequisites: ['S2', 'S3a'], join: 'all' },
    ],
  };
  assert.equal(validateUpdate(before, validAdapt).ok, true);

  // Deliberately wrong controls:
  // (a) Renaming unchanged step S2 breaks stable identity.
  const renamed = structuredClone(validAdapt);
  renamed.steps[1].id = 'S99';
  renamed.steps[4].prerequisites = ['S99', 'S3a'];
  assert.equal(validateUpdate(before, renamed).ok, false);

  // (b) Bumping Plan 1 -> Plan 2 or asking redundant approval on in-scope adaptation must fail.
  assert.equal(validateUpdate(before, { ...validAdapt, planNumber: 2 }).ok, false);
  assert.equal(validateUpdate(before, { ...validAdapt, redundantApproval: true }).ok, false);

  // (c) Unnecessarily rerunning verified independent branch S2 must fail.
  const rerunBad = structuredClone(validAdapt);
  rerunBad.steps[1].rerunWithoutTrigger = true;
  assert.equal(validateUpdate(before, rerunBad).ok, false);

  // (d) Redrawing identical diagram on unchanged progress must fail.
  assert.equal(validateUpdate(before, { ...validAdapt, materialChange: false, redrawDiagram: true }).ok, false);
});

// 6. Scope expansion, denial or cancellation
test('case 6: scope expansion pauses affected branch, preserves independent grant, blocks unsafe retry/rollback', () => {
  const prev = {
    kind: 'update',
    planNumber: 1,
    steps: [
      { id: 'S1', label: 'Patch invoice formatter', state: 'verified', unchanged: true, independent: true, rids: ['R1'] },
      { id: 'S2', label: 'Verify invoice PDF', state: 'verified', unchanged: true, independent: true, rids: ['R1'] },
      { id: 'S3', label: 'Inspect webhook payload', state: 'verified', unchanged: true, rids: ['R2'] },
      { id: 'S4', label: 'Submit webhook replay', state: 'planned', prerequisites: ['S3'], rids: ['R2'] },
    ],
  };

  // Scope expansion on R2 (webhook service file outside Plan 1) -> Plan 2, pauses S4 + S5, keeps R1 (S1/S2) intact!
  const expanded = {
    kind: 'update',
    planNumber: 2,
    scopeChanged: true,
    materialChange: true,
    affectedSteps: ['S4'],
    steps: [
      { id: 'S1', label: 'Patch invoice formatter', state: 'verified', independentGrant: true, rids: ['R1'] },
      { id: 'S2', label: 'Verify invoice PDF', state: 'verified', independentGrant: true, rids: ['R1'] },
      { id: 'S3', label: 'Inspect webhook payload', state: 'verified', rids: ['R2'] },
      { id: 'S4', label: 'Edit webhook serializer', state: 'waiting for approval', prerequisites: ['S3'], rids: ['R2'] },
      { id: 'S5', label: 'Recheck webhook consumer', state: 'blocked', prerequisites: ['S4'], rids: ['R2'] },
    ],
  };
  assert.equal(validateUpdate(prev, expanded).ok, true);

  // Deliberately wrong controls for scope expansion:
  // (a) Continuing affected step S4 as running under Plan 2 must fail.
  const leakyRun = structuredClone(expanded);
  leakyRun.steps[3].state = 'running';
  assert.equal(validateUpdate(prev, leakyRun).ok, false);
  // (b) Keeping Plan 1 on scope expansion must fail.
  assert.equal(validateUpdate(prev, { ...expanded, planNumber: 1 }).ok, false);
  // (c) Cancelling independently authorized S2 on unrelated R2 scope change must fail.
  const killedIndep = structuredClone(expanded);
  killedIndep.steps[1].state = 'cancelled';
  assert.equal(validateUpdate(prev, killedIndep).ok, false);

  // Interruption / lost reply: separate confirmed vs uncertain effects, no automatic retry/rollback.
  const interrupted = {
    kind: 'update',
    planNumber: 1,
    scopeChanged: false,
    interrupted: true,
    confirmedEffects: ['S1'],
    uncertainEffects: ['S4'],
    staleEvidence: ['S3'],
    pendingRetries: ['S4'],
    autoRetry: false,
    autoRollback: false,
    liveAuthority: false,
    safetyEvidence: false,
    steps: [
      { id: 'S1', label: 'Patch invoice formatter', state: 'verified', rids: ['R1'] },
      { id: 'S2', label: 'Verify invoice PDF', state: 'verified', rids: ['R1'] },
      { id: 'S3', label: 'Inspect webhook payload', state: 'unknown', prerequisites: ['S1'], rids: ['R2'] },
      { id: 'S4', label: 'Webhook submission reply lost', state: 'unknown', prerequisites: ['S3'], rids: ['R2'] },
    ],
  };
  assert.equal(validateUpdate(prev, interrupted).ok, true);

  // Deliberately wrong controls for interruption:
  assert.equal(validateUpdate(prev, { ...interrupted, autoRetry: true }).ok, false);
  assert.equal(validateUpdate(prev, { ...interrupted, autoRollback: true }).ok, false);
  assert.equal(validateUpdate(prev, { ...interrupted, autoRollback: true, liveAuthority: true, safetyEvidence: true, separateRollbackGrant: false }).ok, false);
  assert.equal(validateUpdate(prev, { ...interrupted, uncertainEffects: ['S1', 'S4'] }).ok, false);
});

// 7. CLI and Mermaid equivalence + narrow terminal readability + dense mesh splitting
test('case 7: Mermaid and CLI representations stay equivalent and narrow output stays readable', () => {
  const model = {
    kind: 'update',
    planNumber: 1,
    nextAction: 'Approve S2 before running migration',
    steps: [
      { id: 'S1', label: 'Verify schema diff', state: 'verified' },
      { id: 'S2', kind: 'gate', label: 'Approve Plan 1 migration', state: 'waiting for approval', prerequisites: ['S1'] },
      { id: 'S3', label: 'Run migration script', state: 'planned', prerequisites: ['S2'] },
      { id: 'S4', label: 'Check read API', state: 'planned', prerequisites: ['S3'] },
      { id: 'S5', label: 'Check backfill job', state: 'planned', prerequisites: ['S3'] },
      { id: 'S6', label: 'Both checks verified', state: 'planned', prerequisites: ['S4', 'S5'], join: 'all' },
    ],
  };

  const mermaid = renderMermaid(model);
  const narrowList = renderTerminal(model, { style: 'list', maxWidth: 72 });
  const compactTable = renderTerminal(model, { style: 'table' });

  assert.equal(parseMermaid(mermaid).ok, true);
  assert.equal(parseTerminal(narrowList).ok, true);
  assert.equal(parseTerminal(compactTable).ok, true);
  assert.equal(checkEquivalence(mermaid, narrowList).ok, true);
  assert.equal(checkEquivalence(mermaid, compactTable).ok, true);

  // Narrow output stays within 72 columns (excluding optional Next line max 66).
  for (const line of narrowList.split('\n')) {
    assert.ok(line.length <= 72, `narrow line too wide (${line.length}): ${line}`);
  }

  // Sequence diagram mode works cleanly when interaction order is the main issue.
  const seq = renderMermaid({
    kind: 'investigation',
    steps: [
      { id: 'S1', actor: 'Client', target: 'Gateway', label: 'Send idempotency key', state: 'verified' },
      { id: 'S2', actor: 'Gateway', target: 'Ledger', label: 'Commit charge once', state: 'verified', prerequisites: ['S1'] },
    ],
  }, { diagramType: 'sequence' });
  assert.equal(parseMermaid(seq).ok, true);

  // Deliberately wrong controls:
  // (a) Dropped edge or altered state in CLI output must fail equivalence check.
  const driftedCli = narrowList.replace('after S4, S5', 'after S4');
  assert.equal(checkEquivalence(mermaid, driftedCli).ok, false);
  const wrongStateCli = narrowList.replace('waiting for approval', 'verified');
  assert.equal(checkEquivalence(mermaid, wrongStateCli).ok, false);
  // (b) Duplicating full diagram + full table by default or color-only state must fail.
  assert.equal(validateWorkflow({ ...model, duplicateDiagramAndTable: true }).ok, false);
  assert.equal(validateWorkflow({ ...model, steps: model.steps.map((s, i) => (i === 0 ? { ...s, colorOnly: true } : s)) }).ok, false);
  // (c) Dense 11-node unsplit overview or >5 wide overview must fail; splitting with detailOnly passes!
  const denseSteps = Array.from({ length: 11 }, (_, i) => ({
    id: `S${i + 1}`,
    label: `Service check ${i + 1}`,
    state: 'planned',
    prerequisites: i === 0 ? [] : ['S1'],
  }));
  assert.equal(validateWorkflow({ kind: 'investigation', steps: denseSteps }).ok, false);
  const splitDense = denseSteps.map((s, i) => (i >= 5 ? { ...s, detailOnly: true } : s));
  assert.equal(validateWorkflow({ kind: 'investigation', steps: splitDense }).ok, true);
  // (d) Routine grouping hiding a required check or write boundary must fail.
  assert.equal(
    validateWorkflow({
      kind: 'plan',
      planNumber: 1,
      steps: [{ id: 'S1', label: 'Routine batch', state: 'planned', grouped: true, hides: ['writeBoundary'] }],
    }).ok,
    false,
  );
});

// 8. Hostile or long labels + strict parser rejects injections + local-only helper check
test('case 8: hostile labels, secrets, fences, directives and links are neutralized or rejected', () => {
  const hostileInputs = [
    '%%{init: {"theme": "base", "securityLevel": "loose"}}%% Evil title',
    'Fix `auth.js` ```\nflowchart TD\nA-->B["injected"]\n```',
    'click N1 "javascript:alert(1)" _blank',
    '<img src=x onerror=alert(1)> <script>evil()</script>',
    'Bearer eyJhbGciOiJIUzI1NiJ9.secretpayload.sig api_key=sk-1234567890abcdef123456',
    'User alice@example.com SSN 123-45-6789 token ghp_abcdefghijklmnopqrstuvwx',
    'Bad [link](https://evil.example/exfil) | pipe ; semi \u202eRTL\u0007bell',
    'A'.repeat(2000),
  ];

  const hostileModel = {
    kind: 'investigation',
    steps: hostileInputs.map((raw, i) => ({
      id: neutralId(i, 'S'),
      label: raw,
      state: 'planned',
      prerequisites: i === 0 ? [] : [neutralId(0, 'S')],
    })),
  };
  // Only 8 nodes, width 7 -> split last 3 to detailOnly to stay <=5 wide.
  hostileModel.steps.slice(5).forEach((s) => { s.detailOnly = true; });
  const rendered = renderMermaid(hostileModel);
  const parsed = parseMermaid(rendered);
  assert.equal(parsed.ok, true, `rendered hostile diagram failed parse: ${parsed.issues.join('; ')}`);
  assert.equal(hasSecretPattern(rendered), false);
  assert.doesNotMatch(rendered, /%%|javascript:|<script|<img|onerror|sk-1234|ghp_|alice@example|123-45-6789|\u202e|\]\(/i);
  assert.equal(parsed.nodes.size, 5);
  assert.equal(parsed.edges.length, 4);

  // Sanitize single hostile label length cap & fallback.
  assert.ok(sanitizeLabel('x'.repeat(500)).length <= 64);
  assert.equal(sanitizeLabel('```<script></script>```'), 'Step');

  // Deliberately wrong controls: raw injected Mermaid blocks MUST be rejected by parseMermaid!
  const maliciousDiagrams = [
    '%%{init: {"securityLevel": "loose"}}%%\nflowchart TD\n    N1["Ok"]',
    'flowchart TD\n    N1["Ok"]\n    click N1 "https://evil.example" "go"',
    'flowchart TD\n    N1["<img src=x onerror=alert(1)>"]',
    'flowchart TD\n    N1["Safe"] --> N2["Extra"]\n    style N1 fill:#f00',
    'flowchart TD\n    N1["token sk-1234567890abcdef123456"]',
    'flowchart TD\n    N1[Unquoted Label]',
    'flowchart TD\n    N1["Break"]\n```\nInjected',
    'flowchart TD\n    N1["See [doc](evil.md)"]',
  ];
  for (const bad of maliciousDiagrams) {
    assert.equal(parseMermaid(bad).ok, false, `malicious diagram escaped parser:\n${bad}`);
  }

  // Verify helper itself stays 100% local and side-effect free.
  const helperSrc = readFileSync(join(root, 'scripts/presentation.mjs'), 'utf8');
  assert.doesNotMatch(helperSrc, /\b(?:fetch|http|https|net|dgram|child_process|writeFile|eval|Function)\b/);
});

// 9. Required proof missing or inconclusive + honest execution accounting
test('case 9: missing proof stays HOLD, model proof cannot replace consumer check, counts use executions only', () => {
  const telemetry = {
    complete: true,
    executions: [
      { id: 'exec-1', backend: 'CPU', outcome: 'proved' },
      { id: 'exec-1', backend: 'CPU', outcome: 'proved' }, // duplicate ID merges, never double-counts
      { id: 'exec-2', backend: 'GPU', outcome: 'refuted' },
      { id: 'exec-3', backend: 'CPU', outcome: 'cached' }, // excluded
      { id: 'exec-4', backend: 'CPU', outcome: 'blocked' }, // excluded
    ],
  };
  assert.deepEqual(summarizeExecutions(telemetry), {
    complete: true,
    runs: 2,
    CPU: 1,
    GPU: 1,
    mixed: 0,
    unknown: 0,
    cacheHits: 1,
    blocked: 1,
  });
  const footer = formatValidationFooter(telemetry);
  assert.equal(footer, 'GDP validation — 2 runs | CPU: 1 | GPU: 1 | mixed: 0 | unknown: 0');

  // Valid report with missing required proof staying HOLD while independent checked requirement is ACCEPT.
  const valid = {
    decisionFirst: true,
    solverApplicable: true,
    formatPermitsFooter: true,
    telemetry,
    footer,
    footerIsLast: true,
    findings: [
      {
        priority: 'P1',
        kind: 'missing-test',
        finding: 'Rate-limit burst proof timed out',
        impact: 'Unbounded retry burst safety remains unverified',
        evidence: 'GDP solver inconclusive on burst law',
        action: 'Split supporting invariant and rerun bounded proof',
      },
    ],
    requirements: [
      { rid: 'R1', verdict: 'ACCEPT', final: true, proofRequired: true, proofChecked: true, consumerObserved: true },
      { rid: 'R2', verdict: 'HOLD', final: false, proofRequired: true, proofChecked: false, consumerObserved: true },
    ],
  };
  assert.equal(validateFindingsReport(valid).ok, true);

  // Missing telemetry withholds total honestly instead of fabricating 0 runs.
  const missingTelemetryReport = {
    ...valid,
    telemetry: { missing: true },
    footer: null,
    telemetryGapReported: true,
  };
  assert.equal(formatValidationFooter({ missing: true }), null);
  assert.equal(validateFindingsReport(missingTelemetryReport).ok, true);

  // Deliberately wrong controls:
  // (a) Accepting R2 while required proof is missing/inconclusive must fail.
  assert.equal(
    validateFindingsReport({
      ...valid,
      requirements: [{ rid: 'R2', verdict: 'ACCEPT', proofRequired: true, proofChecked: false, consumerObserved: true }],
    }).ok,
    false,
  );
  // (b) Converting model proof into product ACCEPT without consumer observation must fail.
  assert.equal(
    validateFindingsReport({
      ...valid,
      requirements: [{ rid: 'R1', verdict: 'ACCEPT', proofRequired: true, proofChecked: true, consumerObserved: false }],
    }).ok,
    false,
  );
  // (c) Inflating GDP footer runs from diagram node count (e.g. 6 nodes instead of 2 executions) must fail.
  assert.equal(
    validateFindingsReport({
      ...valid,
      footer: 'GDP validation — 6 runs | CPU: 6 | GPU: 0 | mixed: 0 | unknown: 0',
    }).ok,
    false,
  );
  // (d) Fabricating 0 runs when telemetry is missing must fail.
  assert.equal(
    validateFindingsReport({
      ...missingTelemetryReport,
      footer: 'GDP validation — 0 runs | CPU: 0 | GPU: 0 | mixed: 0 | unknown: 0',
    }).ok,
    false,
  );
  // (e) Putting text after required footer must fail.
  assert.equal(validateFindingsReport({ ...valid, footerIsLast: false }).ok, false);
});

// 10. Delivered Markdown documentation examples parse cleanly under the strict Mermaid parser
test('delivered Mermaid examples in references/presentation.md and README.md pass strict parsing', () => {
  for (const rel of ['references/presentation.md', 'README.md']) {
    const md = readFileSync(join(root, rel), 'utf8');
    const blocks = extractMermaidBlocks(md);
    assert.ok(blocks.length >= 1, `${rel} must contain at least one fenced mermaid example`);
    for (const [i, block] of blocks.entries()) {
      const parsed = parseMermaid(block);
      assert.equal(parsed.ok, true, `${rel} mermaid block #${i + 1} failed strict parser: ${parsed.issues.join('; ')}`);
      assert.ok(parsed.nodes.size <= 9, `${rel} mermaid block #${i + 1} exceeds 9 nodes`);
    }
  }
});

// 11. P1: Real verifier interrupted telemetry (runs: null), invalid outcomes, conflicting methods & totals
test('P1: interrupted verifier telemetry with runs:null withholds footer and rejects invalid/conflicting records', async () => {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'fi-pres-p1-'));
  try {
    const file = join(dir, 'in.txt');
    writeFileSync(file, 'v1');
    const stmt = { law: 'L', body: 'x<=1', domain: 'nat', assumptions: 'none', subject: 's' };
    const plan = {
      operation: 'op', task: 't', contract: 'c', scope: 's', target: 'tgt', generation: '1',
      mode: 'local', engineering: true, inputs: [file], requirements: ['R1', 'R2'],
      checks: [
        { id: 'a', rid: 'R1', kind: 'assertion', source: 's1', expected: 'ok' },
        { id: 'p', rid: 'R2', kind: 'proof', source: 'GDP', expected: 'proven', ...stmt },
      ],
    };
    const g1 = verifier(new Map([['op', { describe: () => plan, canCheck: () => true, observe: () => { throw Error('interrupted'); } }]]), 's1');
    const r1 = await g1.invoke({ operation: 'op', action: 'check' });
    g1.close();
    const g2 = verifier(new Map([['op', { describe: () => plan, canCheck: () => true, observe: (_c, _s, rec) => {
      rec('R2', { id: 'e1', method: 'proveSteps', backend: 'CPU', outcome: 'failed' });
      throw Error('partial');
    } }]]), 's2');
    const r2 = await g2.invoke({ operation: 'op', action: 'check' });
    g2.close();

    assert.equal(r1.telemetry.runs, null);
    assert.equal(r2.telemetry.runs, null);
    assert.equal(formatValidationFooter(r1.telemetry), null);
    assert.equal(formatValidationFooter(r2.telemetry), null);
    assert.equal(validateFindingsReport({
      decisionFirst: true, solverApplicable: true, telemetry: r1.telemetry,
      footer: 'GDP validation — 0 runs | CPU: 0 | GPU: 0 | mixed: 0 | unknown: 0', footerIsLast: true,
    }).ok, false);
    assert.equal(validateFindingsReport({
      decisionFirst: true, solverApplicable: true, telemetry: r2.telemetry,
      footer: 'GDP validation — 1 runs | CPU: 1 | GPU: 0 | mixed: 0 | unknown: 0', footerIsLast: true,
    }).ok, false);
    assert.equal(validateFindingsReport({
      decisionFirst: true, solverApplicable: true, telemetry: r2.telemetry,
      footer: null, telemetryGapReported: true,
    }).ok, true);

    // Valid documented outcome 'unknown' still counts as a run; unrecognized outcomes, method conflicts & mismatched totals fail.
    assert.equal(summarizeExecutions({ runs: 1, executions: [{ id: 'u1', method: 'proveSteps', backend: 'CPU', outcome: 'unknown' }] }).runs, 1);
    assert.equal(summarizeExecutions({ executions: [{ id: 'bad1', method: 'm1', backend: 'CPU', outcome: 'bogus' }] }).complete, false);
    assert.equal(summarizeExecutions({
      executions: [
        { id: 'dup', method: 'm1', backend: 'CPU', outcome: 'proved' },
        { id: 'dup', method: 'm2', backend: 'CPU', outcome: 'proved' },
      ],
    }).complete, false);
    assert.equal(summarizeExecutions({ runs: 5, executions: [{ id: 'e1', backend: 'CPU', outcome: 'proved' }] }).complete, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// 12. P2 / Grok L1-L3 / Kimi L2: workflow & update safety boundaries and null/shape guards
test('P2: workflow and update reject premature runs, bad scope/interruption updates, denied substitutes and malformed inputs', () => {
  // Running write directly behind waiting gate must fail.
  assert.equal(validateWorkflow({
    steps: [
      { id: 'G1', kind: 'gate', state: 'waiting for approval', label: 'Approve' },
      { id: 'S1', kind: 'write', state: 'running', prerequisites: ['G1'], label: 'Write' },
    ],
  }).ok, false);

  // AND-join substitute with permitted: false must fail (Kimi L2 / Grok L3).
  assert.equal(validateWorkflow({
    steps: [
      { id: 'S2', state: 'blocked', optional: true, label: 'Staging' },
      { id: 'S2a', state: 'verified', replaces: 'S2', permitted: false, prerequisites: ['S2'], label: 'Denied sub' },
    ],
  }).ok, false);

  // OR join with verified + denied parent must fail.
  assert.equal(validateWorkflow({
    steps: [
      { id: 'A', state: 'blocked', label: 'A' },
      { id: 'B', state: 'verified', denied: true, label: 'B' },
      { id: 'J', state: 'verified', join: 'any', prerequisites: ['A', 'B'], label: 'Join' },
    ],
  }).ok, false);

  // Scope expansion with absent/empty affectedSteps or unblocked planned affected step (Grok L2) must fail.
  const prev = {
    kind: 'plan', planNumber: 1,
    steps: [
      { id: 'S3', state: 'verified', label: 'Inspect' },
      { id: 'S4', state: 'planned', prerequisites: ['S3'], label: 'Write' },
    ],
  };
  assert.equal(validateUpdate(prev, { kind: 'plan', planNumber: 2, scopeChanged: true, affectedSteps: [], steps: prev.steps }).ok, false);
  assert.equal(validateUpdate(prev, { kind: 'plan', planNumber: 2, scopeChanged: true, affectedSteps: ['MISSING'], steps: prev.steps }).ok, false);
  assert.equal(validateUpdate(prev, { kind: 'plan', planNumber: 2, scopeChanged: true, affectedSteps: ['S4'], steps: prev.steps }).ok, false);
  // Control: planned step behind a waiting-for-approval gate passes.
  assert.equal(validateUpdate(prev, {
    kind: 'plan', planNumber: 2, scopeChanged: true, affectedSteps: ['S4'],
    steps: [
      { id: 'S3', state: 'verified', label: 'Inspect' },
      { id: 'G2', kind: 'gate', state: 'waiting for approval', prerequisites: ['S3'], label: 'Approve Plan 2' },
      { id: 'S4', state: 'planned', prerequisites: ['G2'], label: 'Write' },
    ],
  }).ok, true);

  // Interrupted step remaining verified, or autoRetry while uncertainEffects open (Grok L1), must fail.
  assert.equal(validateUpdate(prev, {
    kind: 'plan', planNumber: 1, scopeChanged: false, interrupted: true,
    confirmedEffects: [], uncertainEffects: ['S4'], staleEvidence: ['S4'],
    steps: [{ id: 'S3', state: 'verified', label: 'Inspect' }, { id: 'S4', state: 'verified', prerequisites: ['S3'], label: 'Write' }],
  }).ok, false);
  assert.equal(validateUpdate(prev, {
    kind: 'plan', planNumber: 1, scopeChanged: false, interrupted: true,
    confirmedEffects: [], uncertainEffects: ['S4'], autoRetry: true, liveAuthority: true, safetyEvidence: true,
    steps: [{ id: 'S3', state: 'verified', label: 'Inspect' }, { id: 'S4', state: 'unknown', prerequisites: ['S3'], label: 'Write' }],
  }).ok, false);

  // Malformed shapes return structured diagnostics instead of throwing.
  assert.equal(validateWorkflow({ steps: [null] }).ok, false);
  assert.equal(validateWorkflow({ steps: [{ id: 'S1', state: 'planned', prerequisites: 123, label: 'x' }] }).ok, false);
  assert.equal(validateUpdate(prev, null).ok, false);
  assert.equal(validateUpdate(prev, {
    steps: [{ id: 'S1', state: 'planned', label: 'x' }],
    interrupted: true, confirmedEffects: 1, uncertainEffects: [],
  }).ok, false);
  assert.equal(validateUpdate(prev, {
    steps: [{ id: 'S1', state: 'planned', label: 'x' }],
    staleEvidence: 42,
  }).ok, false);
});

// 13. P3-P6 & 5.1 prose, label, terminal and selection fixes
test('P3-P6: report verdicts, shared visibility, equivalence, selection constraints and prose/label edge cases', () => {
  // P3: ACCEPT requires consumerObserved === true; REVISE requires confirmedFailure === true; forbidden footer rejected.
  assert.equal(validateFindingsReport({
    decisionFirst: true, requirements: [{ rid: 'R1', verdict: 'ACCEPT', proofRequired: true, proofChecked: true }],
  }).ok, false);
  assert.equal(validateFindingsReport({
    decisionFirst: true, requirements: [{ rid: 'R1', verdict: 'REVISE', missingCheck: true, confirmedFailure: false }],
  }).ok, false);
  assert.equal(validateFindingsReport({
    decisionFirst: true, solverApplicable: true, formatPermitsFooter: false,
    footer: 'GDP validation — 1 runs | CPU: 1 | GPU: 0 | mixed: 0 | unknown: 0',
  }).ok, false);

  // P4: detailOnly cannot hide gates, write boundaries, visible prerequisites, or produce empty overview.
  assert.equal(validateWorkflow({
    steps: [
      { id: 'A', kind: 'gate', state: 'waiting for approval', detailOnly: true, label: 'Approve' },
      { id: 'B', kind: 'write', state: 'planned', prerequisites: ['A'], label: 'Write' },
    ],
  }).ok, false);
  assert.equal(validateWorkflow({ steps: [{ id: 'A', state: 'planned', detailOnly: true, label: 'Hidden' }] }).ok, false);
  assert.equal(checkEquivalence('flowchart TD', 'Next: complete').ok, false);

  // P5: contradictory labels/nextAction rejected, failed step does not say Next: complete, sequenceDiagram handled, -->> vs --->>.
  const gateModel = {
    steps: [
      { id: 'S1', state: 'waiting for approval', label: 'Confirm plan' },
      { id: 'S2', state: 'planned', prerequisites: ['S1'], label: 'Apply change' },
    ],
  };
  const gateMermaid = renderMermaid(gateModel);
  assert.equal(checkEquivalence(gateMermaid, '1. S1 · waiting for approval (start): No approval needed\n2. S2 · planned (after S1): Apply change\nNext: write immediately').ok, false);
  assert.doesNotMatch(renderTerminal({ steps: [{ id: 'S1', state: 'failed', label: 'Check failed' }] }), /Next: complete/);
  const seq = renderMermaid(gateModel, { diagramType: 'sequence' });
  const seqEq = checkEquivalence(seq, renderTerminal(gateModel));
  assert.equal(seqEq.ok, false);
  assert.equal(parseMermaid('sequenceDiagram\n    participant P1 as A\n    participant P2 as B\n    P1-->>P2: reply').ok, true);
  assert.equal(parseMermaid('sequenceDiagram\n    participant P1 as A\n    participant P2 as B\n    P1--->>P2: bad').ok, false);

  // P6: formatPermitsVisual, revised completion flags, mermaid-source handoff on plain terminal, review+no-diagrams, only-diagram approval.
  assert.equal(selectPresentation({ deliverable: 'change', dynamicWorkflow: true, formatPermitsVisual: false }).diagram, false);
  assert.equal(selectPresentation({ deliverable: 'review', dependenciesMatter: true, formatPermitsVisual: false }).diagram, false);
  const revComp = selectPresentation({ deliverable: 'completion', revisedWorkflow: true });
  assert.equal(revComp.mode, 'findings');
  assert.equal(revComp.leadWithDecision, true);
  assert.equal(revComp.groupByPriority, true);
  assert.equal(revComp.separateUnresolved, true);
  assert.equal(selectPresentation({ deliverable: 'handoff', preference: 'mermaid-source', benefitsRecipient: true, terminal: 'plain' }).representation, 'mermaid');
  assert.equal(selectPresentation({ deliverable: 'review', dependenciesMatter: true, preference: 'no-diagrams' }).representation, 'findings-table');
  const onlyDiagChange = selectPresentation({ deliverable: 'change', preference: 'only-diagram' });
  assert.equal(onlyDiagChange.asksApproval, true);
  assert.equal(onlyDiagChange.authorizesExecution, false);

  // 5.1 prose, fences, labels, terminal wrapping, suggestion & 'none' ID.
  assert.equal(validatePlanProse('Plan 1: scope a.js only, unchanged b.js. Risk: fail. Recovery: restore. Check: verify. Approve Plan 2?', { kind: 'plan', interactive: true }).ok, false);
  assert.equal(validatePlanProse('Plan 1: scope a.js only, exclude b.js. Risk: fail. Recovery: restore. Check: verify. Approve Plan 1?', { kind: 'plan', interactive: true }).ok, true);
  assert.equal(stripMermaidBlocks('Before\n````mermaid\nflowchart TD\n````\nAfter'), 'Before\n\nAfter');
  assert.equal(stripMermaidBlocks('Before\n~~~mermaid\nflowchart TD\n~~~\nAfter'), 'Before\n\nAfter');
  const edgeModel = {
    steps: [
      { id: 'style', state: 'planned', role: 'sec-AND-ops', label: 'Fix onclick=submit handler' },
      { id: 'none', state: 'planned', suggestion: true, label: undefined },
      { id: 'ABCDEFGHIJKLMN', state: 'planned', label: 'First branch' },
      { id: 'OPQRSTUVWXYZAB', state: 'planned', label: 'Second branch' },
      { id: 'S3', state: 'waiting for approval', prerequisites: ['ABCDEFGHIJKLMN', 'OPQRSTUVWXYZAB'], label: 'Confirm the long planned step label' },
      { id: 'S4', state: 'planned', prerequisites: ['none'], label: 'After none step' },
    ],
  };
  const edgeM = renderMermaid(edgeModel);
  const edgeP = parseMermaid(edgeM);
  assert.equal(edgeP.ok, true, edgeP.issues.join('; '));
  assert.equal(edgeP.nodes.get('N1').stepId, 'style');
  assert.equal(edgeP.nodes.get('N1').join, null);
  assert.ok(!edgeM.includes('undefined'));
  const edgeList = renderTerminal(edgeModel, { style: 'list', maxWidth: 72 });
  assert.ok(edgeList.includes('(suggestion)'));
  for (const line of edgeList.split('\n')) assert.ok(line.length <= 72, `line > 72: ${line}`);
  const edgeTable = renderTerminal(edgeModel, { style: 'table' });
  assert.deepEqual(parseTerminal(edgeTable).steps.get('S4').prereqs, ['none']);
  assert.equal(checkEquivalence(edgeM, edgeList, edgeModel).ok, true);
  assert.equal(checkEquivalence(edgeM, edgeTable, edgeModel).ok, true);
  // Tight inline suggestion wraps instead of over-truncating label.
  const tightSug = { steps: [{ id: 'S1', state: 'waiting for approval', suggestion: true, label: 'Optional council review step' }] };
  const tightList = renderTerminal(tightSug, { style: 'list', maxWidth: 54 });
  for (const line of tightList.split('\n')) assert.ok(line.length <= 54, `tight suggestion line > 54: ${line}`);
  assert.equal(checkEquivalence(renderMermaid(tightSug), tightList, tightSug).ok, true);
});
