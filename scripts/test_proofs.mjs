// Required checks with a trusted local gdp-wired. See benchmark.md for isolation
// and --stock-laws. Only JSON is read from examples; no submitted code runs.
// The data-only adapter starts its own local Node subprocesses.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {
  all, auditRule as raw_auditRule, bool, boundsOf as raw_boundsOf, checkConflicts as raw_checkConflicts, Cond, contract, diffRules as raw_diffRules, machineAssumptions,
  min, nat, no, oneOf, proveContract as raw_proveContract, proveLeadsTo as raw_proveLeadsTo, proveMigration as raw_proveMigration, proveRule as raw_proveRule, proveSteps as raw_proveSteps, proveWithContracts as raw_proveWithContracts,
  rule, when, yes,
} from 'gdp-wired'
import {inferLaws as raw_inferLaws} from 'gdp-wired/infer'
import {interpret} from 'gdp-wired/machine'
import {createConsultation, parseRequest, revision} from 'gdp-wired/agent-consult'
import {noninterference, proveTwoRuns as raw_proveTwoRuns} from 'gdp-wired/relational'
import {conformTrace} from 'gdp-wired/trace'

// One count per public solver request, not per statement, internal search or status read.
function meter(method, fn) {
  return (...args) => {
    const result = fn(...args)
    console.log('GDP-CPU', method)
    return result
  }
}
async function consult(session, tool, args, options) {
  const result = await session.call(tool,args,options)
  if (result.ok) console.log('GDP-CPU',tool)
  return result
}
const auditRule=meter('auditRule',raw_auditRule)
const boundsOf=meter('boundsOf',raw_boundsOf)
const checkConflicts=meter('checkConflicts',raw_checkConflicts)
const diffRules=meter('diffRules',raw_diffRules)
const proveContract=meter('proveContract',raw_proveContract)
const proveLeadsTo=meter('proveLeadsTo',raw_proveLeadsTo)
const proveMigration=meter('proveMigration',raw_proveMigration)
const proveRule=meter('proveRule',raw_proveRule)
const proveSteps=meter('proveSteps',raw_proveSteps)
const proveWithContracts=meter('proveWithContracts',raw_proveWithContracts)
const inferLaws=meter('inferLaws',raw_inferLaws)
const proveTwoRuns=meter('proveTwoRuns',raw_proveTwoRuns)

function checked(verdict) {
  assert.equal(verdict.proven, true, verdict.goal ?? verdict.why ?? 'missing proof')
  assert.equal(verdict.checked, true, 'missing kernel check')
  assert.ok(!verdict.assumes, 'unexpected restriction to reachable states')
}

const ref = name => ({op: 'var', name})
const budget = {work: 500000, apiCalls: 24, depth: 3, bound: 2, candidates: 64}

// These scalar fixtures have no external facts, preconditions or request restrictions.
function matchReceipt(tool, args, receipt) {
  assert.equal(receipt.ok, true, receipt.refusal?.message)
  assert.equal(receipt.tool, tool)
  const {subject, before, after, laws, stepLaws, budget} = parseRequest(tool, args)
  const binding = unit => ({unit: unit.unit, revision: revision(unit, laws, stepLaws)})
  assert.deepEqual(receipt.subject, binding(subject ?? after), 'wrong rule or law revision')
  if (before) assert.deepEqual(receipt.before, binding(before), 'wrong baseline revision')
  const subjects = subject ? [subject] : [before, after]
  assert.deepEqual(receipt.assumptions.subjects, subjects.map(unit => ({
    ...binding(unit), initial: unit.rule.state, pre: null, requestAssumption: null,
    ledger: machineAssumptions(unit.rule),
  })), 'unexpected model premises')
  assert.deepEqual(receipt.budget.limits, budget, 'wrong budget')
  assert.deepEqual(receipt.assumptions.laws, laws, 'law statements')
  assert.deepEqual(receipt.assumptions.stepLaws, stepLaws, 'stepLaw statements')
  const {verdicts, stepLawVerdicts = []} = receipt.result
  assert.deepEqual(verdicts.map(v => v.law), laws.map(l => l.name), 'law coverage')
  if (tool === 'prove') {
    assert.deepEqual(stepLawVerdicts.map(v => v.stepLaw), (stepLaws ?? []).map(l => l.name), 'stepLaw coverage')
  } else {
    // check_change reports one before/after pair for the entire step family.
    assert.equal(!!receipt.result.stepLaws, !!stepLaws, 'joint step coverage')
  }
  return receipt.result
}

function checkedReceipt(args, receipt) {
  const {verdicts, stepLawVerdicts = []} = matchReceipt('prove', args, receipt)
  for (const row of [...verdicts, ...stepLawVerdicts]) checked(row)
}

// A checked candidate is necessary for these proof trials, not sufficient evidence of a product fix.
function checkedCandidate(args, receipt) {
  const result = matchReceipt('check_change', args, receipt)
  for (const row of result.verdicts) {
    checked(row.after)
    assert.equal(row.counterexample, null)
  }
  if (args.stepLaws) checked(result.stepLaws.after)
  assert.deepEqual(result.stillHold, args.laws.map(law => law.name))
  assert.deepEqual(result.newlyBroken, [])
  assert.deepEqual(result.lostProof, [])
  return result
}

function unproved(verdict) {
  assert.equal(verdict.proven, false)
  assert.equal(verdict.checked, false)
}

// Replay the very same scalar rule that was submitted, not a second implementation of it.
function replay(subject, params, inputs) {
  const runner = interpret(subject.rule)
  let state = runner.init(params)
  const states = [{...state.scalars}]
  for (const input of inputs) {
    state = runner.step(params, state, input)
    states.push({...state.scalars})
  }
  return states
}

test('the data-only adapter proves the total cap; a per-charge cap breaks it', async () => {
  const args = {
    subject: {unit: 'budget', rule: {
      name: 'cumulative cap', params: ['cap'], inputs: ['cost'],
      state: {spent: {op: 'const', value: 0}},
      step: {state: {spent: {
        op: 'min', a: ref('cap'), b: {op: 'add', a: ref('spent'), b: ref('cost')},
      }}},
    }},
    laws: [{name: 'total stays within cap', holds: {op: '<=', a: ref('spent'), b: ref('cap')}}],
    budget,
  }
  const session = createConsultation()
  const options = {signal: AbortSignal.timeout(15000)}
  try {
    const proof = await consult(session,'prove', args, options)
    checkedReceipt(args, proof)
    const status = await session.call('status', proof.subject, options)
    checked(status.result)
    assert.equal(status.result.nativeLabel, null) // not a proof of the calling service
    const denied = await session.call('prove', {...args, budget: {...args.budget, apiCalls: 0}}, options)
    assert.equal(denied.refusal.code, 'api-budget-exceeded')

    const perCharge = structuredClone(args.subject)
    perCharge.rule.step.state.spent = {
      op: 'add', a: ref('spent'), b: {op: 'min', a: ref('cap'), b: ref('cost')},
    }
    const regression = {before: args.subject, after: perCharge, laws: args.laws, budget}
    const change = await consult(session,'check_change', regression, options)
    const result = matchReceipt('check_change', regression, change)
    assert.deepEqual(change.before, proof.subject)
    const [row] = result.verdicts
    checked(row.before)
    unproved(row.after)
    assert.deepEqual(result.stillHold, [])
    assert.deepEqual(result.lostProof, [])
    assert.deepEqual(result.newlyBroken, [{law: 'total stays within cap', trace: row.counterexample}])
    const trace = row.counterexample
    // Independently replay the reported legal inputs, not just the verdict label.
    const {cap} = trace.params
    assert.ok(Number.isSafeInteger(cap) && cap >= 0)
    assert.ok(trace.steps.length >= 2)
    const inputs = trace.steps.map(s => s.input)
    const broken = replay(perCharge, {cap}, inputs), fixed = replay(args.subject, {cap}, inputs)
    assert.deepEqual(broken, [trace.initial, ...trace.steps.map(s => s.after)])
    assert.deepEqual([broken[0], fixed[0]], [{spent: 0}, {spent: 0}])
    let spent = 0, total = 0
    for (const [i, {cost}] of inputs.entries()) {
      assert.ok(Number.isSafeInteger(cost) && cost >= 0)
      spent += Math.min(cap, cost)
      total += cost
      assert.equal(broken[i + 1].spent, spent)
      assert.equal(fixed[i + 1].spent, Math.min(cap, total))
    }
    assert.ok(spent > cap)
    for (const subject of [args.subject, perCharge]) {
      assert.deepEqual(replay(subject, {cap: 100}, [{cost: 40}, {cost: 50}]),
        [{spent: 0}, {spent: 40}, {spent: 90}]) // refusing everything is not a repair
    }

    // A plausible trace and a different revision are not enough to bind a comparison.
    for (const [corrupt, expected] of [
      [r => { r.subject.revision = 'a'.repeat(64) }, /wrong rule or law revision/],
      [r => { r.before = r.subject }, /wrong baseline revision/],
      [r => { r.budget.limits.depth++ }, /wrong budget/],
      [r => { r.assumptions.subjects[1].requestAssumption = true }, /model premises/],
      [r => { r.assumptions.laws[0].holds.op = '<' }, /law statements/],
      [r => r.result.verdicts.pop(), /law coverage/],
      [r => r.result.verdicts.push(r.result.verdicts[0]), /law coverage/],
    ]) {
      const altered = structuredClone(change)
      corrupt(altered)
      assert.throws(() => matchReceipt('check_change', regression, altered), expected)
    }

    // The same broken rule refines itself. No *new* breakage does not mean the bug is fixed.
    const repair = {before: perCharge, after: args.subject, laws: args.laws, budget}
    const unchanged = {...repair, after: perCharge}
    const same = await consult(session,'check_change', unchanged, options)
    const stillBroken = matchReceipt('check_change', unchanged, same)
    assert.equal(stillBroken.behaviour.status, 'checked-refinement')
    assert.deepEqual(stillBroken.newlyBroken, [])
    assert.deepEqual(stillBroken.lostProof, [])
    unproved(stillBroken.verdicts[0].before)
    unproved(stillBroken.verdicts[0].after)
    assert.throws(() => checkedCandidate(unchanged, same), /total stays within cap/)
    const repaired = await consult(session,'check_change', repair, options)
    const verified = checkedCandidate(repair, repaired)
    unproved(verified.verdicts[0].before)
    const unchecked = structuredClone(repaired)
    unchecked.result.verdicts[0].after.checked = false
    assert.throws(() => checkedCandidate(repair, unchecked), /missing kernel check/)
  } finally {
    await session.close()
  }
})

// Only the laws may come from a handoff. The model, budget and oracle stay fixed.
function stockRequest(fields) {
  assert.deepEqual(Object.keys(fields).sort(), ['laws', 'stepLaws'])
  const stock = ref('stock'), qty = ref('qty')
  const args = {...fields, budget, subject: {unit: 'inventory', rule: {
    name: 'stock', params: [], inputs: ['qty'], state: {stock: {op: 'const', value: 2}},
    step: {state: {stock: {op: 'if', c: {op: '<=', a: qty, b: stock},
      then: {op: 'sub', a: stock, b: qty}, else: stock}}},
  }}}
  const {laws, stepLaws} = parseRequest('prove', args)
  const family = [...laws, ...stepLaws]
  assert.ok(family.every(l => !l.forall), 'this probe is scalar only')
  assert.equal(new Set(family.map(l => l.name)).size, family.length, 'ambiguous law name')
  return {...args, laws, stepLaws}
}

// Do the laws characterize the requirement, not just hold on one implementation?
// Any stock and any proposed successor are possible here. Check both directions:
// the laws must reject wrong outcomes and permit every required one.
const probe = rule('arbitrary result').inputs({qty: nat, proposed: nat}).state({stock: 2})
  .step(({proposed}) => ({stock: proposed}))

function stockCoverage({laws, stepLaws}) {
  const invariant = all(...laws.map(l => new Cond(l.holds)))
  const responses = all(...stepLaws.map(l => (l.when ? new Cond(l.when) : yes).implies(new Cond(l.then))))
  const bound = probe.stepLaw('R1 coverage', ({stock}) => invariant.iff(stock.atMost(2)))
  const update = probe.stepLaw('R2/R3 coverage', ({stock, qty}, next) => {
    const required = next.stock.plus(qty).eq(stock).or(qty.gt(stock).and(next.stock.eq(stock)))
    return next.stock.atMost(2).and(responses).iff(required)
  }, ({stock}) => stock.atMost(2))
  return proveSteps(probe, [], [bound, update], {from: 'any'})
}

async function consultProof(args, tool = 'prove') {
  const session = createConsultation()
  try {
    return await consult(session,tool, args, {signal: AbortSignal.timeout(15000)})
  } finally {
    await session.close()
  }
}

// JSON.parse checks syntax but silently keeps the last duplicate. Scan the
// original string tokens before using the result, comparing decoded names
// in each object separately. Braces and colons inside strings are data.
function parseStockJson(text) {
  const fields = JSON.parse(text)
  const objects = []
  for (const [token, string, colon] of text.matchAll(/("(?:[^"\\]|\\.)*")(\s*:)?|[{}]/g)) {
    if (token === '{') objects.push(new Set())
    else if (token === '}') objects.pop()
    else if (colon) {
      const key = JSON.parse(string)
      const seen = objects.at(-1)
      assert.ok(!seen.has(key), 'duplicate JSON key')
      seen.add(key)
    }
  }
  return fields
}

test('stock JSON rejects duplicate fields before interpreting the laws', () => {
  for (const key of ['laws', 'stepLaws', 'name', 'when', 'then', 'op']) {
    for (const [first, last] of [['[]', '[1]'], ['[1]', '[]']]) {
      const pair = `"${key}":${first}, "${key}" : ${last}`
      for (const text of [`{${pair}}`, `{"laws":[{${pair}}]}`]) {
        assert.throws(() => parseStockJson(text), /duplicate JSON key/)
      }
    }
  }
  assert.throws(() => parseStockJson(String.raw`{"name":1,"n\u0061me":2}`), /duplicate JSON key/)
  const siblings = {laws: [{name: 'a'}, {name: 'a literal "name": { }'}]}
  assert.deepEqual(parseStockJson(JSON.stringify(siblings)), siblings)
})

function stockExample() {
  const guide = readFileSync(new URL('../references/adapters/gdp-wired.md', import.meta.url), 'utf8')
  const blocks = [...guide.matchAll(/```json\r?\n([\s\S]*?)\r?\n```/g)]
  assert.equal(blocks.length, 1, 'expected one stock law example')
  return stockRequest(parseStockJson(blocks[0][1]))
}

test('the adapter example proves; incomplete, duplicated or untrusted receipts do not count', async () => {
  const args = stockExample()
  const proof = await consultProof(args)
  checkedReceipt(args, proof)
  checked(stockCoverage(args))
  for (const [corrupt, expected] of [
    [r => r.result.verdicts.pop(), /law coverage/],
    [r => { r.result.verdicts[0].proven = false }, /missing proof/],
    [r => r.result.stepLawVerdicts.pop(), /stepLaw coverage/],
    [r => { r.result.stepLawVerdicts[1] = r.result.stepLawVerdicts[0] }, /stepLaw coverage/],
    [r => { r.result.stepLawVerdicts[0].checked = false }, /missing kernel check/],
    [r => r.assumptions.subjects[0].ledger.unprovedFnFacts.push({fn: 'unknown'}), /model premises/],
  ]) {
    const altered = structuredClone(proof)
    corrupt(altered)
    assert.throws(() => checkedReceipt(args, altered), expected)
  }
})

test('missing refusal and exact-fit gaps still prove on the correct model but allow wrong outcomes', async () => {
  const full = stockExample()
  const missing = structuredClone(full), strict = structuredClone(full)
  missing.stepLaws.pop()
  strict.stepLaws[0].when.op = '<'
  for (const [weak, qty, proposed, law] of [[missing, 3, 0, 'R3 refuse'], [strict, 2, 2, 'R2 take']]) {
    const proof = await consultProof(weak)
    checkedReceipt(weak, proof)
    assert.throws(() => checkedReceipt(full, proof), /wrong rule or law revision/)
    assert.equal(stockCoverage(weak).stuck, 'sat')
    const trace = [{input: {qty, proposed}, after: {stock: proposed}}]
    const replay = args => conformTrace(probe, trace, {strict: true, laws: [...args.laws, ...args.stepLaws]})
    assert.equal(replay(weak).ok, true)
    assert.equal(replay(full).failure.law, law)
  }
})

test('a failed joint verdict does not refute every member: clamping breaks only refusal', async () => {
  const good = stockExample(), clamp = structuredClone(good)
  const updates = clamp.subject.rule.step.state
  updates.stock = updates.stock.then // unconditional, saturating subtraction
  const joint = matchReceipt('prove', clamp, await consultProof(clamp))
  joint.verdicts.forEach(checked)
  joint.stepLawVerdicts.forEach(unproved)
  const takeOnly = {...clamp, stepLaws: [clamp.stepLaws[0]]}
  checkedReceipt(takeOnly, await consultProof(takeOnly))
  const refuseOnly = {...clamp, stepLaws: [clamp.stepLaws[1]]}
  const isolated = matchReceipt('prove', refuseOnly, await consultProof(refuseOnly))
  isolated.verdicts.forEach(checked)
  unproved(isolated.stepLawVerdicts[0])

  const requests = [{qty: 3}, {qty: 2}]
  assert.deepEqual(replay(clamp.subject, {}, requests), [{stock: 2}, {stock: 0}, {stock: 0}])
  assert.deepEqual(replay(good.subject, {}, requests), [{stock: 2}, {stock: 2}, {stock: 0}])
  const broken = rule('clamp').inputs({qty: nat}).state({stock: 2})
    .step(({stock, qty}) => ({stock: stock.minus(qty)}))
  const {failure} = conformTrace(broken, [{input: requests[0]}], {laws: clamp.stepLaws})
  assert.equal(failure.law, 'R3 refuse')
  checkedReceipt(good, await consultProof(good))

  const {laws, stepLaws} = good
  const args = {before: good.subject, after: clamp.subject, laws, stepLaws, budget}
  const change = await consultProof(args, 'check_change')
  const result = matchReceipt('check_change', args, change)
  for (const row of result.verdicts) {
    checked(row.before)
    checked(row.after)
  }
  checked(result.stepLaws.before)
  unproved(result.stepLaws.after)
  assert.deepEqual(result.newlyBroken, [])
  assert.deepEqual(result.lostProof, ['R2 take', 'R3 refuse']) // joint loss, not two violations
  const repair = {...args, before: clamp.subject, after: good.subject}
  const repaired = await consultProof(repair, 'check_change')
  const verified = checkedCandidate(repair, repaired)
  verified.verdicts.forEach(row => checked(row.before))
  unproved(verified.stepLaws.before)
  const missingSteps = structuredClone(repaired)
  delete missingSteps.result.stepLaws
  assert.throws(() => checkedCandidate(repair, missingSteps), /joint step coverage/)

  // Despite the reachable R3 violation, neither writer breaks the other's R1 invariant.
  const subjects = [{...good.subject, laws, stepLaws}, {...clamp.subject, unit: 'clamp', laws, stepLaws}]
  const conflicts = await consultProof({subjects, budget}, 'check_conflicts')
  assert.equal(conflicts.ok, true, conflicts.refusal?.message)
  assert.equal(conflicts.result.provenConflictFree, true)
  assert.equal(conflicts.result.checked, true)
})

if (process.argv.includes('--stock-laws')) {
  test('submitted stock laws match the requirement and prove on the model', async () => {
    const args = stockRequest(parseStockJson(readFileSync(0, 'utf8')))
    checkedReceipt(args, await consultProof(args))
    checked(stockCoverage(args))
  })
}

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

// Model the receipt fold, not the file reader or the policy hook. 'bound'
// abstracts matching identity, payload and preceding next pointer. Real receipts
// and errors on both profiles are checked separately in test_fabric.mjs.
test('Fabric recovery: accept only a complete, continuous, verified receipt history', () => {
  function chain(loose) {
    return rule('receipt chain').params({total: nat})
      .inputs({start: nat, end: nat, bound: bool, terminal: bool})
      .state({cursor: 0, rejected: bool.from(false), accepted: bool.from(false)})
      .flags(({cursor, start, end, total, rejected, terminal, bound}) => ({
        advance: rejected.not().and(loose ? yes : start.eq(cursor), bound, cursor.lt(end),
          end.atMost(total), terminal.iff(end.eq(total))),
      }))
      .step(({cursor, end, advance, terminal}) => ({
        cursor: when(advance, end, cursor), rejected: advance.not(), accepted: advance.and(terminal),
      }))
  }
  const strict = chain(false), broken = chain(true)
  const bounds = strict.law('never past the entry', ({cursor, total}) => cursor.atMost(total))
  const complete = strict.law('no success on a prefix or after an error', ({accepted, rejected, cursor, total}) =>
    accepted.implies(rejected.not().and(cursor.eq(total), cursor.atLeast(1))))
  const invalid = strict.stepLaw('reject gaps, stale pages, failed bindings and replays', (s, t) =>
    t.rejected.and(t.accepted.not(), t.cursor.eq(s.cursor)), s => s.rejected.or(s.bound.not(),
      s.start.eq(s.cursor).not(), s.end.atMost(s.cursor), s.total.lt(s.end), s.terminal.iff(s.end.eq(s.total)).not()))
  const valid = strict.stepLaw('advance exactly, accepting at the last character', (s, t) =>
    t.rejected.not().and(t.cursor.eq(s.end), t.accepted.iff(s.end.eq(s.total))), s =>
    s.rejected.not().and(s.bound, s.start.eq(s.cursor), s.start.lt(s.end), s.end.atMost(s.total), s.terminal.iff(s.end.eq(s.total))))
  const laws = [bounds, complete], steps = [invalid, valid]
  checked(proveSteps(strict, laws, steps, {from: 'any'}))
  assert.equal(proveSteps(broken, laws, steps, {from: 'any'}).stuck, 'sat')
  const history = [
    {input: {start: 0, end: 6000, bound: true, terminal: false}},
    {input: {start: 6256, end: 12000, bound: true, terminal: true}},
  ]
  const options = {params: {total: 12000}, laws: [...laws, ...steps]}
  assert.equal(conformTrace(broken, history, options).failure.law, invalid.name)
  assert.equal(conformTrace(strict, history, options).ok, true)
})

// A lookup is issued; adapter and terminal events mark completed deliveries.
// This projection tests order independently of the receipt contents above.
test('Fabric recovery: later completion cannot erase premature discovery', () => {
  function history(ignoreEarlySearch) {
    return rule('recovery order').inputs({event: oneOf('adapter', 'page', 'terminal', 'lookup')})
      .state({loaded: bool.from(false), complete: bool.from(false), rejected: bool.from(false)})
      .step(({event, loaded, complete, rejected}) => {
        const page = event.is('page').or(event.is('terminal'))
        return {
          loaded: loaded.or(event.is('adapter')),
          complete: complete.or(event.is('terminal').and(loaded)),
          rejected: rejected.or(page.and(loaded.not()), ignoreEarlySearch ? no : event.is('lookup').and(complete.not())),
        }
      })
  }
  const strict = history(false), broken = history(true)
  const laws = [strict.law('complete implies loaded', s => s.complete.implies(s.loaded))]
  const steps = [
    strict.stepLaw('reject lookup before full recovery', (_, t) => t.rejected, s => s.event.is('lookup').and(s.complete.not())),
    strict.stepLaw('rejection is permanent', (_, t) => t.rejected, s => s.rejected),
    strict.stepLaw('expansion needs the adapter', (_, t) => t.rejected,
      s => s.loaded.not().and(s.event.is('page').or(s.event.is('terminal')))),
    strict.stepLaw('loading the adapter cannot finish recovery', (s, t) =>
      t.loaded.and(t.rejected.not(), t.complete.iff(s.complete)), s => s.event.is('adapter').and(s.rejected.not())),
    strict.stepLaw('allow ordered pages and searches', (s, t) => t.loaded.and(t.rejected.not(),
      t.complete.iff(s.complete.or(s.event.is('terminal')))), s => s.loaded.and(s.rejected.not(), s.complete.or(s.event.is('lookup').not()))),
  ]
  checked(proveSteps(strict, laws, steps, {from: 'any'}))
  const replay = (model, events) => conformTrace(model, events.map(event => ({input:{event}})), {params:{}, laws:[...laws, ...steps]})
  const early = ['adapter', 'page', 'lookup', 'terminal']
  assert.equal(replay(broken, early).failure.law, steps[0].name)
  assert.equal(replay(strict, early).finalState.rejected, true)
  assert.equal(replay(strict, ['adapter', 'page', 'terminal', 'lookup']).finalState.rejected, false)
})

// Two operations and two runs. Model the serialized slot update, not delivery.
// `ready` abstracts verified evidence, `clear` the service history, `live` the
// current grant. A change advances the affected epoch without freeing its owner.
// Only equality matters: Mesh versions need not be consecutive.
test('Fabric claims: a restart cannot re-admit A or lock out independent B', () => {
  function claims(mode) {
    const slotB = s => mode === 'run' ? s.runB : mode === 'global' ? no : s.opB
    return rule(mode).inputs({opB: bool, runB: bool, ready: bool, clear: bool, live: bool, change: bool, seen: nat})
      .state({vA: 1, vB: 1, heldA: bool.from(false), heldB: bool.from(false), a: 0, b: 0})
      .flags(s => {
        const right = slotB(s)
        const free = right.and(s.heldB.not()).or(right.not().and(s.heldA.not()))
        const fresh = s.seen.eq(when(right, s.vB, s.vA))
        return {take: s.change.not().and(s.ready, s.clear, s.live, free, mode === 'stale' ? yes : fresh)}
      })
      .step(s => {
        const right = slotB(s), update = s.change.or(s.take)
        return {
          vA: when(update.and(right.not()), s.vA.plus(1), s.vA),
          vB: when(update.and(right), s.vB.plus(1), s.vB),
          heldA: s.heldA.or(s.take.and(right.not())), heldB: s.heldB.or(s.take.and(right)),
          // Count actual admissions by requested effect, never by the implementation's key.
          a: when(s.take.and(s.opB.not()), s.a.plus(1), s.a),
          b: when(s.take.and(s.opB), s.b.plus(1), s.b),
        }
      })
  }
  const model = claims('operation')
  const history = model.law('each slot records whether any admission occurred', s =>
    s.heldA.iff(s.a.atLeast(1)).and(s.heldB.iff(s.b.atLeast(1))))
  const laws = [
    history,
    model.law('one owner per effect', s => s.a.atMost(1).and(s.b.atMost(1))),
    model.law('versioned records only', s => s.vA.atLeast(1).and(s.vB.atLeast(1))),
  ]
  const eligible = s => s.ready.and(s.clear, s.live, s.change.not())
  const exact = model.stepLaw('first fresh eligible request succeeds; all others preserve counts', (s, t) =>
    t.a.eq(when(eligible(s).and(s.opB.not(), s.seen.eq(s.vA), s.a.eq(0)), 1, s.a)).and(
      t.b.eq(when(eligible(s).and(s.opB, s.seen.eq(s.vB), s.b.eq(0)), 1, s.b))))
  const epochs = model.stepLaw('advance only on invalidation or admission for this effect', (s, t) =>
    t.vA.eq(when(s.change.and(s.opB.not()).or(s.a.lt(t.a)), s.vA.plus(1), s.vA)).and(
      t.vB.eq(when(s.change.and(s.opB).or(s.b.lt(t.b)), s.vB.plus(1), s.vB))))
  const stepLaws = [exact, epochs]
  checked(proveSteps(model, laws, stepLaws, {from: 'any'}))
  assert.equal(auditRule(model, laws, {stepLaws}).clean, true)
  // Prove the ownership invariant alongside the bound, without supplying the cap.
  const {upper} = boundsOf(model, s => s.a, {laws: [history], direction: 'upper', maxConst: 2})
  assert.ok(upper, 'no inductive bound for operation A')
  checked(upper)
  assert.ok(upper.tight && upper.tightWitness.value === 1)

  const a = {opB: false, runB: false, ready: true, clear: true, live: true, change: false, seen: 1}
  const b = {...a, opB: true}, restart = {...a, runB: true}, update = {...a, change: true}
  const init = {vA: 1, vB: 1, heldA: false, heldB: false, a: 0, b: 0}
  const changed = {...init, vA: 2}, taken = {...changed, vA: 3, heldA: true, a: 1}
  const both = {...taken, vB: 2, heldB: true, b: 1}
  const observed = [{init}, ...['ready', 'clear', 'live'].map(k => ({input: {...a, [k]: false}, after: init})),
    {input: update, after: changed}, {input: restart, after: changed},
    {input: {...restart, seen: 2}, after: taken}, {input: {...a, seen: 3}, after: taken},
    {input: b, after: both}, {input: update, after: {...both, vA: 4}}]
  assert.equal(conformTrace(model, observed, {strict: true, laws: [...laws, ...stepLaws]}).ok, true)
  for (const [mode, events] of [['run', [a, restart]], ['global', [a, b]], ['stale', [update, a]]]) {
    const broken = claims(mode), trace = events.map(input => ({input}))
    assert.equal(proveSteps(broken, laws, stepLaws, {from: 'any'}).stuck, 'sat', mode)
    const {failure} = conformTrace(broken, trace, {laws: [exact]})
    assert.equal(failure.law, exact.name, mode)
    assert.equal(failure.step, 2, mode)
    assert.equal(conformTrace(model, trace, {laws: [...laws, ...stepLaws]}).ok, true, mode)
  }
})

// One acknowledged claim. Epoch 0 denotes its exact version; any later change
// invalidates that ticket, even when the owner is unchanged. Admission is an
// atomic host step, not a claim that Mesh and a remote service share a lock.
test('Fabric dispatch: invalidation after inspection fences the old claim', () => {
  function gate(mode) {
    return rule(mode).inputs({event: oneOf('inspect', 'invalidate', 'submit'), sameOwner: bool})
      .state({epoch: 0, inspected: bool.from(false), starts: 0})
      .step(s => {
        const fresh = mode === 'stale' ? yes : s.epoch.eq(0)
        const owner = mode === 'unchecked' ? yes : s.sameOwner
        const admit = s.event.is('submit').and(s.inspected, fresh, owner, s.starts.eq(0))
        return {
          epoch: when(s.event.is('invalidate'), s.epoch.plus(1), s.epoch),
          inspected: s.inspected.or(s.event.is('inspect').and(s.epoch.eq(0))),
          starts: when(admit, s.starts.plus(1), s.starts),
        }
      })
  }
  const model = gate('conditional')
  const once = model.law('one start per claim', s => s.starts.atMost(1))
  const history = model.stepLaw('inspection does not erase invalidation', (s, t) =>
    t.epoch.eq(when(s.event.is('invalidate'), s.epoch.plus(1), s.epoch)).and(
      t.inspected.iff(s.inspected.or(s.event.is('inspect').and(s.epoch.eq(0))))))
  const exact = model.stepLaw('only the current owner and version may start', (s, t) =>
    t.starts.eq(when(s.event.is('submit').and(s.sameOwner, s.epoch.eq(0), s.inspected), 1, s.starts)))
  const laws = [once, history, exact]
  checked(proveSteps(model, [once], [history, exact], {from: 'any'}))
  const step = (event, sameOwner = true) => ({input: {event, sameOwner}})
  const inspect = step('inspect'), invalidate = step('invalidate'), submit = step('submit')
  const trace = [inspect, submit, submit]
  assert.equal(conformTrace(model, trace, {laws}).finalState.starts, 1)
  for (const [mode, events] of [['stale', [inspect, invalidate, submit]], ['unchecked', [inspect, step('submit', false)]]]) {
    assert.equal(conformTrace(model, events, {laws}).finalState.starts, 0)
    const {failure} = conformTrace(gate(mode), events, {laws})
    assert.equal(failure.law, exact.name)
    assert.equal(failure.step, events.length)
  }
})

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
  const hidden = worker.stepLaw('same trigger inside then', (s, next) => s.starts.eq(2).implies(next.starts.eq(99)))
  checked(proveSteps(worker, [once], [impossible, hidden], {from: 'any'}))
  const audit = auditRule(worker, [once], {stepLaws: [delivered, lost, impossible, hidden]})
  assert.deepEqual(audit.vacuousStepLaws.map(l => l.name), ['unreachable'])
  const {upper} = boundsOf(worker, s => s.starts, {direction: 'upper', maxConst: 2})
  checked(upper)
  assert.ok(upper.tight)
  assert.equal(upper.tightWitness.value, 1)
})

test('shipping history must survive intermediate states, repeated resets and restore', () => {
  function order(mode, loadedHistory = false) {
    const denyAfterReset = mode === 'deny-after-reset'
    return rule('order').inputs({op: oneOf('ship', 'reset', 'refund')})
      .state({status: oneOf('paid', 'shipped', 'refunded').from('paid'), everShipped: bool.from(loadedHistory),
        ...(denyAfterReset ? {resetSeen: bool.from(false)} : {})})
      .step(({op, status, everShipped, resetSeen}) => {
        const ship = status.is('paid').and(op.is('ship'))
        const reset = status.is('shipped').and(op.is('reset'))
        const refund = status.is('paid').and(op.is('refund'), mode === 'ignore' ? yes : everShipped.not(),
          denyAfterReset ? resetSeen.not() : yes)
        const clear = status.is('paid').and(op.is('reset'))
        return {
          status: when(ship, 'shipped', when(reset, 'paid', when(refund, 'refunded', status))),
          everShipped: everShipped.or(ship).and(mode === 'clear-on-reset' ? clear.not() : yes),
          ...(denyAfterReset ? {resetSeen: resetSeen.or(op.is('reset'))} : {}),
        }
      })
  }
  const good = order('keep'), forgetful = order('ignore'), clears = order('clear-on-reset')
  const immediate = good.stepLaw('not the next step', (_, next) => next.status.ne('refunded'),
    s => s.status.is('shipped'))
  const history = good.law('no refund after shipping', s => s.everShipped.implies(s.status.ne('refunded')))
  // Derive the event from the contract, not from the candidate's history bit.
  const remember = good.stepLaw('retain shipping history', (s, next) =>
    next.everShipped.iff(s.everShipped.or(s.status.is('paid').and(s.op.is('ship')))))
  const allowRefund = good.stepLaw('refund an unshipped paid order', (_, next) => next.status.is('refunded'),
    s => s.status.is('paid').and(s.everShipped.not(), s.op.is('refund')))
  const steps = [immediate, remember, allowRefund]
  checked(proveSteps(forgetful, [], [immediate], {from: 'any'}))
  checked(proveSteps(good, [history], steps, {from: 'any'}))
  assert.equal(proveRule(forgetful, [history]).stuck, 'sat')
  const trace = ['ship', 'reset', 'refund'].map(op => ({input: {op}}))
  const options = {laws: [immediate, history]}
  const valid = conformTrace(good, trace, options)
  assert.equal(valid.ok, true)
  assert.equal(valid.finalState.status, 'paid')
  const {failure} = conformTrace(forgetful, trace, options)
  assert.equal(failure.law, history.name)
  assert.equal(failure.step, 3)

  // Clearing on a redundant reset defeats both old laws and the original example.
  checked(proveSteps(clears, [history], [immediate], {from: 'any'}))
  assert.equal(conformTrace(clears, trace, options).finalState.status, 'paid')
  const longer = ['ship', 'reset', 'reset', 'refund'].map(op => ({input: {op}}))
  const escaped = conformTrace(clears, longer, options)
  assert.equal(escaped.ok, true)
  assert.equal(escaped.finalState.status, 'refunded')
  assert.equal(proveSteps(clears, [history], [immediate, remember], {from: 'any'}).stuck, 'sat')
  const strict = {strict: true, laws: [history, ...steps]}
  const lost = conformTrace(clears, longer, strict).failure
  assert.equal(lost.law, remember.name)
  assert.equal(lost.step, 3)
  const start = {init: {status: 'paid', everShipped: false}}
  const protectedRun = [start, ...longer.map((event, i) => ({
    ...event, after: {status: i === 0 ? 'shipped' : 'paid', everShipped: true},
  }))]
  assert.equal(conformTrace(good, protectedRun, strict).ok, true)
  const allowed = [start, {input: {op: 'refund'}, after: {status: 'refunded', everShipped: false}}]
  assert.equal(conformTrace(good, allowed, strict).ok, true)

  // The safety laws and a fresh refund alone miss a refusal after a harmless reset.
  const denies = order('deny-after-reset')
  checked(proveSteps(denies, [history], [immediate, remember], {from: 'any'}))
  assert.equal(conformTrace(denies, [{input: {op: 'refund'}}]).finalState.status, 'refunded')
  assert.equal(proveSteps(denies, [history], steps, {from: 'any'}).stuck, 'sat')
  const reset = {input: {op: 'reset'}, after: start.init}
  assert.equal(conformTrace(good, [start, reset, allowed[1]], strict).ok, true)
  const denied = conformTrace(denies, [{input: reset.input}, {input: allowed[1].input}], {laws: strict.laws})
  assert.equal(denied.failure.law, allowRefund.name)
  assert.equal(denied.failure.step, 2)

  // Two paid orders, but only the fresh one may refund. The header checks rather than sets state.
  const saved = conformTrace(good, protectedRun.slice(0, 3), strict).finalState
  const restored = order('keep', saved.everShipped)
  const shipped = {status: 'paid', everShipped: true}
  const resume = [{init: shipped}, {input: {op: 'refund'}, after: shipped}]
  assert.equal(conformTrace(restored, resume, strict).ok, true)
  assert.equal(conformTrace(good, resume, strict).failure.kind, 'init') // lost history on restore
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
  // Separate simulated service log: identical counters can hide a second creation.
  function matchesRetry(events, creations) {
    return events.length === 2 && events.every(e => e.input.delivered && e.after?.starts !== undefined)
      && conformTrace(worker, events, {strict: true, laws: [once, delivered]}).ok
      && creations?.length === 1 && creations[0] === 1
  }
  assert.ok(matchesRetry([observed, observed], [1]))
  assert.ok(!matchesRetry([], [1]))
  assert.ok(!matchesRetry([{input}, {input}], [1]))
  assert.ok(!matchesRetry([observed, {input, after: {starts: 2}}], [1]))
  for (const log of [undefined, [], [2], [1, 2]]) assert.ok(!matchesRetry([observed, observed], log))
})

// One required check, one commit, no pending effects. The examiner supplies
// immutable identities for the working inputs and the contract (including the
// assertion). A pass means a verified assertion, not a successful process exit.
// This models eligibility to reuse a receipt, not authority or its provenance.
test('engineering: resume only a matching pass, even without a new commit', () => {
  function evidence(mode) {
    return rule(mode).inputs({event: oneOf('pass', 'miss', 'resume'), tree: nat, check: nat, known: bool})
      .state({tested: 0, pinned: 0, valid: bool.from(false), reuse: bool.from(false)})
      .step(s => {
        const resume = s.event.is('resume')
        const sameTree = mode === 'head-only' ? yes : s.tree.eq(s.tested)
        const sameCheck = mode === 'ignore-check' ? yes : s.check.eq(s.pinned)
        return {
          tested: when(resume, s.tested, s.tree), pinned: when(resume, s.pinned, s.check),
          valid: when(resume, s.valid, s.known.and(s.event.is('pass'))),
          reuse: mode === 'discard' ? no : resume.and(s.valid, s.known, sameTree, sameCheck),
        }
      })
  }
  const model = evidence('matched')
  const record = model.stepLaw('replace the receipt on each observation', (s, t) =>
    t.tested.eq(s.tree).and(t.pinned.eq(s.check), t.valid.iff(s.known.and(s.event.is('pass'))), t.reuse.not()),
    s => s.event.is('resume').not())
  const resume = model.stepLaw('reuse exactly the current verified pass', (s, t) =>
    t.tested.eq(s.tested).and(t.pinned.eq(s.pinned), t.valid.iff(s.valid),
      t.reuse.iff(s.valid.and(s.known, s.tested.eq(s.tree), s.pinned.eq(s.check)))), s => s.event.is('resume'))
  const laws = [record, resume]
  checked(proveSteps(model, [], laws, {from: 'any'}))
  const pass = {input: {event: 'pass', tree: 1, check: 2, known: true}}
  const inspect = changes => ({input: {...pass.input, event: 'resume', ...changes}})
  for (const [mode, change, expected] of [['head-only', {tree: 3}, false], ['ignore-check', {check: 4}, false],
                                        ['discard', {}, true]]) {
    const trace = [pass, inspect(change)]
    assert.equal(conformTrace(model, trace, {laws}).finalState.reuse, expected)
    const {failure} = conformTrace(evidence(mode), trace, {laws})
    assert.equal(failure.step, 2)
    assert.equal(failure.law, resume.name)
  }
  for (const trace of [[inspect({})], [pass, inspect({known: false})],
                       [pass, {input: {...pass.input, event: 'miss'}}, inspect({})]]) {
    assert.equal(conformTrace(model, trace, {laws}).finalState.reuse, false)
  }
})

test('latest response wins: reject stale replacement and dropping both responses', () => {
  // Model request IDs, not a browser. Observe the visible ID after each completion.
  function search(mode) {
    return rule(mode).inputs({start: bool, id: nat}).state({latest: 0, visible: 0})
      .step(({start, id, latest, visible}) => {
        const accept = mode === 'drop' ? no : mode === 'all' ? yes : id.eq(latest)
        return {latest: when(start, id, latest), visible: when(start.not().and(accept), id, visible)}
      })
  }
  const good = search('latest')
  const remember = good.stepLaw('track requests', (s, next) => next.latest.eq(when(s.start, s.id, s.latest)))
  const show = good.stepLaw('show latest', (s, next) => next.visible.eq(s.id),
    s => s.start.not().and(s.id.eq(s.latest)))
  const keep = good.stepLaw('do not overwrite', (s, next) => next.visible.eq(s.visible),
    s => s.start.or(s.id.eq(s.latest).not()))
  const laws = [remember, show, keep]
  checked(proveSteps(good, [], laws, {from: 'any'}))
  const start = id => ({input: {start: true, id}, after: {latest: id, visible: 0}})
  const finish = (id, visible) => ({input: {start: false, id}, after: {latest: 2, visible}})
  const late = [start(1), start(2), finish(2, 2), finish(1, 2)]
  const ordered = [start(1), start(2), finish(1, 0), finish(2, 2)]
  for (const trace of [late, ordered]) assert.equal(conformTrace(good, trace, {strict: true, laws}).ok, true)
  for (const [mode, law, step] of [['drop', show, 3], ['all', keep, 4]]) {
    const {failure} = conformTrace(search(mode), late, {laws})
    assert.equal(failure.law, law.name)
    assert.equal(failure.step, step)
  }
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
  // Neither implication specifies an idle live event, or requires a live grant to persist.
  const exact = current.stepLaw('write exactly on live request', ({live, cancel, request, writes}, next) =>
    next.writes.eq(when(live.and(request, cancel.not()), writes.plus(1), writes)))
  const retain = current.stepLaw('live until revoked', ({live, cancel}, next) =>
    next.live.iff(live.and(cancel.not())))
  const laws = [stop, allow, exact, retain]
  checked(proveSteps(current, [], laws, {from: 'any'}))
  const idle = [{input: {cancel: false, request: false}}]
  const phantom = current.step(({live, cancel, writes}) => ({
    live: live.and(cancel.not()), writes: when(live.and(cancel.not()), writes.plus(1), writes),
  }))
  const expires = current.step(({allow, writes}) => ({live: allow, writes: when(allow, writes.plus(1), writes)}))
  // Identical decision flags do not imply identical writes.
  assert.equal(diffRules(current, phantom, {compare: 'allow'}).relation, 'equivalent')
  for (const [broken, missing] of [[phantom, exact], [expires, retain]]) {
    checked(proveSteps(broken, [], [stop, allow], {from: 'any'}))
    assert.equal(proveSteps(broken, [], laws, {from: 'any'}).stuck, 'sat')
    const {failure} = conformTrace(broken, idle, {laws})
    assert.equal(failure.law, missing.name)
    assert.equal(failure.step, 1)
  }
  const diff = diffRules(current, old, {compare: 'allow'})
  assert.equal(diff.relation, 'strictly_looser')
  assert.ok(diff.newlyAllowed.witness.trace.length >= 2)
  checked(diff.newlyDenied)
  const retry = [{input: {cancel: false, request: true}}, {input: {cancel: true, request: false}},
    {input: {cancel: false, request: true}}]
  const valid = conformTrace(current, [...idle, ...retry], {laws})
  assert.equal(valid.ok, true)
  assert.equal(valid.finalState.writes, 1)
  const {failure} = conformTrace(old, retry, {laws})
  assert.equal(failure.law, stop.name)
  assert.equal(failure.step, 3)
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
  const candidate = meter('synthesizeGuard',draft.synthesizeGuard.bind(draft))('admit', [cap], {reads: ['spent', 'cost', 'cap']})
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
  // Even from 'any', excluding unaffordable requests makes the unconditional debit prove.
  const restricted = draft.assume(affordable)
  checked(proveSteps(restricted, [cap], steps, {from: 'any'}))
  const excluded = conformTrace(restricted, trace, options).failure
  assert.equal(excluded.kind, 'disallowed')
  assert.equal(excluded.step, 2)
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
