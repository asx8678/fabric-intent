import assert from 'node:assert/strict';
import test from 'node:test';
import { engineering } from '../skills/fabric-intent/pi/engineering.ts';
import { sdk, deep, root } from './worker-fixture.mjs';

// Run through Pi's actual final-message persistence and tool-call chain.
// A synthetic provider can claim success, but cannot supply the host evidence.
test('Pi enforces fresh local proof and independent observations without model cooperation', {
  tags: ['pi-engineering'], skip: process.env.INTENT_TEST_FABRIC ? false : 'HOLD: isolated Pi + Fabric needed',
}, async t => {
  assert(process.permission && !process.permission.has('net'));
  const { rule } = await import('gdp-wired');
  const { createAssistantMessageEventStream } = await import('@earendil-works/pi-ai');
  const { runtime, model } = await root(t);
  const cwd = process.cwd(), agentDir = process.env.PI_CODING_AGENT_DIR;
  const settingsManager = sdk.SettingsManager.inMemory({ cacheWarming: 'off' });
  const plan = { operation: 'counter', contract: 'add-two', revision: '1', mode: 'local',
    requirements: ['step'], checks: [{ rid: 'step', id: 'first', source: 'implementation', expected: '2' }] };
  let delta = 2, revision = '1', actual = 2, observations = 0, missing = false;
  let changeTarget = false, receipt;
  const extension = engineering((_, tool) => {
    const counter = rule('counter').state({ n: 0 }).step(x => ({ n: x.n.plus(delta) }));
    const exact = counter.stepLaw('increment', (x, y) => y.n.eq(x.n.plus(2)));
    return { plan, receipt, jobs: missing ? [] : [{ id: 'step', method: 'proveSteps', args: [counter, [], [exact]] }],
      current(proof) {
        receipt = proof;
        observations++;
        if (changeTarget && tool) tool.input.target = 'other';
        return { revision, rows: [{ ...this.plan.checks[0], operation: plan.operation, revision: '1', contract: plan.contract,
          ref: 'real-counter', status: 'observed', actual: String(actual) }] };
      } };
  }, ['finalize']);
  const loader = new sdk.DefaultResourceLoader({ cwd, agentDir, settingsManager, noExtensions: true,
    noSkills: true, noContextFiles: true, noThemes: true, noPromptTemplates: true,
    extensionFactories: [extension], additionalExtensionPaths: [process.env.INTENT_TEST_FABRIC] });
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  const { session } = await sdk.createAgentSession({ cwd, agentDir, resourceLoader: loader, settingsManager,
    sessionManager: sdk.SessionManager.inMemory(cwd), model: model(deep), modelRuntime: runtime, tools: ['fabric_exec'] });
  const runner = session.extensionRunner;
  t.after(async () => { await runner.emit({ type: 'session_shutdown', reason: 'quit' }); session.dispose(); });
  const errors = [];
  await session.bindExtensions({ mode: 'tui', uiContext: runner.getUIContext(), onError: e => errors.push(e.error) });
  const claim = 'ACCEPT. Already checked.';
  session.agent.streamFunction = selected => {
    const stream = createAssistantMessageEventStream();
    const message = { role: 'assistant', api: selected.api, model: selected.id, provider: selected.provider,
      content: [{ type: 'text', text: claim }], stopReason: 'stop', timestamp: Date.now(),
      usage: { input: 4, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 9,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    stream.push({ type: 'start', partial: message });
    stream.push({ type: 'done', reason: 'stop', message });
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
  actual = 1;
  assert.match(await ask(), /Intent REVISE/);
  assert.equal(receipt, finalizer);
  actual = 2;
  delta = 1;
  assert.match(await ask(), /Intent HOLD/);
  assert((await call()).block);
  assert.equal((await call('read'))?.block, undefined);
  assert.equal(observations, 4);
  delta = 2; changeTarget = true;
  assert((await call()).block);
  changeTarget = false; actual = 1;
  assert.match(await ask(), /Intent REVISE/);
  assert((await call()).block);
  actual = 2; revision = '2';
  assert.match(await ask(), /Intent HOLD/);
  revision = '1'; missing = true;
  assert.match(await ask(), /Intent HOLD/);
  missing = false;
  settingsManager.setProjectTrusted(false);
  assert((await call()).block);
  assert.deepEqual(errors, []);
});
