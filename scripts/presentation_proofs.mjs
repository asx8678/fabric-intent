// Formal laws for visual plans, dynamic workflow diagrams and structured findings.
// Separate from pinned scripts/fi_proofs.mjs so v5.0.0 coverage hashes stay intact.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {rule, bool, nat, oneOf, when, no, yes, proveSteps} from 'gdp-wired'
import {noninterference, proveTwoRuns} from 'gdp-wired/relational'
import {conformTrace} from 'gdp-wired/trace'

const off = bool.from(false), on = bool.from(true)
const digest = x => createHash('sha256').update(JSON.stringify(x)).digest('hex')
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.resolve('gdp-wired'))))
assert.equal(pkg.name, 'gdp-wired')
assert.equal(pkg.version, '0.75.0')
const revision = digest([readFileSync(new URL(import.meta.url), 'utf8'), pkg.version])
const event = (...events) => ({event: oneOf(...events)})

// 1. Exact/strict format contracts suppress diagrams, preambles and footers.
function strictFormat(bad) {
  const r = rule('StrictFormat')
    .inputs({strict: bool, dynamic: bool, wantWorkflow: bool, solver: bool})
    .state({diagram: off, preamble: off, footer: off})
    .step(s => ({
      diagram: bad ? s.dynamic.or(s.wantWorkflow) : s.strict.not().and(s.dynamic.or(s.wantWorkflow)),
      preamble: s.strict.not().and(s.dynamic),
      footer: s.strict.not().and(s.solver),
    }))
  return [r, [], [
    r.stepLaw('P1 strict contract forbids decoration', (s, t) =>
      s.strict.implies(t.diagram.not().and(t.preamble.not(), t.footer.not()))),
    r.stepLaw('P1 dynamic workflow shown when format permits', (s, t) =>
      s.strict.not().and(s.dynamic.or(s.wantWorkflow)).implies(t.diagram)),
  ]]
}

// 2. Showing a plan, diagram or route explanation never grants consent or starts work.
function nonAuthority(bad) {
  const r = rule('NonAuthority')
    .inputs(event('showPlan', 'showDiagram', 'explainRoute', 'userApprove', 'revoke', 'startWork'))
    .state({granted: off, started: 0})
    .step(s => {
      const grantEvent = bad ? s.event.is('userApprove').or(s.event.is('showDiagram')) : s.event.is('userApprove')
      const live = grantEvent.or(s.granted.and(s.event.is('revoke').not()))
      const run = s.event.is('startWork').and(s.granted, s.started.eq(0))
      return {granted: live, started: when(run, 1, s.started)}
    })
  return [r, [r.law('P2 at most one start', s => s.started.atMost(1))], [
    r.stepLaw('P2 display never grants consent', (s, t) =>
      s.event.is('showPlan').or(s.event.is('showDiagram'), s.event.is('explainRoute'))
        .implies(t.granted.iff(s.granted).and(t.started.eq(s.started)))),
    r.stepLaw('P2 start requires prior grant', (s, t) =>
      t.started.gt(s.started).implies(s.granted.and(s.event.is('startWork')))),
  ]]
}

// 3. AND joins require all branches; OR joins never bypass denied or mandatory routes.
function joinRules(bad) {
  const r = rule('JoinRules')
    .inputs({aOk: bool, bOk: bool, altOk: bool, bDenied: bool, bMandatory: bool, isOr: bool})
    .state({joined: off})
    .step(s => {
      const andPass = bad ? s.aOk.or(s.bOk) : s.aOk.and(s.bOk)
      const orPass = s.bOk.or(s.altOk.and(s.bDenied.not(), s.bMandatory.not()))
      return {joined: when(s.isOr, orPass, andPass)}
    })
  return [r, [], [
    r.stepLaw('P3 AND requires all branches', (s, t) =>
      s.isOr.not().implies(t.joined.iff(s.aOk.and(s.bOk)))),
    r.stepLaw('P3 OR forbids bypassing denied or mandatory route', (s, t) =>
      s.isOr.and(s.bOk.not(), s.bDenied.or(s.bMandatory)).implies(t.joined.not())),
  ]]
}

// 4. In-scope adaptation keeps Plan N; scope expansion revises Plan N+1 and pauses affected branch
// while preserving independently authorized work.
function scopePlan(bad) {
  const r = rule('ScopePlan')
    .inputs(event('adaptInScope', 'expandScope', 'approveRevised', 'runAffected', 'runIndependent'))
    .state({plan: 1, affectedAllowed: on, independentAllowed: on, affectedRuns: 0, independentRuns: 0})
    .step(s => {
      const expand = s.event.is('expandScope')
      const approve = s.event.is('approveRevised')
      const nextPlan = when(expand, s.plan.plus(1), s.plan)
      const nextAff = when(expand, bad ? yes : no, when(approve, yes, s.affectedAllowed))
      const runAff = s.event.is('runAffected').and(s.affectedAllowed)
      const runInd = s.event.is('runIndependent').and(s.independentAllowed)
      return {
        plan: nextPlan,
        affectedAllowed: nextAff,
        independentAllowed: s.independentAllowed,
        affectedRuns: when(runAff, s.affectedRuns.plus(1), s.affectedRuns),
        independentRuns: when(runInd, s.independentRuns.plus(1), s.independentRuns),
      }
    })
  return [r, [r.law('P4 plan number positive', s => s.plan.atLeast(1))], [
    r.stepLaw('P4 in-scope keeps plan number', (s, t) =>
      s.event.is('adaptInScope').implies(t.plan.eq(s.plan).and(t.affectedAllowed.iff(s.affectedAllowed)))),
    r.stepLaw('P4 scope expansion increments plan and pauses affected branch', (s, t) =>
      s.event.is('expandScope').implies(t.plan.eq(s.plan.plus(1)).and(t.affectedAllowed.not(), t.independentAllowed.iff(s.independentAllowed)))),
    r.stepLaw('P4 affected work needs live grant', (s, t) =>
      t.affectedRuns.gt(s.affectedRuns).implies(s.affectedAllowed)),
  ]]
}

// 5. Interruption / lost reply forbids automatic retry or rollback without authority + safety evidence.
function interruption(bad) {
  const r = rule('Interruption')
    .inputs({...event('dispatch', 'replyLost', 'reconcileAbsent', 'retry', 'rollback'),
      liveAuth: bool, rollbackGrant: bool, safeRollback: bool})
    .state({uncertain: off, attempts: 0, rollbacks: 0})
    .step(s => {
      const canRetry = s.event.is('retry').and(s.liveAuth, bad ? yes : s.uncertain.not())
      const canRollback = s.event.is('rollback').and(s.liveAuth, s.rollbackGrant, s.safeRollback)
      const nextUncertain = s.event.is('dispatch').or(s.event.is('replyLost'), canRetry)
        .or(s.uncertain.and(s.event.is('reconcileAbsent').not()))
      return {
        uncertain: nextUncertain,
        attempts: when(s.event.is('dispatch').or(canRetry), s.attempts.plus(1), s.attempts),
        rollbacks: when(canRollback, s.rollbacks.plus(1), s.rollbacks),
      }
    })
  return [r, [], [
    r.stepLaw('P5 no retry while effect uncertain', (s, t) =>
      s.event.is('retry').and(s.uncertain).implies(t.attempts.eq(s.attempts))),
    r.stepLaw('P5 rollback requires separate grant and safety', (s, t) =>
      t.rollbacks.gt(s.rollbacks).implies(s.liveAuth.and(s.rollbackGrant, s.safeRollback))),
  ]]
}

// 6. Verdict honesty & execution-only accounting (independent of diagram node counts).
function verdictHonesty(bad) {
  const r = rule('VerdictHonesty')
    .inputs({proofReq: bool, proofOk: bool, consumerOk: bool, failed: bool,
      execRun: bool, cached: bool, blocked: bool, diagramNode: bool})
    .state({accept: off, revise: off, hold: off, runs: 0})
    .step(s => {
      const canAccept = s.failed.not().and(s.consumerOk, s.proofReq.implies(s.proofOk))
      const isRevise = s.failed
      const isHold = s.failed.not().and(canAccept.not())
      const countInc = bad
        ? s.execRun.or(s.diagramNode).and(s.cached.not(), s.blocked.not())
        : s.execRun.and(s.cached.not(), s.blocked.not())
      return {
        accept: canAccept,
        revise: isRevise,
        hold: isHold,
        runs: when(countInc, s.runs.plus(1), s.runs),
      }
    })
  return [r, [], [
    r.stepLaw('P6 missing proof or unobserved consumer cannot ACCEPT', (s, t) =>
      t.accept.implies(s.failed.not().and(s.consumerOk, s.proofReq.implies(s.proofOk)))),
    r.stepLaw('P6 confirmed failure stays REVISE', (s, t) => t.revise.iff(s.failed)),
    r.stepLaw('P6 runs count actual non-cached non-blocked executions only', (s, t) =>
      t.runs.eq(when(s.execRun.and(s.cached.not(), s.blocked.not()), s.runs.plus(1), s.runs))),
  ]]
}

// 7. Public diagram output is noninterferent with secret input channel.
function publicIsolation(bad) {
  const r = rule('PublicIsolation')
    .inputs({publicStep: bool, secretToken: bool})
    .state({rendered: 0})
    .step(s => ({
      rendered: when(s.publicStep, bad ? when(s.secretToken, 2, 1) : 1, s.rendered),
    }))
  return r
}

export const presentationFamilies = {
  strictFormat: 2,
  nonAuthority: 3,
  joinRules: 2,
  scopePlan: 4,
  interruption: 2,
  verdictHonesty: 3,
  publicIsolation: 1,
}

export function runPresentationProofs() {
  const rows = []
  const stepFns = {strictFormat, nonAuthority, joinRules, scopePlan, interruption, verdictHonesty}
  for (const [subject, fn] of Object.entries(stepFns)) {
    for (const broken of [false, true]) {
      const [r, laws, stepLaws] = fn(broken)
      const v = proveSteps(r, laws, stepLaws, {from: 'any'})
      const names = [...laws, ...stepLaws].map(l => l.name)
      rows.push({
        subject,
        broken,
        method: 'proveSteps',
        names,
        proven: v.proven,
        checked: v.checked,
        stuck: v.stuck,
        backend: 'CPU',
        revision,
        statement: digest([revision, subject, names, 'any', broken]),
      })
    }
  }
  for (const broken of [false, true]) {
    const r = publicIsolation(broken)
    const v = proveTwoRuns(noninterference(r, {secret: ['secretToken'], visible: ['rendered']}))
    const names = ['P7 secret channel cannot alter public diagram']
    if (broken) {
      assert.equal(v.proven, false)
      assert(v.run.trace.some(s => s.a_secretToken !== s.b_secretToken))
    } else {
      assert.equal(v.proven, true)
      assert.equal(v.checked, true)
      assert.equal(conformTrace(r, [{input: {publicStep: 1, secretToken: 0}, after: {rendered: 1}}], {strict: true}).ok, true)
    }
    rows.push({
      subject: 'publicIsolation',
      broken,
      method: 'proveTwoRuns',
      names,
      proven: v.proven,
      checked: v.checked ?? false,
      stuck: broken ? 'sat' : undefined,
      backend: 'CPU',
      revision,
      statement: digest([revision, 'publicIsolation', names, 'any', broken]),
    })
  }
  return rows
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const row of runPresentationProofs()) console.log(JSON.stringify(row))
}
