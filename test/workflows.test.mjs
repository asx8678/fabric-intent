import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { proofSpec, runProofs } from '../pi/decision.mjs';
import { sdk, deep, neon, manualProfile, root, response } from './worker-fixture.mjs';

// [required, slots, already running, task attempts, model attempts, expected starts]
const sizes = [
  [5, 2, 0, 5, 5, 2], [3, 2, 1, 3, 3, 1], [1, 2, 0, 1, 1, 1],
  [2, 2, 2, 5, 5, 0], [5, 2, 0, 4, 5, 0], [5, 2, 0, 5, 4, 0],
];
const gdp = await import('gdp-wired').catch(e => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; });
test('GDP: an all-required batch fits active slots and the entire remaining plan fits both budgets', {
  tags: ['gdp-workflow'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const { rule, nat, all, any, when, min, replayRefutation } = gdp;
  const trace = sizes.map(([left, slots, busy, task, model]) => ({ left, slots, busy, task, model }));
  for (const defect of ['eager', 'ignoreBusy', 'partialSpend', 'none']) {
    const id = 'batch-' + defect;
    const r = rule(id).inputs({ left: nat, slots: nat, busy: nat, task: nat, model: nat }).state({ n: 0 }).step(x => {
      const free = defect === 'ignoreBusy' ? x.slots : x.slots.minus(x.busy);
      const width = defect === 'eager' ? x.left : min(x.left, free);
      return { n: defect === 'partialSpend' ? width : when(all(x.left.atMost(x.task), x.left.atMost(x.model)), width, 0) };
    });
    const enough = x => all(x.left.atMost(x.task), x.left.atMost(x.model));
    const laws = [
      r.stepLaw('do not start a known shortfall', (_, y) => y.n.eq(0), x => any(enough(x).not(), x.slots.atMost(x.busy))),
      r.stepLaw('finish the plan if it fits', (x, y) => y.n.eq(x.left), x => all(enough(x), x.busy.plus(x.left).atMost(x.slots))),
      r.stepLaw('otherwise fill only free slots', (x, y) => y.n.plus(x.busy).eq(x.slots),
        x => all(enough(x), x.busy.lt(x.slots), x.slots.lt(x.busy.plus(x.left)))),
    ];
    const inputs = trace.map(x => r.encodeInput(x, {}));
    const bad = inputs.some((_, i) => replayRefutation(r, [], laws, {}, inputs.slice(0, i + 1), inputs.length));
    assert.equal(bad, defect !== 'none');
    const jobs = [{ id, method: 'proveSteps', args: [r, [], laws, { from: 'any' }], witness: { trace } }];
    const plan = { operation: 'workflow', revision: 'v1', contract: 'required one-shot seats', engineering: true, proofs: jobs.map(proofSpec) };
    const receipt = await runProofs(JSON.stringify(plan), jobs);
    t.diagnostic(JSON.stringify(receipt.telemetry));
    if (defect !== 'none') { assert.equal(receipt.code, 'refuted'); continue; }
    assert.equal(receipt.status, 'PROVEN');
    const vm = r.interpreter();
    for (const [i, input] of inputs.entries()) assert.equal(r.decode(vm.step({}, vm.init({}), input)).n, sizes[i][5]);
  }
});

// Run the actual shipped TypeScript block through the stock guest, not a JS reimplementation.
function mounted(tag, name, check, { limit = 6, width = 2, answer = () => 'checked', reply, twoRoutes = false } = {}) {
  test(name, { tags: [tag], timeout: 30000, skip: process.env.INTENT_TEST_FABRIC ? false : 'HOLD: isolated Pi + Fabric needed' }, async t => {
    const cwd = process.env.HOME, agentDir = process.env.PI_CODING_AGENT_DIR;
    assert(process.permission && !process.permission.has('net'));
    assert(cwd.includes('intent-host-') && agentDir === `${cwd}/agent`);
    const skill = resolve(process.env.INTENT_TEST_SKILL ?? 'skills/fabric-intent');
    const doc = readFileSync(resolve(skill, 'references/workflows.md'), 'utf8');
    const example = doc.match(/```ts\n([\s\S]*?)\n```/)?.[1];
    assert(example);
    const { runtime, model } = await root(t);
    const policy = manualProfile();
    policy.reviewAuthorization = { maxParallel: width, maxRequestsPerTask: limit, maxCouncilRounds: 1 };
    Object.assign(policy.models[0], { roles: ['secondOpinion'], maxRequests: limit, thinking: 'high' });
    if (twoRoutes) policy.models[1].roles.push('secondOpinion');
    const file = resolve(agentDir, 'model-roles.json');
    writeFileSync(file, JSON.stringify({ version: 1, revision: policy.revision, active: policy.profile,
      profiles: [{ name: policy.profile, models: policy.models, reviewAuthorization: policy.reviewAuthorization }] }), { flag: 'wx' });
    t.after(() => rmSync(file));
    // The extension captures fetch at load time. Install the receiver before loader.reload().
    const sent = [], pair = Promise.withResolvers();
    const occupied = Promise.withResolvers(), release = Promise.withResolvers();
    let active = 0, peak = 0, observe, policyReads = 0;
    t.mock.method(globalThis, 'fetch', async req => {
      const body = await req.json();
      const google = twoRoutes && body.model === 'gemini-4-neon';
      if (google) {
        assert.equal(req.url, 'https://generativelanguage.googleapis.com/v1beta/interactions:createPerUserQuota');
        assert.equal(body.generation_config.thinking_level, 'xhigh');
      } else {
        assert.equal(req.url, 'https://api.deepseek.com/chat/completions');
        assert.equal(body.model, 'deepseek-flash');
        assert.equal(body.reasoning_effort ?? body.reasoning?.effort, 'high');
      }
      const id = JSON.stringify(google ? body : body.messages).match(/fixture:([a-z0-9-]+)/)[1];
      sent.push(id);
      peak = Math.max(peak, ++active);
      // Require overlap without relying on wall-clock delays. Both jobs must enter before either can return.
      if (id === 'occupied-0') { occupied.resolve(); await release.promise; }
      if (id === 'slow-2' || id === 'slow-3') {
        try {
          await new Promise((_, reject) => {
            req.signal.throwIfAborted();
            req.signal.addEventListener('abort', () => reject(req.signal.reason), { once: true });
          });
        } finally { active--; }
      }
      if (sent.length === width) pair.resolve();
      await pair.promise;
      active--;
      if (reply) return response(body, reply(id));
      const clipped = id === 'fail-0';
      return response(body, id === 'ask-1' ? 'QUESTION: Which report?' : 'READY_FOR_REVIEW: ' + answer(id), 250, clipped ? 'length' : 'stop');
    });
    const settingsManager = sdk.SettingsManager.inMemory({ cacheWarming: 'off' });
    const loader = new sdk.DefaultResourceLoader({ cwd, agentDir, settingsManager, noExtensions: true, noSkills: true,
      noContextFiles: true, noThemes: true, noPromptTemplates: true,
      extensionFactories: [pi => {
        pi.events.on('pi-model-roles:query:v1', e => { policyReads++; e.reply(policy); });
        // Pause at real delivery boundaries; a test can also simulate a lost acknowledgement.
        pi.on('tool_result', async e => { if (e.toolName.startsWith('intent.')) return await observe?.(e); });
      }],
      additionalExtensionPaths: [process.env.INTENT_TEST_FABRIC, resolve(skill, 'pi/workers.ts')] });
    await loader.reload();
    assert.deepEqual(loader.getExtensions().errors, []);
    const { session } = await sdk.createAgentSession({ cwd, agentDir, resourceLoader: loader, settingsManager,
      sessionManager: sdk.SessionManager.inMemory(cwd), model: model(neon), modelRuntime: runtime,
      scopedModels: [{ model: model(deep), thinkingLevel: 'high' },
        ...(twoRoutes ? [{ model: model(neon), thinkingLevel: 'xhigh' }] : [])], tools: ['fabric_exec'] });
    const runner = session.extensionRunner, errors = [];
    t.after(async () => { await runner.emit({ type: 'session_shutdown', reason: 'quit' }); session.dispose(); });
    await session.bindExtensions({ mode: 'tui', uiContext: runner.getUIContext(), onError: e => errors.push(e.error) });
    assert.deepEqual(errors, []);
    const fabric = session.agent.state.tools.find(tool => tool.name === 'fabric_exec');
    const execute = async (body, { literal = false, ...options } = {}) => {
      const toolCallId = crypto.randomUUID();
      const code = `${example}
        const get = async () => await fabric.tools.call({ref:'intent.workers', args:{}}) as Snapshot;
        const scope: Scope = {grant:(await get()).grant,task:'test',revision:'r1',boundary:'fixture',model:'${deep}',thinking:'high'};
        const seats = (prefix:string,n:number) => Array.from({length:n},(_,i)=>({worker:prefix+'-'+i,
          operation:'op-'+prefix+'-'+i,question:'Any issue?',prompt:'fixture:'+prefix+'-'+i}));
        const value = await (async()=>{${body}})();
        return ${literal ? 'value' : "'TRACE'+JSON.stringify(value)+'END'"};`;
      const input = { background: false, code, ...options };
      const gate = await runner.emitToolCall({ type: 'tool_call', toolName: 'fabric_exec', toolCallId, input });
      assert(!gate?.block);
      const result = await fabric.execute(toolCallId, input, AbortSignal.timeout(15000));
      const text = result.content.map(c => c.text).join('\n');
      if (literal) return text; // exercise the stock object formatter, not just the trace wrapper
      const match = text.match(/TRACE(.*)END/);
      assert(match, text.slice(0, 800));
      return JSON.parse(match[1]);
    };
    const dropRoute = () => session.setScopedModels([{ model: model(neon) }]);
    await check(execute, sent, occupied.promise, release.resolve, runner, fn => { observe = fn; }, dropRoute, () => policyReads, t);
    assert.equal(peak, width);
    assert.equal(active, 0);
    assert.deepEqual(errors, []);
  });
}

mounted('workflow-bounds', 'five required opinions fill two live slots in batches without overspending', async (execute, sent) => {
  const result = await execute(`
    const widths = ${JSON.stringify(sizes)}.map(([left, slots, busy, task, model])=>batchSize(left,slots,busy,task,model));
    const insufficient = await collect(scope, seats('limited', 5), 4);
    const same = seats('same', 2);
    const duplicate = await collect(scope, [same[0], same[0]], 2);
    const wrong = await collect({...scope, thinking:'off'}, seats('wrong', 1), 1);
    const all = await collect(scope, seats('ok', 5), 5);
    const last = await collect(scope, seats('extra', 2), 2);
    const left = (await get()).requestBudget.remaining;
    const final = await collect(scope, seats('final', 1), 1);
    return {widths, guards:[insufficient.covered,duplicate.covered,wrong.covered], complete:all.covered,
      last:last.notStarted, left, final:final.covered, availability:(await get()).availability};`);
  assert.deepEqual(result, { widths: sizes.map(x => x[5]), guards: [false, false, false], complete: true,
    last: ['op-extra-0', 'op-extra-1'], left: 1, final: true, availability: 'exhausted' });
  assert.deepEqual(sent.slice(0, 5).sort(), ['ok-0', 'ok-1', 'ok-2', 'ok-3', 'ok-4']);
  assert.deepEqual(sent.slice(5), ['final-0']);
});

mounted('workflow-busy', 'an overlapping root leaves only one slot for the next workflow', async (execute, sent, occupied, release) => {
  const first = execute(`return (await collect(scope, seats('occupied', 1), 1)).covered;`);
  try {
    await Promise.race([occupied, first.then(() => assert.fail('First review did not reach the receiver'))]);
    assert.equal(await execute(`return (await collect(scope, seats('free', 3), 3)).covered;`), true);
  } finally { release(); assert.equal(await first, true); }
  assert.deepEqual(sent, ['occupied-0', 'free-0', 'free-1', 'free-2']);
});

mounted('workflow-stop', 'a failed or questioning seat preserves its sibling but cannot start later batches or dependents', async (execute, sent) => {
  for (const prefix of ['fail', 'ask']) {
    const out = await execute(`
      const stage = await collect(scope, seats('${prefix}', 3), 3);
      if (stage.covered) await collect(scope, seats('dependent', 1), 1);
      return {covered:stage.covered, states:stage.rows.map(r=>r.status), pending:stage.notStarted,
        kept:stage.rows.some(r=>r.status==='READY_FOR_REVIEW' && r.text==='checked')};`);
    assert.deepEqual(out, { covered: false, states: prefix === 'fail' ? ['UNVERIFIED', 'READY_FOR_REVIEW'] : ['READY_FOR_REVIEW', 'QUESTION'],
      pending: ['op-' + prefix + '-2'], kept: true });
  }
  assert.deepEqual(sent.sort(), ['ask-0', 'ask-1', 'fail-0', 'fail-1']);
});

mounted('workflow-join', 'only a complete set of distinct current receipts can unlock a dependent stage', async (execute, sent) => {
  const out = await execute(`
    const jobs = seats('join', 2), stage = await collect(scope, jobs, 2);
    const [a,b] = stage.rows, live = await get();
    const match = (rows: Receipt[]) => covered(scope, jobs, rows, live);
    const broken = [{run:a.run}, {stale:true}, {truncated:true}, {replyIssue:'invalid_format'}, {status:'BLOCKED'},
      ...['grant','inputId','operation','worker','run','role','model','thinking','task','revision','boundary'].map(key=>({[key]:'other'}))];
    const bad = [covered(scope, [], [], live), match([a]), match([a,a]),
      covered(scope, jobs, stage.rows, {...live,grant:'replaced'}),
      covered(scope, jobs, stage.rows, {...live,inputId:'changed'}),
      covered(scope, jobs, stage.rows, {...live,inputId:undefined}),
      covered(scope, jobs, stage.rows, {...live,workers:live.workers.slice(1)}),
      covered(scope, jobs, stage.rows, {...live,workers:live.workers.map(w=>({...w,status:'RUNNING'}))}),
      ...broken.map(change=>match([a,{...b,...change}]))];
    const next = stage.covered && await collect(scope, seats('dependent', 1), 1);
    return {anyInvalid:bad.some(Boolean), proceeded:next && next.covered};`);
  assert.deepEqual(out, { anyInvalid: false, proceeded: true });
  assert.deepEqual(sent.slice(0, 2).sort(), ['join-0', 'join-1']);
  assert.deepEqual(sent.slice(2), ['dependent-0']);
});

mounted('workflow-contention', 'a competing pre-send plan cannot strand an all-required group', async (execute, sent, _occupied, _release, runner) => {
  const registry = runner.createContext().modelRegistry, auth = registry.getApiKeyAndHeaders.bind(registry);
  const pending = Promise.withResolvers(), resume = Promise.withResolvers();
  registry.getApiKeyAndHeaders = async model => { pending.resolve(); await resume.promise; return auth(model); };
  const first = execute(`return (await collect(scope, seats('pending', 1), 1)).covered;`);
  try {
    await Promise.race([pending.promise, first.then(() => assert.fail('Missing credential lookup'))]);
    registry.getApiKeyAndHeaders = auth;
    const blocked = await execute(`return await collect(scope, seats('compete', 6), 6);`);
    assert.equal(blocked.reason, 'Plan not reserved');
    assert.equal(blocked.notStarted.length, 6);
    assert.deepEqual(sent, []);
  } finally { registry.getApiKeyAndHeaders = auth; resume.resolve(); }
  const fit = execute(`return (await collect(scope, seats('fit', 5), 5)).covered;`);
  assert.deepEqual(await Promise.all([first, fit]), [true, true]);
  assert.deepEqual(sent.sort(), ['fit-0', 'fit-1', 'fit-2', 'fit-3', 'fit-4', 'pending-0']);
});

for (const collision of [true, false]) mounted('workflow-names', `name claim during post-reservation discovery: collision=${collision}`,
  async (execute, sent, _o, _r, _runner, observe) => {
    const sampled = Promise.withResolvers(), resume = Promise.withResolvers();
    let owner;
    observe(async e => {
      if (e.toolName === 'intent.reserve' && e.input.operations[0] === 'op-plan-0') owner = e.parentToolCallId;
      if (e.toolName === 'intent.workers' && owner && e.parentToolCallId === owner) {
        owner = undefined;
        sampled.resolve();
        await resume.promise;
      }
    });
    const work = execute(`return await collect(scope,seats('plan',2),2);`);
    let rival;
    try {
      await Promise.race([sampled.promise, work.then(() => assert.fail('missed discovery'))]);
      rival = await execute(`const jobs=seats('rival',1); jobs[0].worker='${collision ? 'plan-1' : 'other'}';
        return await collect(scope,jobs,1);`);
    } finally { resume.resolve(); }
    const stage = await work;
    assert(stage.covered);
    assert.equal(rival.covered, !collision);
    if (collision) assert.deepEqual(rival.notStarted, ['op-rival-0']);
    assert.deepEqual(sent, [...(collision ? [] : ['rival-0']), 'plan-0', 'plan-1']);
    const live = await execute('return await get();');
    assert.equal(live.requestBudget.used, sent.length);
    assert.equal(live.heldSlots, undefined);
  }, { width: 1, limit: 3 });

mounted('workflow-recovery', 'a root timeout preserves earlier answers, releases unused holds and never retries', async (execute, sent, _occupied, _release, runner) => {
  await assert.rejects(execute(`return await collect(scope, seats('slow', 5), 5);`, { timeout_ms: 1500 }), /timed out/);
  const recover = `return await recoverCompleted(scope, seats('slow', 5));`;
  const result = await execute(recover);
  assert.equal(result.covered, false);
  assert.deepEqual(result.rows.map(r => [r.operation, r.text]), [['op-slow-0', 'checked'], ['op-slow-1', 'checked']]);
  assert.deepEqual(result.unresolved, ['op-slow-2', 'op-slow-3', 'op-slow-4']);
  assert.deepEqual(sent.slice().sort(), ['slow-0', 'slow-1', 'slow-2', 'slow-3']);
  const snapshot = await execute(`return await get();`);
  assert.equal(snapshot.requestBudget.used, 4);
  assert(!JSON.stringify(snapshot).includes('checked'));
  assert.deepEqual(snapshot.reconciliation.map(r => r.operation).sort(), ['op-slow-2', 'op-slow-3']);
  assert.equal(await execute(`return (await collect(scope, seats('fresh', 2), 2)).covered;`), true);
  // Recovery after exhaustion returns the same answers but current escalation eligibility.
  assert.deepEqual((await execute(recover)).rows, result.rows.map(r => ({ ...r, supersededForEscalation: true })));
  await runner.emitInput('Use a different report.', undefined, 'interactive', 'steer');
  assert.deepEqual((await execute(recover)).rows, []);
  assert.equal(sent.length, 6);
});

for (const change of ['correction', 'compaction']) {
  mounted('workflow-input', `a ${change} after the last reply blocks the final join`,
    async (execute, sent, _occupied, _release, runner, observe) => {
      let completed = 0;
      observe(async e => {
        if (e.toolName !== 'intent.assign' || e.details.result.status !== 'READY_FOR_REVIEW' || ++completed !== 2) return;
        if (change === 'correction') await runner.emitInput('Stop. Use the new report.', undefined, 'interactive', 'steer');
        else await runner.emit({ type: 'session_compact_failed', reason: 'cancelled' });
      });
      const result = await execute(`
        const stage = await collect(scope, seats('join',2), 2);
        if (stage.covered) throw Error('obsolete local dependent started');
        return {reason:stage.reason, count:stage.rows.length, hasText:stage.rows.some(r=>r.text), input:(await get()).inputId};`);
      assert.deepEqual(result, { reason: 'Check grant and input', count: 2, hasText: false });
      assert.equal(completed, 2);
      assert.deepEqual(sent.sort(), ['join-0', 'join-1']);
    });
}

mounted('workflow-slots', 'a slot taken after discovery shrinks only the first wave; freed slots expand the next',
  async (execute, sent, occupied, release, _runner, observe) => {
    const sampled = Promise.withResolvers(), resume = Promise.withResolvers(), freed = Promise.withResolvers();
    let plan;
    const waves = [];
    observe(async e => {
      if (e.toolName === 'intent.reserve' && e.input.operations[0] === 'op-race-0') plan = e.parentToolCallId;
      if (e.toolName === 'intent.workers' && plan && e.parentToolCallId === plan) {
        plan = undefined;
        sampled.resolve();
        await resume.promise;
      }
      if (e.toolName === 'intent.admit' && e.input.operations[0].startsWith('op-race-')) {
        waves.push([e.input.operations.length, e.details.result.admitted.length]);
      }
      if (e.toolName !== 'intent.assign') return;
      if (e.input.worker === 'occupied-0') freed.resolve();
      if (e.input.worker === 'race-0') { release(); await freed.promise; }
    });
    const group = execute(`return await collect(scope,seats('race',5),5);`);
    await Promise.race([sampled.promise, group.then(() => assert.fail('No post-reservation discovery'))]);
    const other = execute(`return (await collect(scope,seats('occupied',1),1)).covered;`);
    let result;
    try {
      await Promise.race([occupied, other.then(() => assert.fail('Competitor never sent'))]);
      resume.resolve();
      result = await group;
    } finally { resume.resolve(); release(); }
    assert.equal(await other, true);
    assert.equal(result.covered, true);
    assert.deepEqual(result.notStarted, []);
    assert.deepEqual(waves, [[2,1],[2,2],[2,2]]);
    assert.deepEqual(sent.sort(), ['occupied-0','race-0','race-1','race-2','race-3','race-4']);
    const live = await execute('return await get();');
    assert.equal(live.requestBudget.used, 6);
    assert.deepEqual(live.reconciliation, []);
  });

const fullAnswer = id => (id + ': compare the order IDs. '.repeat(200)).slice(0, 4000);
mounted('workflow-paging', 'fifteen full answers survive the output cap and page by original operation without new sends',
  async (execute, sent, _occupied, _release, runner, observe) => {
    const stage = await execute(`return await collect(scope,seats('long',15),15);`);
    assert.equal(stage.covered, true);
    assert.equal(stage.next, 0);
    assert.equal(stage.rows.length, 15);
    assert(stage.rows.every(r => r.status === 'READY_FOR_REVIEW' && !('text' in r)));
    let next = stage.next;
    const rows = [];
    for (const expected of [5, 10, null]) {
      const page = await execute(`return await recoverCompleted(scope,seats('long',15),${next});`);
      assert.equal(page.covered, false);
      assert.deepEqual(page.unresolved, []);
      assert.equal(page.next, expected);
      next = page.next;
      rows.push(...page.rows);
    }
    assert.deepEqual(rows.map(r => r.run), stage.rows.map(r => r.run));
    assert.deepEqual(rows.map(r => [r.operation, r.text]), Array.from({ length: 15 }, (_, i) =>
      ['op-long-' + i, fullAnswer('long-' + i)]));
    const partial = await execute(`const a=seats('long',15);a[2]=seats('missing',1)[0];return await recoverCompleted(scope,a);`);
    assert.equal(partial.next, 5);
    assert.deepEqual(partial.unresolved, ['op-missing-0']);
    assert.deepEqual(partial.rows.map(r => r.worker), ['long-0','long-1','long-3','long-4']);
    observe(async e => {
      if (e.toolName === 'intent.recover') await runner.emitInput('Change the report.', undefined, 'interactive', 'steer');
    });
    const invalidated = await execute(`return await recoverCompleted(scope,seats('long',15));`);
    assert.deepEqual(invalidated.rows, []);
    assert.equal(invalidated.unresolved.length, 15);
    assert.equal(sent.length, 15);
  }, { limit: 15, answer: fullAnswer });

const escapedAnswer = id => id + '"x"'.repeat(1300) + '.';
mounted('workflow-paging', 'escaped text that crosses the page budget is not skipped or charged twice', async (execute, sent) => {
  const stage = await execute(`return await collect(scope,seats('quote',6),6);`);
  assert.equal(stage.next, 0);
  const first = await execute(`return await recoverCompleted(scope,seats('quote',6));`);
  assert(first.next > 0 && first.next < 5);
  const last = await execute(`return await recoverCompleted(scope,seats('quote',6),${first.next});`);
  assert.equal(last.next, null);
  assert.deepEqual([...first.rows,...last.rows].map(r => r.text), Array.from({length:6}, (_,i) => escapedAnswer('quote-'+i)));
  assert.equal(sent.length, 6);
}, { answer: escapedAnswer });

for (const count of [2, 4]) mounted('workflow-delivery', `correction during status delivery with ${count} required seats`,
  async (execute, sent, _occupied, _release, runner, observe) => {
    let changed = false;
    observe(async e => {
      if (changed || e.toolName !== 'intent.workers' || e.details.result.workers.length !== 2) return;
      assert(e.details.result.inputId); // host already sampled the old input
      changed = true;
      await runner.emitInput('Stop; use a different report.', undefined, 'interactive', 'steer');
    });
    const stage = await execute(`const s = await collect(scope,seats('race',${count}),${count});
      if (s.covered) throw Error('obsolete local continuation');
      return s;`);
    assert(changed);
    assert.equal(stage.covered, false);
    assert.equal(stage.rows.length, 2);
    assert(stage.rows.every(r => r.run && !('text' in r)));
    assert.equal(stage.notStarted.length, count - 2);
    assert.equal(sent.length, 2);
  });

mounted('workflow-preflight', 'an invalid final seat blocks the whole plan before reservation or spend',
  async (execute, sent, _occupied, _release, _runner, observe) => {
    assert(await execute(`return (await collect(scope,seats('warm',2),2)).covered;`));
    const reservations = [];
    observe(e => { if (e.toolName === 'intent.reserve') reservations.push(e.input.operations); });
    const outcomes = await execute(`const results = [];
      for (const [i, change] of [{worker:'warm-1'}, {worker:'bad id'}, {question:' '}, {prompt:'\\u200b'},
        {question:'x'.repeat(1001)}, {prompt:'p'.repeat(32000)},
        {question:'check'+'😀'.slice(0,1)}, {prompt:'evidence'+'😀'.slice(1)}].entries()) {
        const jobs = seats('invalid'+i,4);
        Object.assign(jobs[3],change);
        const s = await collect(scope,jobs,4);
        results.push([s.covered,s.notStarted.length,s.rows.length]);
      }
      return results;`);
    assert.deepEqual(outcomes, Array(8).fill([false, 4, 0]));
    assert.deepEqual(reservations, []);
    assert.equal(sent.length, 2);
    const valid = await execute(`const jobs = seats('valid',4);
      jobs[3].question += '😀'; jobs[3].prompt += '😀';
      const max = (await get()).opinionLimits!.combinedUtf16;
      jobs[3].prompt=jobs[3].prompt.padEnd(max-jobs[3].question.length,'p');
      return (await collect(scope,jobs,4)).covered;`);
    assert.equal(valid, true);
    assert.equal(sent.length, 6);
  });

const longDiagnostic = id => id.padEnd(3999, '\u0001') + '.';
const diagnostics = ['QUESTION', 'BLOCKED', 'QUESTION', 'READY_FOR_REVIEW'];
mounted('workflow-diagnostics', 'large questions and blocks page without loss, new sends or a successful join',
  async (execute, sent, _occupied, _release, runner, observe) => {
    const stage = await execute(`return await collect(scope,seats('diag',4),4);`);
    assert.equal(stage.covered, false);
    assert.equal(stage.next, 0);
    assert(stage.rows.every(r => r.run && !('text' in r)));
    assert(JSON.stringify(stage).length <= 30000);
    const rows = [];
    for (let next = stage.next; next !== null;) {
      const page = await execute(`return await recoverCompleted(scope,seats('diag',4),${next});`);
      assert.equal(page.covered, false);
      assert(page.next === null || page.next > next);
      assert(JSON.stringify(page).length <= 30000);
      assert.deepEqual(page.unresolved, []);
      rows.push(...page.rows);
      next = page.next;
    }
    assert.deepEqual(rows.map(r => r.run), stage.rows.map(r => r.run));
    assert.deepEqual(rows.map(r => r.status), diagnostics);
    assert.deepEqual(rows.map(r => r.text), diagnostics.map((_, i) => longDiagnostic('diag-' + i)));
    assert(!JSON.stringify(await execute('return await get();')).includes('\\u0001'));
    const read = `return await recoverCompleted(scope,seats('diag',4));`;
    const text = await execute(read, { literal: true });
    assert.match(text, /QUESTION/);
    assert.doesNotMatch(text, /characters omitted|OUTPUT TRUNCATED/);
    let recovered = false;
    observe(async e => {
      if (e.toolName === 'intent.recover') recovered = true;
      if (recovered && e.toolName === 'intent.workers') await runner.emit({ type: 'session_compact_failed', reason: 'cancelled' });
    });
    assert.deepEqual((await execute(read)).rows, []);
    assert(recovered);
    assert.equal(sent.length, 4);
  }, { width: 4, limit: 4, reply: id => diagnostics[Number(id.at(-1))] + ': ' + longDiagnostic(id) });

// A sibling root changes a completed review *after* discovery, but before the
// captured result crosses into the guest. Don't let an unrelated retirement cancel it.
for (const [phase, change] of [
  ['join','retire'], ['join','scope'], ['wave','retire'], ['join','unrelated'],
  ['page','retire'], ['page','scope'], ['direct','retire'], ['direct','scope'],
  ['direct','input'], ['direct','compact'],
]) mounted('workflow-live', `${phase} delivery: ${change}`, async (execute, sent, _o, _r, runner, observe, dropRoute) => {
  const unrelated = change === 'unrelated';
  if (unrelated) assert(await execute(`return (await collect(scope,seats('other',2),2)).covered;`));
  const ready = `return await collect(scope,seats('plan',2),2);`;
  const reading = phase === 'direct' || phase === 'page';
  const stage = reading ? await execute(ready) : undefined;
  const sampled = Promise.withResolvers(), resume = Promise.withResolvers();
  let paused = false, reads = 0;
  observe(async e => {
    if (paused) return;
    if (e.toolName === 'intent.recover') reads++;
    if (phase === 'direct' ? !reads : e.toolName !== 'intent.workers' ||
        (reading && reads !== 2) || !e.details.result.workers.some(w => w.worker === 'plan-0')) return;
    paused = true;
    sampled.resolve(phase === 'direct' ? e.details.result : e.details.result.workers.find(w =>
      w.worker === (unrelated ? 'other-0' : 'plan-0')));
    await resume.promise;
  });
  const program = {
    direct: `try { const row = await fabric.tools.call({ref:'intent.recover',args:{...scope,
      worker:'plan-0',operation:'op-plan-0',replyTo:'${stage?.rows[0].run}'}}) as Receipt;
      return {exposed:typeof row.text==='string'}; } catch {return {exposed:false}}`,
    page: `return await recoverCompleted(scope,seats('plan',2));`,
    wave: `return await collect(scope,seats('plan',4),4);`,
    join: `const a=await collect(scope,seats('plan',2),2);
      const b=a.covered && await collect(scope,seats('dependent',1),1);
      return {first:a.covered,dependent:b && b.covered};`,
  }[phase];
  const group = execute(program);
  try {
    const w = await Promise.race([sampled.promise, group.then(() => assert.fail('missed delivery'))]);
    if (change === 'scope') dropRoute(); // no intervening status read to notice this change
    else if (change === 'input') await runner.emitInput('Use different data.', undefined, 'interactive', 'steer');
    else if (change === 'compact') await runner.emit({ type:'session_compact_failed', reason:'cancelled' });
    else {
      const retired = await execute(`return await fabric.tools.call({ref:'intent.retire',args:{
        grant:scope.grant,worker:'${w.worker}',replyTo:'${w.run}'}});`);
      assert.equal(retired.retired,w.worker);
    }
  } finally { resume.resolve(); }
  const result = await group;
  if (phase === 'direct') assert.equal(result.exposed,false);
  if (phase === 'page') {
    assert.equal(result.covered,false);
    assert.deepEqual(result.rows.map(r => r.worker), change === 'retire' ? ['plan-1'] : []);
    assert.deepEqual(result.unresolved, change === 'retire' ? ['op-plan-0'] : ['op-plan-0','op-plan-1']);
  }
  if (phase === 'wave') assert.deepEqual(result.notStarted,['op-plan-2','op-plan-3']);
  if (phase === 'join') assert.deepEqual(result, { first:unrelated, dependent:unrelated });
  assert.equal(sent.length,unrelated ? 5 : 2);
});

mounted('workflow-interrupted', 'a lost wave acknowledgement advertises earlier checkpoints without retry',
  async (execute, sent, _o, _r, _runner, observe) => {
    observe(e => {
      if (e.toolName === 'intent.admit' && e.input.operations[0] === 'op-lost-2')
        return { isError:true, content:[{ type:'text', text:'Interrupted acknowledgement' }] };
    });
    const stage = await execute(`return await collect(scope,seats('lost',4),4);`);
    assert.equal(stage.covered,false);
    assert.equal(stage.next,0);
    assert.deepEqual(stage.notStarted,['op-lost-2','op-lost-3']);
    assert(stage.rows.every(r => !('text' in r)));
    const p = await execute(`return await recoverCompleted(scope,seats('lost',4),${stage.next});`);
    assert.deepEqual(p.rows.map(r => r.text),['checked','checked']);
    assert.deepEqual(p.unresolved,stage.notStarted);
    assert.equal((await execute('return await get();')).heldSlots,undefined);
    assert.equal(sent.length,2);
  });

mounted('workflow-sized', 'dense escaped replies are read once per operation without overflow or cursor loss',
  async (execute,sent,_o,_r,_runner,observe) => {
    const stage = await execute(`return await collect(scope,seats('dense',15),15);`);
    assert.equal(stage.next,0);
    const reads = [], rows = [];
    observe(e => { if (e.toolName === 'intent.recover') reads.push(e.input.operation); });
    for (let next = stage.next; next !== null;) {
      const page = await execute(`return await recoverCompleted(scope,seats('dense',15),${next});`);
      assert(JSON.stringify(page).length <= 30000);
      assert(page.next === null || page.next > next);
      assert.deepEqual(page.unresolved,[]);
      rows.push(...page.rows);
      next = page.next;
    }
    assert.deepEqual(rows.map(r => r.run),stage.rows.map(r => r.run));
    assert.deepEqual(reads,stage.rows.map(r => r.operation));
    assert.equal(sent.length,15);
  }, {width:3,limit:15,answer:longDiagnostic});

// Pause *after* discovery. A final status check alone cannot protect these sends.
for (const [kind, phase, unrelated] of [
  ['wave','admit'], ['wave','auth'], ['child','reserve'], ['child','admit'], ['child','auth'],
  ['wave','auth',true], ['child','auth',true],
]) mounted('workflow-barrier', `${kind} ${phase}: retire ${unrelated ? 'unrelated' : 'required'} run before spend`,
  async (execute, sent, _o, _r, runner, observe) => {
    const child = kind === 'child';
    if (unrelated) assert((await execute(`return await collect(scope,seats('other',2),2);`)).covered);
    // The child runs in its own root. Only the exact parent runs, never their text, go into reservation.
    const prior = child && await execute(`return await collect(scope,seats('parent',2),2);`);
    if (child) assert(prior.covered);
    const at = Promise.withResolvers(), resume = Promise.withResolvers();
    const registry = runner.createContext().modelRegistry, auth = registry.getApiKeyAndHeaders.bind(registry);
    let admitted = false, paused = 0;
    observe(async e => {
      if (e.toolName === 'intent.reserve' && child) {
        assert.deepEqual(e.input.requires, prior.rows.map(({worker,operation,run}) => ({worker,operation,run})));
      }
      if (e.toolName === 'intent.admit' && e.input.operations[0] === (child ? 'op-child-0' : 'op-parent-2')) admitted = true;
      if ((phase === 'admit' && admitted && e.toolName === 'intent.admit') ||
          (phase === 'reserve' && e.toolName === 'intent.reserve')) { at.resolve(); await resume.promise; }
    });
    registry.getApiKeyAndHeaders = async model => {
      const credentials = await auth(model);
      if (admitted && phase === 'auth') {
        if (++paused === (child ? 1 : 2)) at.resolve();
        await resume.promise;
      }
      return credentials;
    };
    const work = execute(child
      ? `return await collect(scope,seats('child',1),1,{required:seats('parent',2),stage:${JSON.stringify(prior)}});`
      : `return await collect(scope,seats('parent',4),4);`);
    const before = unrelated ? 4 : 2;
    try {
      await Promise.race([at.promise, work.then(() => assert.fail('missed admission or credential boundary'))]);
      assert.equal(sent.length,before);
      const name = unrelated ? 'other-0' : 'parent-0';
      const stopped = await execute(`const w=(await get()).workers.find(w=>w.worker==='${name}')!;
        return await fabric.tools.call({ref:'intent.retire',args:{grant:scope.grant,worker:w.worker,replyTo:w.run}});`);
      assert.equal(stopped.retired,name);
    } finally { resume.resolve(); registry.getApiKeyAndHeaders = auth; }
    const result = await work, live = await execute('return await get();');
    assert.equal(result.covered,Boolean(unrelated));
    assert.equal(sent.length,before + (unrelated ? (child ? 1 : 2) : 0));
    assert.equal(live.requestBudget.used,sent.length);
    assert.equal(live.heldSlots,undefined);
    assert.deepEqual(live.reconciliation,[]);
    if (!child && !unrelated) assert.equal(result.rows.find(r=>r.worker==='parent-1').text,'checked');
  });

for (const [phase, target] of [['auth','a'], ['auth','b'], ['auth','other'], ['delivery','a'], ['join','a']])
  mounted('workflow-ancestry', `chain: retire ${target} during C ${phase}`, async (execute, sent, _o, _r, runner, observe) => {
    const first = await execute(`return await collect(scope,seats('a',1),1);`);
    const middle = await execute(`return await collect(scope,seats('b',1),1,{required:seats('a',1),stage:${JSON.stringify(first)}});`);
    const other = await execute(`return await collect(scope,seats('other',1),1);`);
    assert(first.covered && middle.covered && other.covered);
    const registry = runner.createContext().modelRegistry, auth = registry.getApiKeyAndHeaders.bind(registry);
    const waiting = Promise.withResolvers(), resume = Promise.withResolvers();
    let paused = false, refs, delivered;
    const pause = async () => { paused = true; waiting.resolve(); await resume.promise; };
    observe(async e => {
      if (e.toolName === 'intent.reserve') refs = e.input.requires;
      if (paused) return;
      if (phase === 'delivery' && e.toolName === 'intent.assign') {
        delivered = e.details.result;
        assert.equal(delivered.text, 'checked');
        await pause();
      }
      if (phase === 'join' && e.toolName === 'intent.workers' &&
          e.details.result.workers.some(w => w.worker === 'c-0')) await pause();
    });
    registry.getApiKeyAndHeaders = async m => {
      const keys = await auth(m);
      if (phase === 'auth' && !paused) await pause();
      return keys;
    };
    const work = execute(`return await collect(scope,seats('c',1),1,{required:seats('b',1),stage:${JSON.stringify(middle)}});`);
    try {
      await Promise.race([waiting.promise, work.then(() => assert.fail('missed barrier'))]);
      assert.deepEqual(refs, middle.rows.map(({worker,operation,run}) => ({worker,operation,run})));
      assert.equal(sent.length, phase === 'auth' ? 3 : 4);
      const ref = ({a:first,b:middle,other})[target].rows[0];
      const result = await execute(`return await fabric.tools.call({ref:'intent.retire',args:{grant:scope.grant,
        worker:'${ref.worker}',replyTo:'${ref.run}'}});`);
      assert.equal(result.retired, ref.worker);
    } finally { resume.resolve(); registry.getApiKeyAndHeaders = auth; }
    const stage = await work;
    assert.equal(stage.covered, target === 'other');
    if (target !== 'other') assert(!JSON.stringify(stage).includes('checked'));
    if (delivered) assert.equal(delivered.replyIssue, 'superseded');
    const live = await execute('return await get();');
    assert.equal(sent.length, target !== 'other' && phase === 'auth' ? 3 : 4);
    assert.equal(live.requestBudget.used, sent.length);
    assert.equal(live.heldSlots, undefined);
    assert.deepEqual(live.reconciliation, []);
  }, { width: 1, limit: 4 });

for (const change of ['none','retire','scope','input','compact','unreserved']) {
  mounted('workflow-assignment', `raw assignment during delivery: ${change}`,
    async (execute, sent, _o, _r, runner, observe, dropRoute) => {
      let seen = false;
      observe(async e => {
        if (e.toolName !== 'intent.assign') return;
        seen = true;
        // Even a previous read in this hook must not freeze the result.
        assert.equal(e.details.result.text,'private marker');
        assert.equal(JSON.parse(JSON.stringify(e.details.result)).text, 'private marker');
        assert.equal(e.details.result.status,'READY_FOR_REVIEW');
        if (change === 'scope') dropRoute();
        if (change === 'input' || change === 'unreserved') await runner.emitInput('Stop.',undefined,'interactive','steer');
        if (change === 'compact') await runner.emit({ type:'session_compact_failed',reason:'cancelled' });
        if (change === 'retire') {
          const stopped = await execute(`return await fabric.tools.call({ref:'intent.retire',args:{
            grant:scope.grant,worker:'raw-0',replyTo:'${e.details.result.run}'}});`);
          assert.equal(stopped.retired,'raw-0');
        }
      });
      const row = await execute(`const seat=seats('raw',1)[0];
        if (${change !== 'unreserved'}) {
          const args={...scope,operations:[seat.operation]};
          await fabric.tools.call({ref:'intent.reserve',args});await fabric.tools.call({ref:'intent.admit',args});
        }
        return await fabric.tools.call({ref:'intent.assign',args:{...scope,...seat,role:'secondOpinion'}});`);
      assert(seen);assert.equal(sent.length,1);assert.equal(row.operation,'op-raw-0');assert(row.run);
      assert.equal(row.requests.length,1);
      if (change === 'none') { assert.equal(row.status,'READY_FOR_REVIEW'); assert.equal(row.text,'private marker'); }
      else {
        assert.equal(row.status,'BLOCKED');assert.equal(row.stale,true);assert.equal(row.replyIssue,'superseded');
        assert(!JSON.stringify(row).includes('private marker'));
      }
    }, { width:1, answer:()=> 'private marker' });
}

mounted('workflow-ack', 'a lost assignment acknowledgement pages live checkpoints but never retries',
  async (execute, sent, _o, _r, _runner, observe) => {
    observe(e => {
      if (e.toolName === 'intent.assign' && e.input.worker === 'lost-1')
        return { isError:true, content:[{type:'text',text:'Lost assignment acknowledgement'}] };
    });
    const stage = await execute(`return await collect(scope,seats('lost',4),4);`);
    assert.equal(stage.covered,false); assert.equal(stage.next,0);
    assert.deepEqual(stage.rows.map(r=>r.status),['READY_FOR_REVIEW','UNVERIFIED']);
    assert(stage.rows.every(r=>!('text' in r)));
    const page = await execute(`return await recoverCompleted(scope,seats('lost',4),${stage.next});`);
    assert.deepEqual(page.rows.map(r=>r.worker),['lost-0','lost-1']);
    assert.deepEqual(page.unresolved,stage.notStarted);assert.equal(page.next,null);assert(!page.covered);
    assert.equal(sent.length,2);
  });

mounted('workflow-outage', 'an unavailable route keeps its worker name occupied without exposing its checkpoint',
  async (execute, sent, _o, _r, runner, observe) => {
    const prior = await execute(`return await collect({...scope,model:'${neon}',thinking:'xhigh'},seats('taken',1),1);`);
    assert(prior.covered);
    const registry = runner.createContext().modelRegistry, auth = registry.getProviderAuthStatus.bind(registry);
    const plans = [];
    observe(e => { if (e.toolName === 'intent.reserve') plans.push(e.input.operations); });
    registry.getProviderAuthStatus = provider => provider === 'google-ai-ultra' ? { configured: false } : auth(provider);
    try {
      const stage = await execute(`const list=seats('other',2);list[1].worker='taken-0';return await collect(scope,list,2);`);
      assert.deepEqual(sent, ['taken-0']);
      assert.deepEqual(plans, []);
      assert.equal(stage.reason, 'Use fresh worker IDs');
      const live = await execute(`return await get();`);
      assert.deepEqual(live.workers, [{ worker: 'taken-0', status: 'UNAVAILABLE' }]);
      assert.equal(live.requestBudget.used, 1);
      const page = await execute(`return await recoverCompleted({...scope,model:'${neon}',thinking:'xhigh'},seats('taken',1));`);
      assert.deepEqual(page.rows, []);
      assert.deepEqual(page.unresolved, ['op-taken-0']);
      assert((await execute(`return await collect(scope,seats('fresh',2),2);`)).covered);
    } finally { registry.getProviderAuthStatus = auth; }
    const restored = await execute(`return await get();`);
    assert.equal(restored.workers.find(w => w.worker === 'taken-0').run, prior.rows[0].run);
    assert.deepEqual(sent, ['taken-0','fresh-0','fresh-1']);
  }, { width: 1, twoRoutes: true });

mounted('workflow-serialization', 'JSON snapshots verify once each and recheck on delivery',
  async (execute, sent, _o, _r, _runner, observe, _dropRoute, reads) => {
    const counts = [], snapshots = [];
    let atHook;
    observe(e => {
      if (e.toolName !== 'intent.assign') return;
      const before = reads();
      const snapshot = JSON.parse(JSON.stringify(e.details.result));
      atHook = reads();
      snapshots.push([snapshot.text, atHook - before]);
    });
    for (let i = 0; i < 3; i++) {
      const row = await execute(`return await fabric.tools.call({ref:'intent.assign',
        args:{...scope,...seats('receipt${i}',1)[0],role:'secondOpinion'}});`);
      assert.equal(row.text, 'checked');
      counts.push(reads() - atHook);
    }
    assert.equal(sent.length, 3);
    assert.deepEqual(snapshots, Array(3).fill(['checked', 1]));
    assert(counts.every(n => n > 0 && n < 13), `post-hook policy queries: ${counts}`);
  }, { width: 1 });

mounted('workflow-size-cache', 'recovery sizing encodes each live receipt version once, never an authorization decision',
  async (execute, sent, _o, _r, _runner, _observe, _drop, reads, t) => {
    const stringify = JSON.stringify;
    const encodings = [];
    // Count actual metadata encodings without changing serialization or delivery.
    JSON.stringify = function (row, ...rest) {
      if (row?.text === '' && row.inputId && row.role === 'secondOpinion' && row.worker?.startsWith('sizing-'))
        encodings.push(`${row.run}:${!!row.supersededForEscalation}`);
      return Reflect.apply(stringify, JSON, [row, ...rest]);
    };
    try {
      const stage = await execute(`return await collect(scope,seats('sizing',15),15);`);
      assert(stage.covered);
      const before = reads(), cold = encodings.length;
      const live = await execute('return await get();');
      assert(reads() > before, 'fresh authorization is still required');
      const warm = encodings.length - cold;
      t.diagnostic(`sizing: ${cold} encodings, ${new Set(encodings).size} versions, ${warm} additional on warm discovery`);
      assert.equal(warm, 0);
      assert.equal(cold, new Set(encodings).size);
      assert(cold >= 15 && cold <= 19); // up to one new supersession per later wave
      const sizes = new Map(live.workers.map(w => [w.run, w.recoveryChars]));
      const runs = [];
      for (let next = 0; next !== null;) {
        const page = await execute(`return await recoverCompleted(scope,seats('sizing',15),${next});`);
        assert.deepEqual(page.unresolved, []);
        for (const row of page.rows) {
          assert.equal(sizes.get(row.run), stringify(row).length);
          runs.push(row.run);
        }
        next = page.next;
      }
      assert.deepEqual(runs, stage.rows.map(r => r.run));
      assert.equal(encodings.length, cold);
      assert.equal(sent.length, 15);
    } finally { JSON.stringify = stringify; }
  }, { width: 3, limit: 15, answer: id => id + ' escaped \n\t"'.repeat(24) });

mounted('workflow-focus', 'focused discovery omits obsolete replies, detects old name collisions and keeps full history',
  async (execute, sent, _o, _r, runner, observe) => {
    const first = await execute(`return await collect(scope,seats('old',2),2);`);
    assert(first.covered);
    await runner.emitInput('Independent task',undefined,'interactive');
    const snapshots = [];
    observe(e => {
      if (e.toolName !== 'intent.workers' || !e.input.focus) return;
      snapshots.push(e.input.focus);
      assert(!e.details.result.workers.some(w=>w.worker==='old-0'));
    });
    const collision = await execute(`const jobs=seats('taken',3);jobs[2].worker='old-1';return await collect(scope,jobs,3);`);
    assert.equal(collision.reason,'Use fresh worker IDs'); assert.equal(sent.length,2);
    const stage = await execute(`return await collect(scope,seats('new',2),2);`);
    assert(stage.covered);
    const current = ['new-0','new-1'];
    assert.deepEqual(snapshots,[['taken-0','taken-1','old-1'],current,current,current]);
    const before = snapshots.length;
    const page = await execute(`return await recoverCompleted(scope,seats('new',2));`);
    assert.deepEqual(page.rows.map(r=>r.run),stage.rows.map(r=>r.run));
    assert.deepEqual(snapshots.slice(before),[current,current]);
    const full = await execute(`return await get();`);
    assert.equal(full.workers.length,4);assert.equal(full.requestBudget.used,2);assert.equal(sent.length,4);
  });
