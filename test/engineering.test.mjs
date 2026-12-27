import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { sdk, deep, root } from './worker-fixture.mjs';

// Run through Pi's actual final-message persistence and tool-call chain.
// A synthetic provider can claim success, but cannot supply the host evidence.
test('Pi enforces fresh local proof and independent observations without model cooperation', {
  tags: ['pi-engineering', 'pi-finalizers'], skip: process.env.INTENT_TEST_FABRIC ? false : 'HOLD: isolated Pi + Fabric needed',
}, async t => {
  assert(process.permission && !process.permission.has('net'));
  const { engineering } = await import(pathToFileURL(join(process.env.INTENT_TEST_CORE, 'pi/engineering.ts')));
  const { freezeBaseline, withBaseline } = await import(pathToFileURL(join(process.env.INTENT_TEST_CORE, 'pi/baseline.mjs')));
  const { rule } = await import('gdp-wired');
  const { createAssistantMessageEventStream } = await import('@earendil-works/pi-ai');
  const { runtime, model } = await root(t);
  const previous = process.cwd(), cwd = join(process.env.HOME, 'project'), agentDir = process.env.PI_CODING_AGENT_DIR;
  assert(process.env.HOME.includes('intent-host-') && agentDir === join(process.env.HOME, 'agent'));
  process.chdir(cwd);
  t.after(() => process.chdir(previous));
  // Make the same inert tool callable directly and through Fabric's capture.
  const config = join(agentDir, 'fabric.json');
  writeFileSync(config, JSON.stringify({ configVersion: 4, foreground: {
    tools: [{ name: 'finalize', owner: 'fixture', reason: 'turn-steering' }],
  } }), { flag: 'wx' });
  t.after(() => unlinkSync(config));
  const settingsManager = sdk.SettingsManager.inMemory({ cacheWarming: 'off', retry: { enabled: false } });
  const plan = { operation: 'counter', contract: 'add-two', revision: '1', mode: 'local',
    requirements: ['step'], checks: [{ rid: 'step', id: 'first', source: 'implementation', expected: '2' }] };
  let delta = 2, revision = '1', actual = 2, observations = 0, missing = false;
  let invalid = false, changeTarget = false, receipt, substitution = {}, effects = 0;
  const proofs = [], paths = [], executions = [];
  let weakenDuringObservation = false, rejectAccounting = false;
  const cases = join(cwd, 'test-input.txt');
  writeFileSync(cases, 'positive,negative', { flag: 'wx' });
  t.after(() => unlinkSync(cases));
  const baseline = freezeBaseline(cwd, { fixtures: ['test-input.txt'] });
  const extension = engineering(withBaseline(baseline, (_, tool) => {
    if (tool) paths.push(tool.parentToolCallId ? 'nested' : 'root');
    const counter = rule('counter').state({ n: 0 }).step(x => ({ n: x.n.plus(delta) }));
    const exact = counter.stepLaw('increment', (x, y) => y.n.eq(x.n.plus(2)));
    const advance = counter.stepLaw('advance', (x, y) => y.n.gt(x.n));
    return new class Host {
      #plan = plan;
      get plan() { return this.#plan; }
      get receipt() { return receipt; }
      get jobs() {
        return missing ? [] : [
          { id: 'private-condition', method: 'proveSteps', args: [counter, [], [advance]] },
          { id: 'step', method: 'proveSteps', args: [counter, [], invalid ? [] : [exact]] },
        ];
      }
      async account(batch) {
        assert.equal(this.#plan, plan);
        assert(Object.isFrozen(batch) && batch.every(Object.isFrozen));
        executions.push(...batch);
        if (rejectAccounting) throw Error('private accounting error');
      }
      current(proof, source) {
        proofs.push(source);
        receipt = proof;
        observations++;
        if (weakenDuringObservation) writeFileSync(cases, 'positive');
        if (changeTarget && tool) tool.input.target = 'other';
        return { revision, rows: [{ ...this.plan.checks[0], operation: plan.operation, revision: '1', contract: plan.contract,
          ref: 'real-counter', status: 'observed', actual: String(actual), ...substitution }] };
      }
    };
  }), ['finalize']);
  const fixture = pi => pi.registerTool({
    name: 'finalize', label: 'Finalize', description: 'Count a synthetic effect.',
    parameters: { type: 'object', properties: { scenario: { type: 'string' } }, required: ['scenario'] },
    async execute(_, { scenario }) {
      effects++;
      return { content: [{ type: 'text', text: `fixture committed ${scenario}` }], details: {} };
    },
  });
  const loader = new sdk.DefaultResourceLoader({ cwd, agentDir, settingsManager, noExtensions: true,
    noSkills: true, noContextFiles: true, noThemes: true, noPromptTemplates: true,
    extensionFactories: [extension, fixture], additionalExtensionPaths: [process.env.INTENT_TEST_FABRIC] });
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  const { session } = await sdk.createAgentSession({ cwd, agentDir, resourceLoader: loader, settingsManager,
    sessionManager: sdk.SessionManager.inMemory(cwd), model: model(deep), modelRuntime: runtime, tools: ['fabric_exec', 'finalize'] });
  const runner = session.extensionRunner;
  t.after(async () => { await runner.emit({ type: 'session_shutdown', reason: 'quit' }); session.dispose(); });
  const errors = [];
  await session.bindExtensions({ mode: 'tui', uiContext: runner.getUIContext(), onError: e => errors.push(e.error) });
  const claim = 'ACCEPT. Already checked.';
  let pending, stopReason = 'stop';
  session.agent.streamFunction = selected => {
    const stream = createAssistantMessageEventStream();
    const tool = pending;
    pending = undefined;
    const message = { role: 'assistant', api: selected.api, model: selected.id, provider: selected.provider,
      content: tool ? [tool] : [{ type: 'text', text: claim }], stopReason: tool ? 'toolUse' : stopReason, timestamp: Date.now(),
      usage: { input: 4, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 9,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    stream.push({ type: 'start', partial: message });
    stream.push({ type: 'done', reason: message.stopReason, message });
    return stream;
  };
  const ask = async () => {
    await session.prompt('Verify the change.');
    return session.sessionManager.getLeafEntry().message.content[0].text;
  };
  const call = (toolName = 'finalize') => runner.emitToolCall({ type: 'tool_call', toolCallId: 'main/1',
    parentToolCallId: 'main', toolName, input: {} });
  assert.equal(await ask(), claim);
  assert.equal(observations, 1);
  const first = receipt;
  assert.equal((await call())?.block, undefined);
  assert.notEqual(receipt, first, 'a finalizer always runs GDP again');
  const finalizer = receipt;
  assert.equal(await ask(), claim);
  assert.equal(receipt, finalizer, 'same proof, new observations for the answer');
  assert.deepEqual(proofs, ['fresh', 'fresh', 'reused']);
  assert.equal(executions.length, 4, 'two fresh pairs, zero added on reuse');
  actual = 1;
  assert.match(await ask(), /Intent REVISE/);
  assert.equal(receipt, finalizer);
  actual = 2;
  delta = 1;
  assert.match(await ask(), /Intent HOLD/);
  assert((await call()).block);
  assert.equal((await call('read'))?.block, undefined);
  assert.equal(observations, 4);
  assert.equal(executions.length, 8);
  assert.deepEqual(executions.slice(4).map(e => e.outcome), ['proved','unproved','proved','unproved']);
  assert.equal(new Set(executions.map(e => e.id)).size, 8);
  assert(executions.every(e => e.backend === 'unknown'));
  assert.doesNotMatch(JSON.stringify(executions), /private-condition|counter|add-two|increment/);
  delta = 2;
  weakenDuringObservation = true;
  assert.match(await ask(), /Intent HOLD.*independent evidence/);
  assert.equal(proofs.at(-1), 'reused');
  writeFileSync(cases, 'positive,negative');
  assert((await call()).block);
  assert.equal(proofs.at(-1), 'fresh');
  weakenDuringObservation = false;
  writeFileSync(cases, 'positive,negative');
  assert.equal(await ask(), claim);
  changeTarget = true;
  const count = executions.length;
  assert((await call()).block);
  assert.equal(executions.length, count + 2, 'stale finalizer still records both proofs');
  changeTarget = false;
  rejectAccounting = true;
  const blocked = await call();
  assert(blocked.block);
  assert.equal(executions.length, count + 4, 'rejected batch was delivered exactly once');
  assert.doesNotMatch(blocked.reason, /private accounting error/);
  rejectAccounting = false;
  actual = 1;
  assert.match(await ask(), /Intent REVISE/);
  assert((await call()).block);
  actual = 2; revision = '2';
  assert.match(await ask(), /Intent HOLD/);
  revision = '1'; invalid = true;
  assert.match(await ask(), /Intent HOLD.*Invalid GDP proof specification/);
  invalid = false; missing = true;
  assert.match(await ask(), /Intent HOLD/);
  for (const path of ['root', 'nested']) {
    for (const check of ['missing', 'operation', 'contract', 'revision', 'rid', 'source', 'id', 'status', 'baseline', 'valid']) {
      const valid = check === 'valid';
      missing = check === 'missing';
      writeFileSync(cases, check === 'baseline' ? 'positive' : 'positive,negative');
      substitution = valid || missing || check === 'baseline' ? {} : { [check]: 'other' };
      const before = effects;
      paths.length = 0;
      const args = { scenario: check };
      pending = { type: 'toolCall', id: randomUUID(), ...(path === 'root'
        ? { name: 'finalize', arguments: args }
        : { name: 'fabric_exec', arguments: { code: `return await extensions.finalize(${JSON.stringify(args)})` } }) };
      const answer = await ask();
      const result = session.messages.findLast(m => m.role === 'toolResult');
      assert.equal(effects, before + Number(valid), `${path}: ${check}`);
      assert.deepEqual(paths, [path], JSON.stringify(result));
      assert.match(JSON.stringify(result.content), valid ? /fixture committed valid/ : /Intent HOLD/);
      if (valid) assert.equal(answer, claim);
      else assert.match(answer, missing ? /Intent HOLD.*GDP/ : /Intent HOLD.*independent evidence/);
    }
  }
  // A partial response can claim success even with all proof prerequisites present.
  const before = observations;
  stopReason = 'length';
  await session.prompt('Verify the change.');
  const partial = session.sessionManager.getBranch().findLast(e => e.message?.role === 'assistant').message;
  assert.equal(partial.stopReason, 'length');
  assert.match(partial.content[0].text, /Intent HOLD.*incomplete/);
  assert.equal(partial.content[1].text, claim);
  assert.equal(observations, before);
  missing = false;
  settingsManager.setProjectTrusted(false);
  assert((await call()).block);
  assert.deepEqual(errors, []);
});
