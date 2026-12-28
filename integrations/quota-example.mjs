// Example host verifier for a data-only quota policy. Never accept a different project with these laws.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { min, nat, proveSteps, rule, when } from 'gdp-wired'

const { overflow } = JSON.parse(readFileSync('quota.json', 'utf8'))
assert.ok(overflow === 'reject' || overflow === 'clamp')

// The real consumer in this fixture tracks free units. The independent model tracks used units.
function usage(mode, capacity, requests) {
  let free = capacity
  return requests.map(amount => {
    if (amount <= free) free -= amount
    else if (mode === 'clamp') free = 0
    return capacity - free
  })
}

let cpu = 0
function verify(mode) {
  const quota = rule('quota').params({limit: nat}).state({used: 0}).inputs({cost: nat})
    .step(({used, cost, limit}) => {
      const next = used.plus(cost)
      return {used: mode === 'clamp' ? min(next, limit) : when(next.atMost(limit), next, used)}
    })
  const bound = quota.law('capacity', ({used, limit}) => used.atMost(limit))
  const reject = quota.stepLaw('reject preserves usage', ({used}, after) => after.used.eq(used),
    ({used, cost, limit}) => cost.plus(used).gt(limit))
  const fit = quota.stepLaw('exact charge', ({used, cost}, after) => after.used.eq(used.plus(cost)),
    ({used, cost, limit}) => cost.plus(used).atMost(limit))
  cpu++ // Synchronous proveSteps uses the CPU.
  return proveSteps(quota, [bound], [reject, fit])
}

// Require a real counterexample for the faulty alternative.
const negative = verify('clamp')
assert.equal(negative.proven, false)
assert.match(negative.goal, /reject preserves usage/)
const {params: {limit}, trace} = negative.run
const costs = trace.map(row => row.cost)
assert.notDeepEqual(usage('clamp', limit, costs), usage('reject', limit, costs))

const verdict = overflow === 'clamp' ? negative : verify(overflow)
if (verdict.proven !== true || verdict.checked !== true) {
  process.exitCode = 1
} else {
  assert.deepEqual(usage(overflow, 5, [4, 2, 1]), [4, 4, 5])
  assert.deepEqual(usage(overflow, 5, [4, 1]), [4, 5])
}
console.log(JSON.stringify({overflow, verdict, cpu, gpu: 0}))
