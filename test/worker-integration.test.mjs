import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

function response(body, answer, tokens = 250, finishReason = 'stop') {
  const google = body.model === 'gemini-4-neon';
  const events = google ? [
    { event_type: 'step.start', index: 0, step: { type: 'model_output' } },
    { event_type: 'step.delta', index: 0, delta: { type: 'text', text: answer } },
    { event_type: 'step.stop', index: 0 },
    { event_type: 'interaction.completed', interaction: { status: 'completed', id: 'ok', model: body.responseModel } },
  ] : [{ id: 'fixture', model: body.model, object: 'chat.completion.chunk', created: 1,
    choices: [{ index: 0, delta: { role: 'assistant', content: answer }, finish_reason: finishReason }],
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

integration('availability tracks every route transition without granting or restoring consent', async t => {
  const f = await fixture(t);
  const [d, g] = f.ctx.scopedModels;
  f.ctx.scopedModels = [d];
  await f.control('enable');
  async function check(availability) {
    const info = await f.status();
    await f.control('status');
    assert.deepEqual(JSON.parse(f.notices.at(-1)), JSON.parse(JSON.stringify(info)));
    assert.equal(info.enabled, true);
    assert.equal(info.availability, availability);
    assert.deepEqual(info.routes.map(r => r.model), availability === 'available' ? [deep] : []);
    if (availability === 'reapproval_required') assert.match(info.hint, /\/intent-workers refresh/);
    if (availability === 'unavailable') assert.match(info.hint, /availability/i);
    if (availability === 'available') assert.equal(info.hint, undefined);
    return info.grant;
  }
  const grant = await check('available');
  const registry = f.ctx.modelRegistry, auth = registry.getProviderAuthStatus.bind(registry);
  registry.getProviderAuthStatus = () => ({ configured: false });
  assert.equal(await check('unavailable'), grant);
  await assert.rejects(f.ask(), /no longer authorized/);
  registry.getProviderAuthStatus = auth;
  assert.equal(await check('available'), grant);
  f.ctx.scopedModels = [g];
  assert.equal(await check('reapproval_required'), grant);
  f.ctx.scopedModels = [d];
  f.ctx.ui.confirm = async () => false;
  await f.control('refresh');
  assert.equal(await check('reapproval_required'), grant);
  await assert.rejects(f.ask(), /no longer authorized/);
  f.ctx.ui.confirm = async () => true;
  await f.control('refresh');
  assert.notEqual(await check('available'), grant);
  assert.equal(f.sent.length, 0);
  await f.control('disable');
  await f.control('status');
  assert.deepEqual(JSON.parse(f.notices.at(-1)), { enabled: false, availability: 'disabled', reconciliation: [] });
  await assert.rejects(f.status());
});

integration('real Pi histories: question, resumption, independent review, no silent model switches or duplicate sends', async t => {
  const f = await fixture(t); await f.control('enable');
  const order = 'O17 at 2025-04-01T03:30:00Z';
  f.state.answer = 'QUESTION: Which outputs?';
  const first = await f.ask({ prompt: `${order}: include in March using America/New_York?` });
  assert.equal(first.status, 'QUESTION');
  await assert.rejects(f.ask({ replyTo: first.run, task: 'foreign' }));
  await assert.rejects(f.ask({ replyTo: first.run, operation: first.operation }));
  await assert.rejects(f.ask({ replyTo: first.run, thinking: 'high' }));
  await assert.rejects(f.ask({ replyTo: 'old' }));
  f.state.answer = 'READY_FOR_REVIEW: Exclude O17 from both.';
  const update = 'Report and CSV. UTC replaces America/New_York.';
  const second = await f.ask({ replyTo: first.run, revision: 'r2', prompt: update });
  const independent = `${order}: include in the March report and CSV using UTC?`;
  await f.ask({ worker: 'beta', revision: 'r2', prompt: independent });
  assert.equal(f.sent.length, 3);
  const resumed = f.sent[1].body.messages;
  assert(JSON.stringify(resumed).includes(order));
  assert.match(JSON.stringify(resumed), /Which outputs/);
  assert(JSON.stringify(resumed.at(-1)).includes(update));
  const fresh = JSON.stringify(f.sent[2].body);
  assert(fresh.includes(independent));
  assert.doesNotMatch(fresh, /Which outputs|New_York|Exclude O17/);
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
  assert.doesNotMatch(JSON.stringify(f.sent.at(-1).body), /Which outputs|O17/);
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

integration('empty-looking inputs never send, free a blocked task or turn an empty response into evidence', async t => {
  for (const [model, thinking] of [[deep, 'high'], [neon, 'xhigh']]) {
    const f = await fixture(t); await f.control('enable');
    const route = { model, thinking };
    await assert.rejects(f.ask({ ...route, prompt: '\u200b\u0007' }), /text assignment/);
    assert.equal(f.sent.length, 0);
    assert.deepEqual((await f.status()).workers, []);
    f.state.answer = 'READY_FOR_REVIEW: \u200b';
    const bad = await f.ask(route);
    assert.equal(bad.status, 'BLOCKED'); assert.equal(bad.replyIssue, 'invalid_format');
    assert.equal((await f.status()).workers[0].replyIssue, 'invalid_format');
    await assert.rejects(f.ask({ ...route, replyTo: bad.run, task: 'other' }), /question/);
    assert.equal(f.sent.length, 1);
    f.state.answer = 'READY_FOR_REVIEW: 🧑‍💻';
    const fixed = await f.ask({ ...route, replyTo: bad.run, prompt: 'Answer in Arabic: \u200fمرحبا' });
    assert.equal(fixed.status, 'READY_FOR_REVIEW'); assert.equal(fixed.text, '🧑‍💻');
    assert(JSON.stringify(f.sent.at(-1).body).includes('\u200fمرحبا'));
    f.state.answer = '\u200b';
    await assert.rejects(f.ask({ ...route, replyTo: fixed.run }), /empty_reply.*reconcile/);
    const info = await f.status();
    assert.equal(info.workers[0].status, 'RECONCILE');
    assert.equal(info.reconciliation[0].code, 'empty_reply');
    assert.equal(f.sent.length, 3);
  }
});

integration('verified reply issues stay local to the latest run and permit a same-task correction', async t => {
  for (const [model, thinking] of [[deep, 'high'], [neon, 'xhigh']]) {
    const f = await fixture(t); await f.control('enable');
    const route = { model, thinking };
    f.state.answer = 'DONE: PRIVATE malformed reply';
    const bad = await f.ask(route);
    assert.equal(bad.status, 'BLOCKED'); assert.equal(bad.replyIssue, 'invalid_format');
    assert.equal(bad.truncated, false); assert.doesNotMatch(bad.text, /PRIVATE/);
    assert.equal((await f.status()).workers[0].replyIssue, 'invalid_format');
    await assert.rejects(f.ask({ ...route, task: 'other', replyTo: bad.run }), /question/);
    await assert.rejects(f.ask({ ...route, replyTo: bad.run, operation: bad.operation }), /duplicate/);
    assert.equal(f.sent.length, 1);

    f.state.answer = `READY_FOR_REVIEW: ${'x'.repeat(3999)}😀`;
    const clipped = await f.ask({ ...route, replyTo: bad.run, prompt: 'Use the requested prefix.' });
    assert.equal(clipped.status, 'BLOCKED'); assert.equal(clipped.replyIssue, 'truncated');
    assert.equal(clipped.truncated, true); assert.equal(clipped.text, 'x'.repeat(3999));
    await f.control('status');
    const info = JSON.parse(f.notices.at(-1));
    assert.equal(info.workers[0].replyIssue, 'truncated');
    assert.deepEqual(info.reconciliation, []);
    assert.doesNotMatch(JSON.stringify(info), /PRIVATE|xxxx/);
    await assert.rejects(f.ask({ ...route, replyTo: bad.run }), /latest run/);

    f.state.answer = `READY_FOR_REVIEW: ${'y'.repeat(4000)}`;
    const fixed = await f.ask({ ...route, replyTo: clipped.run, prompt: 'Shorten the evidence.' });
    assert.equal(fixed.status, 'READY_FOR_REVIEW'); assert.equal(fixed.text.length, 4000);
    assert.equal(fixed.truncated, false); assert.equal(fixed.replyIssue, undefined);
    assert.equal((await f.status()).workers[0].replyIssue, undefined);
    assert.equal(f.sent.length, 3);
  }
});

integration('a provider length stop is not a locally clipped reply', async t => {
  const f = await fixture(t); await f.control('enable');
  f.state.respond = () => response(f.sent.at(-1).body, 'READY_FOR_REVIEW: partial', 250, 'length');
  await assert.rejects(f.ask(), /output_limit.*reconcile/);
  const state = await f.status();
  assert.equal(state.reconciliation[0].code, 'output_limit');
  assert.equal(state.workers[0].status, 'RECONCILE');
  assert.equal(state.workers[0].replyIssue, undefined);
  await assert.rejects(f.ask({ replyTo: state.workers[0].run }), /quarantined/);
  assert.equal(f.sent.length, 1);
});

integration('every offered thinking level serializes without clamping on a real Pi turn', async t => {
  const f = await fixture(t);
  delete f.ctx.scopedModels[1].thinkingLevel;
  await f.control('enable');
  const { routes, limits } = await f.status();
  assert.deepEqual(limits, { promptUtf16: 32000, maxGenerationTokens: 4096, replyBodyUtf16: 4000 });
  const assign = await f.host.provider.describe('assign');
  assert.equal(assign.inputSchema.properties.prompt.maxLength, limits.promptUtf16);
  assert.deepEqual(routes, [
    { model: deep, efforts: ['off', 'low', 'high', 'max'] },
    { model: neon, efforts: ['low', 'medium', 'high', 'xhigh'] },
  ]);
  for (const { model, efforts } of routes) for (const thinking of efforts) {
    const reply = await f.ask({ model, thinking, worker: randomUUID() });
    assert.equal(reply.status, 'READY_FOR_REVIEW');
    const { body } = f.sent.at(-1);
    const instructions = model === neon ? body.system_instruction : body.messages[0].content;
    assert.match(instructions, /4096 tokens/);
    assert.match(instructions, /4000 UTF-16 code units/);
    for (const prefix of ['QUESTION:', 'BLOCKED:', 'READY_FOR_REVIEW:']) assert(instructions.includes(prefix));
    assert.equal(model === neon ? body.generation_config.max_output_tokens : body.max_tokens, 4096);
    if (model === neon) assert.equal(body.generation_config.thinking_level, thinking);
    else if (thinking === 'off') assert.equal(body.thinking.type, 'disabled');
    else assert.equal(body.reasoning_effort, thinking);
  }
  assert.equal(f.sent.length, 8);
});

test('a prepared brief is exact, single-use, root-bound and invalidated by corrections', {
  tags: ['brief'], skip: sdk ? false : 'HOLD: local Pi SDK required',
}, async t => {
  const f = await fixture(t); await f.control('enable');
  const { provider } = f.host;
  const prompt = '  Check March. No edits. Discuss {previous} literally. 🚀\n';
  const c = f.call();
  const prepare = args => provider.prepareArguments('assign', args, c);
  const send = (args, call = c) => provider.invoke('assign', args, call);
  await assert.rejects(send(await f.args({ prompt })), /brief/);
  for (const change of [{ prompt: 'Check February. No edits.' }, { prompt: prompt.trim() },
    { revision: 'r2' }, { boundary: 'other' }, { worker: 'beta' }, { task: 'two' }, { thinking: 'low' },
    { model: neon, thinking: 'xhigh' }, { replyTo: 'stale' }, { grant: 'other' }]) {
    const args = await f.args({ prompt });
    const candidate = prepare(args);
    Object.assign(candidate, change);
    await assert.rejects(send(candidate), /changed/);
    await assert.rejects(send(args), /brief/);
    assert.throws(() => prepare(args), /uplicate/);
  }
  const once = prepare(await f.args({ prompt }));
  assert.throws(() => prepare({ ...once, prompt: 'different' }), /uplicate/);
  await assert.rejects(send(once), /brief/);
  const before = prepare(await f.args({ prompt }));
  await assert.rejects(send(before, f.call()), /brief/);
  f.host.invalidateBriefs();
  await assert.rejects(send(before), /stale/);
  const fresh = await f.args({ prompt });
  assert.throws(() => prepare(fresh), /Input changed/);
  assert.equal(f.sent.length, 0);
  await provider.invocationEnded(c.parentToolCallId);
  for (const route of [{ model: deep, thinking: 'max' }, { model: neon, thinking: 'xhigh' }]) {
    const reply = await f.ask({ ...route, prompt, worker: randomUUID() });
    assert.equal(reply.status, 'READY_FOR_REVIEW');
    const body = f.sent.at(-1).body;
    assert.deepEqual((body.input ?? body.messages).at(-1).content, [{ type: 'text', text: prompt }]);
    assert(!JSON.stringify(await f.status()).includes('Check March'));
  }
});

integration('a correction or mutation while credentials resolve blocks the primary send', async t => {
  for (const cause of ['input', 'queued', 'mutate', 'ended']) {
    const f = await fixture(t); await f.control('enable');
    const c = f.call(), args = f.host.provider.prepareArguments('assign', await f.args(), c);
    const registry = f.ctx.modelRegistry, auth = registry.getApiKeyAndHeaders.bind(registry);
    let entered = false;
    registry.getApiKeyAndHeaders = async model => {
      entered = true;
      if (cause === 'input') f.host.invalidateBriefs();
      if (cause === 'queued') f.ctx.hasPendingMessages = () => true;
      if (cause === 'mutate') args.prompt = 'unreviewed';
      if (cause === 'ended') await f.host.provider.invocationEnded(c.parentToolCallId);
      return auth(model);
    };
    await assert.rejects(f.host.provider.invoke('assign', args, c), /No request sent/);
    assert(entered); assert.equal(f.sent.length, 0);
    assert.deepEqual((await f.status()).reconciliation, []);
  }
});

test('a correction during a sent review keeps the receipt but not the obsolete answer', {
  tags: ['post-send'], skip: sdk ? false : 'HOLD: local Pi SDK required',
}, async t => {
  for (const [model, thinking, queued] of [[deep, 'high', false], [neon, 'xhigh', true]]) {
    const f = await fixture(t); await f.control('enable');
    const route = { model, thinking };
    const sent = Promise.withResolvers(), resume = Promise.withResolvers();
    f.state.respond = async () => {
      sent.resolve(); await resume.promise;
      return response(f.sent.at(-1).body, 'READY_FOR_REVIEW: obsolete March result');
    };
    const pending = f.ask({ ...route, prompt: 'Check March.' });
    await sent.promise;
    if (queued) f.ctx.hasPendingMessages = () => true;
    else f.host.invalidateBriefs();
    resume.resolve();
    const result = await pending;
    f.ctx.hasPendingMessages = () => false;
    const info = await f.status();
    await f.control('status');
    const human = JSON.parse(f.notices.at(-1));
    for (const row of [result, info.workers[0], human.workers[0]]) {
      assert.equal(row.status, 'BLOCKED'); assert.equal(row.replyIssue, 'superseded');
      assert.equal(row.stale, true); assert.equal(row.revision, 'r1');
      assert.equal(row.run, result.run); assert.equal(row.operation, result.operation);
      assert.deepEqual(row.requests, [{ phase: 'primary', httpStatus: 200 }]);
      assert.doesNotMatch(JSON.stringify(row), /obsolete March/);
    }
    assert.deepEqual(info.reconciliation, []);
    assert(!f.settled.some(s => s.summary === 'READY_FOR_REVIEW'));
    await assert.rejects(f.ask({ ...route, task: 'other', replyTo: result.run }), /question/);
    await assert.rejects(f.ask({ ...route, operation: result.operation, replyTo: result.run }), /duplicate/);
    assert.equal(f.sent.length, 1);
    f.state.respond = undefined;
    f.state.answer = 'READY_FOR_REVIEW: April';
    const fresh = await f.ask({ ...route, revision: 'r2', prompt: 'April replaces March.', replyTo: result.run });
    assert.equal(fresh.status, 'READY_FOR_REVIEW'); assert.equal(fresh.text, 'April');
    assert(!fresh.stale); assert.equal((await f.status()).workers[0].replyIssue, undefined);
    assert.equal(f.sent.length, 2);
  }
});

integration('input changes do not turn an uncertain send into a superseded reply', async t => {
  const f = await fixture(t); await f.control('enable');
  f.state.respond = () => { f.host.invalidateBriefs(); throw Error('lost reply'); };
  await assert.rejects(f.ask(), /reconcile/);
  const info = await f.status();
  assert.equal(info.workers[0].status, 'RECONCILE');
  assert.equal(info.reconciliation[0].requests.length, 1);
  assert.equal(f.sent.length, 1);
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

test('native summaries require live authorization and matching response identity before reuse', {
  tags: ['summary-model'], skip: sdk ? false : 'HOLD: local Pi SDK required',
}, async t => {
  for (const mode of ['valid', 'revoke', 'mismatch']) {
    const f = await fixture(t); await f.control('enable');
    // Pi retains the most recent 20,000 estimated tokens. Supply enough real text
    // to cross that cutoff, independently of the provider-reported usage threshold.
    const prompt = 'prior history '.repeat(2200);
    const order = 'O17 at 2025-04-01T03:30:00Z';
    let first = await f.ask({ prompt: `${order}: March in America/New_York, report and CSV. ${prompt}` });
    for (let i = 0; i < 3; i++) first = await f.ask({ replyTo: first.run, prompt });
    const before = f.sent.length;
    const reg = f.ctx.modelRegistry, getAuth = reg.getApiKeyAndHeaders.bind(reg);
    let n = 0;
    reg.getApiKeyAndHeaders = async m => {
      const auth = await getAuth(m);
      if (++n === 2 && mode === 'revoke') f.ctx.scopedModels = [];
      return auth;
    };
    // The synthetic summary retains the old zone but loses the order and the two outputs.
    f.state.answer = 'READY_FOR_REVIEW: Earlier cutoff: America/New_York.';
    f.state.tokens = f.model(deep).contextWindow - 100;
    f.state.respond = () => n === 1
      ? response(f.sent.at(-1).body, f.state.answer, f.state.tokens)
      : response(mode === 'mismatch' ? { model: 'unexpected-model' } : f.sent.at(-1).body,
        mode === 'mismatch' ? 'PRIVATE summary' : f.state.answer, 137);
    const second = f.ask({ replyTo: first.run, prompt: 'latest '.repeat(4000) });
    if (mode === 'mismatch') {
      await assert.rejects(second, /model_mismatch.*reconcile/);
      const info = await f.status(), slot = info.workers[0];
      assert.equal(slot.status, 'RECONCILE');
      assert.equal(info.reconciliation[0].code, 'model_mismatch');
      assert.deepEqual(info.reconciliation[0].requests.map(r => r.phase), ['primary', 'summary']);
      assert.doesNotMatch(JSON.stringify(info), /PRIVATE/);
      await assert.rejects(f.ask({ replyTo: slot.run }), /quarantined/);
    }
    if (mode === 'revoke') await assert.rejects(second);
    const completed = mode === 'valid' ? await second : undefined;
    assert.equal(n, 2);
    assert.equal(f.sent.length - before, mode === 'revoke' ? 1 : 2);
    if (completed) {
      assert.match(JSON.stringify(f.sent.at(-1).body), /conversation to summarize/);
      assert.deepEqual(completed.requests.map(r => r.phase), ['primary', 'summary']);
      // usage is the primary reply only. The synthetic 137 + 8 summary is a separate call.
      assert.equal(completed.usage.input + completed.usage.output, f.state.tokens + 8);
      delete f.state.respond;
      f.state.tokens = 100;
      const next = await f.ask({ task: 'next', replyTo: completed.run, revision: 'march-r2', prompt: 'Recheck.' });
      assert.equal(next.status, 'READY_FOR_REVIEW');
      const thin = JSON.stringify(f.sent.at(-1).body);
      assert.match(thin, /summary|summarized/i);
      assert.match(thin, /America\/New_York/);
      assert.doesNotMatch(thin, /march-r2|O17|report and CSV/);
      const amended = `UTC replaces New York. ${order}: include in March report and CSV?`;
      await f.ask({ task: 'next', replyTo: next.run, revision: 'march-r2', prompt: amended });
      assert(JSON.stringify(f.sent.at(-1).body.messages.at(-1)).includes(amended));
      assert.equal(f.sent.length - before, 4);
    }
  }
});

integration('Google interactions reject a conflicting model when the provider reports one', async t => {
  const f = await fixture(t); await f.control('enable');
  f.state.respond = () => response({ ...f.sent.at(-1).body, responseModel: 'other' }, 'READY_FOR_REVIEW: wrong');
  await assert.rejects(f.ask({ model: neon, thinking: 'xhigh' }), /model_mismatch.*reconcile/);
  assert.equal((await f.status()).reconciliation[0].code, 'model_mismatch');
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
    await f.control('status');
    const [record] = JSON.parse(f.notices.at(-1)).reconciliation;
    assert.equal(record.code, { model: 'model_mismatch', withdraw: 'revoked', scope: 'scope_lost' }[reason]);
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

integration('stop by run isolates two labeled reviews; disable retains both uncertain operations', async t => {
  const f = await fixture(t); await f.control('enable');
  const entered = Promise.withResolvers();
  f.state.respond = request => new Promise((_, reject) => {
    request.signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
    if (f.sent.length === 2) entered.resolve();
  });
  const rejected = assert.rejects(f.ask({ operation: 'stop-me' }), /reconcile/);
  const other = assert.rejects(f.ask({ worker: 'beta', operation: 'keep-me' }), /reconcile/);
  await entered.promise;
  const { workers } = await f.status();
  assert.equal(workers.length, 2);
  for (const w of workers) {
    assert.equal(w.status, 'RUNNING');
    assert.equal(f.participants.get(w.run).label, `Intent review · ${w.run.slice(-8)}`);
  }
  assert.equal(new Set([...f.participants.values()].map(p => p.label)).size, 2);
  await f.control('status');
  assert.deepEqual(JSON.parse(f.notices.at(-1)).workers, workers);
  const running = workers.find(w => w.operation === 'stop-me');
  const participant = f.participants.get(running.run);
  assert.equal(participant.detached, false); assert.equal(participant.steer, undefined);
  const stop = participant.stop();
  await rejected;
  assert.deepEqual(await stop, { confirmed: true });
  const stopped = await f.status();
  assert.deepEqual(stopped.workers.find(w => w.run === running.run), { ...running, status: 'RECONCILE' });
  assert.equal(stopped.workers.find(w => w.operation === 'keep-me').status, 'RUNNING');
  assert.equal(stopped.reconciliation[0].code, 'cancelled');
  await assert.rejects(f.ask(), /quarantined/);
  assert.equal(f.sent.length, 2);
  await f.control('disable'); await other;
  await f.control('status');
  const disabled = JSON.parse(f.notices.at(-1));
  assert.deepEqual(disabled.reconciliation.map(r => [r.operation, r.code]), [['stop-me', 'cancelled'], ['keep-me', 'revoked']]);
  assert.equal(f.participants.size, 0);
});

integration('post-send failures retain distinct, nonsecret receipts on both exact routes', async t => {
  for (const [model, thinking] of [[deep, 'max'], [neon, 'xhigh']]) {
    const f = await fixture(t); await f.control('enable');
    const options = { model, thinking };
    assert.equal((await f.ask({ ...options, worker: 'healthy' })).status, 'READY_FOR_REVIEW');
    for (const [code, status] of [['authentication', 401], ['rate_limit', 429], ['provider_error', 503],
      ['transport', undefined], ['empty_reply', 200]]) {
      const operation = `offline-${code}`;
      f.state.respond = async () => {
        if (!status) throw Error('PRIVATE error');
        const res = status === 200 ? response(f.sent.at(-1).body, '') : new Response('PRIVATE body', { status });
        res.headers.set(model === deep ? 'x-request-id' : 'x-goog-request-id', 'req-123');
        res.headers.set('authorization', 'Bearer PRIVATE');
        return res;
      };
      const before = f.sent.length;
      await assert.rejects(f.ask({ ...options, operation, worker: code }), error => {
        assert.match(error.message, new RegExp(code)); assert.match(error.message, /reconcile/);
        assert.doesNotMatch(error.message, /PRIVATE|synthetic/); return true;
      });
      const state = await f.status();
      const entry = state.reconciliation.find(row => row.operation === operation);
      assert.deepEqual(entry, { operation, run: state.workers.find(w => w.operation === operation).run, model,
        code, status: 'RECONCILE', requests: [{ phase: 'primary', ...(status ? { httpStatus: status, requestId: 'req-123' } : {}) }] });
      assert.doesNotMatch(JSON.stringify(state), /PRIVATE|synthetic/);
      await assert.rejects(f.ask({ ...options, worker: code }), /quarantined/);
      assert.equal(f.sent.length, before + 1);
    }
    for (const id of ['Bearer PRIVATE', 'synthetic', 'sk-PRIVATE', 'x'.repeat(160), 'PRIVATE,second']) {
      f.state.respond = () => new Response('', { status: 403, headers: { 'x-request-id': id } });
      await assert.rejects(f.ask({ ...options, worker: randomUUID() }), /reconcile/);
      assert.equal((await f.status()).reconciliation.at(-1).requests[0].requestId, undefined);
    }
  }
});

integration('pre-send continuation failure keeps the question, not the failed prompt', async t => {
  for (const mode of ['registration', 'credentials', 'throw', 'google']) {
    const f = await fixture(t); await f.control('enable');
    const route = mode === 'google' ? { model: neon, thinking: 'xhigh' } : {};
    f.state.answer = 'QUESTION: Which version?';
    const first = await f.ask(route);
    const call = f.call(), reg = f.ctx.modelRegistry, get = reg.getApiKeyAndHeaders.bind(reg);
    if (mode === 'registration') call.participants.register = () => { throw Error('PRIVATE registry'); };
    else reg.getApiKeyAndHeaders = async () => {
      if (mode === 'throw') throw Error('PRIVATE credentials');
      return { ok: false };
    };
    const failed = await f.args({ ...route, operation: 'not-sent', replyTo: first.run, prompt: 'discard-this-attempt' });
    await assert.rejects(f.invoke('assign', failed, call), error => {
      assert.match(error.message, /preserved/); assert.doesNotMatch(error.message, /PRIVATE/); return true;
    });
    reg.getApiKeyAndHeaders = get;
    const state = await f.status();
    assert.equal(f.sent.length, 1); assert.equal(state.workers[0].status, 'QUESTION');
    assert.equal(state.workers[0].run, first.run); assert.deepEqual(state.reconciliation, []);
    await assert.rejects(f.invoke('assign', failed), /duplicate/);
    await assert.rejects(f.ask({ ...route, task: 'other', replyTo: first.run }), /question/);
    f.state.answer = 'READY_FOR_REVIEW: checked';
    const answer = await f.ask({ ...route, replyTo: first.run, prompt: 'version two' });
    assert.equal(answer.status, 'READY_FOR_REVIEW'); assert.equal(f.sent.length, 2);
    const wire = JSON.stringify(f.sent.at(-1).body);
    assert.match(wire, /Which version/); assert.match(wire, /version two/); assert.doesNotMatch(wire, /discard-this-attempt/);
  }
});

integration('failed rollback explicitly resets the conversation; no unsent input survives', async t => {
  const f = await fixture(t); await f.control('enable');
  f.state.answer = 'QUESTION: original question';
  const first = await f.ask();
  const reg = f.ctx.modelRegistry, get = reg.getApiKeyAndHeaders.bind(reg);
  reg.getApiKeyAndHeaders = async () => ({ ok: false });
  const rollback = t.mock.method(sdk.AgentSession.prototype, 'navigateTree', async () => ({ cancelled: true }));
  await assert.rejects(f.ask({ replyTo: first.run, prompt: 'abandoned input' }), /Conversation reset; start fresh/);
  assert.equal(rollback.mock.callCount(), 1);
  reg.getApiKeyAndHeaders = get;
  await assert.rejects(f.ask({ replyTo: first.run }), /no longer exists/);
  await f.ask({ prompt: 'new question' });
  assert.equal(f.sent.length, 2);
  assert.doesNotMatch(JSON.stringify(f.sent.at(-1).body), /original question|abandoned input/);
});

test('receipt visibility follows approved model choices even without a command model limit', {
  tags: ['receipt-scope'], skip: sdk ? false : 'HOLD: local Pi SDK required',
}, async t => {
  const f = await fixture(t);
  const [d, g] = f.ctx.scopedModels;
  f.ctx.scopedModels = [d]; await f.control('enable job');
  f.state.respond = () => {
    const res = response(f.sent.at(-1).body, 'READY_FOR_REVIEW: ok');
    res.headers.set('x-request-id', 'success-id');
    return res;
  };
  await f.ask({ worker: 'successful' });
  f.state.respond = () => new Response('busy', { status: 429, headers: { 'x-request-id': 'previous-id' } });
  await assert.rejects(f.ask({ operation: 'lost-review' }), /rate_limit/);
  const original = (await f.status()).reconciliation;
  assert.equal(original[0].requests[0].requestId, 'previous-id');
  f.ctx.scopedModels = [g];
  const narrowed = await f.status();
  assert.deepEqual(narrowed.reconciliation, []);
  assert.doesNotMatch(JSON.stringify(narrowed), /success-id|previous-id/);
  await f.control('status');
  assert.match(f.notices.at(-1), /success-id/);
  await f.control('refresh');
  const current = await f.status();
  assert.deepEqual(current.routes.map(r => r.model), [neon]);
  assert.doesNotMatch(JSON.stringify(current), /lost-review|previous-id/);
  await f.control('status');
  assert.deepEqual(JSON.parse(f.notices.at(-1)).reconciliation, original);
  f.ctx.scopedModels = [g, d];
  assert.deepEqual((await f.status()).reconciliation, []);
  await f.control('refresh');
  assert.deepEqual((await f.status()).reconciliation, original);
});

integration('retirement and reapproval do not grant access to another task’s receipts', async t => {
  const f = await fixture(t); await f.control('enable job');
  f.state.respond = async () => { throw Error('lost response'); };
  await assert.rejects(f.ask({ operation: 'lost-followup' }), /reconcile/);
  const state = await f.status();
  await f.invoke('retire', { grant: state.grant, worker: 'alpha', replyTo: state.workers[0].run });
  assert.deepEqual((await f.status()).reconciliation, state.reconciliation);
  await f.control('refresh other');
  assert.deepEqual((await f.status()).reconciliation, []);
  await f.control('status');
  assert.deepEqual(JSON.parse(f.notices.at(-1)).reconciliation, state.reconciliation);
  assert.equal(f.sent.length, 1);
});

integration('stock selector refresh without edits preserves both reviews; deselection cancels only one', async t => {
  const f = await fixture(t);
  delete f.ctx.scopedModels[1].thinkingLevel; // interactive selections use the unpinned default
  await f.control('enable');
  const entered = Promise.withResolvers(), release = Promise.withResolvers(), refreshed = Promise.withResolvers();
  f.state.respond = async request => {
    if (f.sent.length === 2) entered.resolve();
    await release.promise;
    return response(f.sent.find(s => s.request === request).body, 'READY_FOR_REVIEW: ok');
  };
  const settled = Promise.allSettled([f.ask(), f.ask({ worker: 'beta', model: neon, thinking: 'xhigh' })]);
  await entered.promise;
  const signal = id => f.sent.find(s => s.body.model === id).request.signal;
  let panel;
  try {
    sdk.initTheme('dark', false);
    const original = f.ctx.scopedModels;
    sdk.InteractiveMode.prototype.showModelsSelector.call({
      settingsManager: sdk.SettingsManager.inMemory(), ui: { requestRender() {} }, updateAvailableProviderCount() {},
      showSelector(factory) { panel = factory(() => {}); },
      session: { modelRuntime: f.runtime, scopedModels: original,
        setScopedModels(next) { f.ctx.scopedModels = next; refreshed.resolve(); } },
    });
    await Promise.race([refreshed.promise, delay(2000, null, { ref: false }).then(() => assert.fail('selector refresh timed out'))]);
    assert.notEqual(f.ctx.scopedModels[0], original[0]);
    assert.equal((await f.status()).routes.length, 2);
    panel.component.callbacks.onChange([neon]);
    await assert.rejects(delay(2000, null, { signal: signal('deepseek-flash') }), { name: 'AbortError' });
    assert(!signal('gemini-4-neon').aborted);
    panel.component.callbacks.onChange([deep, neon]);
    const partial = await f.status();
    assert.equal(partial.availability, 'available');
    assert.deepEqual(partial.routes.map(r => r.model), [neon]);
  } finally { panel?.dispose(); release.resolve(); }
  const [d, g] = await settled;
  assert.equal(d.status, 'rejected'); assert.equal(g.value?.status, 'READY_FOR_REVIEW');
});

integration('reconciliation survives loss of authority in the same root only', async t => {
  for (const loss of ['empty', 'all', 'disable', 'refresh']) {
    const f = await fixture(t); await f.control('enable');
    const scope = f.ctx.scopedModels, owner = f.ctx.sessionManager;
    const entered = Promise.withResolvers();
    f.state.respond = req => new Promise((_, reject) => {
      req.signal.addEventListener('abort', () => reject(req.signal.reason), { once: true }); entered.resolve();
    });
    const operation = `lost-${loss}`;
    const stopped = assert.rejects(f.ask({ operation, prompt: 'PRIVATE prompt' }), /reconcile/);
    await entered.promise;
    const live = await f.status();
    if (loss === 'empty' || loss === 'all') {
      f.ctx.scopedModels = loss === 'empty' ? [] : f.ctx.modelRegistry.getAvailable().map(model => ({ model }));
      f.host.revalidate({}, f.ctx);
    } else await f.control(loss);
    await stopped;
    await f.control('status');
    const info = JSON.parse(f.notices.at(-1));
    assert.equal(info.enabled, loss === 'refresh');
    assert.equal(info.reconciliation.length, 1);
    assert.deepEqual(info.reconciliation[0], { operation, run: live.workers[0].run, model: deep, status: 'RECONCILE',
      code: 'revoked', requests: [{ phase: 'primary' }] });
    assert(!JSON.stringify(info).includes(live.grant)); assert(!JSON.stringify(info).includes('PRIVATE'));
    f.ctx.scopedModels = scope;
    if (!info.enabled) { await assert.rejects(f.status()); await f.control('enable'); }
    assert.deepEqual((await f.status()).reconciliation, info.reconciliation);
    await assert.rejects(f.ask({ operation }), /duplicate/);
    assert.equal(f.sent.length, 1);
    await f.control('disable');
    f.ctx.sessionManager = { ...owner }; await f.control('status');
    assert.deepEqual(JSON.parse(f.notices.at(-1)).reconciliation, []);
    f.ctx.sessionManager = owner; owner.getSessionId = () => 'other'; await f.control('status');
    assert.deepEqual(JSON.parse(f.notices.at(-1)).reconciliation, []);
  }
});

integration('one-shot transport denies rewrites, hidden retries, redirects and unapproved tools', async t => {
  const { sender, catalog } = await import('../skills/fabric-intent/pi/worker-transport.mjs');
  const { registry } = await root(t);
  const route = catalog({ modelRegistry: registry }).find(r => r.key === deep);
  const user = text => ({ role: 'user', content: [{ type: 'text', text }] });
  const body = { stream: true, model: route.model.id, thinking: { type: 'enabled' }, reasoning_effort: 'max',
    messages: [user('approved')] };
  const options = changes => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, ...changes }) });
  const turn = { registry, thinking: 'max', requests: [], prompt: 'approved', check() {}, signal: new AbortController().signal };
  const seen = [];
  const create = () => sender(turn, route, req => seen.push(req));
  for (const mutation of [{ messages: [] }, { messages: [user('approved'), user('changed')] },
    { messages: [{ role: 'assistant', content: user('approved').content }] },
    { messages: [{ role: 'user', content: [...user('approved').content, ...user('extra').content] }] },
    { model: 'deepseek-v4-pro' }, { reasoning_effort: 'low' }, { thinking: { type: 'disabled' } }, { tools: [{}] }]) {
    await assert.rejects(create()(route.endpoint, options(mutation)));
  }
  await assert.rejects(create()('https://other.invalid/chat/completions', options()));
  assert.equal(seen.length, 0);
  const valid = create();
  await valid(route.endpoint, options());
  await assert.rejects(valid(route.endpoint, options()), /retry/);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].redirect, 'error');
  assert.deepEqual(turn.requests, [{ phase: 'primary' }]);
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

integration('the checkout loads prompt instructions and the draft command without workers', async () => {
  const skill = resolve(process.env.INTENT_TEST_SKILL ?? 'skills/fabric-intent');
  const loader = new sdk.DefaultResourceLoader({ cwd: process.cwd(), agentDir: '/__intent_no_agent_dir__',
    settingsManager: sdk.SettingsManager.inMemory(), noExtensions: true, noSkills: true, noThemes: true,
    noContextFiles: true, noPromptTemplates: true, additionalSkillPaths: [skill],
    additionalExtensionPaths: [resolve(skill, 'pi/draft.ts')] });
  await loader.reload();
  const { extensions, errors } = loader.getExtensions();
  assert.deepEqual(errors, []);
  assert.deepEqual(extensions.flatMap(e => [...e.commands.keys()]), ['intent-draft']);
  const { skills } = loader.getSkills();
  assert.deepEqual(skills.map(s => s.name), ['fabric-intent']);
  const source = readFileSync(skills[0].filePath, 'utf8');
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert(source.includes(`# Fabric Intent v${version}\n`));
  assert(source.includes('](references/prompts.md)'));
  const guide = readFileSync(resolve(skills[0].baseDir, 'references/prompts.md'), 'utf8');
  assert.match(guide, /^## Improve a prompt$/m);
  assert.doesNotMatch(guide, /Handoff to another/);
  for (const name of ['handoff', 'workers', 'verification', 'gdp-wired', 'fabric']) {
    assert(source.includes(`](references/${name}.md)`));
    assert.match(readFileSync(resolve(skills[0].baseDir, 'references', name + '.md'), 'utf8'), /^# /);
  }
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
  assert(!result.extensions.some(e => e.commands.has('intent-draft')));
  let provider;
  eventBus.emit('pi-fabric:provider:discover:v1', { version: 1, register: p => { provider = p; } });
  assert.deepEqual((await provider.list()).map(d => d.name), ['workers', 'assign', 'retire']);
  await assert.rejects(provider.invoke('assign', {}, {}));
});

// Opt in explicitly. Run with isolated HOME/cwd, a disposable agent directory, and
// node --permission without network access. See docs/workers.md.
test('installed Pi runs /intent-improve on Main, reads through Fabric, and returns one editable prompt', {
  tags: ['pi-improve'], skip: process.env.INTENT_TEST_FABRIC ? false : 'HOLD: needs isolated offline Pi', timeout: 30000,
}, async t => {
  assert(process.permission && !process.permission.has('net'));
  const { createAssistantMessageEventStream } = await import('@earendil-works/pi-ai');
  const { visibleWidth } = await import('@earendil-works/pi-tui');
  const { runtime, model } = await root(t);
  const cwd = process.env.HOME, agentDir = process.env.PI_CODING_AGENT_DIR, skill = process.env.INTENT_TEST_SKILL;
  const settingsManager = sdk.SettingsManager.inMemory({ cacheWarming: 'off', retry: { enabled: false } });
  const loader = new sdk.DefaultResourceLoader({ cwd, agentDir, settingsManager, noExtensions: true,
    noSkills: true, additionalSkillPaths: [skill], noContextFiles: true, noThemes: true, noPromptTemplates: true,
    additionalExtensionPaths: [process.env.INTENT_TEST_FABRIC, resolve(skill, 'pi/improve.ts')] });
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  const { session } = await sdk.createAgentSession({ cwd, agentDir, resourceLoader: loader, settingsManager,
    sessionManager: sdk.SessionManager.inMemory(cwd), model: model(deep), modelRuntime: runtime, tools: ['fabric_exec'] });
  const runner = session.extensionRunner;
  t.after(async () => { await runner.emit({ type: 'session_shutdown', reason: 'quit' }); session.dispose(); });
  const requests = [], notices = [], errors = [], statuses = [], writes = [];
  const uiContext = { ...runner.getUIContext(), notify: text => notices.push(text), confirm: async () => true,
    setStatus(key, text) { if (key === 'intent-improve') statuses.push(text); },
    getEditorText: () => '  my draft\n', setEditorText: text => writes.push(text) };
  await session.bindExtensions({ mode: 'tui', uiContext, onError: e => errors.push(e.error),
    commandContextActions: { waitForIdle: () => session.waitForIdle() } });
  const prompt = 'Audit March using the original export. No edits.';
  const calls = [
    ['return await pi.read({path:π.path,offset:Number(π.offset),limit:160})', { path: `${skill}/SKILL.md`, offset: '1' }],
    ['return await pi.ls(π.path)', { path: skill }],
  ];
  // Only Main's token stream is synthetic. Pi still validates, dispatches through
  // the real Fabric extension, persists, settles and calls the real command hooks.
  session.agent.streamFunction = (selected, context) => {
    requests.push({ selected: selected.id, messages: structuredClone(context.messages) });
    const stream = createAssistantMessageEventStream();
    const lookup = calls.shift();
    const content = lookup ? [{ type: 'toolCall', id: randomUUID(), name: 'fabric_exec',
      arguments: { code: lookup[0], payloads: lookup[1] } }] : [{ type: 'text', text: prompt }];
    const message = { role: 'assistant', api: selected.api, model: selected.id, provider: selected.provider,
      content, stopReason: lookup ? 'toolUse' : 'stop', timestamp: Date.now(),
      usage: { input: 4, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 9,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    stream.push({ type: 'start', partial: message });
    if (!lookup) stream.push({ type: 'text_delta', contentIndex: 0, delta: prompt, partial: message });
    stream.push({ type: 'done', reason: message.stopReason, message });
    return stream;
  };
  // A non-space separator falls through Pi's command parser. Keep that input out of chat.
  for (const separator of ['\n', '\t']) {
    await session.prompt(`/intent-improve${separator}Audit March. No edits.`);
    assert.match(notices.at(-1), /space after the command/);
    assert.equal(requests.length, 0);
    assert.equal(writes.length, 0);
  }
  await session.prompt('/intent-improve \nAudit March. No edits.');
  assert.deepEqual(errors, []);
  assert.equal(requests.length, 3, notices.join('; '));
  assert(requests.every(r => r.selected === 'deepseek-flash'));
  const first = JSON.stringify(requests[0].messages.at(-1));
  assert.match(first, /Audit March\. No edits\./);
  const results = session.messages.filter(m => m.role === 'toolResult');
  assert.equal(results.length, 2);
  assert.match(JSON.stringify(results[0].content), /name: fabric-intent/);
  assert.match(JSON.stringify(results[1].content), /SKILL\.md/);
  assert(results.every(m => !m.isError));
  assert.deepEqual(writes, [`${prompt}\n\n  my draft\n`], notices.join('; '));
  assert.equal(session.sessionManager.getLeafEntry().message.role, 'assistant');
  assert.equal(statuses.at(-1), undefined);
  for (const stage of ['Reading sources', 'Checking constraints', 'Drafting']) assert(statuses.some(s => s?.includes(stage)));
  sdk.initTheme('dark', false);
  const footer = new sdk.FooterComponent(session, { getGitBranch: () => null, getAvailableProviderCount: () => 1,
    getExtensionStatuses: () => new Map([['intent-improve', statuses[0]]]) });
  for (const width of [36, 80, 120]) {
    const row = footer.render(width).at(-1);
    assert(visibleWidth(row) <= width); assert.match(row, /Intent:/);
    if (width >= 80) assert.match(row, /intent-improve-cancel/);
  }
  await session.prompt('/intent-improve');
  assert.equal(requests.length, 4); assert.equal(writes.length, 2);
  assert.match(JSON.stringify(requests[3].messages.at(-1)), /current user request/);

  // A valid Fabric program outside the lookup list must not run, even with
  // argument approval enabled. The next allowed read must still work.
  calls.push(['return 1234567', { path: skill }], ['return await pi.ls(π.path)', { path: skill }]);
  await session.prompt('/intent-improve Review only.');
  const [refusal, read] = session.messages.filter(m => m.role === 'toolResult').slice(-2);
  assert(refusal.isError); assert.match(JSON.stringify(refusal.content), /read-only Fabric/);
  assert(!read.isError); assert.match(JSON.stringify(read.content), /SKILL\.md/);
  assert.equal(writes.length, 3);

  // Hold the model response while real Pi queues a correction or cancels the run.
  const respond = session.agent.streamFunction;
  for (const interrupt of ['steer', 'cancel']) {
    const started = Promise.withResolvers(), resume = Promise.withResolvers();
    session.agent.streamFunction = async (...args) => {
      started.resolve(args[2].signal);
      await resume.promise;
      return respond(...args);
    };
    const pending = session.prompt('/intent-improve Audit March.');
    const signal = await started.promise;
    if (interrupt === 'steer') await session.prompt('Use April instead.', { streamingBehavior: 'steer' });
    else await session.prompt('/intent-improve-cancel');
    resume.resolve();
    await pending;
    if (interrupt === 'steer') assert.match(JSON.stringify(requests.at(-1).messages.at(-1)), /Use April instead/);
    else assert(signal.aborted);
    assert.equal(writes.length, 3, interrupt);
    assert.equal(statuses.at(-1), undefined);
  }
  session.agent.streamFunction = respond;
  await session.prompt('/intent-improve A fresh request.');
  assert.equal(writes.length, 4);
  assert.deepEqual(errors, []);
});

test('installed Fabric guards worker scope and stale reviews during Main compaction', {
  tags: ['pi-fabric', 'main-compaction'],
  skip: process.env.INTENT_TEST_FABRIC ? false : 'HOLD: set INTENT_TEST_FABRIC in a disposable offline host', timeout: 30000,
}, async t => {
  assert(process.permission && !process.permission.has('net'));
  const cwd = process.env.HOME, agentDir = process.env.PI_CODING_AGENT_DIR;
  assert(cwd.includes('intent-host-') && agentDir === `${cwd}/agent`);
  const { runtime, model } = await root(t);
  const sent = [], notices = [], errors = [];
  const entered = Promise.withResolvers(), scopeEdit = Promise.withResolvers();
  let pauseCompaction, pauseResponse;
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
    if (sent.length === 4) return new Response('PRIVATE', { status: 429, headers: { 'x-request-id': 'pi-trace-4' } });
    if (sent.length === 5) return response(body, 'DONE: PRIVATE malformed reply');
    if (pauseResponse) await pauseResponse();
    return response(body, 'READY_FOR_REVIEW: fixture result');
  };
  const settingsManager = sdk.SettingsManager.inMemory({ cacheWarming: 'off' });
  const skill = resolve(process.env.INTENT_TEST_SKILL ?? 'skills/fabric-intent');
  const loader = new sdk.DefaultResourceLoader({ cwd, agentDir, settingsManager, noExtensions: true,
    noSkills: true, additionalSkillPaths: [skill], noContextFiles: true, noThemes: true, noPromptTemplates: true,
    extensionFactories: [pi => { pi.on('session_before_compact', async () => {
      if (pauseCompaction) { await pauseCompaction(); return { cancel: true }; }
    }); }],
    additionalExtensionPaths: [process.env.INTENT_TEST_FABRIC, resolve(skill, 'pi/workers.ts'), resolve(skill, 'pi/draft.ts')] });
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
  let editor = '  keep this draft\n';
  const uiContext = { ...runner.getUIContext(), notify: text => notices.push(text), confirm: async () => true,
    getEditorText: () => editor, setEditorText: text => { editor = text; } };
  await session.bindExtensions({ mode: 'tui', uiContext, onError: e => errors.push(e.error) });
  assert.deepEqual(errors, []);
  const preamble = async () => {
    const { systemPromptOptions } = await runner.emitBeforeAgentStart(
      { messageType: 'user', prompt: 'fixture' }, { cwd, selectedTools: ['fabric_exec'] });
    assert.equal(systemPromptOptions.forceSystemPrompt, undefined);
    return systemPromptOptions.sections;
  };
  const original = await preamble();
  await session.prompt('/intent-workers enable');
  assert.match(notices.at(-1) ?? '', /workers enabled/);
  assert.deepEqual(await preamble(), original);
  await session.prompt('/intent-workers status');
  const beforeDraft = JSON.parse(notices.at(-1));
  assert.deepEqual(beforeDraft.limits, { promptUtf16: 32000, maxGenerationTokens: 4096, replyBodyUtf16: 4000 });
  const appendReply = (text, stopReason) => session.sessionManager.appendMessage({ role: 'assistant',
    content: [{ type: 'text', text }], timestamp: Date.now(), stopReason });
  const leaf = appendReply('Compare IDs, not only counts.', 'stop');
  await session.prompt('/intent-draft');
  assert.equal(editor, 'Compare IDs, not only counts.\n\n  keep this draft\n');
  assert.equal(session.sessionManager.getLeafId(), leaf);
  const empty = appendReply('', 'stop');
  await session.prompt('/intent-draft');
  assert.equal(editor, 'Compare IDs, not only counts.\n\n  keep this draft\n');
  assert.equal(session.sessionManager.getLeafId(), empty);
  await session.prompt('/intent-workers status');
  assert.deepEqual(JSON.parse(notices.at(-1)), beforeDraft);
  assert.equal(sent.length, 0);
  const fabric = session.agent.state.tools.find(tool => tool.name === 'fabric_exec');
  assert(fabric, `Found ${session.getActiveToolNames()}`);
  async function execute(key, background = false, query, correct = false) {
    const id = randomUUID();
    const input = { background, code: query ?? `const v = await tools.call({ ref: 'intent.workers', args: {} }) as any;
      return await tools.call({ ref: 'intent.assign', args: { grant:v.grant, model:'${key}', thinking:'max',
        worker:'${id}', boundary:'fixture', task:'t', operation:'${id}', revision:'r', prompt:'synthetic' } });` };
    const check = await runner.emitToolCall({ type: 'tool_call', toolName: 'fabric_exec', toolCallId: id, input });
    assert(!check?.block);
    if (correct) await runner.emitInput('Use April instead.', undefined, 'interactive', 'steer');
    const result = await fabric.execute(id, input, AbortSignal.timeout(15000));
    return result.content.map(c => c.text).join('\n');
  }
  const stale = await execute(deep, false, undefined, true).catch(e => e.message);
  assert.match(stale, /Input changed/);
  assert.equal(sent.length, 0);
  assert.match(await execute(deep), /fixture result/);
  assert.equal(sent.length, 1);
  assert.match(sent[0].messages[0].content, /4000 UTF-16 code units/);
  const launched = await execute(deep, true);
  assert.match(launched, /background|task/i);
  const pending = await entered.promise;
  const members = await execute(deep, false, 'return await agents.members();');
  const id = members.match(/provider:intent:[a-f0-9-]{36}/)?.[0];
  assert(id, members.slice(0, 300));
  assert(members.includes(`Intent review · ${id.slice(-8)}`), members.slice(0, 400));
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
  await session.prompt('/intent-workers status');
  assert.equal(JSON.parse(notices.at(-1)).availability, 'reapproval_required');
  assert.deepEqual(await preamble(), original);
  const rejected = await execute(deep).catch(e => e.message);
  assert.match(rejected, /no longer authorized/i);
  assert.equal(sent.length, 3);
  assert.equal(session.model.id, 'gemini-4-neon');
  session.setScopedModels([{ model: model(deep), thinkingLevel: 'max' }]);
  await session.prompt('/intent-workers refresh');
  const refusal = await execute(deep).catch(e => e.message);
  assert.match(refusal, /rate_limit/); assert.doesNotMatch(refusal, /PRIVATE/);
  assert.equal(sent.length, 4);
  const malformed = await execute(deep);
  assert.match(malformed, /invalid_format/); assert.doesNotMatch(malformed, /PRIVATE/);
  await session.prompt('/intent-workers status');
  const status = JSON.parse(notices.at(-1));
  assert.equal(status.availability, 'available');
  const latest = status.workers.find(w => w.replyIssue === 'invalid_format');
  assert.equal(latest.status, 'BLOCKED'); assert.equal(latest.text, undefined);
  assert.equal(sent.length, 5);
  await session.prompt('/intent-workers disable');
  await session.prompt('/intent-workers status');
  const disabled = JSON.parse(notices.at(-1));
  assert.equal(disabled.enabled, false);
  assert.equal(disabled.availability, 'disabled');
  assert.deepEqual(await preamble(), original);
  assert.deepEqual(disabled.reconciliation.map(row => row.code), ['cancelled', 'scope_lost', 'rate_limit']);
  assert.equal(disabled.reconciliation.at(-1).requests[0].requestId, 'pi-trace-4');
  assert.doesNotMatch(JSON.stringify(disabled), /PRIVATE|synthetic/);
  await session.prompt('/intent-workers enable');
  assert.match(notices.at(-1), /workers enabled/);
  // A real Pi compaction with a final hook holding it open. The TUI stores a
  // follow-up outside the session's pending count until compaction has ended.
  for (let i = 0; i < 4; i++) {
    session.sessionManager.appendMessage({ role: 'user', content: 'earlier context '.repeat(2000), timestamp: Date.now() });
    appendReply('ok', 'stop');
  }
  const ctx = runner.createContext(), registry = ctx.modelRegistry;
  const auth = registry.getApiKeyAndHeaders.bind(registry);
  const tui = Object.assign(Object.create(sdk.InteractiveMode.prototype), {
    compactionQueuedMessages: [], editor: { getText: () => 'Use April instead.', setText() {} },
    updatePendingMessagesDisplay() {}, showStatus() {},
  });
  Object.defineProperty(tui, 'session', { value: session });
  for (const phase of ['credentials', 'response', 'unchanged']) {
    const before = sent.length, paused = Promise.withResolvers(), proceed = Promise.withResolvers();
    const entered = Promise.withResolvers(), finish = Promise.withResolvers();
    const pause = () => { paused.resolve(); return proceed.promise; };
    pauseCompaction = () => { entered.resolve(); return finish.promise; };
    if (phase === 'credentials') registry.getApiKeyAndHeaders = async m => { await pause(); return auth(m); };
    else pauseResponse = pause;
    const pending = execute(deep).catch(e => e.message);
    await paused.promise;
    const compact = assert.rejects(session.compact(), /Compaction cancelled/);
    try {
      await Promise.race([entered.promise, compact.then(() => assert.fail('Main did not reach the compaction hook'))]);
      assert(session.isCompacting);
      if (phase !== 'unchanged') {
        await tui.handleFollowUp();
        assert.equal(tui.compactionQueuedMessages[0].text, 'Use April instead.');
        assert(!ctx.hasPendingMessages());
      }
      proceed.resolve();
      const result = await pending;
      assert.equal(sent.length, before + Number(phase !== 'credentials'));
      assert.doesNotMatch(result, /fixture result/);
      if (phase === 'credentials') assert.match(result, /No request sent/);
      else {
        assert.match(result, /superseded/);
        await session.prompt('/intent-workers status');
        const receipt = JSON.parse(notices.at(-1)).workers.at(-1);
        assert.equal(receipt.status, 'BLOCKED'); assert(receipt.stale);
        assert.deepEqual(receipt.requests, [{ phase: 'primary', httpStatus: 200 }]);
      }
      assert.match(await execute(deep).catch(e => e.message), /Input changed/);
    } finally {
      proceed.resolve(); finish.resolve(); await compact;
      registry.getApiKeyAndHeaders = auth;
      pauseResponse = pauseCompaction = undefined;
    }
    const queued = tui.compactionQueuedMessages.shift();
    if (queued) await runner.emit({ type: 'message_start', message: { role: 'user', content: queued.text } });
    else await runner.emit({ type: 'message_start', message: { role: 'assistant', content: [] } });
    assert.match(await execute(deep), /fixture result/);
  }
  await runner.emit({ type: 'session_before_fork', entryId: 'synthetic' });
  await session.prompt('/intent-workers status');
  assert.match(notices.at(-1), /"enabled": false/);
  assert.deepEqual(errors, []);
});
