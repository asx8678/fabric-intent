// Only a local execution can mint a receipt. The host keeps the object, not a
// serialized copy, and owns the original plan and rule definitions.
const verified = new WeakMap();
const text = x => typeof x === 'string' && /[^\s\p{Cc}\p{Cf}]/u.test(x);

export function proofSpec({ id, method, args }) {
  if (!Array.isArray(args)) throw Error('Expected GDP arguments');
  const [rule, laws, step] = args;
  const decision = method === 'proveDecision';
  const subject = decision ? rule.rule.name : rule.name;
  const goals = decision ? [rule] : method === 'proveSteps' ? [...laws, ...step]
    : method === 'proveLeadsTo' ? [...laws, step] : method === 'proveRule' ? laws : [];
  if (!text(id) || !text(subject) || !Array.isArray(goals) || !goals.length ||
      (method === 'proveSteps' && !step.length) || goals.some(g => !text(g.name)) ||
      new Set(goals.map(g => g.name)).size !== goals.length) throw Error('Invalid GDP obligation');
  // Include compiled predicates and premises, not merely a user-selected law name.
  const statement = JSON.stringify(decision ? [rule.rule.machine, rule.goal, rule.given, rule.then,
    rule.steps && [rule.steps.rule.machine, rule.steps.law], ...args.slice(1)]
    : [rule.machine, ...args.slice(1)], (_, v) => {
      if (typeof v === 'function' || typeof v === 'bigint' || typeof v === 'number' && !Number.isFinite(v))
        throw Error('GDP obligations must be serializable');
      return v;
    });
  return { id, method, subject, statement };
}

export function proofMatches(receipt, pin) {
  return typeof pin === 'string' && verified.get(receipt) === pin;
}

export async function runProofs(pin, jobs) {
  const executions = [];
  const hold = reason => ({ status: 'HOLD', reason, telemetry: { runs: executions.length, executions } });
  try {
    const plan = JSON.parse(pin);
    if (typeof pin !== 'string' || !Array.isArray(jobs) || !Array.isArray(plan?.proofs) ||
        ![plan.operation, plan.contract, plan.revision].every(text)) return hold('Missing GDP obligations');
    jobs = Array.from(jobs, ({ id, method, args }) => ({ id, method, args: [...args] }));
    if (plan.engineering !== true || !jobs.length ||
        jobs.length !== plan.proofs?.length || new Set(jobs.map(j => j.id)).size !== jobs.length)
      return hold('Missing or duplicate GDP obligations');
    // Resolve only when the trusted host requests a run, from its project.
    const cwd = process.cwd();
    const { createRequire } = await import('node:module');
    const { pathToFileURL } = await import('node:url');
    const project = createRequire(cwd + '/package.json');
    const pkg = project('gdp-wired/package.json');
    if (pkg.name !== 'gdp-wired' || !text(pkg.version)) return hold('Unexpected GDP package');
    const sdk = await import(pathToFileURL(project.resolve('gdp-wired')).href);
    const seen = new Set();
    for (const [i, job] of jobs.entries()) {
      const { id, method, args } = job;
      const spec = proofSpec(job);
      if (typeof sdk[method] !== 'function' || seen.has(spec.statement) ||
          JSON.stringify(spec) !== JSON.stringify(plan.proofs[i]))
        return hold('GDP subject, method or laws changed');
      seen.add(spec.statement);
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
