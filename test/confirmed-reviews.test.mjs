import assert from 'node:assert/strict';
import { neon } from './worker-fixture.mjs';
import { reviewProgram, workflowCase } from './workflow-fixture.mjs';

const reusable = { width: 1, twoRoutes: true, escalation: true };

for (const echo of ['missing', 'handoff', 'delivery']) workflowCase('confirmation-result',
  `only the same-root delivery ID confirms a raw reply, echo=${echo}`, async f => {
    let other, id;
    f.observe(async event => {
      if (event.toolName === 'intent.confirm') id = event.details.result.delivery;
      if (event.toolName === 'intent.workers' && event.input.focus?.[0] === 'barrier') {
        other = await f.execute("return await fabric.tools.call({ref:'intent.workers', args:{received:[π.delivery]}});",
          { payloads: { delivery: id } });
      }
    });
    const result = await f.execute(`
      const r = await fabric.tools.call({ref:'intent.assign',
        args:{...scope, ...seats('raw',1)[0], role:'secondOpinion'}}) as any;
      const ack = await fabric.tools.call({ref:'intent.confirm',
        args:{grant:scope.grant, run:r.run, handoff:r.handoff}}) as any;
      const plain = await getLive([{worker:'barrier'}]);
      const now = await fabric.tools.call({ref:'intent.workers',
        args:{received:[${echo === 'delivery' ? 'ack.delivery' : echo === 'handoff' ? 'r.handoff' : ''}]}}) as any;
      return {ok:ack.confirmed === r.run, plain, now};`);
    f.observe(undefined);
    assert(result.ok && id);
    assert.equal(other.workers[0].deliveryPending, true);
    assert.equal(result.plain.workers[0].deliveryPending, true);
    assert.equal(Boolean(result.now.workers[0].deliveryPending), echo !== 'delivery');
    const final = await f.execute("return await fabric.tools.call({ref:'intent.workers', args:{received:[π.delivery]}});",
      { payloads: { delivery: id } });
    assert.equal(Boolean(final.workers[0].deliveryPending), echo !== 'delivery');
    assert(!JSON.stringify([other, result, final]).includes(id));
    assert.deepEqual(f.sent, ['raw-0']);
  }, { width: 1 });

for (const hookOrder of ['before', 'after']) workflowCase('confirmation-result',
  `parallel discovery cannot confirm a paused reply in its own root, hook ${hookOrder} Intent`, async f => {
    const paused = Promise.withResolvers(), release = Promise.withResolvers();
    f.observe(async event => {
      if (event.toolName === 'intent.confirm') {
        JSON.stringify(event.details.result);
        paused.resolve();
        await release.promise;
        return { isError: true };
      }
      if (event.toolName === 'intent.workers') {
        if (event.input.focus?.[0] === 'barrier') await paused.promise;
        if (event.input.focus?.[0] === 'release') release.resolve();
      }
    });
    try {
      const during = await f.execute(`
        const args = {...scope, ...seats('raw', 1)[0], role:'secondOpinion'};
        const r = await fabric.tools.call({ref:'intent.assign', args}) as any;
        const pending = fabric.tools.call({ref:'intent.confirm', args:{grant:scope.grant, run:r.run, handoff:r.handoff}})
          .then(() => true, () => false);
        await getLive([{worker:'barrier'}]);
        const read = await getLive([{worker:r.worker}]);
        await getLive([{worker:'release'}]);
        return {ok: await pending, workers:read.workers};`);
      assert.equal(during.ok, false);
      assert.equal(during.workers[0].deliveryPending, true);
      const final = await f.execute('return await get();');
      assert.equal(final.workers[0].deliveryPending, true);
      assert.deepEqual(f.sent, ['raw-0']);
    } finally {
      paused.resolve();
      release.resolve();
    }
  }, { width: 1, hookOrder });

for (const hookOrder of ['before', 'after']) for (const change of ['pause', 'error', 'outage', 'replacement']) {
  workflowCase('confirmation-result', `confirmation ${change} ${hookOrder} Intent keeps the earlier review until delivery`, async f => {
    const collect = id => f.execute(`return await collect(scope, seats('${id}', 1), 1);`);
    const status = () => f.execute('return await get();');
    assert.equal((await collect('prior')).covered, true);
    let during, acknowledgement;
    f.observe(async event => {
      if (event.toolName !== 'intent.confirm') return;
      // Force a preview, then inspect the private delivery state from a second root.
      JSON.stringify(event.details.result);
      during = await status();
      if (change === 'error') return { isError: true };
      if (change === 'replacement') return { details: { ...event.details, result: { confirmed: 'wrong' } } };
      if (change === 'outage') {
        const registry = f.runner.createContext().modelRegistry, auth = registry.getProviderAuthStatus;
        registry.getProviderAuthStatus = () => ({ configured: false });
        try { acknowledgement = event.details.result.confirmed; }
        finally { registry.getProviderAuthStatus = auth; }
      }
    });
    const stage = await collect('later');
    f.observe(undefined);
    const pending = snapshot => {
      assert.equal(snapshot.workers[0].supersededForEscalation, undefined);
      assert.equal(snapshot.workers[1].deliveryPending, true);
    };
    pending(during);
    assert.equal(stage.covered, change === 'pause');
    if (change === 'outage') assert.equal(acknowledgement, null);
    if (change !== 'pause') {
      pending(await status());
      assert.equal(stage.next, 0);
      const page = await f.execute("return await recoverCompleted(scope, seats('later', 1));");
      assert.equal(page.rows[0].text, 'checked');
    }
    const final = await status();
    assert.equal(final.workers[0].supersededForEscalation, true);
    assert.equal(final.workers[1].deliveryPending, undefined);
    assert.deepEqual(f.sent, ['prior-0', 'later-0']);
  }, { width: 1, hookOrder });
}

async function continued(f, withhold = true) {
  const { scope, run, status } = await reviewProgram(f);
  const assign = (operation, args = {}) => run({ action: 'assign', args: {
    ...scope, worker: 'source', operation, prompt: 'fixture:' + operation, ...args,
  } });
  const first = await assign('first');
  assert.equal(first.status, 'READY_FOR_REVIEW');
  if (withhold) {
    f.observe(e => {
      if (e.toolName === 'intent.assign' && e.input.operation === 'second') return { isError: true };
    });
    await assert.rejects(assign('second', { replyTo: first.run }));
  } else {
    assert.equal((await assign('second', { replyTo: first.run })).status, 'READY_FOR_REVIEW');
  }
  const live = await status();
  const [latest] = live.workers;
  assert.equal(latest.status, 'READY_FOR_REVIEW');
  assert.equal(latest.operation, 'second');
  assert.equal(Boolean(latest.deliveryPending), withhold);
  assert.equal(live.requestBudget.used, 2);
  return { first, latest, live, assign, status };
}

workflowCase('delivery-continuation', 'an unconfirmed ready run cannot fund a same-task or cross-task continuation', async f => {
  const { first, latest, assign, status } = await continued(f);
  for (const task of ['test', 'another']) {
    await assert.rejects(assign('follow-' + task, { task, replyTo: latest.run }), /confirm/i);
  }
  // Retained evidence is for escalation only, not for rewinding the transcript.
  await assert.rejects(assign('rewind', { replyTo: first.run }), /latest run/);
  assert.equal((await status()).requestBudget.used, 2);
  assert.equal(f.sent.length, 2);
}, reusable);

for (const withhold of [true, false]) workflowCase('delivery-retention',
  `a ${withhold ? 'withheld' : 'confirmed'} continuation ${withhold ? 'preserves' : 'replaces'} the previous escalation citation`,
  async f => {
    const { first, latest, live, assign } = await continued(f, withhold);
    assert.equal(live.routes.find(r => r.model === neon).blocked?.council, undefined);
    const escalate = (worker, from) => assign(worker, { worker, model: neon, thinking: 'xhigh',
      role: 'council', question: 'Any issues?', escalateFrom: from.run });
    await assert.rejects(escalate('blocked', withhold ? latest : first), /Escalation/);
    assert.equal((await escalate('allowed', withhold ? first : latest)).status, 'READY_FOR_REVIEW');
    assert.equal(f.sent.length, 3);
  }, reusable);

workflowCase('delivery-retention', 'a newer confirmed sibling supersedes the retained citation even after retirement', async f => {
  const { assign, status } = await continued(f);
  const sibling = await assign('third', { worker: 'new' });
  await f.execute(`return await fabric.tools.call({ref:'intent.retire',args:{grant:scope.grant,worker:'new',replyTo:π.run}});`,
    { payloads: { run: sibling.run } });
  assert.equal((await status()).routes.find(r => r.model === neon).blocked.council, 'prior_required');
  assert.equal(f.sent.length, 3);
}, reusable);

for (const native of [false, true]) for (const deliveryContract of ['absent', 'incompatible', 'legacy', 'unpaged']) {
  workflowCase('confirmation-preflight',
    `${native ? 'native' : 'saved'} program rejects ${deliveryContract} confirmation before reservation, admission or assignment`,
    async f => {
      const { state, base, scope, run, status } = await reviewProgram(f);
      assert.equal(state.plannerVersion, 1);
      const seat = { worker: 'one', operation: 'one', question: 'Check?', prompt: 'fixture:one' };
      const request = { ...base, inputId: state.inputId, allowance: 1, jobs: [{ id: seat.worker, thinking: scope.thinking }] };
      const approved = await run({ action: 'propose', request });
      assert.deepEqual(approved.next, ['one']);
      const calls = [];
      f.observe(e => { if (e.toolName !== 'intent.workers') calls.push(e.toolName); });
      for (const command of [
        { action: 'collect', scope, required: [seat], allowance: 1 },
        { action: 'reviewWave', request, approved, seats: [seat] },
        { action: 'assign', args: { ...scope, ...seat, role: 'secondOpinion' } },
        { action: 'recover', args: { ...scope, worker: 'one', operation: 'one', replyTo: 'original' } },
        { action: 'recoverPage', scope, required: [seat], start: 0 },
      ]) await assert.rejects(run(command), /intent\.confirm/);
      assert.deepEqual(calls, []);
      assert.deepEqual(f.sent, []);
      assert.equal((await status()).requestBudget.used, 0);
      assert.deepEqual((await run({ action: 'propose', request })).next, ['one']);
    }, { native, deliveryContract, width: 1, expectedPeak: 0 });
}

for (const pending of [true, false]) workflowCase('confirmation-result',
  `a correction during recovery rolls back only a first delivery, pending=${pending}`, async f => {
    const prior = await f.execute(`return await receive('assign', {
      ...scope, worker:'prior', operation:'prior', prompt:'fixture:prior'});`);
    assert.equal(prior.status, 'READY_FOR_REVIEW');
    if (pending) f.observe(event => {
      if (event.toolName === 'intent.confirm') return { isError: true };
    });
    const stage = await f.execute("return await collect(scope, seats('later', 1), 1);");
    assert.equal(stage.covered, !pending);
    let corrected = false;
    f.observe(async event => {
      if (event.toolName !== 'intent.workers' || !event.input.received?.length) return;
      const before = event.details.result.workers;
      assert.equal(before[0].supersededForEscalation, true);
      assert.equal(before[1].deliveryPending, undefined);
      corrected = true;
      await f.runner.emitInput('New input', undefined, 'interactive', 'steer');
    });
    await f.execute("return await recoverCompleted(scope, seats('later', 1));");
    f.observe(undefined);
    assert(corrected);
    const live = await f.execute('return await get();');
    assert.equal(live.workers[0].supersededForEscalation, pending ? undefined : true);
    assert.equal(live.routes.find(r => r.activation === 'escalation').blocked?.council, pending ? undefined : 'prior_required');
    assert.deepEqual(f.sent, ['prior', 'later-0']);
  }, { width: 1, twoRoutes: true, escalation: true });

workflowCase('confirmation-result', 'a late assignment cannot undo an earlier completed recovery of the same run', async f => {
  const prior = await f.execute(`return await receive('assign', {
    ...scope, worker:'prior', operation:'prior', prompt:'fixture:prior'});`);
  assert.equal(prior.status, 'READY_FOR_REVIEW');
  let recovered;
  f.observe(async event => {
    if (event.toolName !== 'intent.assign') return;
    const page = await f.execute("return await recoverCompleted(scope, seats('later', 1));");
    recovered = page.rows[0];
    assert.equal(recovered.text, 'checked');
    assert.equal(recovered.run, event.details.result.run);
    await f.runner.emitInput('New input', undefined, 'interactive', 'steer');
  });
  const stage = await f.execute("return await collect(scope, seats('later', 1), 1);");
  assert.equal(stage.covered, false);
  assert(recovered?.run);
  const live = await f.execute('return await get();');
  assert.equal(live.workers[0].supersededForEscalation, true);
  assert.equal(live.workers[1].stale, undefined);
  assert.equal(live.workers[1].run, recovered.run);
  assert.equal(live.routes.find(r => r.activation === 'escalation').blocked?.council, 'prior_required');
  assert.deepEqual(f.sent, ['prior', 'later-0']);
}, { width: 1, twoRoutes: true, escalation: true });

for (const first of ['assignment', 'recovery']) for (const echo of [true, false]) workflowCase('confirmation-result',
  `a completed parallel recovery protects a pending ${first} only after receipt, echo=${echo}`, async f => {
    await f.execute(`return await receive('assign', {
      ...scope, worker:'prior', operation:'prior', prompt:'fixture:prior'});`);
    const collect = () => f.execute("return await collect(scope, seats('later', 1), 1);");
    const recover = () => f.execute("return await recoverCompleted(scope, seats('later', 1));");
    if (first === 'recovery') {
      f.observe(event => { if (event.toolName === 'intent.confirm') return { isError: true }; });
      assert.equal((await collect()).next, 0);
    }
    let second;
    f.observe(async event => {
      if (event.toolName !== 'intent.workers' || !event.input.received?.length || second) return;
      second = 'started';
      // Let another root finish while the first is still in its status hook.
      second = echo ? (await recover()).rows[0] : await f.execute(`
        const w = (await get()).workers[1];
        const r = await fabric.tools.call({ref:'intent.recover',args:{...scope, worker:w.worker,
          operation:w.operation,replyTo:w.run}}) as any;
        const ack = await fabric.tools.call({ref:'intent.confirm',args:{grant:scope.grant,run:r.run,handoff:r.handoff}}) as any;
        return {run:ack.confirmed};`);
      await f.runner.emitInput('New input', undefined, 'interactive', 'steer');
    });
    const result = await (first === 'assignment' ? collect() : recover());
    assert.equal(result.covered, false);
    assert(second?.run);
    const live = await f.execute('return await get();');
    assert.equal(live.workers[1].run, second.run);
    assert.equal(live.workers[0].supersededForEscalation, echo ? true : undefined);
    assert.equal(live.workers[1].stale, echo ? undefined : true);
    assert.equal(live.routes.find(r => r.activation === 'escalation').blocked?.council, echo ? 'prior_required' : undefined);
    assert.deepEqual(f.sent, ['prior', 'later-0']);
  }, { width: 1, twoRoutes: true, escalation: true });

workflowCase('delivery-negotiation', 'host rejects un-negotiated legacy callers and wrong deliveryProtocol before reserving or spending', async f => {
  const { status, scope } = await reviewProgram(f);
  const initial = await status();
  // The workflow fixture explicitly negotiates v2 in its setup call.
  assert.equal(initial.deliveryProtocol, 2);
  const fabric = f.session.agent.state.tools.find(tool => tool.name === 'fabric_exec');
  const rawRoot = async code => {
    const toolCallId = crypto.randomUUID();
    const input = { background: false, code: `const value = await (async () => { ${code} })(); return 'RAW' + JSON.stringify(value) + 'END';` };
    const gate = await f.runner.emitToolCall({ type: 'tool_call', toolName: 'fabric_exec', toolCallId, input });
    assert(!gate?.block);
    const res = await fabric.execute(toolCallId, input, AbortSignal.timeout(15000));
    const text = res.content.map(c => c.text).join('\n');
    const match = text.match(/RAW(.*)END/);
    assert(match, text.slice(0, 500));
    return JSON.parse(match[1]);
  };
  // Discovery without a prior negotiation advertises the newest version.
  assert.equal(await rawRoot(`
    const st = await fabric.tools.call({ref:'intent.workers', args:{}}) as any;
    return st.deliveryProtocol;`), 3);
  const legacyAssign = await rawRoot(`
    const st = await fabric.tools.call({ref:'intent.workers', args:{}}) as any;
    try {
      await fabric.tools.call({ref:'intent.assign', args:{grant:st.grant, task:'test', revision:'r1', boundary:'fixture',
        model:'${scope.model}', thinking:'high', worker:'legacy', operation:'legacy', role:'secondOpinion', question:'Check?', prompt:'fixture:legacy'}});
      return 'allowed';
    } catch (e) { return String(e); }`);
  assert.match(legacyAssign, /Negotiate deliveryProtocol 2/);
  const legacyReserve = await rawRoot(`
    const st = await fabric.tools.call({ref:'intent.workers', args:{}}) as any;
    try {
      await fabric.tools.call({ref:'intent.reserve', args:{grant:st.grant, task:'test', revision:'r1', boundary:'fixture',
        model:'${scope.model}', thinking:'high', operations:['legacy']}});
      return 'allowed';
    } catch (e) { return String(e); }`);
  assert.match(legacyReserve, /Negotiate deliveryProtocol 2/);
  const wrongProto = await rawRoot(`
    try {
      await fabric.tools.call({ref:'intent.workers', args:{deliveryProtocol:1}});
      return 'allowed';
    } catch (e) { return String(e); }`);
  assert.match(wrongProto, /Unsupported deliveryProtocol; expected 2/);
  assert.deepEqual(f.sent, []);
  assert.equal((await status()).requestBudget.used, 0);
  // Negotiating deliveryProtocol: 2 inline on assign works in a fresh root without a separate status call.
  const ok = await rawRoot(`
    const st = await fabric.tools.call({ref:'intent.workers', args:{}}) as any;
    const row = await fabric.tools.call({ref:'intent.assign', args:{grant:st.grant, task:'test', revision:'r1', boundary:'fixture',
      model:'${scope.model}', thinking:'high', worker:'ok', operation:'ok', role:'secondOpinion',
      question:'Check?', prompt:'fixture:ok', deliveryProtocol:2}}) as any;
    const ack = await fabric.tools.call({ref:'intent.confirm', args:{grant:st.grant, run:row.run, handoff:row.handoff}}) as any;
    await fabric.tools.call({ref:'intent.workers', args:{focus:['ok'], received:[ack.delivery]}});
    return row;`);
  assert.equal(ok.status, 'READY_FOR_REVIEW');
  assert.match(ok.briefHash, /^[a-f0-9]{64}$/);
  assert.deepEqual(f.sent, ['ok']);
}, { width: 1, expectedPeak: 1 });

workflowCase('brief-binding', 'host and packaged workflow reject tampered parent briefs and mismatched or missing briefHash before spending', async f => {
  const { scope, base, state, run, status } = await reviewProgram(f);
  const parent = { worker: 'parent', operation: 'parent', question: 'Check A?', prompt: 'fixture:parent' };
  const child = { worker: 'child', operation: 'child', question: 'Follow up?', prompt: 'fixture:child' };
  const stage = await run({ action: 'collect', scope, required: [parent], allowance: 1 });
  assert.equal(stage.covered, true);
  assert.match(stage.rows[0].briefHash, /^[a-f0-9]{64}$/);

  // Tampering with parent question or prompt in collect.after is rejected before any child spend.
  for (const mutated of [{ ...parent, question: 'Different question?' }, { ...parent, prompt: 'fixture:tampered' }]) {
    const blocked = await run({ action: 'collect', scope, required: [child], allowance: 1, after: { required: [mutated], stage } });
    assert.equal(blocked.covered, false);
    assert.equal(blocked.reason, 'Incomplete prerequisite');
  }
  // Raw intent.reserve with missing or mismatched briefHash is rejected by the bridged host pre-spend.
  for (const ref of [
    { worker: 'parent', operation: 'parent', run: stage.rows[0].run },
    { worker: 'parent', operation: 'parent', run: stage.rows[0].run, briefHash: '0'.repeat(64) },
  ]) {
    const err = await f.execute(`try {
      await fabric.tools.call({ref:'intent.reserve', args:{...scope, operations:['raw-child'], requires:[JSON.parse(π.ref)]}});
      return 'allowed';
    } catch (e) { return String(e); }`, { payloads: { ref: JSON.stringify(ref) } });
    assert.match(err, /Required review/);
  }
  // Planner rejects a checkpoint job whose pinned briefHash mismatches the host-recorded briefHash.
  const wrongPlan = await run({ action: 'propose', request: {
    ...base, inputId: state.inputId, allowance: 1,
    jobs: [
      { id: 'parent', thinking: 'high', run: stage.rows[0].run, briefHash: 'f'.repeat(64) },
      { id: 'child', thinking: 'high', dependsOn: ['parent'] },
    ],
  } });
  assert.equal(wrongPlan.status, 'HOLD');
  assert.equal(wrongPlan.assignments[0].reason, 'invalid_checkpoint');
  assert.deepEqual(f.sent, ['parent']);

  // Matching canonical briefHash succeeds through both propose/reviewWave and collect.
  const goodPlan = await run({ action: 'propose', request: {
    ...base, inputId: state.inputId, allowance: 1,
    jobs: [
      { id: 'parent', thinking: 'high', run: stage.rows[0].run, briefHash: stage.rows[0].briefHash },
      { id: 'child', thinking: 'high', dependsOn: ['parent'] },
    ],
  } });
  assert.equal(goodPlan.status, 'READY');
  assert.deepEqual(goodPlan.next, ['child']);
  assert.equal(goodPlan.assignments[1].requires[0].briefHash, stage.rows[0].briefHash);
  const done = await run({ action: 'collect', scope, required: [child], allowance: 1, after: { required: [parent], stage } });
  assert.equal(done.covered, true);
  assert.deepEqual(f.sent, ['parent', 'child']);
  assert.equal((await status()).requestBudget.used, 2);
}, { width: 1, limit: 2 });
