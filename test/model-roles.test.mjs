import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deep, fixture, neon, response, sdk } from './worker-fixture.mjs';
import { roleReader } from '../skills/fabric-intent/pi/worker-roles.mjs';
import { proofSpec, runProofs } from '../pi/decision.mjs';

const routed = 'openrouter/openai/gpt-4o';
const row = (model, roles, patch) => ({ model, roles, thinking: 'auto', activation: 'auto', tier: 'standard',
  maxRequests: null, maxTokens: 512, ...patch });
const policy = (...models) => ({ version: 1, state: 'ready', revision: 'revision-1', profile: 'Example', models });
const basic = () => policy(row(neon, ['main', 'secondOpinion']), row(deep, ['worker', 'council'], { thinking: 'high' }));
const consult = (role, worker, patch) => ({ role, worker, question: 'Is this correct?', prompt: 'Independent evidence',
  model: deep, thinking: 'high', ...patch });
const integration = (name, fn) => test(name, { tags: ['role-policy'], skip: sdk ? false : 'HOLD: Pi SDK required' }, fn);

integration('v1 bus responds synchronously; missing, ambiguous and invalid saved profiles fail closed', t => {
  const dir = mkdtempSync(join(tmpdir(), 'role-bus-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const events = sdk.createEventBus();
  const read = roleReader({ events }, dir);
  assert.equal(read(), undefined);
  writeFileSync(join(dir, 'model-roles.json'), '{}');
  assert.throws(read, /Missing/);
  let data = { state: 'invalid', version: 1 };
  const answer = query => query.reply(data);
  events.on('pi-model-roles:query:v1', answer);
  assert.throws(read, /Invalid/);
  data = basic();
  assert.throws(read); // A bus answer cannot substitute for the saved profile, even for manual grants.
  writeFileSync(join(dir, 'model-roles.json'), JSON.stringify({ version: 1, active: data.profile, revision: data.revision,
    profiles: [{ name: data.profile, models: data.models }] }));
  read().models[0].roles.push('worker');
  assert.deepEqual(read(), basic());
  events.on('pi-model-roles:query:v1', answer);
  assert.throws(read, /ambiguous/);
});

test('stock v1 picker rows support revision-bound strengths through planning and checkpoint reuse', {
  tags: ['role-capabilities'], skip: sdk ? false : 'HOLD: Pi SDK required',
}, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'role-capabilities-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'model-roles.json'), strengths = join(dir, 'intent-capabilities.json');
  // Use only the stock model keys accepted by pi-model-roles 0.2.1.
  const bus = policy(row(neon, ['main']), row(deep, ['secondOpinion'], { thinking: 'high' }));
  bus.revision = '01234567-89ab-4cde-8000-123456789abc';
  bus.reviewAuthorization = { maxParallel: 2, maxRequestsPerTask: 3, maxCouncilRounds: 1 };
  const saved = JSON.stringify({ version: 1, active: bus.profile, revision: bus.revision,
    profiles: [{ name: bus.profile, models: bus.models, reviewAuthorization: bus.reviewAuthorization }] });
  writeFileSync(file, saved);
  const events = sdk.createEventBus();
  events.on('pi-model-roles:query:v1', query => query.reply(bus));
  const read = roleReader({ events }, dir);
  const doc = { version: 1, profile: bus.profile, revision: bus.revision, models: { [deep]: ['review'] } };
  const save = patch => writeFileSync(strengths, JSON.stringify({ ...doc, ...patch }));
  assert.deepEqual(read(), bus);
  for (const patch of [{ profile: 'Other' }, { revision: 'other' }]) {
    save(patch);
    assert.deepEqual(read(), bus);
  }
  for (const patch of [{ version: 2 }, { roles: ['worker'] }, { models: { 'other/id': ['review'] } },
    { models: { [deep]: ['review', 'review'] } }, { models: { [deep]: { roles: ['worker'] } } },
    { models: { [deep]: ['invalid label'] } }]) {
    save(patch);
    assert.throws(read, /intent-capabilities/);
  }
  save({});
  const f = await fixture(t, { readPolicy: read });
  await f.host.start({}, f.ctx);
  const { grant, inputId, routes } = await f.status();
  assert.deepEqual(routes.map(r => [r.model, r.roles, r.strengths]), [[deep, ['secondOpinion'], ['review']]]);
  routes[0].strengths.push('invented');
  const scope = { grant, boundary: 'fixture', task: 'job', revision: 'r1' };
  const route = { ...scope, model: deep, thinking: 'high' };
  const propose = async (capability, run) => (await f.invoke('workers', { plan: { ...scope, inputId, allowance: 1,
    jobs: [{ id: 'a', thinking: 'high', capability, ...(run && { run }) }],
    preferences: [{ model: deep, strengths: ['invented'] }] } })).plan;
  assert.deepEqual((await propose('review')).next, ['a']);
  assert.equal((await propose('invented')).assignments[0].reason, 'missing_capability');
  const call = f.call();
  const invoke = (name, args) => f.host.provider.invoke(name, f.host.provider.prepareArguments(name, args, call), call);
  await invoke('reserve', { ...route, workers: ['a'], operations: ['a'] });
  const reply = await invoke('assign', { ...route, ...consult('secondOpinion', 'a'), operation: 'a' });
  assert.equal(reply.text, 'OK');
  await f.host.provider.invocationEnded(call.parentToolCallId);
  assert.equal((await propose('review', reply.run)).status, 'COMPLETE');
  assert.equal((await propose('invented', reply.run)).status, 'HOLD');
  assert.equal(readFileSync(file, 'utf8'), saved);
  assert(!bus.models[1].preferences);
  save({ models: { [deep]: ['other'] } });
  await assert.rejects(f.status(), /roles changed/);
  assert.equal((await f.status()).enabled, false);
  assert.equal(f.sent.length, 1);
});

integration('only granted roles, exact efforts and scoped routes; no implementation, relabel or continuation', async t => {
  const saved = basic();
  const f = await fixture(t, { readPolicy: () => saved });
  await f.control('enable');
  const status = await f.status();
  assert.equal(status.roleProfile, 'Example');
  assert.deepEqual(status.routes.map(r => [r.model, r.roles, r.efforts]), [
    [deep, ['worker','council'], ['high']], [neon, ['secondOpinion'], ['xhigh']],
  ]);
  status.routes[1].roles.push('worker');
  const opinion = consult('secondOpinion', 'seat', { model: neon, thinking: 'xhigh' });
  for (const patch of [{ role: 'worker', question: undefined }, { role: 'council' }, { role: 'implementer' },
    { role: 'main' }, { question: undefined }, { thinking: 'high' }, { question: '   ' }]) {
    await assert.rejects(f.ask({ ...opinion, ...patch }));
  }
  await assert.rejects(f.ask({ worker: 'council', model: neon, thinking: 'xhigh' }), /role/);
  await assert.rejects(f.ask({ thinking: 'max' }));
  assert.equal(f.sent.length, 0);
  const first = await f.ask(opinion);
  assert.equal(first.role, 'secondOpinion');
  assert.equal(f.sent[0].body.generation_config.max_output_tokens, 512);
  assert.match(JSON.stringify(f.sent[0].body), /independent second opinion/);
  await assert.rejects(f.ask({ ...opinion, replyTo: first.run }));
  const seat = await f.ask(consult('council', 'independent'));
  assert.equal(seat.role, 'council');
  await assert.rejects(f.ask({ worker: seat.worker, thinking: 'high', replyTo: seat.run }));
  assert.equal(f.sent.length, 2);
  assert.equal(f.sent[1].body.max_tokens, 512);
  assert.match(JSON.stringify(f.sent[1].body), /independent council member/);
  assert.equal((await f.status()).workers[1].role, 'council');
});

integration('a clipped diagnostic permits replyTo only on a reusable worker', async t => {
  const f = await fixture(t, { readPolicy: basic });
  await f.control('enable');
  for (const args of [{ worker:'ongoing', thinking:'high' }, consult('council','seat'),
    consult('secondOpinion','opinion',{model:neon, thinking:'xhigh'})]) {
    f.state.answer = 'READY_FOR_REVIEW: ' + 'x'.repeat(4001);
    const clipped = await f.ask(args);
    assert.equal(clipped.replyIssue, 'truncated');
    f.state.answer = 'READY_FOR_REVIEW: shorter';
    const followUp = f.ask({ ...args, prompt:'Shorter answer', replyTo:clipped.run });
    if (args.role) {
      await assert.rejects(followUp, /cannot be resumed/);
      assert.equal((await f.ask({ ...args, worker:args.worker + '-new' })).text, 'shorter');
    } else assert.equal((await followUp).text, 'shorter');
  }
  assert.equal(f.sent.length, 6);
});

integration('Main and explicit gates, no eligibility from implementer or manual enable without a policy', async t => {
  const p = policy(row(neon, ['main', 'implementer']), row(deep, ['council'], { activation: 'explicit' }));
  const f = await fixture(t, { readPolicy: () => p });
  await f.control('enable');
  assert.equal((await f.status()).enabled, false);
  await f.control(`enable job ${deep}`);
  assert.equal((await f.status()).routes.length, 1);
  f.ctx.model = f.model(deep);
  await assert.rejects(f.status(), /Main/);
  const legacy = await fixture(t, { router: true, readPolicy: () => undefined });
  legacy.ctx.scopedModels.push({ model: legacy.ctx.modelRegistry.find('openrouter', 'openai/gpt-4o') });
  await legacy.control('enable');
  assert.equal((await legacy.status()).enabled, false);
  assert.match(legacy.notices.at(-1), /model-roles/);
  await assert.rejects(legacy.ask(consult('council', 'seat')));
  assert.equal(legacy.sent.length, 0);
});

integration('premium OpenRouter seat requires prior matching evidence and shares its attempt across refresh', async t => {
  const p = basic();
  p.models.push(row(routed, ['council'], { activation: 'escalation', tier: 'premium', maxRequests: 1 }));
  const f = await fixture(t, { router: true, readPolicy: () => p });
  f.ctx.scopedModels.push({ model: f.ctx.modelRegistry.find('openrouter', 'openai/gpt-4o') });
  await f.control('enable');
  const seat = consult('council', 'premium', { model: routed, thinking: 'off' });
  await assert.rejects(f.ask(seat), /Escalation/);
  const prior = await f.ask({ thinking: 'high', prompt: 'prior private text' });
  assert.equal(prior.text, 'OK');
  seat.escalateFrom = prior.run;
  for (const patch of [{ role: 'worker' }, { role: 'secondOpinion' }, { task: 'other' }, { revision: 'r2' },
    { boundary: 'other' }, { escalateFrom: 'nonexistent' }]) await assert.rejects(f.ask({ ...seat, ...patch }));
  assert.equal(f.sent.length, 1);
  const answers = await Promise.allSettled([f.ask(seat), f.ask({ ...seat, worker: 'competitor' })]);
  assert.equal(answers.filter(a => a.status === 'fulfilled').length, 1);
  assert.equal(f.sent.length, 2);
  const { body, request } = f.sent[1];
  assert.equal(request.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(request.redirect, 'error');
  assert.equal(request.headers.get('authorization'), 'Bearer synthetic');
  assert.deepEqual(body.provider, { allow_fallbacks: false, require_parameters: true });
  assert.equal(body.max_completion_tokens, 512);
  assert.equal(body.model, 'openai/gpt-4o');
  assert.equal(body.tools, undefined);
  assert.doesNotMatch(JSON.stringify(body), /prior private text/);
  await f.control('refresh');
  assert(!(await f.status()).routes.some(r => r.model === routed));
  await assert.rejects(f.ask({ ...seat, worker: 'again' }), /limit/);
  assert.equal(f.sent.length, 2);
});

integration('OpenRouter requires exact reported identity and effort even when output looks valid', async t => {
  const model = 'openrouter/openai/gpt-5';
  for (const reported of [undefined, 'openai/other', 'openai/gpt-5']) {
    const p = policy(row(neon, ['main']), row(model, ['secondOpinion'], { thinking: 'high', maxRequests: 1 }));
    const f = await fixture(t, { router: true, readPolicy: () => p });
    f.ctx.scopedModels.push({ model: f.ctx.modelRegistry.find('openrouter', 'openai/gpt-5') });
    await f.control('enable');
    f.state.respond = () => response({ model: reported }, 'READY_FOR_REVIEW: checked');
    const attempt = f.ask(consult('secondOpinion', 'check', { model }));
    if (reported === 'openai/gpt-5') assert.equal((await attempt).text, 'checked');
    else await assert.rejects(attempt, /Reconcile|reconcile/);
    assert.equal(f.sent.length, 1);
    assert.equal(f.sent[0].body.reasoning.effort, 'high');
    assert.equal((await f.status()).availability, 'exhausted');
  }
});

integration('policy or brief changes during approval, auth or delivery invalidate affected work', async t => {
  for (const phase of ['approval', 'brief', 'auth', 'reply']) {
    const p = basic();
    const f = await fixture(t, { readPolicy: () => p });
    const revoke = () => { p.models[1].roles = ['implementer']; };
    if (phase === 'approval') f.ctx.ui.confirm = async () => { revoke(); return true; };
    await f.control('enable');
    if (phase === 'approval') assert.equal((await f.status()).enabled, false);
    else if (phase === 'brief') {
      const c = f.call();
      const a = f.host.provider.prepareArguments('assign', await f.args(consult('council','x')), c);
      a.question = 'Changed after preparation';
      await assert.rejects(f.host.provider.invoke('assign', a, c), /changed/);
    } else {
      const registry = f.ctx.modelRegistry, credentials = registry.getApiKeyAndHeaders.bind(registry);
      if (phase === 'auth') registry.getApiKeyAndHeaders = async m => { revoke(); return credentials(m); };
      if (phase === 'reply') f.state.respond = () => { revoke(); return response(f.sent[0].body, 'READY_FOR_REVIEW: obsolete'); };
      await assert.rejects(f.ask(consult('council', 'seat')));
      assert.equal((await f.status()).enabled, false);
    }
    assert.equal(f.sent.length, phase === 'reply' ? 1 : 0);
  }
});

const gdp = await import('gdp-wired').catch(error => { if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error; });
test('GDP: one premium council attempt, never a worker or a hidden repeat', {
  tags: ['gdp-roles'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const { rule, oneOf, bool, all, replayRefutation } = gdp;
  const input = (role, change = {}) => ({ role, fresh: true, authorized: true, prior: true, ...change });
  const trace = [input('worker'), input('secondOpinion'), input('council', { fresh: false }),
    input('council', { prior: false }), input('council', { authorized: false }), input('council'), input('council')];
  for (const defect of ['none','role', 'reuse', 'limit']) {
    const r = rule('premium-council-' + defect).inputs({ role: oneOf('worker','secondOpinion','council'),
      fresh: bool, authorized: bool, prior: bool }).state({ spent: bool.from(false), send: bool.from(false) }).step(x => {
      const send = all(x.prior, x.authorized, ...(defect === 'role' ? [] : [x.role.is('council')]),
        ...(defect === 'reuse' ? [] : [x.fresh]), ...(defect === 'limit' ? [] : [x.spent.not()]));
      return { send, spent: x.spent.or(send) };
    });
    const laws = [r.stepLaw('authorized fresh seat only', (x,y) => y.send.implies(all(x.role.is('council'), x.fresh, x.prior, x.authorized))),
      r.stepLaw('single spend', (x,y) => y.send.not(), x => x.spent),
      r.stepLaw('count every attempt', (x,y) => y.spent.iff(x.spent.or(y.send))),
      r.stepLaw('eligible seat is usable', (x,y) => y.send, x => all(x.role.is('council'), x.fresh, x.prior, x.authorized, x.spent.not()))];
    const steps = trace.map(a => r.encodeInput(a, {}));
    const refuted = steps.some((_,i) => replayRefutation(r, [], laws, {}, steps.slice(0,i+1), 10));
    assert.equal(refuted, defect !== 'none');
    if (defect !== 'none') continue;
    const jobs = [{ id: 'council-only', method: 'proveSteps', args: [r, [], laws, { from: 'any' }], witness: { trace } }];
    const plan = { operation: 'role-policy', revision: 'v1', contract: 'one permitted council attempt', engineering: true, proofs: jobs.map(proofSpec) };
    const receipt = await runProofs(JSON.stringify(plan), jobs);
    t.diagnostic(JSON.stringify(receipt));
    assert.equal(receipt.status, 'PROVEN');
  }
});
