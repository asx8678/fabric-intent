import { hasText } from './text.mjs';

// Only a local execution can mint a receipt. The host keeps the object, not a
// serialized copy, and owns the original plan and rule definitions.
const verified = new WeakMap();
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const list = x => Array.isArray(x) ? x : [x];
const guards = law => law.when === undefined ? [] : list(law.when);
const ruleOrSteps = method => method === 'proveRule' || method === 'proveSteps';
// Number of compiled components before optional solver settings.
const declarationLength = method => method === 'proveDecision' ? 5 : method === 'proveRule' ? 2 : 3;

// Witnesses and ground truth cross the plan's JSON boundary. Inspect descriptors
// first: accessors, sparse arrays and conversion hooks must not rewrite a pin.
export function lossless(value, active = new Set()) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return true;
  if (typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0) &&
    (!Number.isInteger(value) || Number.isSafeInteger(value));
  if (typeof value !== 'object' || active.has(value)) return false;
  const array = Array.isArray(value), proto = Object.getPrototypeOf(value);
  if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) return false;
  const keys = Reflect.ownKeys(value);
  if (array && keys.length !== value.length + 1) return false;
  active.add(value);
  for (const key of keys) {
    if (array && key === 'length') continue;
    if (typeof key !== 'string' || (array && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= value.length))) return false;
    const data = Object.getOwnPropertyDescriptor(value, key);
    if (!data.enumerable || !Object.hasOwn(data, 'value') || !lossless(data.value, active)) return false;
  }
  active.delete(value);
  return true;
}

function validWitness(method, w) {
  return w === undefined || (['proveSteps', 'proveLeadsTo'].includes(method) && record(w) && lossless(w) &&
    Object.keys(w).every(k => k === 'params' || k === 'trace' || (method === 'proveLeadsTo' && k === 'key')) &&
    (w.params === undefined || record(w.params)) &&
    (w.key === undefined || (Number.isSafeInteger(w.key) && w.key >= 0)) &&
    (w.trace === undefined || (Array.isArray(w.trace) && [...w.trace].every(record))));
}

// Structural checks only. Never evaluate predicates or compile helpers from a pin.
function term(e) {
  switch (e?.op) {
    case 'var': return hasText(e.name);
    case 'const': return Number.isSafeInteger(e.value);
    case 'add': case 'sub': case 'min': case 'max': case 'prod': case 'tup':
      return term(e.a) && term(e.b);
    case 'mul': case 'proj': return Number.isSafeInteger(e.k) && term(e.a);
    case 'get': return hasText(e.map) && term(e.key);
    case 'if': return condition(e.c) && term(e.then) && term(e.else);
    default: return false;
  }
}

function condition(c) {
  switch (c?.op) {
    case '<': case '<=': case '=': return term(c.a) && term(c.b);
    case 'flag': return hasText(c.name);
    case 'and': case 'or': return Array.isArray(c.xs) && c.xs.every(condition);
    case 'not': return condition(c.x);
    case 'all': return hasText(c.key) && condition(c.c) &&
      (c.keys === undefined || (Array.isArray(c.keys) && c.keys.every(hasText) &&
        new Set([c.key, ...c.keys]).size === c.keys.length + 1)) &&
      (c.witness === undefined || term(c.witness));
    default: return false;
  }
}

function optionalRecord(fields, valid) {
  return fields === undefined || (record(fields) && Object.values(fields).every(valid));
}

function mapUpdate(write) {
  return record(write) && term(write.value) &&
    (write.each === undefined ? term(write.key) : write.key === undefined && hasText(write.each));
}

function validMachine(machine, subject) {
  return machine?.name === subject && record(machine.step) && record(machine.state) &&
    [machine.params, machine.inputs].every(xs => Array.isArray(xs) && xs.every(hasText)) &&
    [machine.kindLaws, machine.facts].every(xs => xs === undefined || (Array.isArray(xs) &&
      xs.every(law => hasText(law?.name) && condition(law.holds)))) &&
    Object.values(machine.state).every(term) && optionalRecord(machine.step.state, term) &&
    optionalRecord(machine.maps, Number.isSafeInteger) && optionalRecord(machine.step.maps, mapUpdate) &&
    optionalRecord(machine.step.flags, condition) &&
    [machine.pre, machine.assume].every(c => c === undefined || condition(c));
}

function validStatement(method, subject, [machine, laws, step, then, decisionSteps]) {
  if (!validMachine(machine, subject)) return false;
  if (method === 'proveDecision')
    // A quantified decision also supplies a step machine used for the actual audit.
    return (decisionSteps == null || (Array.isArray(decisionSteps) && decisionSteps.length === 2 &&
        validStatement('proveSteps', subject, [decisionSteps[0], [], [decisionSteps[1]]]))) &&
      hasText(laws?.name) && Array.isArray(laws.hyps) && laws.hyps.length && laws.hyps.every(condition) &&
      Array.isArray(step) && step.every(condition) && condition(then);
  if (!Array.isArray(laws) || !laws.every(l => condition(l?.holds))) return false;
  let goals;
  if (method === 'proveRule') goals = laws;
  else if (method === 'proveSteps' && Array.isArray(step) && step.length &&
    step.every(l => condition(l?.then) && (l.steps === undefined ||
      Number.isInteger(l.steps) && l.steps >= 1 && l.steps <= 64) &&
      guards(l).length <= (l.steps ?? 1) && guards(l).every(condition)))
    goals = [...laws, ...step];
  else if (method === 'proveLeadsTo' && condition(step?.from) && condition(step.to) &&
    list(step.rank).every(term) && (record(step.request) || Array.isArray(step.helpful)))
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
      if (![id, subject, statement].every(hasText) || ids.has(id) || !validWitness(method, witness)) return false;
      const parts = JSON.parse(statement);
      if (!Array.isArray(parts) || !validStatement(method, subject, parts)) return false;
      // Compare coverage separately from the exact execution pin. Ignore only law labels
      // and search budgets. Machine, variable names, premises and domains still matter.
      const n = declarationLength(method);
      const anyState = ruleOrSteps(method) && parts[n]?.from === 'any';
      if (ruleOrSteps(method)) {
        for (let i = 1; i < n; i++) {
          parts[i] = parts[i].map(({ name, ...predicate }) => JSON.stringify(predicate));
          if (new Set(parts[i]).size !== parts[i].length) return false;
        }
      } else if (method === 'proveDecision') {
        const { name, ...goal } = parts[1];
        parts[1] = goal;
        // Quantified decisions also carry a compiled copy of the law.
        if (parts[4] != null) delete parts[4][1].name;
      } else if (method === 'proveLeadsTo') {
        parts[1] = parts[1].map(({ name, ...predicate }) => JSON.stringify(predicate));
        if (new Set(parts[1]).size !== parts[1].length) return false;
        const { name, ...step } = parts[2];
        parts[2] = step;
      }
      const key = JSON.stringify([method, ...parts.slice(0, n), anyState]);
      if (statements.has(key)) return false;
      ids.add(id);
      statements.add(key);
    }
    return true;
  } catch { return false; }
}

// Recompiling a rule may allocate fresh everyKey, map.each and forall names.
// Alpha-normalize only bound keys and their references in the serialized
// declaration. Never rewrite free variables, rule names or solver options.
function pinStatement(parts, method) {
  let quantified = false;
  const names = new Set();
  const raw = JSON.stringify(parts, (_, v) => {
    if (typeof v === 'function' || typeof v === 'bigint' || typeof v === 'number' && !Number.isFinite(v))
      throw Error('GDP obligations must be serializable');
    if (v?.op === 'all' || typeof v?.each === 'string' || typeof v?.forall === 'string') quantified = true;
    if (v?.op === 'var' && typeof v.name === 'string') names.add(v.name);
    return v;
  });
  if (!quantified) return raw;
  const data = JSON.parse(raw);
  const machines = method === 'proveDecision' ? [data[0], data[4]?.[0]] : [data[0]];
  const eachWrites = new Set(machines.flatMap(m => Object.values(m?.step?.maps ?? {})).filter(w => w?.each !== undefined));
  let prefix = '@bound:';
  while ([...names].some(name => name.startsWith(prefix))) prefix = '@' + prefix;
  function visit(node, env) {
    if (!node || typeof node !== 'object') return;
    if (node.op === 'var' && env.has(node.name)) node.name = env.get(node.name);
    const law = typeof node.forall === 'string' && (node.holds || node.then);
    if (node.op === 'all' || eachWrites.has(node) || law) {
      const local = new Map(env);
      const bind = name => {
        if (!hasText(name) || local.has(name)) throw Error('Invalid quantified key');
        const label = prefix + local.size;
        local.set(name, label);
        return label;
      };
      if (law) {
        node.forall = bind(node.forall);
        if (node.keys !== undefined) node.keys = node.keys.map(bind);
        for (const value of Object.values(node)) visit(value, local);
      } else if (eachWrites.has(node)) {
        node.each = bind(node.each);
        visit(node.value, local);
      } else {
        node.key = bind(node.key);
        if (node.keys !== undefined) node.keys = node.keys.map(bind);
        visit(node.c, local);
        visit(node.witness, env);
      }
      return;
    }
    for (const value of Object.values(node)) visit(value, env);
  }
  for (const part of data.slice(0, declarationLength(method))) visit(part, new Map());
  return JSON.stringify(data);
}

// GDP's verdict.assumes and the helper fact ledger cover separate premises.
// The ledger groups facts by helper. A rule can add an unproved fact even
// about a discharged built-in. Only the helper's own facts qualify.
const unresolved = Symbol('unproved helper facts');
function declaration(rule, sdk) {
  const machine = rule.machine;
  if (sdk && machine.facts?.length) {
    const ledger = sdk.machineAssumptions(machine);
    if (ledger.noHiddenHypotheses !== true || ledger.unprovedFnFacts?.length !== 0) throw unresolved;
    const helpers = sdk.rule('helpers').fns(Object.fromEntries(rule.parts.fns));
    if (machine.facts.length !== helpers.machine.facts?.length) throw unresolved;
  }
  // GDP adds these invariants to the explicit obligations at proof time.
  return { ...machine, kindLaws: rule.kindLaws() };
}

function describe({ id, method, args, witness }, sdk) {
  if (!Array.isArray(args)) throw Error('Expected GDP arguments');
  const [rule] = args;
  const decision = method === 'proveDecision';
  const subject = decision ? rule.rule.name : rule.name;
  // Include compiled predicates and premises, not merely a user-selected law name.
  const statement = pinStatement(decision ? [declaration(rule.rule, sdk), rule.goal, rule.given, rule.then,
    rule.steps && [declaration(rule.steps.rule, sdk), rule.steps.law], ...args.slice(1)]
    : [declaration(rule, sdk), ...args.slice(1)], method);
  const spec = { id, method, subject, statement };
  if (witness !== undefined) {
    if (!validWitness(method, witness)) throw Error('Invalid GDP witness: expected lossless JSON data');
    spec.witness = structuredClone(witness);
  }
  return spec;
}

/** @param {{id: string, method: string, args: unknown[], witness?: unknown}} job */
export function proofSpec(job) {
  const spec = describe(job);
  if (!validProofs([spec])) throw Error('Invalid GDP obligation');
  return spec;
}

// Even unguarded laws need a complete legal window. A rule-level assumption
// can prevent a second step, or even the first one, from initialization.
async function reachesTrigger(sdk, load, { method, args: [rule, laws, goal] }, witness) {
  const progress = method === 'proveLeadsTo';
  const r = (progress ? sdk.keyed(rule, goal) : rule).withSumsOf(laws, goal);
  const machine = r.machine;
  if (!progress && witness === undefined) {
    // Replay the only possible requests directly, including BigInt and long windows.
    if (!machine.params.length && !machine.inputs.length && !machine.inputMaps?.length &&
        goal.every(l => !guards(l).length)) {
      witness = { trace: Array(Math.max(...goal.map(l => l.steps ?? 1))).fill({}) };
    } else {
      // A replayed counterexample to “this window never occurs” establishes applicability.
      return goal.every(({ name, when, steps = 1 }) =>
        sdk.refuteModelByRuns(r, [], [{ name, when, steps, then: { op: 'or', xs: [] } }], rule)?.run?.trace.length >= steps);
    }
  }
  const api = await load('gdp-wired/machine');
  const test = machine.bigint ? api.evalCBig : api.evalC;
  // Only live functions supplied by the trusted host qualify for helper compilation.
  // Let the SDK handle source-free helpers under its normal interpreter policy.
  const fns = r.parts?.fns;
  const runner = r.interpreter({ compileHelpers: !!fns?.length &&
    fns.every(([, f]) => typeof f.js === 'function' && !f.uses) });

  const { params = {}, trace = [], key = 0 } = witness ?? {};
  const values = progress && goal.forall ? { ...params, [goal.forall]: key } : params;
  const ps = r.encodeParams(values);
  let state = runner.init(ps);
  if (machine.pre && !test(machine.pre, ps, state, machine)) return false;
  const seen = [];
  for (const raw of trace) {
    const input = r.encodeInput(raw, values), before = state;
    state = runner.step(ps, before, input); // Refuses disallowed requests.
    if (progress) continue;
    const env = { ...ps, ...input, ...runner.queries(ps, before, input) };
    const view = api.carriedView(machine, before, input, undefined, ps);
    const holds = c => test(c, env, view, machine) === true;
    for (const [name, c] of Object.entries(machine.step.flags ?? {}))
      env['?' + name] = machine.bigint ? BigInt(holds(c)) : Number(holds(c));
    seen.push(holds);
  }
  if (progress) return test(goal.from, ps, state, machine) === true && test(goal.to, ps, state, machine) === false;
  // A k-step condition applies at the pre-state of each step in a complete window.
  return goal.every(l => seen.some((_, i) => i + (l.steps ?? 1) <= seen.length &&
    guards(l).every((c, j) => seen[i + j](c))));
}

export function proofMatches(receipt, pin) {
  const proof = verified.get(receipt);
  // Project identity must still hold at consumption, not only on cache reuse.
  // The host remains responsible for changes within the same project.
  return typeof pin === 'string' && proof?.pin === pin && proof.cwd === process.cwd();
}

// Helper closures and native source journals are not captured by JSON.
// Restrict reuse to unmarked, entirely declarative rule and step proofs.
function plainJob({ method, args: [rule, laws, steps] }) {
  return ruleOrSteps(method) && rule.parts?.fns?.length === 0 &&
    [rule, ...laws, ...(method === 'proveSteps' ? steps : [])].every(x => !Object.getOwnPropertySymbols(x).length);
}

// Safe to show through the Pi gate. Never include package exceptions, payloads or source text.
const reasons = {
  invalid_plan: 'Invalid or duplicate GDP obligations.',
  dependency_unavailable: 'Cannot load local GDP-wired from the project.',
  unsupported: 'Required GDP-wired capability or translation unavailable.',
  stale: 'GDP declarations changed. Rebuild the plan.',
  premise_unconfirmed: 'GDP premises may be unsatisfiable.',
  unproved_facts: 'GDP helper facts need independent proof. Remove assumed facts or use a verified helper.',
  trigger_unconfirmed: 'GDP applicability unconfirmed. Supply a legal trace covering the full window.',
  invalid_witness: 'Cannot replay GDP witness. Check inputs, helpers and SDK capabilities.',
  refuted: 'GDP found a counterexample. Inspect the failing case.',
  inconclusive: 'GDP did not establish the claim.',
  execution_failed: 'GDP execution failed. Check the rule and local SDK.',
};

// Tested baseline; accept compatible 0.75.x patch releases >= 0.75.1 and verify required exports.
export const SUPPORTED_GDP_MIN = '0.75.1';
export function isCompatibleGDPVersion(version) {
  if (typeof version !== 'string') return false;
  const match = /^0\.75\.(\d+)$/.exec(version);
  return Boolean(match && Number(match[1]) >= 1);
}

// A local manifest alone is insufficient. Node can resolve a missing entry
// or subpath from a parent project. Check every resolved file before import.
export async function localGDP(cwd = process.cwd()) {
  const [{ readFileSync, realpathSync }, { createRequire }, { join, relative, isAbsolute, sep }, { pathToFileURL }] = await Promise.all([
    import('node:fs'), import('node:module'), import('node:path'), import('node:url'),
  ]);
  const dir = realpathSync(join(cwd, 'node_modules', 'gdp-wired'));
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  if (pkg.name !== 'gdp-wired' || !isCompatibleGDPVersion(pkg.version))
    throw Error(`Expected local gdp-wired >=${SUPPORTED_GDP_MIN} (<0.76.0).`);
  const project = createRequire(join(cwd, 'package.json'));
  const load = name => {
    const file = realpathSync(project.resolve(name));
    const path = relative(dir, file);
    if (!path || path === '..' || path.startsWith('..' + sep) || isAbsolute(path))
      throw Error('GDP entry resolved outside the local package.');
    return import(pathToFileURL(file).href);
  };
  return { pkg, load, sdk: await load('gdp-wired') };
}

/** @param {unknown} [prior] Original local receipt explicitly reaffirmed by the host. */
export async function runProofs(pin, jobs, prior) {
  const executions = [];
  const hold = code => ({ status: 'HOLD', code, reason: reasons[code], telemetry: { runs: executions.length, executions } });
  let failure = 'invalid_plan';
  try {
    const plan = JSON.parse(pin);
    if (JSON.stringify(plan) !== pin || !Array.isArray(jobs) || plan?.engineering !== true ||
        !validProofs(plan.proofs) || jobs.length !== plan.proofs.length ||
        ![plan.operation, plan.contract, plan.revision].every(hasText)) return hold('invalid_plan');
    jobs = Array.from(jobs, ({ id, method, args, witness }) => ({ id, method, args: [...args], witness }));
    const cwd = process.cwd();
    failure = 'dependency_unavailable';
    const { pkg, load, sdk } = await localGDP(cwd);
    if (typeof sdk.auditRule !== 'function' || typeof sdk.machineAssumptions !== 'function') return hold('unsupported');
    failure = 'execution_failed';
    // Pin each declaration once. Compare freshly compiled jobs before and after execution.
    const expected = plan.proofs.map(spec => JSON.stringify(spec));
    const matches = (job, i) => JSON.stringify(describe(job, sdk)) === expected[i];
    const last = verified.get(prior);
    if (last?.pin === pin && last.cwd === cwd && last.sdk === sdk && last.version === pkg.version &&
        jobs.every(plainJob) && jobs.every(matches)) return last.receipt;
    for (const [i, job] of jobs.entries()) {
      const { id, method, args } = job;
      if (typeof sdk[method] !== 'function') return hold('unsupported');
      if (!matches(job, i)) return hold('stale');
      const [rule, laws, steps] = args;
      const audit = method === 'proveDecision'
        ? sdk.auditRule(rule.steps?.rule ?? rule.rule, [], {
            stepLaws: [rule.steps?.law ?? { name: rule.name, when: rule.given, then: rule.then }],
          })
        : sdk.auditRule(rule, laws, { stepLaws: method === 'proveSteps' ? steps : [] });
      if (audit.preUnsatisfiable !== false || audit.assumeUnsatisfiable !== false ||
          !Array.isArray(audit.vacuousStepLaws) || audit.vacuousStepLaws.length)
        return hold('premise_unconfirmed');
      if (method === 'proveLeadsTo' || method === 'proveSteps') {
        try {
          if (!await reachesTrigger(sdk, load, job, plan.proofs[i].witness))
            return hold('trigger_unconfirmed');
        } catch { return hold(job.witness ? 'invalid_witness' : 'trigger_unconfirmed'); }
      }
      const run = { id: crypto.randomUUID(), proof: id, method, version: pkg.version, backend: 'unknown', outcome: 'failed' };
      executions.push(run);
      const v = sdk[method](...args);
      if (v?.checked !== true || v.proven !== true || v.assumes || v.stuck ||
          (v.translation !== undefined && v.translation !== 'exhaustive')) {
        run.outcome = 'unproved';
        if (v && sdk.explainVerdict?.(v).status === 'refuted') return hold('refuted');
        return hold(v?.translation && v.translation !== 'exhaustive' ? 'unsupported' : 'inconclusive');
      }
      run.outcome = 'proved';
    }
    if (executions.length !== expected.length || !jobs.every(matches)) return hold('stale');
    const receipt = Object.freeze({ status: 'PROVEN', telemetry: Object.freeze({
      runs: executions.length, executions: Object.freeze(executions.map(Object.freeze)),
    }) });
    verified.set(receipt, { pin, receipt, cwd, sdk: jobs.every(plainJob) ? sdk : undefined, version: pkg.version });
    return receipt;
  } catch (error) {
    return hold(error === unresolved ? 'unproved_facts' : failure);
  }
}
