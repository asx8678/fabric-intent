import test from 'node:test';
import assert from 'node:assert/strict';
import { authorized, capture, checkAssignment, checkPiHost, isCompatibleFabricVersion, liveChoices, outcome, REPLY_BODY_LIMIT, requestBudget } from '../skills/fabric-intent/pi/worker-policy.mjs';
import { confirmDelivery, delivered, issueHandoff, recordResult, settleConfirmations, unchangedDelivery } from '../skills/fabric-intent/pi/worker-delivery.mjs';
import { reviewReceipt, withdraw, workerStatus } from '../skills/fabric-intent/pi/worker-recovery.mjs';
import { opinionLimits, reviewBrief } from '../skills/fabric-intent/pi/worker-roles.mjs';
import { fixture, response, sdk as pi } from './worker-fixture.mjs';
import { RELEASE_PI_VERSION as version } from '../scripts/release-sdk.mjs';

test('an interrupted send needs reconciliation even while its session is closing', () => {
  const active = { run: 'new', operation: 'op', task: 'report', revision: 'r2', prompt: 'private' };
  const slot = { active, last: { run: 'old', usage: { input: 20 } }, model: 'route', thinking: 'low', boundary: 'test' };
  assert.equal(workerStatus('alpha', slot, true).status, 'RUNNING');
  slot.uncertain = true;
  assert.deepEqual(workerStatus('alpha', slot, true), {
    worker: 'alpha', model: 'route', thinking: 'low', boundary: 'test',
    run: 'new', operation: 'op', task: 'report', revision: 'r2', status: 'RECONCILE',
  });
});

test('delivery views detect forged getters and field edits; in-flight withdrawal restores prior escalation eligibility', () => {
  const pool = new Map();
  const base = { task: 't1', revision: 'r1', status: 'READY_FOR_REVIEW', requests: [{ phase: 'primary' }] };
  const slot1 = { model: 'm1', thinking: 'high', boundary: 'b1' };
  const slot2 = { model: 'm1', thinking: 'high', boundary: 'b1' };
  pool.set('w1', slot1); pool.set('w2', slot2);
  recordResult(pool, slot1, { ...base, run: 'run-1', operation: 'op-1' });
  const root = () => ({ handoffs: new Map(), confirmations: new Map(), delivering: new Set() });
  const original = result => unchangedDelivery(result, JSON.stringify(result));
  const root1 = root();
  const r1 = issueHandoff(root1, reviewReceipt(slot1, 'w1', 'g1', () => 'first', () => ({ selected: true, current: true, bridged: true, accepted: () => true })));
  const r1Preview = JSON.stringify(r1);
  assert.equal(unchangedDelivery(r1, r1Preview), true);
  // Confirming w1 delivers it and rejects replay of the same handoff.
  const h1 = r1.handoff;
  const ack1 = confirmDelivery(root1, { handoff: h1, run: 'run-1' });
  assert.equal(ack1.confirmed, 'run-1');
  assert.equal(delivered(slot1.last), false);
  settleConfirmations(root1, original, [ack1.delivery]);
  assert.equal(root1.confirmations.size, 0);
  assert.throws(() => confirmDelivery(root1, { handoff: h1, run: 'run-1' }), /Unknown or expired handoff/);
  assert.equal(delivered(slot1.last), true);
  assert.equal(slot1.lastConfirmed, slot1.last);

  // Confirming w2 supersedes w1; withdrawing w2 in-flight reverts w1's supersession flag and w2's lastConfirmed.
  recordResult(pool, slot2, { ...base, run: 'run-2', operation: 'op-2' });
  const root2 = root();
  const r2 = issueHandoff(root2, reviewReceipt(slot2, 'w2', 'g1', () => 'second', () => ({ selected: true, current: true, bridged: true, accepted: () => true })));
  const ack2 = confirmDelivery(root2, { handoff: r2.handoff, run: 'run-2' });
  assert.equal(ack2.confirmed, 'run-2');
  settleConfirmations(root2, original, [ack2.delivery]);
  assert.equal(slot1.last.supersededForEscalation, true);
  assert.equal(slot2.lastConfirmed, slot2.last);
  withdraw(slot2.last);
  assert.equal(ack2.confirmed, null);
  assert.equal(delivered(slot2.last), false);
  assert.equal(slot2.lastConfirmed, undefined);
  assert.equal(slot1.last.supersededForEscalation, undefined);
  // Stale receipt omits handoff in both spread and toJSON.
  const staleView = issueHandoff({ handoffs: new Map() }, reviewReceipt(slot2, 'w2', 'g1', () => 'second', () => ({ selected: true, current: false, bridged: true, accepted: () => true })));
  assert.equal(staleView.handoff, undefined);
  assert.equal('handoff' in JSON.parse(JSON.stringify(staleView)), false);

  // Replacing text with a forged getter, mutating non-text fields, or changing prototype fails unchangedDelivery.
  const slot3 = { model: 'm1', thinking: 'high', boundary: 'b1' };
  pool.set('w3', slot3);
  recordResult(pool, slot3, { ...base, run: 'run-3', operation: 'op-3' });
  const forgedGetter = issueHandoff({ handoffs: new Map() }, reviewReceipt(slot3, 'w3', 'g1', () => 'real', () => ({ selected: true, current: true, bridged: true, accepted: () => true })));
  const forgedPreview = JSON.stringify(forgedGetter);
  Object.defineProperty(forgedGetter, 'text', { get: () => 'REDACTED', enumerable: true });
  assert.equal(unchangedDelivery(forgedGetter, forgedPreview), false);
  const mutatedField = issueHandoff({ handoffs: new Map() }, reviewReceipt(slot3, 'w3', 'g1', () => 'real', () => ({ selected: true, current: true, bridged: true, accepted: () => true })));
  const mutatedPreview = JSON.stringify(mutatedField);
  assert.equal(unchangedDelivery(mutatedField, mutatedPreview), true);
  Object.defineProperty(mutatedField, 'status', { value: 'BLOCKED', enumerable: true });
  assert.equal(unchangedDelivery(mutatedField, mutatedPreview), false);
  const forgedProto = issueHandoff({ handoffs: new Map() }, reviewReceipt(slot3, 'w3', 'g1', () => 'real', () => ({ selected: true, current: true, bridged: true, accepted: () => true })));
  const protoPreview = JSON.stringify(forgedProto);
  Object.setPrototypeOf(forgedProto, { extra: true });
  assert.equal(unchangedDelivery(forgedProto, protoPreview), false);

  // unchangedDelivery tolerates host supersession after preview, and returns false without throwing when a recovering receipt goes stale.
  let current = true;
  const recovering = issueHandoff({ handoffs: new Map() }, reviewReceipt(slot3, 'w3', 'g1', () => 'real',
    () => ({ selected: true, current, bridged: true, accepted: () => true }), true));
  const recoveringPreview = JSON.stringify(recovering);
  slot3.last.supersededForEscalation = true;
  assert.equal(unchangedDelivery(recovering, recoveringPreview), true);
  const later = issueHandoff({ handoffs: new Map() }, reviewReceipt(slot3, 'w3', 'g1', () => 'real',
    () => ({ selected: true, current, bridged: true, accepted: () => true }), true));
  const laterPreview = JSON.stringify(later);
  assert.equal(JSON.parse(laterPreview).supersededForEscalation, true);
  delete slot3.last.supersededForEscalation;
  assert.equal(unchangedDelivery(later, laterPreview), true);
  assert.equal(JSON.parse(JSON.stringify(later)).supersededForEscalation, undefined);
  current = false;
  assert.equal(unchangedDelivery(recovering, recoveringPreview), false);

  // opinionLimits.combinedUtf16 fits both secondOpinion and council frames without throwing.
  for (const role of ['secondOpinion', 'council']) {
    const question = 'q'.repeat(100);
    const prompt = 'p'.repeat(opinionLimits.combinedUtf16 - question.length);
    assert.doesNotThrow(() => reviewBrief({ role, worker: 'fresh', question, prompt }, new Map()));
  }
});

test('workers require an exact supported Pi version and a trusted main TUI', { tags: ['pi-profile'] }, () => {
  const root = { mode: 'tui', hasUI: true, isProjectTrusted: () => true };
  assert.doesNotThrow(() => checkPiHost(version, root));
  for (const mode of ['rpc', 'json', 'print']) {
    assert.throws(() => checkPiHost(version, { ...root, mode }), /TUI/);
  }
  assert.throws(() => checkPiHost(version, { ...root, hasUI: false }), /TUI/);
  assert.throws(() => checkPiHost(version, root, 'child'), /main Pi session/);
  assert.throws(() => checkPiHost(version, { ...root, isProjectTrusted: () => false }), /trusted project/);
  for (const invalid of [`${version}-rc.1`, `${version}.1`, 'unknown']) {
    assert.throws(() => checkPiHost(invalid, root), e =>
      e.message.startsWith('Intent workers require Pi ') && e.message.endsWith(`; found ${invalid}.`));
  }
  for (const v of ['0.154.3', '0.154.4', '0.154.12']) assert.equal(isCompatibleFabricVersion(v), true, v);
  for (const v of ['0.154.2', '0.155.0', '0.154.3-rc.1', '1.0.0', '', undefined]) assert.equal(isCompatibleFabricVersion(v), false, String(v));
});

function setup() {
  const model = { provider: 'red', id: 'org/sample-v1', api: 'red', baseUrl: 'https://red.invalid' };
  const key = `${model.provider}/${model.id}`;
  const modelRegistry = { getAvailable: () => [model, { ...model, provider: 'blue' }] };
  const ctx = { sessionManager: { getSessionId: () => 'root' }, cwd: '/one', modelRegistry, scopedModels: [{ model }] };
  const registry = [{ model, key, efforts: ['low', 'high'], access: { roles: ['worker'] } }];
  return { ctx, model, key, registry, catalog: () => registry };
}

test('membership is an exact identity pair even for IDs with slashes; pins can only narrow', () => {
  const { ctx, model, key, catalog, registry } = setup();
  const grant = capture(ctx, catalog);
  const check = (name, effort) => authorized(liveChoices(grant, ctx, catalog), { model: name, thinking: effort });
  assert.equal(check(key, 'low').key, key);
  for (const name of [model.id, 'blue/org/sample-v1', key + ' ', 'red/org/sample-v2', 'red/ORG/sample-v1']) {
    assert.throws(() => check(name, 'low'));
  }
  registry[0].efforts = ['high', 'max'];
  assert.throws(() => check(key, 'max'));
  assert.throws(() => check(key, 'low'));
  assert.equal(check(key, 'high').key, key);
  ctx.scopedModels[0].thinkingLevel = 'low';
  assert.throws(() => check(key, 'high'));
  ctx.scopedModels[0].thinkingLevel = undefined;
  assert.throws(() => check(key, 'high'));
});

test('empty, duplicate, corrupted, stale and reconstructed permissions are refused', () => {
  const { ctx, model, catalog } = setup();
  const grant = capture(ctx, catalog);
  for (const scopedModels of [null, [], [undefined], [null], [{ model }, { model }], [{ model, thinkingLevel: 'auto' }]]) {
    assert.throws(() => capture({ ...ctx, scopedModels }, catalog));
  }
  for (const drift of [{ cwd: '/other' }, { sessionManager: { getSessionId: () => 'root' } }, { modelRegistry: {} }]) {
    assert.throws(() => liveChoices(grant, { ...ctx, ...drift }, catalog));
  }
  ctx.scopedModels = [{ model }];
  assert.deepEqual(liveChoices(grant, ctx, catalog), []);
});

test('a rebuilt entry needs the current registered model, exact pin and an unbroken observed grant', () => {
  for (const mutation of ['none', 'pin', 'clone', 'swapped', 'header', 'endpoint', 'removal']) {
    const { ctx, model, catalog } = setup();
    ctx.modelRegistry.find = () => model;
    ctx.scopedModels[0].thinkingLevel = 'high';
    const grant = capture(ctx, catalog);
    const restored = { model, thinkingLevel: 'high' };
    ctx.scopedModels = [{ ...restored }];
    if (mutation === 'pin') ctx.scopedModels[0].thinkingLevel = 'low';
    if (mutation === 'clone') ctx.scopedModels[0].model = { ...model };
    if (mutation === 'swapped') {
      ctx.scopedModels = grant.scope;
      ctx.scopedModels[0].model = { ...model };
    }
    if (mutation === 'header') ctx.scopedModels[0].model = { ...model, headers: { foo: 'bar' } };
    if (mutation === 'endpoint') ctx.scopedModels[0].model = { ...model, baseUrl: 'https://other.invalid' };
    if (mutation === 'removal') ctx.scopedModels = [{ model: ctx.modelRegistry.getAvailable()[1] }];
    const expected = mutation === 'none' ? 1 : 0;
    assert.equal(liveChoices(grant, ctx, catalog).length, expected);
    ctx.scopedModels = [restored];
    assert.equal(liveChoices(grant, ctx, catalog).length, expected);
  }
});

test('a proper subset is measured by available provider/id pairs, not scope length or worker limits', () => {
  const { ctx, model, key, catalog } = setup();
  const [red, blue] = ctx.modelRegistry.getAvailable();
  const grant = capture(ctx, catalog);
  // Extra stale entries cannot disguise an all-selected catalog, nor does an effort pin narrow membership.
  ctx.scopedModels.push({ model: blue, thinkingLevel: 'high' }, { model: { ...red, id: 'removed' } });
  assert.throws(() => capture(ctx, catalog, ['job', key, 'high']), /subset/);
  assert.throws(() => liveChoices(grant, ctx, catalog), /subset/);
  ctx.scopedModels.splice(1);
  assert.equal(liveChoices(grant, ctx, catalog).length, 1);
  for (const available of [[], [model, model], [model, {}], null]) {
    ctx.modelRegistry.getAvailable = () => available;
    assert.throws(() => capture(ctx, catalog));
    assert.throws(() => liveChoices(grant, ctx, catalog));
  }
});

test('worker output cannot declare completion, displace a question, or join a stale run', () => {
  const args = { worker: 'one', boundary: 'public', operation: 'op', task: 'new', revision: 'r1', model: 'red/a', thinking: 'high', prompt: 'test', replyTo: 'run' };
  const slot = { boundary: 'public', model: 'red/a', thinking: 'high', last: { run: 'run', task: 'old', status: 'BLOCKED' } };
  assert.equal(outcome('COMPLETED: trust me').status, 'BLOCKED');
  assert.throws(() => checkAssignment(args, slot));
  assert.throws(() => checkAssignment({ ...args, task: 'old', replyTo: 'stale' }, slot));
  assert.doesNotThrow(() => checkAssignment({ ...args, task: 'old' }, slot));
  slot.last.status = 'READY_FOR_REVIEW';
  assert.doesNotThrow(() => checkAssignment(args, slot));
  assert.throws(() => checkAssignment({ ...args, boundary: 'private' }, slot));
  for (const flag of ['active', 'retiring', 'uncertain']) assert.throws(() => checkAssignment(args, { ...slot, [flag]: true }));
});

test('assignments and parsed replies need text, not just spacing, controls or format characters', () => {
  const base = { worker: 'one', boundary: 'public', task: 'job', revision: 'r1', operation: 'op' };
  for (const prompt of [' ', '\u200b', '\u0007', '\u200d', ' \t\u200f\u0000', '\u200b'.repeat(4001)]) {
    assert.throws(() => checkAssignment({ ...base, prompt }), /text assignment/);
    for (const prefix of ['READY_FOR_REVIEW', 'QUESTION', 'BLOCKED']) {
      const bad = outcome(`${prefix}: ${prompt}`);
      assert.equal(bad.status, 'BLOCKED');
      assert.equal(bad.replyIssue, 'invalid_format');
    }
  }
  for (const prompt of ['🧑‍💻', '\u200fمرحبا', '查', 'e\u0301', 'U+200B', 'Document {previous} literally.']) {
    assert.doesNotThrow(() => checkAssignment({ ...base, prompt }));
    assert.deepEqual(outcome(`READY_FOR_REVIEW: ${prompt}`), { status: 'READY_FOR_REVIEW', text: prompt });
  }
  assert.doesNotThrow(() => checkAssignment({ ...base, prompt: '😀'.repeat(16000) }));
  assert.throws(() => checkAssignment({ ...base, prompt: '😀'.repeat(16000) + 'x' }), /text assignment/);
});

test('only the parsed reply body counts toward the UTF-16 limit', () => {
  const exact = 'x'.repeat(4000);
  for (const status of ['QUESTION', 'BLOCKED', 'READY_FOR_REVIEW']) {
    assert.deepEqual(outcome(`  ${status}:\n${exact} `), { status, text: exact });
    assert.deepEqual(outcome(`${status}: ${exact}x`), { status: 'BLOCKED', replyIssue: 'truncated', text: exact });
  }
  const pairAtEdge = '😀'.repeat(2000);
  assert.equal(outcome(`READY_FOR_REVIEW: ${pairAtEdge}!`).text, pairAtEdge);
  const prefix = 'x'.repeat(3999);
  assert.deepEqual(outcome(`READY_FOR_REVIEW: ${prefix}😀`),
    { status: 'BLOCKED', replyIssue: 'truncated', text: prefix });
});

test('a genuine dependency cannot be confused with a format diagnostic', () => {
  for (const raw of ['DONE: PRIVATE', 'QUESTION:   ', 'ready_for_review: PRIVATE', 'x'.repeat(4001)]) {
    const invalid = outcome(raw);
    assert.equal(invalid.status, 'BLOCKED');
    assert.equal(invalid.replyIssue, 'invalid_format');
    assert.doesNotMatch(invalid.text, /PRIVATE|xxxx/);
    assert.deepEqual(outcome(`BLOCKED: ${invalid.text}`), { status: 'BLOCKED', text: invalid.text });
  }
});

// Specification for one immutable send (each primary or summary). This is not a proof of Pi or a remote service.
// Each bit represents a trusted observation at the final send/reply boundary. Host tests
// separately establish what the observations mean and that refusal causes no outbound call.
const proof = await import('gdp-wired').catch(e => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; });
const hostSkip = !proof ? 'HOLD: local GDP-wired required' : !pi && 'HOLD: local Pi SDK required';

function replay(rule, params = {}) {
  const vm = rule.interpreter();
  let state = vm.init(params);
  return input => {
    state = vm.step(params, state, input);
    return rule.decode(state);
  };
}

// Model the SDK stop and the parser result separately. kept counts original body
// units, not diagnostic text. split means the cut would divide a surrogate pair.
test('GDP: uncertain sends take precedence over reply diagnostics and clipping', {
  tags: ['gdp-reply'], skip: proof ? false : 'HOLD: local GDP-wired required',
}, () => {
  const { rule, nat, bool, all, any, when, yes, proveSteps, auditRule, replayRefutation } = proof;
  for (const defect of ['none', 'early', 'edge', 'split', 'promote', 'nonproposal', 'blank']) {
    const r = rule(`reply_${defect}`)
      .inputs({ stop: bool, nonempty: bool, parsed: bool, content: bool, proposal: bool, units: nat, split: bool })
      .state({ reconcile: bool.from(false), malformed: bool.from(false), clipped: bool.from(false),
        ready: bool.from(false), kept: 0 })
      .step(x => {
        const complete = all(defect === 'early' ? yes : x.stop, x.nonempty);
        const limit = defect === 'edge' ? REPLY_BODY_LIMIT - 1 : REPLY_BODY_LIMIT;
        const valid = all(x.parsed, defect === 'blank' ? yes : x.content);
        const body = all(complete, valid), over = x.units.gt(limit);
        const cut = defect === 'split' ? limit : when(x.split, limit - 1, limit);
        const invalid = defect === 'nonproposal' ? x.proposal.not() : valid.not();
        return { reconcile: complete.not(), malformed: all(complete, invalid), clipped: all(body, over),
          ready: all(body, x.proposal, defect === 'promote' ? yes : over.not()),
          kept: when(body, when(over, cut, x.units), 0) };
      });
    const parsed = x => all(x.stop, x.nonempty, x.parsed, x.content);
    const steps = [
      r.stepLaw('uncertain_first', (x, y) => y.reconcile.iff(any(x.stop.not(), x.nonempty.not()))),
      r.stepLaw('format_only', (x, y) => y.malformed.iff(all(x.stop, x.nonempty, any(x.parsed.not(), x.content.not())))),
      r.stepLaw('over_limit', (x, y) => y.clipped.iff(all(parsed(x), x.units.atLeast(4001)))),
      r.stepLaw('complete_proposal', (x, y) => y.ready.iff(all(parsed(x), x.proposal, x.units.atMost(4000)))),
      r.stepLaw('no_raw_invalid', (x, y) => y.kept.eq(0), x => parsed(x).not()),
      r.stepLaw('exact_body', (x, y) => y.kept.eq(x.units), x => all(parsed(x), x.units.atMost(4000))),
      r.stepLaw('safe_cut', (x, y) => y.kept.eq(when(x.split, 3999, 4000)), x => all(parsed(x), x.units.gt(4000))),
    ];
    const v = proveSteps(r, [], steps, { from: 'any' });
    const sample = { stop: Number(defect !== 'early'), nonempty: 1, parsed: 1, content: Number(defect !== 'blank'),
      proposal: Number(defect !== 'nonproposal'), units: ({ nonproposal: 10, edge: 4000, blank: 1 })[defect] ?? 4001,
      split: Number(defect === 'split') };
    const refuted = replayRefutation(r, [], steps, {}, [sample], 4001);
    if (defect === 'none') {
      assert(v.checked === true && v.proven === true && !v.assumes && !refuted);
      assert(auditRule(r, [], { stepLaws: steps }).clean);
      // Replay completed replies through the proved model and the shipped parser.
      const vm = r.interpreter();
      for (const [prefix, body, split = 0] of [
        ['READY_FOR_REVIEW', 'x'.repeat(4000)], ['READY_FOR_REVIEW', 'x'.repeat(4001)],
        ['READY_FOR_REVIEW', 'x'.repeat(3999) + '😀', 1], ['QUESTION', 'why?'],
        ['BLOCKED', 'waiting'], ['DONE', 'private'], ['READY_FOR_REVIEW', '\u200b'],
      ]) {
        const expected = r.decode(vm.step({}, vm.init({}), { stop: 1, nonempty: 1,
          proposal: Number(prefix === 'READY_FOR_REVIEW'), parsed: Number(prefix !== 'DONE'),
          content: Number(body !== '\u200b'), units: body.length, split }));
        const actual = outcome(`${prefix}: ${body}`);
        assert.equal(actual.status === 'READY_FOR_REVIEW', expected.ready);
        assert.equal(actual.replyIssue === 'truncated', expected.clipped);
        assert.equal(actual.replyIssue === 'invalid_format', expected.malformed);
        if (!expected.malformed) assert.equal(actual.text, body.slice(0, expected.kept));
      }
    } else assert(!v.proven && refuted, defect);
  }
});

// One route in a valid scope. Catalog availability is not consent and can recover independently.
test('GDP: route diagnostics distinguish temporary loss, lost approval and disable at every step', {
  tags: ['gdp-availability'], skip: proof ? false : 'HOLD: local GDP-wired required',
}, () => {
  const { rule, bool, all, any, yes, proveSteps, auditRule, replayRefutation } = proof;
  const steady = { confirm: 0, selected: 1, live: 1, off: 0 }, approve = { ...steady, confirm: 1 };
  const trace = [approve, { ...steady, live: 0 }, steady, { ...steady, selected: 0 }, steady, approve, { ...steady, off: 1 }];
  for (const defect of ['none', 'enabledOnly', 'reselect', 'outageRevokes']) {
    const r = rule(`availability_${defect}`)
      .inputs({ confirm: bool, selected: bool, live: bool, off: bool })
      .state({ granted: bool.from(false), retained: bool.from(false), available: bool.from(false),
        unavailable: bool.from(false), renew: bool.from(false) })
      .step(x => {
        const fresh = all(x.confirm, x.selected, x.live);
        const granted = all(x.off.not(), any(fresh, x.granted));
        const retained = all(granted, x.selected, any(fresh, defect === 'reselect' ? yes : x.retained),
          defect === 'outageRevokes' ? x.live : yes);
        return { granted, retained, available: defect === 'enabledOnly' ? granted : all(retained, x.live),
          unavailable: all(retained, x.live.not()), renew: all(granted, retained.not()) };
      });
    const steps = [
      r.stepLaw('grant', (x, y) => y.granted.iff(all(x.off.not(), any(x.granted, all(x.confirm, x.live, x.selected))))),
      r.stepLaw('sticky_selection', (x, y) => y.retained.iff(all(x.off.not(), x.selected,
        any(all(x.granted, x.retained), all(x.confirm, x.live))))),
      r.stepLaw('available', (x, y) => y.available.iff(all(y.retained, x.live))),
      r.stepLaw('unavailable', (x, y) => y.unavailable.iff(all(y.granted, y.retained, x.live.not()))),
      r.stepLaw('reapproval', (x, y) => y.renew.iff(all(y.granted, y.retained.not()))),
    ];
    const v = proveSteps(r, [], steps, { from: 'any' });
    // Replay ends at the checked transition. A later recovery can hide an earlier bad step.
    const first = trace.findIndex((_, i) => replayRefutation(r, [], steps, {}, trace.slice(0, i + 1), 1));
    if (defect === 'none') {
      assert(v.checked === true && v.proven === true && !v.assumes);
      assert(auditRule(r, [], { stepLaws: steps }).clean);
      assert.equal(first, -1);
      // Feed the same outage, deselection, re-selection and fresh grant to liveChoices.
      const { ctx, catalog } = setup(), original = ctx.scopedModels;
      const vm = r.interpreter();
      let state = vm.init({}), grant;
      for (const step of trace) {
        state = vm.step({}, state, step);
        const expected = r.decode(state);
        ctx.scopedModels = step.selected ? original : [{ model: ctx.modelRegistry.getAvailable()[1] }];
        const routes = step.live ? catalog : () => [];
        if (step.confirm) grant = capture(ctx, routes);
        if (step.off) grant = undefined;
        const choices = grant ? liveChoices(grant, ctx, routes) : [];
        assert.equal(Boolean(grant?.choices.length), expected.retained);
        assert.equal(Boolean(choices.length), expected.available);
      }
    } else {
      assert(!v.proven, defect);
      assert.equal(first, defect === 'reselect' ? 4 : 1, defect);
    }
  }
});

test('GDP: trusted refresh, root-private receipts and recoverable follow-ups', {
  tags: ['gdp-recovery'], skip: hostSkip,
}, async t => {
  const { rule, nat, bool, all, any, when, yes, proveSteps, auditRule } = proof;
  // A single grant and operation. Pi/transport tests establish the input observations.
  for (const defect of ['none', 'revive', 'drop', 'leak', 'dirty', 'erase']) {
    const r = rule(`recovery_${defect}`).inputs({ sameRoot: bool, exact: bool, original: bool, registered: bool,
      live: bool, sent: bool, failed: bool, waiting: bool, clean: bool, op: nat, code: nat })
      .state({ lost: bool.from(false), available: bool.from(false), visible: bool.from(false),
        operation: 0, reason: 0, resume: bool.from(false) })
      .flags(x => ({ eligible: all(x.live, x.sameRoot, x.exact, any(x.original, x.registered)),
        show: all(x.failed, x.sent, defect === 'leak' ? yes : x.sameRoot, defect === 'drop' ? x.live : yes) }))
      .step(x => ({ lost: any(x.lost, x.eligible.not()),
        available: all(x.eligible, defect === 'revive' ? yes : x.lost.not()), visible: x.show,
        operation: when(x.show, x.op, 0), reason: when(x.show, defect === 'erase' ? 0 : x.code, 0),
        resume: all(x.waiting, x.failed, x.eligible, x.lost.not(), x.sent.not(), defect === 'dirty' ? yes : x.clean) }));
    const steps = [
      r.stepLaw('observed_loss_sticks', (x, y) => y.available.iff(y.lost.not())),
      r.stepLaw('keep_trusted_route', (x, y) => y.available, x => all(x.lost.not(), x.sameRoot, x.live, x.exact, x.registered)),
      r.stepLaw('no_other_root', (x, y) => y.visible.not(), x => x.sameRoot.not()),
      r.stepLaw('keep_receipt', (x, y) => all(y.visible, y.operation.eq(x.op), y.reason.eq(x.code)), x => all(x.sent, x.failed, x.sameRoot)),
      r.stepLaw('resume_only_clean_unsent', (x, y) => y.resume.iff(all(x.failed, x.waiting, y.available, x.clean, x.sent.not()))),
    ];
    const v = proveSteps(r, [], steps, { from: 'any' });
    if (defect === 'none') {
      assert(v.checked === true && v.proven === true && !v.assumes);
      assert(auditRule(r, [], { stepLaws: steps }).clean);
      const f = await fixture(t); await f.control('enable');
      f.state.respond = () => { throw Error('lost reply'); };
      await assert.rejects(f.ask({ operation: '7' }), /reconcile/);
      await f.control('disable');
      const step = replay(r);
      for (const sameRoot of [1, 0]) {
        if (!sameRoot) f.ctx.sessionManager = { getSessionId: () => 'other' };
        await f.control('status');
        const [receipt] = JSON.parse(f.notices.at(-1)).reconciliation;
        const expected = step({ sameRoot, exact: 1, original: 1, registered: 1, live: 0, sent: 1,
          failed: 1, waiting: 0, clean: 0, op: 7, code: 1 });
        assert.equal(!!receipt, expected.visible);
        assert.equal(Number(receipt?.operation ?? 0), expected.operation);
        assert.equal(Number(receipt?.code === 'transport'), expected.reason);
      }
    } else {
      // Replay explicit legal traces: a failed induction step alone is not evidence of reachability.
      const clean = { sameRoot: 1, exact: 1, original: 0, registered: 1, live: 1, sent: 0,
        failed: 1, waiting: 1, clean: 1, op: 1, code: 1 };
      const traces = {
        revive: [{ ...clean, live: 0 }, clean], drop: [{ ...clean, sent: 1, live: 0 }],
        leak: [{ ...clean, sent: 1, sameRoot: 0 }], dirty: [{ ...clean, clean: 0 }], erase: [{ ...clean, sent: 1 }],
      };
      assert(!v.proven && proof.replayRefutation(r, [], steps, {}, traces[defect], 1), defect);
      assert(!proof.replayRefutation(r, [], steps, {}, [clean], 1));
    }
  }
});

test('GDP: proper subset, cancellation on observation and operation identity', {
  tags: ['gdp-scope'],
  skip: hostSkip,
}, async t => {
  const { rule, bool, nat, all, any, when, yes, proveSteps, auditRule } = proof;
  // One worker at a check boundary. Chosen and omitted partition the distinct live Pi keys.
  for (const defect of ['none', 'full', 'late', 'identity']) {
    const r = rule(`scope_${defect}`)
      .inputs({ chosen: nat, omitted: nat, approved: bool, member: bool, start: bool, finish: bool, operation: nat })
      .state({ running: bool.from(false), stopped: bool.from(false), current: 0 })
      .flags(x => ({ allowed: all(x.approved, x.member, x.chosen.gt(0), defect === 'full' ? yes : x.omitted.gt(0)) }))
      .step(x => ({
        running: all(x.allowed, x.finish.not(), any(x.running, x.start)),
        stopped: all(x.running, x.allowed.not(), defect === 'late' ? x.finish : yes),
        current: when(all(x.allowed, x.start, x.finish.not(), x.running.not()), defect === 'identity' ? 0 : x.operation, x.current),
      }));
    const valid = x => all(x.approved, x.member, x.chosen.atLeast(1), x.chosen.lt(x.chosen.plus(x.omitted)));
    const steps = [
      r.stepLaw('proper_scope', (x, y) => y.running.implies(valid(x))),
      r.stepLaw('cancel_on_first_observation', (x, y) => y.stopped.iff(all(x.running, valid(x).not()))),
      r.stepLaw('new_operation', (x, y) => all(y.running, y.current.eq(x.operation)),
        x => all(valid(x), x.start, x.running.not(), x.finish.not())),
      r.stepLaw('operation_stable_through_stop', (x, y) => y.current.eq(x.current), x => x.running),
    ];
    const v = proveSteps(r, [], steps, { from: 'any' });
    if (defect === 'none') {
      assert(v.proven === true && v.checked === true && !v.assumes);
      assert.equal(auditRule(r, [], { stepLaws: steps }).clean, true);
      const f = await fixture(t); await f.control('enable');
      const step = replay(r), selected = f.ctx.scopedModels;
      const start = { chosen: 2, omitted: f.ctx.modelRegistry.getAvailable().length - 2, member: 1,
        approved: 1, start: 1, finish: 0, operation: 9 };
      let running, aborted;
      f.state.respond = async request => {
        [running] = (await f.status()).workers;
        f.ctx.scopedModels = selected.slice(1);
        f.host.revalidate({}, f.ctx);
        aborted = request.signal.aborted;
        return response(f.sent[0].body, f.state.answer);
      };
      await assert.rejects(f.ask({ operation: String(start.operation) }), /scope_lost/);
      assert.equal(running.status === 'RUNNING', step(start).running);
      const lost = step({ ...start, start: 0, chosen: 1, omitted: start.omitted + 1, member: 0 });
      assert.equal(aborted, lost.stopped);
      await f.control('status');
      assert.equal(Number(JSON.parse(f.notices.at(-1)).reconciliation[0].operation), lost.current);
    } else assert(!v.proven && v.run?.trace.length, `No reachable counterexample for ${defect}`);
  }
});

test('GDP: activation, cancellation, sticky revocation, exact wire identity and reply freshness', {
  tags: ['gdp-send'],
  skip: hostSkip,
}, async t => {
  const { rule, bool, nat, all, any, proveSteps, auditRule } = proof;
  for (const defect of ['none', 'scope', 'generation', 'route', 'stop', 'withdraw']) {
    const r = rule(`worker_${defect}`).params({ root: nat, epoch: nat, revision: nat, provider: nat, id: nat, effort: nat })
      .inputs({ caller: nat, generation: nat, rev: nat, destination: nat, model: nat, level: nat,
        consent: bool, member: bool, live: bool, available: bool, policy: bool, registered: bool,
        stop: bool, ack: bool, send: bool, reply: bool })
      .state({ sent: bool.from(false), delivered: bool.from(false), closed: bool.from(false), quarantine: bool.from(false) })
      .flags(x => ({
        closing: any(x.closed, x.stop, defect === 'withdraw' ? x.stop : x.registered.not()),
        eligible: all(x.consent, x.member, x.available, x.policy, defect === 'scope' ? x.available : x.live,
          x.root.eq(x.caller), x.revision.eq(x.rev), defect === 'generation' ? x.policy : x.epoch.eq(x.generation),
          defect === 'route' ? x.policy : x.provider.eq(x.destination), x.id.eq(x.model), x.effort.eq(x.level)),
      }))
      .step(x => ({
        sent: any(x.sent, all(x.send, x.eligible, x.closing.not())),
        delivered: any(x.delivered, all(x.reply, x.sent, x.eligible, x.closing.not())),
        closed: x.closing,
        quarantine: all(x.closing, x.sent, x.delivered.not(), x.ack.not(), any(x.closed.not(), x.quarantine),
          defect === 'stop' ? x.stop.not() : x.closing),
      }));
    const permitted = x => all(x.consent, x.member, x.live, x.available, x.policy, x.registered, x.closed.not(), x.stop.not(),
      x.caller.eq(x.root), x.generation.eq(x.epoch), x.rev.eq(x.revision), x.destination.eq(x.provider), x.model.eq(x.id), x.level.eq(x.effort));
    const laws = [
      r.law('no_early_delivery', x => x.delivered.implies(x.sent)),
      r.law('quarantine_pending_only', x => x.quarantine.implies(all(x.closed, x.sent, x.delivered.not()))),
    ];
    const steps = [
      r.stepLaw('exact_send', (x, y) => y.sent.iff(all(x.send, permitted(x))), x => x.sent.not()),
      r.stepLaw('fresh_reply', (x, y) => y.delivered.iff(all(x.reply, x.sent, permitted(x))), x => x.delivered.not()),
      r.stepLaw('no_rollback', (x, y) => all(x.sent.implies(y.sent), x.delivered.implies(y.delivered))),
      r.stepLaw('no_revival', (x, y) => all(y.closed, x.sent.iff(y.sent), x.delivered.iff(y.delivered)), x => any(x.stop, x.closed, x.registered.not())),
      r.stepLaw('uncertain_until_ack', (x, y) => y.quarantine, x => all(x.sent, x.delivered.not(), x.ack.not(), any(x.quarantine, all(x.closed.not(), any(x.stop, x.registered.not()))))),
      r.stepLaw('stop_ack_preserves_send', (x, y) => all(y.sent, y.closed, y.quarantine.not()), x => all(x.closed, x.sent, x.ack)),
    ];
    const result = proveSteps(r, laws, steps, defect === 'none' ? { from: 'any' } : {});
    if (defect === 'none') {
      assert(result.proven === true && result.checked === true && !result.assumes);
      assert.equal(auditRule(r, laws, { stepLaws: steps }).clean, true);
      const params = { root: 1, epoch: 1, revision: 1, provider: 1, id: 1, effort: 1 };
      const start = { caller: 1, generation: 1, rev: 1, destination: 1, model: 1, level: 1, consent: 1,
        member: 1, live: 1, available: 1, policy: 1, registered: 1, stop: 0, ack: 0, send: 1, reply: 0 };
      for (const change of [{}, { generation: 0 }, { model: 2 }, { level: 2 }, { registered: 0 }]) {
        const f = await fixture(t); await f.control('enable job deepseek/deepseek-flash max');
        const x = { ...start, ...change }, step = replay(r, params);
        // Withdraw only after dispatch so the reply races the end of the grant.
        const dispatched = step({ ...x, registered: 1 });
        const args = await f.args();
        if (!x.generation) await f.control('refresh');
        if (x.model !== params.id) args.model = 'deepseek/other';
        if (x.level !== params.effort) args.thinking = 'low';
        if (!x.registered) f.state.respond = () => {
          void f.host.revoke();
          return response(f.sent[0].body, f.state.answer);
        };
        const final = step({ ...x, send: 0, reply: 1 });
        const turn = f.invoke('assign', args);
        if (final.delivered) assert.equal((await turn).status, 'READY_FOR_REVIEW');
        else await assert.rejects(turn, /Stale|authorized|reconcile/);
        assert.equal(f.sent.length, Number(dispatched.sent));
        if (dispatched.sent) {
          const [{ request, body }] = f.sent;
          assert.equal(request.url, 'https://api.deepseek.com/chat/completions');
          assert.equal(body.model, 'deepseek-flash');
          assert.equal(body.reasoning_effort, 'max');
        }
        await f.control('status');
        assert.equal(Boolean(JSON.parse(f.notices.at(-1)).reconciliation.length), final.quarantine);
      }
    } else {
      assert(!result.proven && result.run?.trace.length, `Expected a reachable counterexample for ${defect}`);
    }
  }
});

test('GDP: single-writer conversation, task isolation, questions and superseded results', {
  tags: ['gdp-slot'],
  skip: proof ? false : 'HOLD: local GDP-wired required',
}, () => {
  const { rule, bool, nat, all, any, when, proveSteps, auditRule } = proof;
  for (const defect of ['none', 'boundary', 'question', 'overlap', 'stale', 'blank']) {
    // A linearized event on one conversation. 0 denotes a fresh handle. A run number
    // abstracts the SDK-generated fresh ID; equality is the only observation we use.
    const r = rule(`slot_${defect}`).params({ boundary: nat })
      .inputs({ assign: bool, promptText: bool, answer: bool, blocked: bool, permitted: bool, cancel: bool,
        job: nat, data: nat, previous: nat, nextRun: nat })
      .state({ running: bool.from(false), waiting: bool.from(false), closed: bool.from(false),
        owner: nat.from(0), current: nat.from(0) })
      .flags(x => ({
        admit: all(x.assign, x.answer.not(), x.permitted, x.closed.not(), x.cancel.not(),
          defect === 'blank' ? x.assign : x.promptText, defect === 'overlap' ? x.assign : x.running.not(),
          x.previous.eq(x.current), x.nextRun.eq(x.current).not(),
          defect === 'boundary' ? x.assign : x.data.eq(x.boundary),
          any(x.waiting.not(), defect === 'question' ? x.assign : x.job.eq(x.owner))),
        settle: all(x.answer, x.running, x.permitted, x.closed.not(), x.cancel.not(), x.job.eq(x.owner),
          defect === 'stale' ? x.answer : x.previous.eq(x.current)),
      }))
      .step(x => ({
        owner: when(x.admit, x.job, x.owner), current: when(x.admit, x.nextRun, x.current),
        closed: any(x.closed, x.cancel),
        running: any(x.admit, all(x.running, x.settle.not(), x.cancel.not())),
        waiting: all(x.cancel.not(), any(all(x.waiting, x.admit.not()), all(x.settle, x.blocked))),
      }));
    const laws = [
      r.law('one_activation', x => x.running.implies(x.waiting.not())),
      r.law('retired', x => x.closed.implies(all(x.running.not(), x.waiting.not()))),
    ];
    const steps = [
      r.stepLaw('only_authorized_claims', (x, y) => y.current.eq(x.current).not().iff(all(x.assign, x.answer.not(),
        x.permitted, x.promptText, x.data.eq(x.boundary), x.nextRun.eq(x.current).not(), x.previous.eq(x.current), x.running.not(),
        x.closed.not(), x.cancel.not(), any(x.waiting.not(), x.owner.eq(x.job))))),
      r.stepLaw('same_owner_until_settled', (x, y) => all(y.current.eq(x.current), y.owner.eq(x.owner)), x => x.running),
      r.stepLaw('questions_keep_owner', (x, y) => y.owner.eq(x.owner), x => x.waiting),
      r.stepLaw('only_current_run_can_answer', (x, y) => y.running.not().iff(all(x.answer, x.permitted,
        x.job.eq(x.owner), x.previous.eq(x.current))), x => all(x.running, x.cancel.not())),
      r.stepLaw('question_waits_for_main', (x, y) => y.waiting.iff(x.blocked), x => all(x.running, x.answer,
        x.permitted, x.owner.eq(x.job), x.previous.eq(x.current), x.cancel.not())),
      r.stepLaw('cancellation_wins', (x, y) => all(y.closed, y.current.eq(x.current)), x => any(x.cancel, x.closed)),
    ];
    const result = proveSteps(r, laws, steps, defect === 'none' ? { from: 'any' } : {});
    if (defect === 'none') {
      assert(result.proven === true && result.checked === true && !result.assumes);
      assert.equal(auditRule(r, laws, { stepLaws: steps }).clean, true);
      const step = replay(r, { boundary: 1 });
      const first = { assign: 1, promptText: 1, answer: 0, blocked: 0, permitted: 1, cancel: 0,
        job: 1, data: 1, previous: 0, nextRun: 1 };
      step(first);
      const follow = { ...first, previous: 1, nextRun: 2 };
      const blocked = step({ ...follow, assign: 0, answer: 1, blocked: 1 });
      const route = { model: 'red/a', thinking: 'high' };
      const slot = { ...route, boundary: '1', last: { run: '1', task: '1', status: outcome('QUESTION: Why?').status } };
      assert.equal(slot.last.status === 'QUESTION', blocked.waiting);
      for (const change of [{ job: 2 }, { previous: 0 }, { data: 2 }, { promptText: 0 }, {}]) {
        const x = { ...follow, ...change };
        const assign = () => checkAssignment({ ...route, worker: 'a', boundary: String(x.data), operation: 'op',
          revision: 'r', task: String(x.job), prompt: x.promptText ? 'reply' : ' ', replyTo: String(x.previous) }, slot);
        if (step(x).running) assert.doesNotThrow(assign);
        else assert.throws(assign);
      }
    } else {
      assert(!result.proven && result.run?.trace.length, `Expected a reachable slot counterexample for ${defect}`);
    }
  }
});

// Model one serial decision at the transport boundary. The Pi integration
// separately exercises contention, real compaction and post-credential checks.
test('GDP: a summary spends the same grant as a primary and refresh never replenishes it', {
  tags: ['gdp-budget'], skip: proof ? false : 'HOLD: local GDP-wired required',
}, () => {
  const { rule, nat, bool, when, all, proveSteps, replayRefutation } = proof;
  const params = { limit: 2 };
  const trace = [{ summary: 0 }, { summary: 1 }, { summary: 0 }];
  for (const omit of [false, true]) {
    const r = rule(omit ? 'free_summary' : 'all_sends').params({ limit: nat }).inputs({ summary: bool })
      .state({ used: 0, sent: bool.from(false) }).step(x => {
        const sent = x.used.lt(x.limit);
        return { sent, used: when(omit ? all(sent, x.summary.not()) : sent, x.used.plus(1), x.used) };
      });
    const laws = [
      r.stepLaw('spend', (x, y) => all(y.sent, y.used.eq(x.used.plus(1))), x => x.used.lt(x.limit)),
      r.stepLaw('hold', (x, y) => all(y.sent.not(), y.used.eq(x.used)), x => x.used.atLeast(x.limit)),
    ];
    const v = proveSteps(r, [], laws, { from: 'any' });
    if (omit) {
      assert(!v.proven && replayRefutation(r, [], laws, params, trace.slice(0, 2), 2));
      continue;
    }
    assert(v.proven && v.checked && !v.assumes && proof.auditRule(r, [], { stepLaws: laws }).clean);
    const vm = r.interpreter();
    let state = vm.init(params), grant = requestBudget(['--max-requests', '2']);
    for (const step of trace) {
      state = vm.step(params, state, step);
      const expected = r.decode(state);
      assert.equal(grant.consume(), !!expected.sent);
      grant = requestBudget([], grant);
      assert.equal(grant.snapshot().used, expected.used);
    }
    assert.equal(grant.snapshot().remaining, 0);
  }
});

test('focused status trims settled direct history while retaining collisions and pending replies', {tags:['workflow-focus']}, async()=>{
  const {statusRows}=await import('../skills/fabric-intent/pi/worker-recovery.mjs');
  const grant={inputId:'first',pool:new Map()};
  function add(worker,ready=true) {
    const slot={model:'demo/model',boundary:'test',role:'council',thinking:'high',completedInput:grant.inputId};
    grant.pool.set(worker,slot);
    recordResult(grant.pool,slot,{run:worker,operation:worker,task:worker,revision:'r1',status:'READY_FOR_REVIEW',requests:[]});
    if(ready) {
      const view=reviewReceipt(slot,worker,'grant',()=> 'ok',()=>({current:true,selected:true}));
      assert.equal(view.text,'ok');assert(delivered(slot.last));
    }
    return slot;
  }
  for(let i=0;i<300;i++) add('old-'+i);
  add('uncertain').uncertain=true;
  add('pending',false);
  assert.equal(statusRows(grant,[]).length,302);
  grant.inputId='next';
  add('new');
  assert.deepEqual(statusRows(grant,[]).map(r=>r.worker),['uncertain','pending','new']);
  assert.equal(statusRows(grant,['old-2'])[0].worker,'old-2');
  assert.equal(statusRows(grant).length,303);
  assert.equal(grant.pool.get('old-2').last.inputId,undefined);
});
