import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, proofSpec, runProofs } from '../pi/decision.mjs';
import { checkPiHost } from '../skills/fabric-intent/pi/worker-policy.mjs';
import { fixture as editor } from './improve-fixture.mjs';
import { fixture, response, sdk as pi } from './worker-fixture.mjs';

const sdk = await import('gdp-wired').catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
});
const skip = sdk ? false : 'HOLD: local GDP-wired required';
const hostSkip = skip || (!pi && 'HOLD: local Pi SDK required');

function predict(rule, inputs) {
  const vm = rule.interpreter();
  return rule.decode(inputs.reduce((state, input) => vm.step({}, state, input), vm.init({})));
}

// Model one operation. A text ID means exact equality, not a task label or a hash.
// Input identity, approval, serialized text and Pi event ordering need separate host checks.
function check(rule, laws, trace, control) {
  const verdict = sdk.proveSteps(rule, [], laws, { from: 'any' });
  const replay = sdk.replayRefutation(rule, [], laws, {}, trace, 2);
  if (control) {
    assert(verdict.checked === true && verdict.proven === true && !verdict.assumes);
    assert(sdk.auditRule(rule, [], { stepLaws: laws }).clean);
    assert.equal(replay, false);
  } else {
    assert(!verdict.proven && replay, 'Expected a reachable failure');
  }
}

// One engineering plan. Count distinct matched proof obligations separately from raw rows.
// Trust and consumer independence are inputs requiring separate binding tests.
test('GDP: engineering acceptance needs complete current proofs and independent evidence', { tags: ['gdp-acceptance'], skip }, async () => {
  const { rule, nat, bool, all, any, yes, no } = sdk;
  const good = { required: 2, matched: 2, rows: 2, plan: 1, proofPlan: 1, revision: 1, proofRev: 1,
    trusted: 1, checked: 1, proven: 1, independent: 1, observedPlan: 1, observedRev: 1, agrees: 1 };
  const cases = { valid: {}, empty: { required: 0, matched: 0, rows: 0 }, partial: { matched: 1, rows: 1 },
    duplicate: { matched: 1 }, swapped: { proofPlan: 2 }, stale: { proofRev: 2 }, label: { trusted: 0 },
    unchecked: { checked: 0 }, unproven: { proven: 0 }, proofOnly: { independent: 0 },
    otherResult: { observedPlan: 2 }, oldResult: { observedRev: 2 }, mismatch: { agrees: 0 }, never: {} };
  for (const [bug, delta] of Object.entries(cases)) {
    const r = rule(`acceptance_${bug}`).inputs({ required: nat, matched: nat, rows: nat, plan: nat,
      proofPlan: nat, revision: nat, proofRev: nat, trusted: bool, checked: bool, proven: bool,
      independent: bool, observedPlan: nat, observedRev: nat, agrees: bool })
      .state({ accept: bool.from(false), hold: bool.from(false) }).step(x => {
        const guard = (defect, condition) => bug === defect ? yes : condition;
        const complete = all(guard('empty', x.required.gt(0)), guard('partial', x.rows.eq(x.required)),
          guard('duplicate', x.matched.eq(x.rows)), guard('swapped', x.plan.eq(x.proofPlan)),
          guard('stale', x.proofRev.eq(x.revision)), guard('label', x.trusted),
          guard('unchecked', x.checked), guard('unproven', x.proven), guard('proofOnly', x.independent),
          guard('otherResult', x.observedPlan.eq(x.plan)), guard('oldResult', x.observedRev.eq(x.revision)));
        return { hold: complete.not(), accept: bug === 'never' ? no : all(complete, guard('mismatch', x.agrees)) };
      });
    const laws = [
      r.stepLaw('exact_coverage', (x, y) => y.hold, x => any(x.required.eq(0), x.matched.eq(x.required).not(),
        x.rows.eq(x.required).not(), x.plan.eq(x.proofPlan).not(), x.plan.eq(x.observedPlan).not())),
      r.stepLaw('verified_only', (x, y) => y.hold, x => any(x.trusted.not(), x.checked.not(), x.proven.not(),
        x.independent.not(), x.proofRev.eq(x.revision).not(), x.observedRev.eq(x.revision).not())),
      r.stepLaw('decide_complete', (x, y) => y.hold.not(), x => all(x.required.atLeast(1), x.matched.eq(x.required),
        x.rows.eq(x.required), x.plan.eq(x.proofPlan), x.plan.eq(x.observedPlan), x.trusted, x.checked, x.proven, x.independent,
        x.proofRev.eq(x.revision), x.observedRev.eq(x.revision))),
      r.stepLaw('accept_only_agreement', (x, y) => y.accept.iff(all(y.hold.not(), x.agrees))),
    ];
    check(r, laws, [{ ...good, ...delta }], bug === 'valid');
    if (bug !== 'valid') continue;
    // Compare the proven policy to actual evaluator decisions, including stale
    // evidence and an invalidated proof. A successful model proof alone is insufficient.
    const jobs = [laws.slice(0, 2), laws.slice(2)].map((steps, i) =>
      ({ id: String(i), method: 'proveSteps', args: [r, [], steps, { from: 'any' }],
        witness: { trace: [good, { ...good, required: 0 }, { ...good, trusted: 0 }] } }));
    const target = { operation: 'gate', contract: '1', revision: '1' };
    const checkId = { rid: 'coverage', id: 'dispatch', source: 'fixture' };
    const plan = { ...target, mode: 'local', engineering: true, proofs: jobs.map(proofSpec),
      requirements: ['coverage'], checks: [{ ...checkId, expected: 'allowed' }] };
    const receipt = await runProofs(JSON.stringify(plan), jobs);
    const runner = r.interpreter();
    for (const change of [cases.valid, cases.label, cases.proofOnly, cases.otherResult, cases.oldResult, cases.mismatch]) {
      const x = { ...good, ...change };
      const verdict = r.decode(runner.step({}, runner.init({}), x));
      const row = { ...target, ...checkId, ref: 'observed', status: 'observed', contract: String(x.observedPlan),
        revision: String(x.observedRev), actual: x.agrees ? 'allowed' : 'denied' };
      assert.equal(evaluate(plan, x.independent ? [row] : [], x.trusted ? receipt : structuredClone(receipt)),
        verdict.hold ? 'HOLD' : verdict.accept ? 'ACCEPT' : 'REVISE', JSON.stringify(change));
    }
  }
});

// One otherwise authorized root. Main compaction can hide queued input even after it ends.
test('GDP: compaction invalidates a worker root without discarding sent receipts', { tags: ['gdp-compaction'], skip: hostSkip }, async t => {
  const { rule, bool, all, any, yes, no } = sdk;
  const idle = { compact: 0, request: 0, reply: 0 }, compact = { ...idle, compact: 1 };
  const send = { ...idle, request: 1 }, reply = { ...idle, reply: 1 };
  const cases = { valid: [send, reply], during: [{ ...send, compact: 1 }], forget: [compact, send],
    leak: [send, compact, reply], discard: [send, compact, reply], never: [send, reply] };
  for (const [bug, trace] of Object.entries(cases)) {
    const r = rule(`compaction_${bug}`).inputs({ compact: bool, request: bool, reply: bool })
      .state({ stale: bool.from(false), sent: bool.from(false), dispatch: bool.from(false),
        receipt: bool.from(false), expose: bool.from(false) }).step(x => {
        const stale = any(x.stale, x.compact);
        const dispatch = all(x.request, bug === 'during' ? x.stale.not() : bug === 'forget' ? x.compact.not() : stale.not());
        const received = all(x.sent, x.reply);
        return { stale, dispatch, sent: any(x.sent, dispatch),
          receipt: all(received, bug === 'discard' ? stale.not() : yes),
          expose: bug === 'never' ? no : all(received, bug === 'leak' ? yes : stale.not()) };
      });
    const laws = [
      r.stepLaw('invalidate', (x, y) => all(y.stale, y.dispatch.not(), y.expose.not()), x => any(x.stale, x.compact)),
      r.stepLaw('uninterrupted', (x, y) => all(y.stale.not(), y.dispatch.iff(x.request), y.expose.iff(y.receipt)),
        x => all(x.stale.not(), x.compact.not())),
      r.stepLaw('account_for_send', (x, y) => all(y.sent.iff(any(x.sent, y.dispatch)), y.receipt.iff(all(x.sent, x.reply)))),
    ];
    check(r, laws, trace, bug === 'valid');
    if (bug !== 'valid') continue;
    // The installed Pi test covers hook delivery. Replay the host invalidation before and after send.
    for (const steps of [cases.valid, cases.forget, cases.leak]) {
      const expected = predict(r, steps);
      const f = await fixture(t); await f.control('enable');
      const call = f.call(), request = await f.args();
      if (steps[0].compact) f.host.invalidateBriefs();
      if (steps[1].compact) f.state.respond = () => {
        f.host.invalidateBriefs();
        return response(f.sent[0].body, f.state.answer);
      };
      const pending = f.invoke('assign', request, call);
      const result = expected.sent ? await pending : await assert.rejects(pending, /compacted/);
      assert.equal(f.sent.length, Number(expected.sent));
      assert.equal(Boolean(result?.requests.length), expected.receipt);
      assert.equal(result?.text === 'OK', expected.expose);
    }
  }
});

// Version labels 1 and 2 mean exact releases 1.11.0 and 1.12.0. All other labels are unsupported.
test('GDP: only the new trusted Pi host gains access; release SDK versions must match', { tags: ['gdp-profile'], skip }, () => {
  const { rule, nat, bool, all, any, yes } = sdk;
  const root = { pi: 2, ai: 2, tui: 1, ui: 1, child: 0, trusted: 1 };
  const cases = { valid: root, old: root, unlisted: { ...root, pi: 0 }, untrusted: { ...root, trusted: 0 },
    mixed: { ...root, ai: 1 } };
  for (const [bug, sample] of Object.entries(cases)) {
    const r = rule(`profile_${bug}`).inputs({ pi: nat, ai: nat, tui: bool, ui: bool, child: bool, trusted: bool })
      .state({ profile: bool.from(false), release: bool.from(false) }).step(x => {
        const supported = v => any(v.eq(1), v.eq(2));
        const allowed = bug === 'old' ? x.pi.eq(1) : bug === 'unlisted' ? yes : supported(x.pi);
        return {
          profile: all(allowed, x.tui, x.ui, x.child.not(), bug === 'untrusted' ? yes : x.trusted),
          release: all(supported(x.pi), bug === 'mixed' ? supported(x.ai) : x.pi.eq(x.ai)),
        };
      });
    const eligible = x => all(x.trusted, x.child.not(), x.tui, x.ui);
    const laws = [
      r.stepLaw('only_add_112', (x, y) => y.profile.iff(all(x.pi.eq(1), eligible(x))), x => x.pi.eq(2).not()),
      r.stepLaw('trusted_112', (x, y) => y.profile.iff(eligible(x)), x => x.pi.eq(2)),
      r.stepLaw('matched_pair', (x, y) => y.release.iff(any(all(x.pi.eq(1), x.ai.eq(1)), all(x.pi.eq(2), x.ai.eq(2))))),
    ];
    check(r, laws, [sample], bug === 'valid');
    if (bug !== 'valid') continue;
    for (const x of [root, { ...root, pi: 1 }, cases.unlisted, cases.untrusted,
      { ...root, child: 1 }, { ...root, tui: 0 }, { ...root, ui: 0 }]) {
      const ctx = { mode: x.tui ? 'tui' : 'rpc', hasUI: !!x.ui, isProjectTrusted: () => !!x.trusted };
      const version = ['1.10.0', '1.11.0', '1.12.0'][x.pi];
      const verify = () => checkPiHost(version, ctx, x.child ? 'child' : undefined);
      if (predict(r, [x]).profile) assert.doesNotThrow(verify);
      else assert.throws(verify);
    }
  }
});

test('GDP: a prepared brief can only be dispatched once, unchanged and current', { tags: ['gdp-brief'], skip: hostSkip }, async t => {
  const { rule, all, any, bool, nat, when, yes, no } = sdk;
  const prepare = { prepare: 1, invoke: 0, accepted: 1, stale: 0, text: 1, metadata: 1, wire: 1 };
  const send = { ...prepare, prepare: 0, invoke: 1 };
  const cases = {
    valid: [prepare, send], revisionOnly: [prepare, { ...send, text: 2, wire: 2 }],
    textOnly: [prepare, { ...send, metadata: 2 }], serializer: [prepare, { ...send, wire: 2 }],
    late: [prepare, { ...send, stale: 1 }], revoked: [prepare, { ...send, accepted: 0 }],
    reuse: [prepare, send, send], never: [prepare, send],
  };
  for (const [bug, trace] of Object.entries(cases)) {
    const r = rule(`brief_${bug}`).inputs({ prepare: bool, invoke: bool, accepted: bool, stale: bool,
      text: nat, metadata: nat, wire: nat }).state({ pending: bool.from(false), used: bool.from(false),
      body: 0, binding: 0, sent: bool.from(false) }).step(x => {
        const fresh = all(x.stale.not(), x.accepted, x.used.not());
        const pin = all(fresh, x.prepare, x.invoke.not(), x.pending.not());
        const consume = all(x.pending, any(x.invoke, x.prepare, x.stale, x.accepted.not()));
        return {
          body: when(pin, x.text, x.body), binding: when(pin, x.metadata, x.binding),
          used: any(x.used, consume), pending: any(pin, all(x.pending, consume.not())),
          sent: bug === 'never' ? no : all(x.invoke, x.prepare.not(), bug === 'reuse' ? yes : all(x.pending, x.used.not()),
            bug === 'revoked' ? yes : x.accepted, bug === 'late' ? yes : x.stale.not(),
            bug === 'revisionOnly' ? yes : x.text.eq(x.body), bug === 'textOnly' ? yes : x.metadata.eq(x.binding),
            bug === 'serializer' ? yes : x.wire.eq(x.text)),
        };
      });
    const laws = [
      r.stepLaw('record_exact_pair', (x, y) => all(y.pending, y.body.eq(x.text), y.binding.eq(x.metadata)),
        x => all(x.prepare, x.invoke.not(), x.pending.not(), x.used.not(), x.accepted, x.stale.not())),
      r.stepLaw('no_rebinding', (x, y) => all(y.body.eq(x.body), y.binding.eq(x.binding)), x => any(x.pending, x.used)),
      r.stepLaw('consume', (x, y) => all(y.used, y.pending.not()), x => all(x.pending, any(x.invoke, x.stale, x.prepare, x.accepted.not()))),
      r.stepLaw('no_unchecked_send', (x, y) => y.sent.not(), x => any(x.pending.not(), x.used, x.stale,
        x.accepted.not(), x.prepare, x.invoke.not(), x.wire.eq(x.body).not(), x.text.eq(x.body).not(), x.binding.eq(x.metadata).not())),
      r.stepLaw('send_when_ready', (x, y) => y.sent, x => all(x.pending, x.used.not(), x.accepted, x.stale.not(),
        x.invoke, x.prepare.not(), x.wire.eq(x.body), x.text.eq(x.body), x.binding.eq(x.metadata))),
    ];
    check(r, laws, trace, bug === 'valid');
    if (bug !== 'valid') continue;
    const f = await fixture(t); await f.control('enable');
    for (const steps of [cases.revisionOnly, cases.textOnly, cases.reuse, cases.late]) {
      const call = f.call(), { provider } = f.host;
      const args = await f.args({ worker: call.parentToolCallId, prompt: String(prepare.text), revision: String(prepare.metadata) });
      const pin = provider.prepareArguments('assign', args, call);
      for (const [i, x] of steps.slice(1).entries()) {
        const expected = predict(r, steps.slice(0, i + 2)), before = f.sent.length;
        if (x.stale) f.host.invalidateBriefs();
        const attempt = provider.invoke('assign', { ...pin, prompt: String(x.text), revision: String(x.metadata) }, call);
        if (expected.sent) {
          await attempt;
          assert.equal(f.sent.at(-1).body.messages.at(-1).content[0].text, String(x.wire));
        } else await assert.rejects(attempt, /brief/);
        assert.equal(f.sent.length - before, Number(expected.sent));
      }
      await provider.invocationEnded(call.parentToolCallId);
    }
  }
});

// One already-sent request, at settlement. A valid receipt is not necessarily usable evidence.
test('GDP: post-send corrections withhold stale evidence without losing receipts', { tags: ['gdp-post-send'], skip: hostSkip }, async t => {
  const { rule, bool, all, any, no, yes } = sdk;
  const good = { verified: 1, corrected: 0, queued: 0 };
  const stale = { ...good, corrected: 1 };
  const cases = { valid: good, ignoreInput: stale, ignoreQueue: { ...good, queued: 1 },
    loseReceipt: stale, leak: stale, hideFresh: good, maskFailure: { ...stale, verified: 0 } };
  for (const [bug, sample] of Object.entries(cases)) {
    const r = rule(`settle_${bug}`).inputs({ verified: bool, corrected: bool, queued: bool })
      .state({ receipt: bool.from(false), superseded: bool.from(false), expose: bool.from(false), reconcile: bool.from(false) })
      .step(x => {
        const changed = any(bug === 'ignoreInput' ? no : x.corrected, bug === 'ignoreQueue' ? no : x.queued);
        const stale = all(bug === 'maskFailure' ? yes : x.verified, changed);
        return { receipt: bug === 'loseReceipt' ? stale.not() : yes, superseded: stale,
          expose: all(x.verified, bug === 'leak' ? yes : bug === 'hideFresh' ? no : stale.not()),
          reconcile: x.verified.not() };
      });
    const laws = [
      r.stepLaw('keep_receipt', (_, y) => y.receipt),
      r.stepLaw('uncertain_first', (_, y) => all(y.reconcile, y.superseded.not(), y.expose.not()), x => x.verified.not()),
      r.stepLaw('withhold_old', (_, y) => all(y.superseded, y.expose.not(), y.reconcile.not()),
        x => all(x.verified, any(x.corrected, x.queued))),
      r.stepLaw('keep_current', (_, y) => all(y.expose, y.superseded.not(), y.reconcile.not()),
        x => all(x.verified, x.corrected.not(), x.queued.not())),
    ];
    check(r, laws, [sample], bug === 'valid');
    if (bug !== 'valid') continue;
    for (const x of [good, stale, cases.ignoreQueue, cases.maskFailure]) {
      const f = await fixture(t); await f.control('enable');
      f.state.respond = () => {
        if (x.corrected) f.host.invalidateBriefs();
        f.ctx.hasPendingMessages = () => !!x.queued;
        if (!x.verified) throw Error('lost reply');
        return response(f.sent[0].body, f.state.answer);
      };
      const expected = predict(r, [x]), pending = f.ask();
      const reply = expected.reconcile ? await assert.rejects(pending, /reconcile/) : await pending;
      const [record] = (await f.status()).reconciliation;
      assert.equal(Boolean(record), expected.reconcile);
      assert.equal(Boolean((reply ?? record)?.requests.length), expected.receipt);
      assert.equal(reply?.replyIssue === 'superseded', expected.superseded);
      assert.equal(reply?.text === 'OK', expected.expose);
    }
  }
});

test('GDP: only the matching, uninterrupted rewrite can fill the editor on settlement', { tags: ['gdp-improve'], skip }, async () => {
  const { rule, all, any, bool, nat, when, yes, no } = sdk;
  const start = { begin: 1, settle: 0, interrupt: 0, eligible: 1, safeReply: 0, request: 1, leaf: 1, answer: 1 };
  const end = { ...start, begin: 0, settle: 1, safeReply: 1 };
  const cases = { valid: [start, end], wrongRun: [start, { ...end, request: 2 }],
    stale: [start, { ...end, leaf: 2 }], cancelled: [start, { ...end, interrupt: 1 }],
    incomplete: [start, { ...end, safeReply: 0 }], busy: [start, { ...end, eligible: 0 }],
    double: [start, end, end], never: [start, end] };
  for (const [bug, trace] of Object.entries(cases)) {
    const r = rule(`improve_${bug}`).inputs({ begin: bool, settle: bool, interrupt: bool, eligible: bool,
      safeReply: bool, request: nat, leaf: nat, answer: nat }).state({ running: bool.from(false), owner: 0,
      copied: bool.from(false) }).step(x => {
        const start = all(x.begin, x.running.not(), x.eligible, x.interrupt.not(), x.settle.not());
        return { running: any(start, all(x.running, x.interrupt.not(), x.settle.not())),
          owner: when(start, x.request, x.owner),
          copied: bug === 'never' ? no : all(bug === 'double' ? yes : x.running, x.settle,
            bug === 'cancelled' ? yes : x.interrupt.not(), bug === 'busy' ? yes : x.eligible,
            bug === 'wrongRun' ? yes : x.request.eq(x.owner), bug === 'stale' ? yes : x.answer.eq(x.leaf),
            bug === 'incomplete' ? yes : x.safeReply) };
      });
    const laws = [
      r.stepLaw('one_owner', (x, y) => y.owner.eq(x.owner), x => x.running),
      r.stepLaw('start_when_idle', (x, y) => all(y.running, y.owner.eq(x.request)),
        x => all(x.begin, x.eligible, x.running.not(), x.settle.not(), x.interrupt.not())),
      r.stepLaw('stop', (x, y) => y.running.not(), x => any(x.interrupt, x.settle)),
      r.stepLaw('no_stale_copy', (x, y) => y.copied.not(), x => any(x.running.not(), x.settle.not(), x.interrupt,
        x.eligible.not(), x.safeReply.not(), x.answer.eq(x.leaf).not(), x.owner.eq(x.request).not())),
      r.stepLaw('deliver', (x, y) => y.copied, x => all(x.running, x.settle, x.interrupt.not(), x.eligible,
        x.safeReply, x.answer.eq(x.leaf), x.owner.eq(x.request))),
    ];
    check(r, laws, trace, bug === 'valid');
    if (bug !== 'valid') continue;
    for (const steps of Object.values(cases)) {
      const f = editor(), pending = f.start();
      const x = steps[1];
      if (x.interrupt) f.emit('input', { text: 'Correction' });
      if (x.request !== start.request) f.ctx.sessionManager.getSessionId = () => 'other';
      f.ctx.hasPendingMessages = () => !x.eligible;
      f.answer('Draft', x.safeReply ? 'stop' : 'length');
      if (x.leaf !== x.answer) f.state.leaf.id = 'other';
      for (let i = 1; i < steps.length; i++) {
        const before = f.editor.length;
        f.settle();
        assert.equal(f.editor.length - before, Number(predict(r, steps.slice(0, i + 1)).copied));
      }
      await pending;
    }
  }
});
