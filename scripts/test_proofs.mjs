// Optional maintainer checks with a trusted local gdp-wired. No project sources
// are executed. The data-only adapter starts its own local Node subprocesses.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  auditRule, bool, boundsOf, checkConflicts, contract, diffRules, min, nat, proveContract,
  proveLeadsTo, proveMigration, proveRule, proveSteps, proveWithContracts, rule, when, yes,
} from 'gdp-wired'
import {inferLaws} from 'gdp-wired/infer'
import {createConsultation} from 'gdp-wired/agent-consult'
import {noninterference, proveTwoRuns} from 'gdp-wired/relational'
import {conformTrace} from 'gdp-wired/trace'

function checked(verdict) {
  assert.equal(verdict.proven, true, verdict.goal ?? verdict.why)
  assert.equal(verdict.checked, true)
  assert.ok(!verdict.assumes, 'unexpected restriction to reachable states')
}

test('the data-only adapter proves the total cap; a per-charge cap breaks it', async () => {
  const ref = name => ({op: 'var', name})
  const args = {
    subject: {unit: 'budget', rule: {
      name: 'cumulative cap', params: ['cap'], inputs: ['cost'],
      state: {spent: {op: 'const', value: 0}},
      step: {state: {spent: {
        op: 'min', a: ref('cap'), b: {op: 'add', a: ref('spent'), b: ref('cost')},
      }}},
    }},
    laws: [{name: 'total stays within cap', holds: {op: '<=', a: ref('spent'), b: ref('cap')}}],
    budget: {work: 500000, apiCalls: 24, depth: 3, bound: 2, candidates: 64},
  }
  const session = createConsultation()
  const options = {signal: AbortSignal.timeout(15000)}
  try {
    const proof = await session.call('prove', args, options)
    assert.equal(proof.ok, true, proof.refusal?.message)
    assert.deepEqual(proof.result.verdicts.map(v => v.law), ['total stays within cap'])
    checked(proof.result.verdicts[0])
    const status = await session.call('status', proof.subject, options)
    checked(status.result)
    assert.equal(status.result.nativeLabel, null) // not a proof of the calling service
    const denied = await session.call('prove', {...args, budget: {...args.budget, apiCalls: 0}}, options)
    assert.equal(denied.refusal.code, 'api-budget-exceeded')

    const after = structuredClone(args.subject)
    after.rule.step.state.spent = {
      op: 'add', a: ref('spent'), b: {op: 'min', a: ref('cap'), b: ref('cost')},
    }
    const change = await session.call('check_change', {
      before: args.subject, after, laws: args.laws, budget: args.budget,
    }, options)
    assert.equal(change.ok, true, change.refusal?.message)
    assert.deepEqual(change.before, proof.subject)
    assert.notEqual(change.subject.revision, proof.subject.revision)
    assert.deepEqual(change.result.lostProof, [])
    assert.equal(change.result.newlyBroken.length, 1, 'the revised rule must break the original cap')
    const [{law, trace}] = change.result.newlyBroken
    assert.equal(law, 'total stays within cap')
    // Independently replay the reported legal inputs, not just the verdict label.
    const {cap} = trace.params
    assert.ok(Number.isSafeInteger(cap) && cap >= 0)
    assert.ok(trace.steps.length >= 2)
    let spent = 0
    assert.equal(trace.initial.spent, spent)
    for (const {input: {cost}, after} of trace.steps) {
      assert.ok(Number.isSafeInteger(cost) && cost >= 0)
      spent += Math.min(cap, cost)
      assert.equal(after.spent, spent)
    }
    assert.ok(spent > cap)
  } finally {
    await session.close()
  }
})

function service(mode = 'guarded') {
  return rule(mode).inputs({delivered: bool}).state({starts: 0})
    .step(({starts, delivered}) => {
      if (mode === 'inert') return {starts}
      if (mode === 'always-one') return {starts: 1}
      if (mode === 'forget-on-loss') return {starts: when(delivered, 1, 0)}
      const launch = mode === 'duplicate' ? delivered : delivered.and(starts.eq(0))
      return {starts: when(launch, starts.plus(1), starts)}
    })
}
const worker = service()
const once = worker.law('one at most', ({starts}) => starts.atMost(1))
const delivered = worker.stepLaw('one on delivery', (_, next) => next.starts.eq(1), s => s.delivered)
const lost = worker.stepLaw('unchanged on loss', (s, next) => next.starts.eq(s.starts), s => s.delivered.not())

test('a service that never launches passes the cap alone but fails the required delivery', () => {
  const inert = service('inert')
  checked(proveRule(inert, [once]))
  const input = {delivered: true}
  assert.equal(conformTrace(inert, [{input}], {laws: [delivered]}).failure.step, 1)
  assert.equal(conformTrace(worker, [{input}], {laws: [once, delivered]}).finalState.starts, 1)
})

test('safety and successful delivery reject different wrong implementations', () => {
  checked(proveSteps(worker, [once], [delivered, lost], {from: 'any'}))
  const retry = [{input: {delivered: false}}, {input: {delivered: true}}, {input: {delivered: true}}]
  for (const [mode, law, step] of [['duplicate', once, 3], ['inert', delivered, 2]]) {
    const broken = service(mode)
    assert.equal(proveSteps(broken, [once], [delivered], {from: 'any'}).proven, false)
    const replay = conformTrace(broken, retry, {laws: [law]})
    assert.equal(replay.failure.kind, 'law')
    assert.equal(replay.failure.step, step)
  }
})

test('a lost request can neither erase a prior delivery nor create a first start', () => {
  const start = {init: {starts: 0}}
  const event = (delivered, starts) => ({input: {delivered}, after: {starts}})
  const history = [start, event(true, 1), event(false, 1), event(true, 1)]
  const reset = [start, event(true, 1), event(false, 0), event(true, 1)]
  const strict = {strict: true, laws: [once, delivered, lost]}
  assert.equal(conformTrace(worker, history, strict).ok, true)
  const mismatch = conformTrace(worker, reset, strict).failure
  assert.equal(mismatch.kind, 'mismatch')
  assert.equal(mismatch.step, 2)
  for (const [mode, trace, step] of [['forget-on-loss', reset, 2], ['always-one', [start, event(false, 1)], 1]]) {
    const broken = service(mode)
    checked(proveSteps(broken, [once], [delivered], {from: 'any'}))
    assert.equal(proveSteps(broken, [once], [delivered, lost], {from: 'any'}).stuck, 'sat')
    assert.equal(conformTrace(broken, trace, {strict: true}).ok, true)
    const {failure} = conformTrace(broken, trace, strict)
    assert.equal(failure.law, lost.name)
    assert.equal(failure.step, step)
  }
})

test('a checked implication still needs a reachable trigger', () => {
  const impossible = worker.stepLaw('unreachable', (_, next) => next.starts.eq(99), s => s.starts.eq(2))
  checked(proveSteps(worker, [once], [impossible], {from: 'any'}))
  const audit = auditRule(worker, [once], {stepLaws: [delivered, lost, impossible]})
  assert.deepEqual(audit.vacuousStepLaws.map(l => l.name), ['unreachable'])
  const {upper} = boundsOf(worker, s => s.starts, {direction: 'upper', maxConst: 2})
  checked(upper)
  assert.ok(upper.tight)
  assert.equal(upper.tightWitness.value, 1)
})

test('progress needs a delivery premise; permanent loss can keep starts at zero', () => {
  const progress = worker.leadsTo('started under fair delivery', {
    from: s => s.starts.eq(0), to: s => s.starts.eq(1), rank: () => 1,
    helpful: () => ({delivered: 1}), fairness: 'weak',
  })
  checked(proveLeadsTo(worker, [once], progress, {ms: 3000}))
  const loss = conformTrace(worker, [{input: {delivered: false}, after: {starts: 0}}], {strict: true})
  assert.equal(loss.ok, true) // this self-loop can repeat without fairness
})

test('require observations on both attempts, not a successful input replay', () => {
  const input = {delivered: true}
  const observed = {input, after: {starts: 1}}
  function matchesRetry(events) {
    return events.length === 2 && events.every(e => e.input.delivered && e.after?.starts !== undefined)
      && conformTrace(worker, events, {strict: true, laws: [once, delivered]}).ok
  }
  assert.ok(matchesRetry([observed, observed]))
  assert.ok(!matchesRetry([]))
  assert.ok(!matchesRetry([{input}, {input}]))
  assert.ok(!matchesRetry([observed, {input, after: {starts: 2}}]))
})

test('migration caps alone allow erasing existing counts; preservation forbids it', () => {
  const options = {v1Laws: [once], v2Laws: [once], migrate: () => ({starts: 0})}
  checked(proveMigration(worker, worker, options))
  const preserves = (old, next) => old.starts.eq(next.starts)
  const reset = proveMigration(worker, worker, {...options, preserves})
  assert.equal(reset.proven, false)
  assert.equal(reset.migrationLands.witness.v1_starts, 1)
  checked(proveMigration(worker, worker, {...options, preserves, migrate: ({starts}) => ({starts})}))
})

test('cancellation stops dispatch; the stale grant newly allows an actual retry', () => {
  function grant(stale) {
    return rule(stale ? 'initial' : 'live grant').inputs({cancel: bool, request: bool})
      .state({live: bool.from(true), writes: 0})
      .flags(({request, live, cancel}) => ({allow: stale ? request.and(cancel.not()) : request.and(live, cancel.not())}))
      .step(({cancel, live, writes, allow}) => ({
        live: live.and(cancel.not()), writes: when(allow, writes.plus(1), writes),
      }))
  }
  const current = grant(false), old = grant(true)
  const stop = current.stepLaw('revoke', ({live, cancel, writes}, next) =>
    live.not().or(cancel).implies(next.live.not().and(next.writes.eq(writes))))
  const allow = current.stepLaw('live', ({live, cancel, request, writes}, next) =>
    live.and(cancel.not(), request).implies(next.writes.eq(writes.plus(1))))
  checked(proveSteps(current, [], [stop, allow], {from: 'any'}))
  const diff = diffRules(current, old, {compare: 'allow'})
  assert.equal(diff.relation, 'strictly_looser')
  assert.ok(diff.newlyAllowed.witness.trace.length >= 2)
  checked(diff.newlyDenied)
  const retry = [{input: {cancel: false, request: true}}, {input: {cancel: true, request: false}},
    {input: {cancel: false, request: true}}]
  assert.equal(conformTrace(current, retry, {laws: [stop, allow]}).finalState.writes, 1)
  assert.equal(conformTrace(old, retry, {laws: [stop]}).failure.step, 3)
})

test('an induction witness from an impossible buffer is not a reachable failure', () => {
  const queue = rule('buffer').inputs({arrival: nat}).state({current: 0, buffered: 0})
    .step(({arrival, buffered}) => ({current: buffered, buffered: min(1, arrival)}))
  const cap = queue.law('current cap', ({current}) => current.atMost(1))
  const bare = proveSteps(queue, [cap], [], {from: 'any', search: false})
  assert.equal(bare.stuck, 'sat')
  assert.ok(bare.witness.buffered > 1)
  const inferred = inferLaws(queue, [cap], [], {maxCandidates: 64, work: 500000, watchdogMs: 3000})
  checked(inferred)
  assert.ok(inferred.found.length)
  checked(proveSteps(queue, [cap, ...inferred.found.map(f => f.law)], [], {from: 'any'}))
})

test('a synthesized guard must still admit every affordable charge', () => {
  function budget(guard) {
    return rule('budget').params({cap: nat}).inputs({cost: nat}).state({spent: 0})
      .flags(s => ({admit: guard(s)}))
      .step(({admit, cost, spent}) => ({spent: when(admit, spent.plus(cost), spent)}))
  }
  const draft = budget(() => yes)
  const cap = draft.law('within cap', ({spent, cap}) => spent.atMost(cap))
  assert.equal(proveRule(draft, [cap]).proven, false)
  const candidate = draft.synthesizeGuard('admit', [cap], {reads: ['spent', 'cost', 'cap']})
  checked(candidate)
  const affordable = ({spent, cost, cap}) => spent.plus(cost).atMost(cap)
  const debit = draft.stepLaw('charge in full', (s, next) => next.spent.eq(s.spent.plus(s.cost)), affordable)
  const accept = draft.stepLaw('admit even zero', s => s.admit, affordable)
  const reject = draft.stepLaw('reject without clamping', (s, next) =>
    s.admit.not().and(next.spent.eq(s.spent)), s => affordable(s).not())
  const broken = budget(s => affordable(s).and(s.cost.atLeast(1)))
  checked(proveSteps(broken, [cap], [debit, reject], {from: 'any'}))
  const steps = [debit, reject, accept]
  checked(proveSteps(candidate.rule, [cap], steps, {from: 'any'}))
  assert.equal(proveSteps(broken, [cap], steps, {from: 'any'}).stuck, 'sat')

  const trace = [[2, 2], [4, 2], [3, 5], [0, 5]].map(([cost, spent]) => ({input: {cost}, after: {spent}}))
  const options = {params: {cap: 5}, strict: true, laws: [cap, ...steps]}
  assert.equal(conformTrace(candidate.rule, trace, options).ok, true)
  assert.equal(conformTrace(broken, trace, {...options, laws: [cap, debit, reject]}).ok, true)
  const {failure} = conformTrace(broken, trace, options)
  assert.equal(failure.law, accept.name)
  assert.equal(failure.step, 4)
})

test('a consumer needs the checked provider guarantee', () => {
  const spec = contract('launches', {exports: {scalars: ['starts']}, invariants: [once]})
  const cert = proveContract(worker, spec)
  checked(cert)
  const view = rule('counter').inputs({refresh: bool}).assumesContract(spec).state({visible: 0})
    .step(({refresh, starts, visible}) => ({visible: when(refresh, starts, visible)}))
  const cap = view.law('visible count', ({visible}) => visible.atMost(1))
  const proof = proveWithContracts(view, [cap], [cert])
  checked(proof)
  assert.deepEqual(proof.contractsChecked, ['launches'])
  assert.throws(() => proveWithContracts(view, [cap], []), /ContractCertificate/)
})

test('two independently valid writers can violate a shared cap', () => {
  function writer(name, limit) {
    const r = rule(name).inputs({x: nat}).state({count: 0})
      .step(({x, count}) => ({count: when(x.eq(0), limit, count)}))
    const laws = [r.law(`${name} cap`, ({count}) => count.atMost(limit))]
    checked(proveRule(r, laws))
    return {name, rule: r, laws}
  }
  const first = writer('one', 1)
  const good = checkConflicts([first, writer('other', 1)])
  assert.ok(good.provenConflictFree && good.checked)
  const bad = checkConflicts([first, writer('two', 2)])
  assert.equal(bad.provenConflictFree, false)
  assert.ok(bad.interferenceConflicts.some(c => c.law === 'one cap' && c.interleavedRun))
})

test('two-run isolation distinguishes a tenant read from a cross-tenant leak', () => {
  function inspect(key) {
    const r = rule('visible count').inputs({tenantA: nat, tenantB: nat}).state({output: 0})
      .step(env => ({output: env[key]}))
    return proveTwoRuns(noninterference(r, {secret: ['tenantB'], visible: ['output']}))
  }
  checked(inspect('tenantA'))
  const leak = inspect('tenantB')
  assert.equal(leak.proven, false)
  assert.ok(leak.run.trace.some(step => step.a_tenantB !== step.b_tenantB))
})
