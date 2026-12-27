import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { deep, fixture, manualProfile, neon, response, sdk } from './worker-fixture.mjs';
import { proofSpec, runProofs } from '../pi/decision.mjs';

const check = (name, tag, run) => test(name, { tags: [tag], skip: sdk ? false : 'HOLD: Pi SDK required' }, run);
const key = m => `${m.provider}/${m.id}`;
const limits = { maxParallel: 4, maxRequestsPerTask: 15, maxCouncilRounds: 2 };
const policy = () => ({ ...manualProfile(), reviewAuthorization: { ...limits } });

const gdp = await import('gdp-wired').catch(error => { if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error; });
test('GDP: automatic Main recovery conserves attempts; disable, missing roles and scope still deny', {
  tags: ['gdp-main-switch'], skip: sdk && gdp ? false : 'HOLD: Pi and GDP-wired needed',
}, async t => {
  const { rule, oneOf, bool, all, when, replayRefutation } = gdp;
  // One saved automatic session with a single attempt. Only Main eligibility changes;
  // independent guards on every send also require the exact role and scoped target.
  const step = (kind, assigned = true, scoped = true) => ({ kind, assigned, scoped });
  const trace = [step('send', false), step('send', true, false), step('send'), step('away'), step('back'),
    step('send'), step('away'), step('disable'), step('back'), step('send')];
  const jobs = [];
  for (const defect of ['none', 'restore-disabled', 'refill', 'unassigned', 'unscoped']) {
    const r = rule('automatic-' + defect).inputs({ kind: oneOf('send','away','back','disable'), assigned: bool, scoped: bool })
      .state({ available: bool.from(true), saved: bool.from(true), spent: bool.from(false), sent: bool.from(false) })
      .step(x => {
        const back = x.kind.is('back');
        const sent = all(x.kind.is('send'), x.available, x.spent.not(),
          ...(defect === 'unassigned' ? [] : [x.assigned]), ...(defect === 'unscoped' ? [] : [x.scoped]));
        return { saved: all(x.saved, x.kind.is('disable').not()),
          available: when(back, defect === 'restore-disabled' ? back : x.saved, all(x.available, x.kind.is('send'))),
          spent: all(x.spent.or(sent), ...(defect === 'refill' ? [back.not()] : [])), sent };
      });
    const laws = [
      r.stepLaw('exactly eligible requests', (x,y) => y.sent.iff(all(x.kind.is('send'), x.available, x.assigned, x.scoped, x.spent.not()))),
      r.stepLaw('preserve charges', (x,y) => y.spent.iff(x.spent.or(y.sent))),
      r.stepLaw('stop until new session', (x,y) => y.saved.iff(all(x.saved, x.kind.is('disable').not()))),
      r.stepLaw('only a saved grant resumes', (x,y) => y.available.iff(x.saved), x => x.kind.is('back')),
      r.stepLaw('no access while blocked', (_,y) => y.available.not(), x => x.kind.is('away').or(x.kind.is('disable'))),
    ];
    const steps = trace.map(x => r.encodeInput(x, {}));
    assert.equal(steps.some((_,i) => replayRefutation(r, [], laws, {}, steps.slice(0, i + 1), 12)), defect !== 'none');
    if (defect !== 'none') continue;
    jobs.push({ id: 'resume-and-route', method: 'proveSteps', args: [r, [], laws, { from: 'any' }], witness: { trace } });
    const p = policy();
    p.models[0].roles = ['worker']; p.models[1].roles = ['main']; p.reviewAuthorization.maxRequestsPerTask = 1;
    const f = await fixture(t, { readPolicy: () => p });
    await f.host.start({}, f.ctx);
    const vm = r.interpreter(); let state = vm.init({});
    for (const [i,x] of trace.entries()) {
      const expected = r.decode(state = vm.step({}, state, steps[i]));
      const before = f.sent.length;
      if (x.kind === 'send') {
        const req = f.ask({ worker: randomUUID(), model: x.scoped ? deep : 'absent/test',
          ...(!x.assigned && { role: 'council', question: 'Does this role exist?' }) });
        if (expected.sent) await req; else await assert.rejects(req);
      } else if (x.kind === 'disable') await f.control('disable');
      else { f.ctx.model = f.model(x.kind === 'away' ? deep : neon); await f.host.revalidate({}, f.ctx); }
      const actual = await f.status();
      assert.equal(actual.enabled, expected.available);
      assert.equal(f.sent.length - before, Number(expected.sent));
      if (actual.enabled) assert.equal(actual.requestBudget.used, Number(expected.spent));
    }
  }
  const plan = { operation: 'profile-switch', contract: 'keep caps and explicit revocation during automatic Main recovery',
    revision: 'profile-only-v1', engineering: true, proofs: jobs.map(proofSpec) };
  const receipt = await runProofs(JSON.stringify(plan), jobs);
  t.diagnostic(JSON.stringify(receipt));
  assert.equal(receipt.status, 'PROVEN');
});

const cred = Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: 'fixture-id' } })).toString('base64url');
const providers = [
  ['mistral', { type: 'api_key', key: 'synthetic' }],
  ['openai-codex', { type: 'oauth', access: `test.${cred}.test`, refresh: 'unused', expires: Date.now() + 86_400_000 }],
];

// Choose sibling models by protocol, not by a production list. The fixture authorizes
// a strict subset and leaves another model from the very same provider unassigned.
async function profiled(t) {
  const saved = policy(), f = await fixture(t, { providers, readPolicy: () => saved });
  const all = f.ctx.modelRegistry.getAvailable();
  const choose = api => all.filter(m => m.api === api && m.id !== f.ctx.model.id &&
    !m.id.endsWith('latest') && m.thinkingLevelMap?.high === 'high' && m.compat?.supportsMaxOutputTokens !== false);
  const [codex, other] = choose('openai-codex-responses');
  const [mistral] = choose('mistral-conversations').filter(m => m.thinkingLevelMap?.off === null);
  const [google] = choose('google-interactions');
  const extra = [google, codex, mistral];
  assert(extra.every(Boolean) && other);
  for (const m of extra) saved.models.push({ ...saved.models[0], model: key(m), roles: ['secondOpinion', 'council'], maxTokens: 256 });
  for (const model of [...extra, other]) f.ctx.scopedModels.push({ model });
  await f.host.start({}, f.ctx);
  return { f, saved, extra, other };
}
const seat = (m, thinking = 'high') => ({ model: key(m), thinking, role: 'council', worker: randomUUID(), question: 'Test the marker.' });

check('profile-only discovery: multiple models per protocol, no unassigned sibling, three independent seats', 'profile-routing', async t => {
  const { f, extra, other } = await profiled(t);
  const before = await f.status();
  assert.deepEqual(before.routes.map(r => r.model).sort(), [deep, neon, ...extra.map(key)].sort());
  await assert.rejects(f.ask(seat(other)), /authorized/);
  await assert.rejects(f.ask({ model: key(extra[0]), thinking: 'high' }), /role/);
  assert.equal(f.sent.length, 0);
  const reviews = await Promise.all(extra.map(m => f.ask(seat(m))));
  assert.deepEqual(reviews.map(r => [r.model, r.role, r.status]), extra.map(m => [key(m), 'council', 'READY_FOR_REVIEW']));
  const after = await f.status();
  assert.equal(after.reviewAuthorization.councilRoundsUsed, 1);
  assert.equal(after.requestBudget.used, 3);
  for (const { request, body } of f.sent) {
    assert.equal(request.redirect, 'error');
    assert.equal(body.tools, undefined); assert.equal(body.tool_choice, undefined);
    assert.equal(body.max_output_tokens ?? body.generation_config?.max_output_tokens ?? body.max_tokens, 256);
    assert.equal(body.reasoning?.effort ?? body.generation_config?.thinking_level ?? body.reasoning_effort, 'high');
    assert.match(JSON.stringify(body), /Test the marker/);
    assert.doesNotMatch(JSON.stringify(body), /fixture-id|synthetic|intent-placeholder/);
    if (body.max_output_tokens) {
      assert.equal(request.headers.get('chatgpt-account-id'), 'fixture-id');
      assert.equal(request.headers.get('authorization'), 'Bearer ' + providers[1][1].access);
      assert.equal(request.headers.get('content-encoding'), null);
      assert.equal(body.parallel_tool_calls, undefined);
      assert.equal(body.store, false);
    }
  }
  // A replacement profile, not a code change, determines the next model.
  const saved = policy();
  saved.models.push({ ...saved.models[0], model: key(other) });
  const alt = await fixture(t, { providers, readPolicy: () => saved });
  alt.ctx.scopedModels.push({ model: alt.ctx.modelRegistry.find(other.provider, other.id) });
  await alt.host.start({}, alt.ctx);
  assert((await alt.status()).routes.some(r => r.model === key(other)));
});

check('response mismatches and unrecognized credentials never turn into a successful review', 'profile-routing', async t => {
  const { f, extra } = await profiled(t);
  const [google, codex, mistral] = extra;
  const registry = f.ctx.modelRegistry, auth = registry.getApiKeyAndHeaders.bind(registry);
  registry.getApiKeyAndHeaders = async () => ({ ok: true, apiKey: 'not-an-account' });
  await assert.rejects(f.ask(seat(codex)), /credentials/);
  assert.equal(f.sent.length, 0);
  registry.getApiKeyAndHeaders = auth;
  f.state.respond = () => response({ ...f.sent.at(-1).body, responseModel: 'wrong', model: 'wrong' }, 'READY_FOR_REVIEW: wrong model');
  for (const m of [google, codex, mistral]) {
    await assert.rejects(f.ask({ ...seat(m), role: 'secondOpinion' }), /[Rr]econcile/);
  }
  assert.equal(f.sent.length, 3);
});

check('a registry override or provider substitution cannot inherit a profile approval', 'profile-routing', async t => {
  const { f, extra } = await profiled(t);
  const registry = f.ctx.modelRegistry;
  const available = registry.getAvailable();
  const registered = registry.getRegisteredProviderIds.bind(registry);
  const [google, codex, mistral] = extra;
  registry.getRegisteredProviderIds = () => [...registered(), codex.provider];
  registry.getAvailable = () => available.map(m => key(m) === key(google) ? { ...m, baseUrl: 'https://other.invalid' }
    : key(m) === key(mistral) ? { ...m, thinkingLevelMap: { high: 'low' } } : m);
  for (const model of extra) await assert.rejects(f.ask(seat(model)), /authorized/);
  assert.equal(f.sent.length, 0);
  assert.equal((await f.status()).requestBudget.used, 0);
});

check('recovery waits for in-flight cancellation and never retries the interrupted operation', 'main-switch', async t => {
  const p = policy(); p.models[0].roles = ['worker'];
  const f = await fixture(t, { readPolicy: () => p });
  await f.host.start({}, f.ctx);
  const entered = Promise.withResolvers();
  f.state.respond = req => new Promise((_, reject) => {
    req.signal.addEventListener('abort', () => reject(req.signal.reason), { once: true });
    entered.resolve();
  });
  const interrupted = assert.rejects(f.ask({ operation: 'pause' }), /reconcile/);
  await entered.promise;
  f.ctx.model = f.model(deep); await f.host.revalidate({}, f.ctx);
  f.ctx.model = f.model(neon); await f.host.revalidate({}, f.ctx);
  await interrupted;
  const resumed = await f.status();
  assert.equal(resumed.enabled, true);
  assert.equal(resumed.requestBudget.used, 1);
  assert.deepEqual(resumed.workers, []);
  assert.equal(resumed.reconciliation[0].operation, 'pause');
  await assert.rejects(f.ask({ operation: 'pause' }), /duplicate/);
  assert.equal(f.sent.length, 1);
});

check('blocked Main drops history, not counters or scope pins; explicit disable wins', 'main-switch', async t => {
  const p = policy();
  p.models[0].roles = ['worker', 'council'];
  p.models[0].maxRequests = 1;
  const f = await fixture(t, { readPolicy: () => p });
  await f.host.start({}, f.ctx);
  const s = await f.status();
  const assignment = await f.args({ ...seat(f.model(deep)), grant: s.grant });
  await f.invoke('assign', assignment);
  const select = async name => { f.ctx.model = f.model(name); await f.host.revalidate({}, f.ctx); return f.status(); };
  assert.equal((await select(deep)).enabled, false);
  const resumed = await select(neon);
  assert.equal(resumed.enabled, true);
  assert.notEqual(resumed.grant, s.grant);
  assert.notEqual(resumed.inputId, s.inputId);
  assert.deepEqual(resumed.workers, []);
  assert.deepEqual(resumed.routes.map(r => r.model), [neon]);
  assert.equal(resumed.requestBudget.used, 1);
  assert.equal(resumed.reviewAuthorization.councilRoundsUsed, 1);
  await assert.rejects(f.ask({ ...assignment, operation: randomUUID() }), /Stale/);
  await assert.rejects(f.ask(), /limit/);
  await select(deep);
  await f.control('disable');
  assert.equal((await select(neon)).enabled, false);
  assert.equal(f.sent.length, 1);
});

check('a switch cannot resurrect lost scope, stale policy, disabled or manual approvals', 'main-switch', async t => {
  for (const mode of ['manual', 'scope', 'revision', 'disable', 'root', 'startup']) {
    const p = policy(); p.models[0].roles = ['worker'];
    if (mode === 'manual') p.reviewAuthorization = null;
    const f = await fixture(t, { readPolicy: () => p });
    if (mode === 'startup') f.ctx.model = f.model(deep);
    await f.host.start({}, f.ctx);
    if (mode === 'manual') await f.control('enable');
    assert.equal((await f.status()).enabled, mode !== 'startup');
    f.ctx.model = f.model(deep); await f.host.revalidate({}, f.ctx);
    assert.equal((await f.status()).enabled, false);
    if (mode === 'revision') p.revision = 'replaced';
    if (mode === 'root') f.ctx.sessionManager = { getSessionId: () => 'replacement' };
    if (mode === 'scope') f.ctx.scopedModels = f.ctx.scopedModels.slice(1);
    f.ctx.model = f.model(neon);
    const work = f.host.revalidate({}, f.ctx);
    if (mode === 'disable') await f.control('disable');
    await work;
    const state = await f.status();
    assert.equal(state.enabled, ['scope','startup'].includes(mode), mode);
    if (mode === 'scope') assert.deepEqual(state.routes.map(r => r.model), [neon]);
    assert.equal(f.sent.length, 0);
  }
});
