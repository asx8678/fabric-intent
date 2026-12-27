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
function mounted(tag, name, check, { limit = 6, answer = () => 'checked' } = {}) {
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
    policy.reviewAuthorization = { maxParallel: 2, maxRequestsPerTask: limit, maxCouncilRounds: 1 };
    Object.assign(policy.models[0], { roles: ['secondOpinion'], maxRequests: limit, thinking: 'high' });
    const file = resolve(agentDir, 'model-roles.json');
    writeFileSync(file, JSON.stringify({ version: 1, revision: policy.revision, active: policy.profile,
      profiles: [{ name: policy.profile, models: policy.models, reviewAuthorization: policy.reviewAuthorization }] }), { flag: 'wx' });
    t.after(() => rmSync(file));
    // The extension captures fetch at load time. Install the receiver before loader.reload().
    const sent = [], pair = Promise.withResolvers();
    const occupied = Promise.withResolvers(), release = Promise.withResolvers();
    let active = 0, peak = 0, observe;
    t.mock.method(globalThis, 'fetch', async req => {
      assert.equal(req.url, 'https://api.deepseek.com/chat/completions');
      const body = await req.json();
      assert.equal(body.model, 'deepseek-flash');
      assert.equal(body.reasoning_effort ?? body.reasoning?.effort, 'high');
      const id = JSON.stringify(body.messages).match(/fixture:([a-z0-9-]+)/)[1];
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
      if (sent.length === 2) pair.resolve();
      await pair.promise;
      active--;
      const clipped = id === 'fail-0';
      return response(body, id === 'ask-1' ? 'QUESTION: Which report?' : 'READY_FOR_REVIEW: ' + answer(id), 250, clipped ? 'length' : 'stop');
    });
    const settingsManager = sdk.SettingsManager.inMemory({ cacheWarming: 'off' });
    const loader = new sdk.DefaultResourceLoader({ cwd, agentDir, settingsManager, noExtensions: true, noSkills: true,
      noContextFiles: true, noThemes: true, noPromptTemplates: true,
      extensionFactories: [pi => {
        pi.events.on('pi-model-roles:query:v1', e => e.reply(policy));
        // Pause at real provider boundaries without editing guest arguments or results.
        pi.on('tool_result', async e => { if (e.toolName.startsWith('intent.')) await observe?.(e); });
      }],
      additionalExtensionPaths: [process.env.INTENT_TEST_FABRIC, resolve(skill, 'pi/workers.ts')] });
    await loader.reload();
    assert.deepEqual(loader.getExtensions().errors, []);
    const { session } = await sdk.createAgentSession({ cwd, agentDir, resourceLoader: loader, settingsManager,
      sessionManager: sdk.SessionManager.inMemory(cwd), model: model(neon), modelRuntime: runtime,
      scopedModels: [{ model: model(deep), thinkingLevel: 'high' }], tools: ['fabric_exec'] });
    const runner = session.extensionRunner, errors = [];
    t.after(async () => { await runner.emit({ type: 'session_shutdown', reason: 'quit' }); session.dispose(); });
    await session.bindExtensions({ mode: 'tui', uiContext: runner.getUIContext(), onError: e => errors.push(e.error) });
    assert.deepEqual(errors, []);
    const fabric = session.agent.state.tools.find(tool => tool.name === 'fabric_exec');
    const execute = async (body, options = {}) => {
      const toolCallId = crypto.randomUUID();
      const code = `${example}
        const get = async () => await fabric.tools.call({ref:'intent.workers', args:{}}) as Snapshot;
        const scope: Scope = {grant:(await get()).grant,task:'test',revision:'r1',boundary:'fixture',model:'${deep}',thinking:'high'};
        const seats = (prefix:string,n:number) => Array.from({length:n},(_,i)=>({worker:prefix+'-'+i,
          operation:'op-'+prefix+'-'+i,question:'Any issue?',prompt:'fixture:'+prefix+'-'+i}));
        const value = await (async()=>{${body}})();
        return 'TRACE'+JSON.stringify(value)+'END';`;
      const input = { background: false, code, ...options };
      const gate = await runner.emitToolCall({ type: 'tool_call', toolName: 'fabric_exec', toolCallId, input });
      assert(!gate?.block);
      const result = await fabric.execute(toolCallId, input, AbortSignal.timeout(15000));
      const text = result.content.map(c => c.text).join('\n');
      const match = text.match(/TRACE(.*)END/);
      assert(match, text.slice(0, 800));
      return JSON.parse(match[1]);
    };
    await check(execute, sent, occupied.promise, release.resolve, runner, fn => { observe = fn; });
    assert.equal(peak, 2);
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
