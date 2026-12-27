import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sdk, deep, neon, manualProfile, root, response } from './worker-fixture.mjs';

// Run the actual shipped TypeScript block through the stock guest, not a JS reimplementation.
export function workflowCase(tag, name, check, {
  limit = 6, width = 2, modelLimit = limit, expectedPeak = width,
  answer = () => 'checked', reply, twoRoutes = false, askAssignments = false, escalation = false,
} = {}) {
  test(name, { tags: [tag].flat(), timeout: 30000, skip: process.env.INTENT_TEST_FABRIC ? false : 'HOLD: isolated Pi + Fabric needed' }, async t => {
    const home = process.env.HOME, agentDir = process.env.PI_CODING_AGENT_DIR;
    assert(process.permission && !process.permission.has('net'));
    assert(home.includes('intent-host-') && agentDir === `${home}/agent`);
    const cwd = askAssignments ? resolve(home, 'approval') : home;
    const skill = resolve(process.env.INTENT_TEST_SKILL ?? 'skills/fabric-intent');
    const doc = readFileSync(resolve(skill, 'references/workflows.md'), 'utf8');
    const example = doc.match(/```ts\n([\s\S]*?)\n```/)?.[1];
    assert(example);
    const { runtime, model } = await root(t);
    const policy = manualProfile();
    policy.reviewAuthorization = { maxParallel: width, maxRequestsPerTask: limit, maxCouncilRounds: 1 };
    Object.assign(policy.models[0], { roles: ['secondOpinion'], maxRequests: modelLimit, thinking: 'high' });
    if (askAssignments || escalation) policy.models[0].roles.push('worker');
    if (escalation) Object.assign(policy.models[1], { roles: ['main', 'council'], activation: 'escalation' });
    else if (twoRoutes) policy.models[1].roles.push('secondOpinion');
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
      // The first wave must overlap without relying on wall-clock delays.
      if (id === 'occupied-0') { occupied.resolve(); await release.promise; }
      if (id === 'slow-2' || id === 'slow-3') {
        try {
          await new Promise((_, reject) => {
            req.signal.throwIfAborted();
            req.signal.addEventListener('abort', () => reject(req.signal.reason), { once: true });
          });
        } finally { active--; }
      }
      if (sent.length >= expectedPeak) pair.resolve();
      await pair.promise;
      active--;
      if (reply) return response(body, reply(id));
      const clipped = id === 'fail-0';
      return response(body, id === 'ask-1' ? 'QUESTION: Which report?' : 'READY_FOR_REVIEW: ' + answer(id), 250, clipped ? 'length' : 'stop');
    });
    const settingsManager = sdk.SettingsManager.inMemory({ cacheWarming: 'off' });
    const loader = new sdk.DefaultResourceLoader({ cwd, agentDir, settingsManager, noExtensions: true, noSkills: true, additionalSkillPaths: [skill],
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
    const program = (body, literal = false) => `${example}
        const get = async () => await fabric.tools.call({ref:'intent.workers', args:{}}) as Snapshot;
        const scope: Scope = {grant:(await get()).grant,task:'test',revision:'r1',boundary:'fixture',model:'${deep}',thinking:'high'};
        const seats = (prefix:string,n:number) => Array.from({length:n},(_,i)=>({worker:prefix+'-'+i,
          operation:'op-'+prefix+'-'+i,question:'Any issue?',prompt:'fixture:'+prefix+'-'+i}));
        const value = await (async()=>{${body}})();
        return ${literal ? 'value' : "'TRACE'+JSON.stringify(value)+'END'"};`;
    const execute = async (body, { literal = false, ...options } = {}) => {
      const toolCallId = crypto.randomUUID();
      const input = { background: false, code: program(body, literal), ...options };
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
    await check({ session, program, execute, sent, occupied: occupied.promise, release: release.resolve,
      runner, observe: fn => { observe = fn; }, dropRoute, policyReads: () => policyReads, t });
    assert.equal(peak, expectedPeak);
    assert.equal(active, 0);
    assert.deepEqual(errors, []);
  });
}
