import { hasText } from './text.mjs';

// Only a local execution can mint a receipt. The host keeps the object, not a
// serialized copy, and owns the original plan and rule definitions.
const verified = new WeakMap();
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);

function validWitness(method, w) {
  return w === undefined || (method === 'proveLeadsTo' && record(w) &&
    Object.keys(w).every(k => ['params', 'key', 'trace'].includes(k)) &&
    (w.params === undefined || record(w.params)) &&
    (w.key === undefined || (Number.isSafeInteger(w.key) && w.key >= 0)) &&
    (w.trace === undefined || (Array.isArray(w.trace) && [...w.trace].every(record))));
}

function validStatement(method, subject, [machine, laws, step, then]) {
  if (machine?.name !== subject || !record(machine.step)) return false;
  if (method === 'proveDecision')
    return hasText(laws?.name) && Array.isArray(laws.hyps) && Array.isArray(step) && record(then);
  if (!Array.isArray(laws) || !laws.every(l => record(l?.holds))) return false;
  let goals;
  if (method === 'proveRule') goals = laws;
  else if (method === 'proveSteps' && Array.isArray(step) && step.length && step.every(l => record(l?.then)))
    goals = [...laws, ...step];
  else if (method === 'proveLeadsTo' && record(step?.from) && record(step.to))
    goals = [...laws, step];
  else return false;
  return goals.length > 0 && goals.every(g => hasText(g.name)) && new Set(goals.map(g => g.name)).size === goals.length;
}

// Validate the public plan before any host callbacks. Matching against compiled
// rules still happens separately, when the host requests an actual proof.
export function validProofs(proofs) {
  if (!Array.isArray(proofs) || !proofs.length) return false;
  const ids = new Set(), statements = new Set();
  try {
    for (const { id, subject, method, statement, witness } of proofs) {
      if (![id, subject, statement].every(hasText) || ids.has(id) || statements.has(statement) ||
          !validWitness(method, witness) || !validStatement(method, subject, JSON.parse(statement))) return false;
      ids.add(id);
      statements.add(statement);
    }
    return true;
  } catch { return false; }
}

export function proofSpec({ id, method, args, witness }) {
  if (!Array.isArray(args)) throw Error('Expected GDP arguments');
  const [rule] = args;
  const decision = method === 'proveDecision';
  const subject = decision ? rule.rule.name : rule.name;
  // Include compiled predicates and premises, not merely a user-selected law name.
  const statement = JSON.stringify(decision ? [rule.rule.machine, rule.goal, rule.given, rule.then,
    rule.steps && [rule.steps.rule.machine, rule.steps.law], ...args.slice(1)]
    : [rule.machine, ...args.slice(1)], (_, v) => {
      if (typeof v === 'function' || typeof v === 'bigint' || typeof v === 'number' && !Number.isFinite(v))
        throw Error('GDP obligations must be serializable');
      return v;
    });
  const spec = { id, method, subject, statement };
  if (witness !== undefined) spec.witness = witness;
  if (!validProofs([spec])) throw Error('Invalid GDP obligation');
  return spec;
}

// Exercise a pending obligation in the actual GDP model. Replaying raw inputs
// from init rejects impossible states and respects the rule's step assumptions.
async function reachesTrigger(sdk, load, [rule, laws, goal], { params = {}, trace = [], key = 0 } = {}) {
  const { evalC } = await load('gdp-wired/machine');
  const r = sdk.keyed(rule, goal).withSumsOf(laws, goal);
  const values = goal.forall ? { ...params, [goal.forall]: key } : params;
  const machine = r.machine, ps = r.encodeParams(values), runner = r.interpreter();
  let state = runner.init(ps);
  if (machine.pre && !evalC(machine.pre, ps, state, machine)) return false;
  for (const input of trace) state = runner.step(ps, state, r.encodeInput(input, values));
  return evalC(goal.from, ps, state, machine) === true && evalC(goal.to, ps, state, machine) === false;
}

export function proofMatches(receipt, pin) {
  return typeof pin === 'string' && verified.get(receipt) === pin;
}

export async function runProofs(pin, jobs) {
  const executions = [];
  const hold = reason => ({ status: 'HOLD', reason, telemetry: { runs: executions.length, executions } });
  try {
    const plan = JSON.parse(pin);
    if (JSON.stringify(plan) !== pin || !Array.isArray(jobs) || plan?.engineering !== true ||
        !validProofs(plan.proofs) || jobs.length !== plan.proofs.length ||
        ![plan.operation, plan.contract, plan.revision].every(hasText)) return hold('Invalid GDP plan');
    jobs = Array.from(jobs, ({ id, method, args, witness }) => ({ id, method, args: [...args], witness }));
    // Resolve only when the trusted host requests a run, from its project.
    const cwd = process.cwd();
    const { createRequire } = await import('node:module');
    const { pathToFileURL } = await import('node:url');
    const project = createRequire(cwd + '/package.json');
    const pkg = project('gdp-wired/package.json');
    if (pkg.name !== 'gdp-wired' || !/^0\.75\.\d+$/.test(pkg.version)) return hold('Unexpected GDP package');
    const load = name => import(pathToFileURL(project.resolve(name)).href);
    const sdk = await load('gdp-wired');
    for (const [i, job] of jobs.entries()) {
      const { id, method, args } = job;
      const spec = proofSpec(job);
      if (typeof sdk[method] !== 'function' || JSON.stringify(spec) !== JSON.stringify(plan.proofs[i]))
        return hold('GDP subject, method or laws changed');
      if (method === 'proveLeadsTo' && !await reachesTrigger(sdk, load, args, plan.proofs[i].witness))
        return hold('No reachable pending GDP trigger');
      const [rule, laws, steps] = args;
      const audit = method === 'proveDecision'
        ? sdk.auditRule(rule.steps?.rule ?? rule.rule, [], {
            stepLaws: [rule.steps?.law ?? { name: rule.name, when: rule.given, then: rule.then }],
          })
        : sdk.auditRule(rule, laws, { stepLaws: method === 'proveSteps' ? steps : [] });
      if (audit.preUnsatisfiable || audit.assumeUnsatisfiable || audit.vacuousStepLaws.length)
        return hold('Unreachable GDP premise');
      const run = { id: crypto.randomUUID(), proof: id, method, version: pkg.version, backend: 'unknown', outcome: 'failed' };
      executions.push(run);
      const v = sdk[method](...args);
      if (v?.checked !== true || v.proven !== true || v.assumes || v.stuck ||
          (v.translation !== undefined && v.translation !== 'exhaustive')) {
        run.outcome = 'unproved';
        return hold('GDP proof incomplete or refuted');
      }
      run.outcome = 'proved';
    }
    // Rule definitions can close over changing values. Reject drift across the run.
    if (executions.length !== plan.proofs.length ||
        JSON.stringify(jobs.map(proofSpec)) !== JSON.stringify(plan.proofs))
      return hold('Incomplete or changed GDP obligations');
    const receipt = Object.freeze({ status: 'PROVEN', telemetry: Object.freeze({
      runs: executions.length, executions: Object.freeze(executions.map(Object.freeze)),
    }) });
    verified.set(receipt, pin);
    return receipt;
  } catch {
    return hold('GDP binding, obligation or execution failed');
  }
}
