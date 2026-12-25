import test from 'node:test';
import assert from 'node:assert/strict';
import { authorized, capture, checkAssignment, liveChoices, outcome } from '../skills/fabric-intent/pi/worker-policy.mjs';

function setup() {
  const model = { provider: 'red', id: 'org/sample-v1', api: 'red', baseUrl: 'https://red.invalid' };
  const key = `${model.provider}/${model.id}`;
  const modelRegistry = { getAvailable: () => [model, { ...model, provider: 'blue' }] };
  const ctx = { sessionManager: { getSessionId: () => 'root' }, cwd: '/one', modelRegistry, scopedModels: [{ model }] };
  const registry = [{ model, key, efforts: ['low', 'high'] }];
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

// Specification for one immutable send (each primary or summary). This is not a proof of Pi or a remote service.
// Each bit represents a trusted observation at the final send/reply boundary. Host tests
// separately establish what the observations mean and that refusal causes no outbound call.
const proof = await import('gdp-wired').catch(e => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; });
test('GDP: proper subset, cancellation on observation and operation identity', {
  tags: ['gdp-scope'],
  skip: proof ? false : 'HOLD: local GDP-wired required',
}, () => {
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
    } else assert(!v.proven && v.run?.trace.length, `No reachable counterexample for ${defect}`);
  }
});

test('GDP: activation, cancellation, sticky revocation, exact wire identity and reply freshness', {
  tags: ['gdp-send'],
  skip: proof ? false : 'HOLD: local GDP-wired required',
}, () => {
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
  for (const defect of ['none', 'boundary', 'question', 'overlap', 'stale']) {
    // A linearized event on one conversation. 0 denotes a fresh handle. A run number
    // abstracts the SDK-generated fresh ID; equality is the only observation we use.
    const r = rule(`slot_${defect}`).params({ boundary: nat })
      .inputs({ assign: bool, answer: bool, blocked: bool, permitted: bool, cancel: bool,
        job: nat, data: nat, previous: nat, nextRun: nat })
      .state({ running: bool.from(false), waiting: bool.from(false), closed: bool.from(false),
        owner: nat.from(0), current: nat.from(0) })
      .flags(x => ({
        admit: all(x.assign, x.answer.not(), x.permitted, x.closed.not(), x.cancel.not(),
          defect === 'overlap' ? x.assign : x.running.not(), x.previous.eq(x.current), x.nextRun.eq(x.current).not(),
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
        x.permitted, x.data.eq(x.boundary), x.nextRun.eq(x.current).not(), x.previous.eq(x.current), x.running.not(),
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
    } else {
      assert(!result.proven && result.run?.trace.length, `Expected a reachable slot counterexample for ${defect}`);
    }
  }
});
