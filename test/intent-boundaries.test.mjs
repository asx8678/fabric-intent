import test from 'node:test';
import assert from 'node:assert/strict';

const sdk = await import('gdp-wired').catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
});
const skip = sdk ? false : 'HOLD: local GDP-wired required';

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
  }
});

test('GDP: a prepared brief can only be dispatched once, unchanged and current', { tags: ['gdp-brief'], skip }, () => {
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
  }
});

// One already-sent request, at settlement. A valid receipt is not necessarily usable evidence.
test('GDP: post-send corrections withhold stale evidence without losing receipts', { tags: ['gdp-post-send'], skip }, () => {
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
  }
});

test('GDP: only the matching, uninterrupted rewrite can fill the editor on settlement', { tags: ['gdp-improve'], skip }, () => {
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
  }
});
