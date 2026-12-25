import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const sdk = await import('@earendil-works/pi-coding-agent').catch(e => {
  if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e;
});
const integration = (name, fn) => test(name, { tags: ['pi-sdk'], skip: sdk ? false : 'HOLD: local Pi SDK required' }, fn);
const deep = 'deepseek/deepseek-flash', neon = 'google-ai-ultra/gemini-4-neon';

async function root(t) {
  const { InMemoryCredentialStore } = await import('@earendil-works/pi-ai/compat');
  const credentials = new InMemoryCredentialStore();
  await credentials.modify('deepseek', async () => ({ type: 'api_key', key: 'synthetic' }));
  await credentials.modify('google-ai-ultra', async () => ({ type: 'oauth', access: 'synthetic', refresh: 'unused', expires: Date.now() + 86_400_000 }));
  const runtime = await sdk.ModelRuntime.create({ credentials, modelsPath: null, allowModelNetwork: false });
  t.after(() => runtime.dispose());
  const registry = new sdk.ModelRegistry(runtime);
  const model = key => registry.find(...key.split('/'));
  return { runtime, registry, model };
}

function response(body, answer, tokens = 250) {
  const google = body.model === 'gemini-4-neon';
  const events = google ? [
    { event_type: 'step.start', index: 0, step: { type: 'model_output' } },
    { event_type: 'step.delta', index: 0, delta: { type: 'text', text: answer } },
    { event_type: 'step.stop', index: 0 },
    { event_type: 'interaction.completed', interaction: { status: 'completed', id: 'ok' } },
  ] : [{ id: 'fixture', model: body.model, object: 'chat.completion.chunk', created: 1,
    choices: [{ index: 0, delta: { role: 'assistant', content: answer }, finish_reason: 'stop' }],
    usage: { prompt_tokens: tokens, completion_tokens: 8, total_tokens: tokens + 8 } }, '[DONE]'];
  return new Response(events.map(d => `data: ${typeof d === 'string' ? d : JSON.stringify(d)}\n\n`).join(''),
    { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

async function fixture(t) {
  const { createWorkerHost } = await import('../skills/fabric-intent/pi/worker-host.mjs');
  const { runtime, registry, model } = await root(t);
  const sent = [], notices = [], participants = new Map(), settled = [];
  const ctx = {
    mode: 'tui', hasUI: true, cwd: '/fixture', sessionManager: { getSessionId: () => 'session' },
    model: model(neon), modelRegistry: registry, scopedModels: [{ model: model(deep) }, { model: model(neon), thinkingLevel: 'xhigh' }],
    ui: { confirm: async () => true, notify: text => notices.push(text) },
  };
  const state = { answer: 'READY_FOR_REVIEW: OK', tokens: 200, profile: 'trusted' };
  const host = createWorkerHost({ profile: () => state.profile, send: async request => {
    sent.push({ request, body: await request.json() });
    if (state.respond) return state.respond(request);
    return response(sent.at(-1).body, state.answer, state.tokens);
  } });
  t.after(() => host.revoke());
  const control = command => host.command(command, ctx);
  function call() {
    const parentToolCallId = randomUUID();
    host.begin({ toolName: 'fabric_exec', toolCallId: parentToolCallId }, ctx);
    return { parentToolCallId, extensionContext: ctx, signal: new AbortController().signal, participants: {
      register(spec) {
        participants.set(spec.id, spec);
        return { update() {}, settle(result) { settled.push(result); }, dispose() { participants.delete(spec.id); } };
      },
    } };
  }
  const invoke = async (name, args = {}, c = call()) => {
    try { return await host.provider.invoke(name, host.provider.prepareArguments(name, args, c), c); }
    finally { await host.provider.invocationEnded(c.parentToolCallId); }
  };
  const status = () => invoke('workers');
  const args = async options => ({ worker: 'alpha', boundary: 'fixture', task: 'job', revision: 'r1', operation: randomUUID(),
    grant: (await status()).grant, model: deep, thinking: 'max', prompt: 'first marker', ...options });
  const ask = async options => invoke('assign', await args(options));
  return { ctx, sent, notices, state, participants, settled, runtime, model, host, control, invoke, call, status, args, ask };
}

integration('off, refused consent, regrant, fork, detached calls and stale owner fail closed', async t => {
  const f = await fixture(t);
  const old = f.call();
  await assert.rejects(f.status());
  f.ctx.ui.confirm = async () => false;
  await f.control('enable');
  await assert.rejects(f.status());
  f.ctx.ui.confirm = async () => true;
  await f.control('enable');
  const queued = f.call(), request = await f.args();
  await assert.rejects(f.invoke('assign', request, old));
  await f.control('refresh');
  await assert.rejects(f.invoke('assign', request, queued));
  await assert.rejects(f.invoke('assign', request));
  const current = await f.args();
  const c = f.call(); delete c.participants;
  await assert.rejects(f.invoke('assign', current, c));
  f.ctx.sessionManager = { getSessionId: () => 'fork' };
  await assert.rejects(f.status());
  await f.control('refresh');
  await assert.rejects(f.status());
  assert.equal(f.sent.length, 0);
});

integration('Pi startup patterns selecting every available model cannot prompt for a grant', async t => {
  const f = await fixture(t);
  const keys = f.ctx.modelRegistry.getAvailable().map(m => `${m.provider}/${m.id}`);
  let confirmations = 0;
  f.ctx.ui.confirm = async () => { confirmations++; return true; };
  for (const patterns of [['**'], keys]) {
    const { scopedModels } = await sdk.resolveModelScopeWithDiagnostics(patterns, f.runtime);
    assert.equal(scopedModels.length, keys.length);
    f.ctx.scopedModels = scopedModels;
    await f.control(`enable job ${deep} max`);
    assert.match(f.notices.at(-1), /subset/);
    assert(!f.host.enabled());
  }
  assert.equal(confirmations, 0);
  f.ctx.scopedModels = [{ model: f.model(deep) }];
  await f.control('enable');
  assert.equal(confirmations, 1);
  assert(f.host.enabled());
  f.ctx.modelRegistry.getAvailable = () => [f.model(deep)];
  await assert.rejects(f.status(), /subset/);
  assert(!f.host.enabled());
  assert.equal(f.sent.length, 0);
});

integration('grant ∩ live scope ∩ availability; no expansion, pin drift, aliases or fallback', async t => {
  const f = await fixture(t);
  const [d, g] = f.ctx.scopedModels;
  f.ctx.scopedModels = [];
  await f.control('enable'); await assert.rejects(f.status());
  f.ctx.scopedModels = [d]; await f.control('enable');
  f.ctx.scopedModels = [d, g];
  for (const model of [neon, 'deepseek-flash', 'deepseek/deepseek-v4-pro', 'other/deepseek-flash']) await assert.rejects(f.ask({ model }));
  await assert.rejects(f.ask({ thinking: 'medium' }));
  await f.control('refresh');
  await assert.rejects(f.ask({ model: neon, thinking: 'high' }));
  f.ctx.scopedModels = [g];
  await assert.rejects(f.ask());
  f.ctx.scopedModels = [d, g];
  await assert.rejects(f.ask());
  assert.equal(f.sent.length, 0);
  await f.ask({ model: neon, thinking: 'xhigh' });
  assert.equal(f.sent.length, 1);
  const { request, body } = f.sent[0];
  assert.equal(body.model, 'gemini-4-neon'); assert.equal(body.generation_config.thinking_level, 'xhigh');
  assert.equal(request.url, 'https://generativelanguage.googleapis.com/v1beta/interactions:createPerUserQuota');
  assert.equal(request.headers.get('authorization'), 'Bearer synthetic');
  assert.equal(request.redirect, 'error');
  assert.equal(body.store, false);
});

integration('real Pi histories: question, resumption, independent review, no silent model switches or duplicate sends', async t => {
  const f = await fixture(t); await f.control('enable');
  f.state.answer = 'QUESTION: Which package?';
  const first = await f.ask(); assert.equal(first.status, 'QUESTION');
  await assert.rejects(f.ask({ replyTo: first.run, task: 'foreign' }));
  await assert.rejects(f.ask({ replyTo: first.run, operation: first.operation }));
  await assert.rejects(f.ask({ replyTo: first.run, thinking: 'high' }));
  await assert.rejects(f.ask({ replyTo: 'old' }));
  f.state.answer = 'READY_FOR_REVIEW: check it';
  const second = await f.ask({ replyTo: first.run, prompt: 'the root package' });
  await f.ask({ worker: 'beta', prompt: 'fresh' });
  assert.equal(f.sent.length, 3);
  assert.match(JSON.stringify(f.sent[1].body), /Which package/);
  assert.doesNotMatch(JSON.stringify(f.sent[2].body), /Which package|first marker/);
  for (const { request, body } of f.sent) {
    assert.equal(request.url, 'https://api.deepseek.com/chat/completions');
    assert.equal(request.headers.get('authorization'), 'Bearer synthetic');
    assert.equal(body.reasoning_effort, 'max'); assert.equal(body.model, 'deepseek-flash');
    assert.equal(body.tools, undefined);
  }
  assert(first.usage.input > 0 && first.usage.output > 0);
  assert.equal(f.ctx.model.id, 'gemini-4-neon'); assert.equal(f.participants.size, 0);
  assert.equal(f.settled.length, 3);
  await f.invoke('retire', { grant: second.grant, worker: 'alpha', replyTo: second.run });
  await assert.rejects(f.ask({ replyTo: second.run }));
  await f.ask({ prompt: 'fresh' });
  assert.doesNotMatch(JSON.stringify(f.sent.at(-1).body), /Which package/);
});

integration('only a confirmed task, model and effort survives refresh; disclosures cannot cross histories', async t => {
  const f = await fixture(t);
  f.ctx.ui.confirm = async () => 'yes';
  await f.control('enable'); await assert.rejects(f.status());
  f.ctx.ui.confirm = async () => true;
  await f.control(`enable job ${deep} max`);
  for (const action of ['status', 'refresh']) {
    await f.control(action);
    const info = await f.status();
    assert.equal(info.task, 'job');
    assert.deepEqual(info.routes, [{ model: deep, efforts: ['max'] }]);
    await assert.rejects(f.ask({ task: 'other' }), /Task outside/);
    await assert.rejects(f.ask({ thinking: 'low' }));
    await assert.rejects(f.ask({ model: neon, thinking: 'xhigh' }));
  }
  assert.equal(f.sent.length, 0);
  const first = await f.ask();
  await assert.rejects(f.ask({ boundary: 'secret', replyTo: first.run }), /boundary/);
  f.state.answer = `READY_FOR_REVIEW: ${'a'.repeat(4001)}`;
  const next = await f.ask({ replyTo: first.run, revision: 'r2' });
  assert.equal(next.status, 'BLOCKED'); assert(next.truncated);
  assert.equal(f.sent.length, 2);
});

integration('every offered thinking level serializes without clamping on a real Pi turn', async t => {
  const f = await fixture(t);
  delete f.ctx.scopedModels[1].thinkingLevel;
  await f.control('enable');
  const { routes } = await f.status();
  assert.deepEqual(routes, [
    { model: deep, efforts: ['off', 'low', 'high', 'max'] },
    { model: neon, efforts: ['low', 'medium', 'high', 'xhigh'] },
  ]);
  for (const { model, efforts } of routes) for (const thinking of efforts) {
    const reply = await f.ask({ model, thinking, worker: randomUUID() });
    assert.equal(reply.status, 'READY_FOR_REVIEW');
    const { body } = f.sent.at(-1);
    if (model === neon) assert.equal(body.generation_config.thinking_level, thinking);
    else if (thinking === 'off') assert.equal(body.thinking.type, 'disabled');
    else assert.equal(body.reasoning_effort, thinking);
  }
  assert.equal(f.sent.length, 8);
});

integration('scope and generation are rechecked after credential resolution, not just before SDK startup', async t => {
  for (const mutation of ['remove', 'revoke', 'regrant', 'repin', 'profile', 'unavailable', 'full']) {
    const f = await fixture(t); await f.control('enable');
    const entered = Promise.withResolvers(), resume = Promise.withResolvers();
    const reg = f.ctx.modelRegistry, getAuth = reg.getApiKeyAndHeaders.bind(reg);
    reg.getApiKeyAndHeaders = async m => { entered.resolve(); await resume.promise; return getAuth(m); };
    const result = f.ask(); await entered.promise;
    await assert.rejects(f.ask(), /busy/);
    let cleanup;
    if (mutation === 'remove') f.ctx.scopedModels = [];
    if (mutation === 'repin') f.ctx.scopedModels[0].thinkingLevel = 'high';
    if (mutation === 'revoke') cleanup = f.control('disable');
    if (mutation === 'regrant') cleanup = f.control('refresh');
    if (mutation === 'profile') f.state.profile = 'changed';
    if (mutation === 'full') reg.getAvailable = () => f.ctx.scopedModels.map(s => s.model);
    if (mutation === 'unavailable') reg.getAvailable = () => [];
    await Promise.resolve(); resume.resolve();
    await assert.rejects(result); await cleanup;
    assert.equal(f.sent.length, 0, mutation);
  }
});

integration('native threshold summary uses the same guarded path and can be revoked independently', async t => {
  for (const deny of [false, true]) {
    const f = await fixture(t); await f.control('enable');
    // Pi retains the most recent 20,000 estimated tokens. Supply enough real text
    // to cross that cutoff, independently of the provider-reported usage threshold.
    const prompt = 'prior history '.repeat(2200);
    let first = await f.ask({ prompt });
    for (let i = 0; i < 3; i++) first = await f.ask({ replyTo: first.run, prompt });
    const before = f.sent.length;
    const reg = f.ctx.modelRegistry, getAuth = reg.getApiKeyAndHeaders.bind(reg);
    let n = 0;
    reg.getApiKeyAndHeaders = async m => {
      const auth = await getAuth(m);
      if (++n === 2 && deny) f.ctx.scopedModels = [];
      return auth;
    };
    f.state.tokens = f.model(deep).contextWindow - 100;
    const second = f.ask({ replyTo: first.run, prompt: 'latest '.repeat(4000) });
    if (deny) await assert.rejects(second);
    const completed = deny ? undefined : await second;
    assert.equal(n, 2);
    assert.equal(f.sent.length - before, deny ? 1 : 2);
    if (completed) {
      assert.match(JSON.stringify(f.sent.at(-1).body), /conversation to summarize/);
      f.state.tokens = 100;
      const next = await f.ask({ task: 'next', replyTo: completed.run, prompt: 'second task' });
      assert.equal(next.status, 'READY_FOR_REVIEW');
      assert.match(JSON.stringify(f.sent.at(-1).body), /second task/);
      assert.match(JSON.stringify(f.sent.at(-1).body), /summary|summarized/i);
    }
  }
});

integration('late replies after model drift, withdrawal or live scope loss cannot become a review', async t => {
  for (const reason of ['model', 'withdraw', 'scope']) {
    const f = await fixture(t); await f.control('enable');
    const receiving = Promise.withResolvers(), resume = Promise.withResolvers();
    f.state.respond = async () => {
      receiving.resolve(); await resume.promise;
      return response({ model: reason === 'model' ? 'different' : 'deepseek-flash' }, 'READY_FOR_REVIEW: stale');
    };
    const turn = f.ask(); await receiving.promise;
    let closing;
    if (reason === 'withdraw') closing = f.host.provider.close();
    if (reason === 'scope') {
      f.ctx.scopedModels = [f.ctx.scopedModels[1]];
      f.host.revalidate({}, f.ctx);
    }
    resume.resolve();
    await assert.rejects(turn, /reconcile/);
    await closing;
    assert.equal(f.sent.length, 1);
    assert(!f.settled.some(s => s.status === 'completed'));
  }
});

integration('a scope edit alone aborts the removed route and leaves the other request running', async t => {
  const f = await fixture(t); await f.control('enable');
  const both = Promise.withResolvers(), release = Promise.withResolvers();
  const registry = f.ctx.modelRegistry, available = registry.getAvailable.bind(registry);
  let checks = 0;
  registry.getAvailable = () => { checks++; return available(); };
  f.state.respond = async request => {
    const { body } = f.sent.find(s => s.request === request);
    if (f.sent.length === 2) both.resolve();
    await release.promise;
    return response(body, 'READY_FOR_REVIEW: late');
  };
  const removed = assert.rejects(f.ask({ operation: 'op-removed' }), /reconcile/);
  const kept = f.ask({ worker: 'beta', model: neon, thinking: 'xhigh', operation: 'op-kept' });
  await both.promise;
  const signal = id => f.sent.find(s => s.body.model === id).request.signal;
  try {
    f.ctx.scopedModels = [f.ctx.scopedModels[1]];
    // No status command, model_select, manual revalidation or response to wake the host.
    await assert.rejects(delay(2000, null, { signal: signal('deepseek-flash') }), { name: 'AbortError' });
    assert(!signal('gemini-4-neon').aborted);
  } finally { release.resolve(); }
  await removed;
  assert.equal((await kept).status, 'READY_FOR_REVIEW');
  const slots = (await f.status()).workers;
  assert.equal(slots.find(s => s.operation === 'op-removed').status, 'RECONCILE');
  assert.equal(slots.find(s => s.operation === 'op-kept').status, 'READY_FOR_REVIEW');
  assert.equal(f.sent.length, 2);
  const idleChecks = checks;
  await delay(220);
  assert.equal(checks, idleChecks, 'the scope watcher must stop when the last request finishes');
});

integration('stop aborts the transfer and keeps an uncertain request out of the reuse pool', async t => {
  const f = await fixture(t); await f.control('enable');
  const entered = Promise.withResolvers();
  f.state.respond = request => new Promise((_, reject) => {
    request.signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
    entered.resolve();
  });
  const rejected = assert.rejects(f.ask({ operation: 'stop-me' }), /reconcile/);
  await entered.promise;
  const [running] = (await f.status()).workers;
  assert.equal(running.status, 'RUNNING'); assert.equal(running.operation, 'stop-me');
  await f.control('status');
  assert.deepEqual(JSON.parse(f.notices.at(-1)).workers, [running]);
  const participant = [...f.participants.values()][0];
  assert.equal(participant.detached, false); assert.equal(participant.steer, undefined);
  const stop = participant.stop();
  await rejected;
  assert.deepEqual(await stop, { confirmed: true });
  assert.deepEqual((await f.status()).workers, [{ ...running, status: 'RECONCILE' }]);
  await assert.rejects(f.ask(), /quarantined/);
  assert.equal(f.sent.length, 1);
});

integration('one-shot transport denies rewrites, hidden retries, redirects and unapproved tools', async t => {
  const { sender, catalog } = await import('../skills/fabric-intent/pi/worker-transport.mjs');
  const { registry } = await root(t);
  const route = catalog({ modelRegistry: registry }).find(r => r.key === deep);
  const body = { stream: true, model: route.model.id, thinking: { type: 'enabled' }, reasoning_effort: 'max' };
  const options = changes => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, ...changes }) });
  const turn = { registry, thinking: 'max', sends: 0, check() {}, signal: new AbortController().signal };
  const seen = [];
  const create = () => sender(turn, route, req => seen.push(req));
  for (const mutation of [{ model: 'deepseek-v4-pro' }, { reasoning_effort: 'low' }, { thinking: { type: 'disabled' } }, { tools: [{}] }]) {
    await assert.rejects(create()(route.endpoint, options(mutation)));
  }
  await assert.rejects(create()('https://other.invalid/chat/completions', options()));
  assert.equal(seen.length, 0);
  const valid = create();
  await valid(route.endpoint, options());
  await assert.rejects(valid(route.endpoint, options()), /retry/);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].redirect, 'error');
});

integration('independent workers can run concurrently and cannot claim completion', async t => {
  const f = await fixture(t); await f.control('enable');
  const both = Promise.withResolvers();
  f.state.respond = async () => {
    if (f.sent.length === 2) both.resolve();
    await both.promise;
    return response(f.sent[0].body, 'COMPLETED: just believe me');
  };
  const replies = await Promise.all([f.ask({ worker: 'left' }), f.ask({ worker: 'right' })]);
  assert.deepEqual(replies.map(r => r.status), ['BLOCKED', 'BLOCKED']);
  assert.equal(new Set(replies.map(r => r.run)).size, 2);
});

integration('stock profile: RPC does not confer TUI authority; unsafe policy never reaches approval', async t => {
  const { stockProfile, checkApprovals } = await import('../skills/fabric-intent/pi/worker-host.mjs');
  for (const policy of [{ agent: 'auto' }, { default: 'auto' }, { policyHooks: true },
    { actions: { 'intent.*': 'auto' } }, { agent: 'unknown' }]) assert.throws(() => checkApprovals(policy));
  for (const mode of ['allow', 'ask', 'deny']) assert.doesNotThrow(() => checkApprovals({ agent: mode }));
  assert.throws(() => stockProfile({ mode: 'rpc', hasUI: true }), /TUI/);
  const f = await fixture(t); await f.control('enable');
  const args = await f.args(), call = f.call();
  let approvals = 0;
  const dispatch = () => { f.host.provider.prepareArguments('assign', args, call); approvals++; };
  dispatch(); assert.equal(approvals, 1);
  f.state.profile = 'auto';
  assert.throws(dispatch, /policy changed/);
  assert.equal(approvals, 1); assert.equal(f.sent.length, 0);
});

integration('Pi loads the explicit extension through its public CLI loader', async () => {
  const eventBus = sdk.createEventBus();
  const loader = new sdk.DefaultResourceLoader({ cwd: process.cwd(), agentDir: '/__intent_no_agent_dir__', eventBus,
    settingsManager: sdk.SettingsManager.inMemory(), noExtensions: true, noSkills: true, noThemes: true,
    noContextFiles: true, noPromptTemplates: true, additionalExtensionPaths: [
      resolve(process.env.INTENT_TEST_SKILL ?? 'skills/fabric-intent', 'pi/workers.ts'),
    ] });
  await loader.reload();
  const result = loader.getExtensions();
  assert.deepEqual(result.errors, []);
  assert(result.extensions.some(e => e.commands.has('intent-workers')));
  let provider;
  eventBus.emit('pi-fabric:provider:discover:v1', { version: 1, register: p => { provider = p; } });
  assert.deepEqual((await provider.list()).map(d => d.name), ['workers', 'assign', 'retire']);
  await assert.rejects(provider.invoke('assign', {}, {}));
});

// Opt in explicitly. Run with isolated HOME/cwd, a disposable agent directory, and
// node --permission without network access. See references/workers.md.
test('installed Fabric executes a guarded review through its own tool and rejects an unscoped route', {
  tags: ['pi-fabric'],
  skip: process.env.INTENT_TEST_FABRIC ? false : 'HOLD: set INTENT_TEST_FABRIC in a disposable offline host', timeout: 30000,
}, async t => {
  assert(process.permission && !process.permission.has('net'));
  const cwd = process.env.HOME, agentDir = process.env.PI_CODING_AGENT_DIR;
  assert(cwd.includes('intent-host-') && agentDir === `${cwd}/agent`);
  const { runtime, model } = await root(t);
  const sent = [], notices = [], errors = [];
  const entered = Promise.withResolvers(), scopeEdit = Promise.withResolvers();
  // Load the exact distributed entry points and intercept only the final network boundary.
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async req => {
    assert.equal(req.url, 'https://api.deepseek.com/chat/completions');
    const body = await req.json(); sent.push(body);
    if (sent.length === 2 || sent.length === 3) {
      (sent.length === 2 ? entered : scopeEdit).resolve(req);
      return new Promise((_, reject) => req.signal.addEventListener('abort', () => reject(req.signal.reason), { once: true }));
    }
    return response(body, 'READY_FOR_REVIEW: fixture result');
  };
  const settingsManager = sdk.SettingsManager.inMemory({ cacheWarming: 'off' });
  const skill = resolve(process.env.INTENT_TEST_SKILL ?? 'skills/fabric-intent');
  const loader = new sdk.DefaultResourceLoader({ cwd, agentDir, settingsManager, noExtensions: true,
    noSkills: true, additionalSkillPaths: [skill], noContextFiles: true, noThemes: true, noPromptTemplates: true,
    additionalExtensionPaths: [process.env.INTENT_TEST_FABRIC, resolve(skill, 'pi/workers.ts')] });
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  assert.deepEqual(loader.getSkills().skills.map(s => s.name), ['fabric-intent']);
  const { session } = await sdk.createAgentSession({
    cwd, agentDir, resourceLoader: loader, settingsManager, sessionManager: sdk.SessionManager.inMemory(cwd),
    model: model(neon), scopedModels: [{ model: model(deep), thinkingLevel: 'max' }], modelRuntime: runtime,
    tools: ['fabric_exec'],
  });
  const runner = session.extensionRunner;
  t.after(async () => {
    await runner.emit({ type: 'session_shutdown', reason: 'quit' });
    session.dispose();
  });
  const uiContext = { ...runner.getUIContext(), notify: text => notices.push(text), confirm: async () => true };
  await session.bindExtensions({ mode: 'tui', uiContext, onError: e => errors.push(e.error) });
  assert.deepEqual(errors, []);
  await session.prompt('/intent-workers enable');
  assert.match(notices.at(-1) ?? '', /workers enabled/);
  const fabric = session.agent.state.tools.find(tool => tool.name === 'fabric_exec');
  assert(fabric, `Found ${session.getActiveToolNames()}`);
  async function execute(key, background = false, query) {
    const id = randomUUID();
    const input = { background, code: query ?? `const v = await tools.call({ ref: 'intent.workers', args: {} }) as any;
      return await tools.call({ ref: 'intent.assign', args: { grant:v.grant, model:'${key}', thinking:'max',
        worker:'${id}', boundary:'fixture', task:'t', operation:'${id}', revision:'r', prompt:'synthetic' } });` };
    const check = await runner.emitToolCall({ type: 'tool_call', toolName: 'fabric_exec', toolCallId: id, input });
    assert(!check?.block);
    const result = await fabric.execute(id, input, AbortSignal.timeout(15000));
    return result.content.map(c => c.text).join('\n');
  }
  assert.match(await execute(deep), /fixture result/);
  assert.equal(sent.length, 1);
  const launched = await execute(deep, true);
  assert.match(launched, /background|task/i);
  const pending = await entered.promise;
  const members = await execute(deep, false, 'return await agents.members();');
  const id = members.match(/provider:intent:[a-f0-9-]{36}/)?.[0];
  assert(id, members.slice(0, 300));
  const stopped = await execute(deep, false, `return await agents.stop({id:'${id}'});`);
  assert.match(stopped, /\bconfirmed\b/); assert(pending.signal.aborted);
  const listing = await execute(deep, false, `return await tools.call({ref:'intent.workers', args:{}});`);
  assert.match(listing, /READY_FOR_REVIEW/);
  assert.match(listing, /RECONCILE/);
  const active = execute(deep).catch(e => e.message);
  const transfer = await scopeEdit.promise;
  session.setScopedModels([{ model: model(neon) }]);
  await assert.rejects(delay(2000, null, { signal: transfer.signal }), { name: 'AbortError' });
  assert.match(await active, /reconcile/i);
  const rejected = await execute(deep).catch(e => e.message);
  assert.match(rejected, /no longer authorized/i);
  assert.equal(sent.length, 3);
  assert.equal(session.model.id, 'gemini-4-neon');
  await runner.emit({ type: 'session_before_fork', entryId: 'synthetic' });
  await session.prompt('/intent-workers status');
  assert.match(notices.at(-1), /"enabled": false/);
  assert.deepEqual(errors, []);
});
