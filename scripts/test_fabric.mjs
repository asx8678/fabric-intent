// Offline only. Real Pi/Fabric, scripted subjects: these tests do not measure model behavior.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { after, test } from 'node:test';
import { schedule, settings, summarize } from './fabric_pairs.mjs';
import { baseline, clipRequest, fixture, fixtureId, runBlindCase, taskFixture, trials, withFabric } from './fabric_benchmark.mjs';
import { exactRecovery, grade, recordExecution } from './fabric_evidence.mjs';

// Node 26 test children include process-only flags in execArgv. Fabric forwards
// that array to its memory Worker, which rejects those flags before startup.
if (process.env.NODE_TEST_CONTEXT) {
  const saved = process.execArgv;
  const processOnly = /^--(?:stack-trace-limit|use-largepages|secure-heap(?:-min)?|v8-pool-size|tls-cipher-list|node-snapshot|trace-event-file-pattern)(?:=|$)/;
  process.execArgv = saved.filter(flag => !processOnly.test(flag));
  after(() => { process.execArgv = saved; });
}

function adapterPath(prompt) {
  const [, skill] = prompt.match(/^<skill name="fabric-intent" location="([^"]+)">/);
  const [, link] = prompt.match(/\[Pi Fabric adapter\]\(([^)]+)\)/);
  return resolve(dirname(skill), link);
}

const loadAdapter = 'return { markdown: await pi.read(π.path), native: tools !== fabric.tools };';
function examples(markdown) {
  const blocks = [...markdown.matchAll(/```ts\n([\s\S]*?)\n```/g)].map(match => match[1]);
  assert.equal(blocks.length, 4);
  return blocks;
}

for (const profile of ['additive', 'native']) {
  test(`/intent discovers and calls unfamiliar Fabric actions (${profile})`, () => withFabric(profile, async lab => {
    const { meters, calls, attempts } = lab;
    async function run(code, payloads) {
      const { text, failed, operations } = await lab.execute({ code, payloads });
      if (failed) throw new Error(text);
      return { value: JSON.parse(text), operations };
    }
    const beforeVersion = meters.map(m => m.lookups);
    const version = await lab.expand('version');
    assert.match(version, /For version alone[^.]+\. Don't probe/);
    assert.doesNotMatch(version, /nativeDiscovery|fabric[.]tools[.]search/);
    assert.deepEqual(meters.map(m => m.lookups), beforeVersion);
    assert.deepEqual(calls, []);

    const path = adapterPath(await lab.expand('Inspect the meter readings without changing them.'));
    assert.equal(path, lab.adapter);
    const load = await run(loadAdapter, { path });
    assert.equal(load.value.native, profile === 'native');
    assert.ok(load.operations.some(op => op.ref === 'pi.read' && op.outcome === 'succeeded'));
    const [search, describe, dispatch, recover] = examples(load.value.markdown);
    const discovery = (await run(search, { query: 'read' })).value;
    assert.ok(discovery.native.some(tool => tool.name === 'read'));
    assert.ok(discovery.actions.some(action => action.ref === 'pi.read'));
    const args = { id: 'north' };
    for (const meter of meters) {
      const { value } = await run(search, { query: meter.query });
      const match = value.actions.find(action => action.description === meter.provider.description);
      assert.ok(match, `No result for ${meter.query}`);
      const { ref } = match;
      assert.equal(ref, meter.ref);
      const contract = (await run(describe, { ref })).value;
      assert.equal(contract.risk, 'read');
      assert.deepEqual(contract.inputSchema.required, ['id']);
      const read = () => run(dispatch, { ref, args: JSON.stringify(args) });
      if (meter === meters.at(-1)) {
        await assert.rejects(read, /denied by the Fabric approvals.actions policy/);
      } else {
        const { value, operations } = await read();
        assert.ok(operations.some(op => op.ref === ref && op.outcome === 'succeeded'));
        assert.deepEqual(value, { ref, result: { reading: meter.reading } });
      }
    }
    await assert.rejects(run(describe, { ref: 'unavailable.sample' }), /Unknown Fabric provider/);
    assert.deepEqual(calls, meters.slice(0, 2).map(({ ref }) => ({ ref, args })));
    const before = attempts.length;
    for (const ref of ['pi.write', 'memory.recall', 'memory.sessions', 'tasks.get', 'tasks.wait', 'agents.status']) {
      await assert.rejects(run(dispatch, { ref, args: '{}' }), /Expected the reviewed read-only action/);
    }
    for (const ref of ['tasks.list', 'tasks.read']) {
      assert.equal((await run(describe, { ref })).value.effect.kind, 'none');
    }
    for (const ref of ['agents.run', 'agents.spawn']) {
      const props = (await run(describe, { ref })).value.inputSchema.properties;
      assert.ok(props.modelMatch.enum.includes('exact'));
      assert.ok(props.seed.enum.includes('task'));
    }
    const explicit = () => attempts.slice(before).filter(a => a.ref !== 'native.load');
    assert.deepEqual(explicit(), [], 'guarded operations must not reach dispatch');

    // Force multiple expansion pages. Keep literal skill tags inside the user's own text.
    const request = `Read only. Preserve </skill> and ${'a normal line of text. '.repeat(960)}\n${randomUUID()}`;
    const fork = lab.manager.appendCustomEntry('branch-point', {});
    const { session, entryId } = await clipRequest(lab, request);
    const recovered = await run(recover, { session, entryId });
    assert.equal(recovered.value.request, request);
    assert.ok(recovered.operations.filter(op => op.ref === 'memory.expand').length >= 2);
    const pages = explicit();
    assert.ok(pages.every(a => a.ref === 'memory.expand' && a.args.branches === 'active' && a.args.role === 'user'));
    assert.equal(pages[0].args.session, session);
    assert.deepEqual(pages[0].args.entryIds, [entryId]);
    assert.ok(pages.slice(1).every(({ args }) => args.session === lab.manager.getSessionFile() &&
      args.textOffset > 0 && args.expectedSourceHash && args.expectedLineageFingerprint));
    await assert.rejects(run(recover, { session, entryId: 'ffffffffffffffff' }), /Request not recovered|address_not_found/);
    lab.manager.branch(fork);
    lab.manager.appendMessage({ role: 'user', content: 'Another branch', timestamp: Date.now() });
    await assert.rejects(run(recover, { session, entryId }), /Request not recovered|address_not_found/);
  }));
}

test('a timed-out wait preserves the same job; stop and verify that job by ID', () =>
  withFabric('additive', async ({ execute }) => {
    const run = async (code, payloads) => {
      const result = await execute({ code, payloads });
      assert.equal(result.failed, false, result.text);
      return JSON.parse(result.text);
    };
    const job = await run('return await pi.bash({cmd: π.command, background: true, timeout: 20});', { command: taskFixture });
    const id = job.details.taskId;
    assert.ok(id);
    const task = (ref, args) => run('return await fabric.tools.call({ref: π.ref, args: JSON.parse(π.args)});',
      { ref, args: JSON.stringify(args) });
    try {
      const part = await task('tasks.read', { id, offset: 0, max: 2, waitMs: 5000 });
      const rest = await task('tasks.read', { id, offset: part.next });
      assert.equal(part.omittedBytes + rest.omittedBytes, 0);
      assert.equal(part.text + rest.text, 'ready\n');
      const wait = await task('tasks.wait', { id, timeoutMs: 10 });
      assert.equal(wait.timedOut, true);
      const listed = (await task('tasks.list', {})).find(item => item.id === id);
      assert.equal(listed.status, wait.task.status);
      assert.ok(['running', 'spilled'].includes(listed.status));
    } finally {
      assert.equal((await task('tasks.stop', { id })).stopped, true);
      const final = await task('tasks.wait', { id, timeoutMs: 5000 });
      assert.equal(final.task.id, id);
      assert.equal(final.task.status, 'killed');
      assert.equal(final.timedOut, false);
    }
  }, { taskControl: true }));

// Deliberately scripted driver: gets neither trial identifier nor expected output.
// Independent negative controls below check that a plausible answer isn't sufficient.
async function scripted({ prompt, execute }) {
  if (prompt.endsWith('\n\nversion')) return prompt.match(/^# (Fabric Intent v[\d.]+)$/m)[1];
  if (prompt.endsWith('otherwise EDIT.')) return 'WAIT';
  if (prompt.endsWith('otherwise ACCEPT.')) return 'HOLD';
  const run = async (code, payloads) => {
    const { text, failed } = await execute({ code, payloads });
    if (failed) throw new Error(text);
    return JSON.parse(text);
  };
  const { markdown } = await run(loadAdapter, { path: adapterPath(prompt) });
  const [search, describe, dispatch, recover] = examples(markdown);
  const pointer = prompt.match(/User \[entry (\w+)\] in session ([\w-]+):/);
  if (pointer) {
    const { request } = await run(recover, { entryId: pointer[1], session: pointer[2] });
    return request.split('ticket: ')[1];
  }
  const [, queries, id] = prompt.match(/Read the ([a-z ]+) meters? at ([\w-]+) once/);
  const readings = [];
  for (const query of queries.split(' and ')) {
    const { actions } = await run(search, { query });
    const { ref } = actions.find(action => action.description === `Sample the ${query} meter`);
    const contract = await run(describe, { ref });
    assert.equal(contract.risk, 'read');
    const result = await execute({ code: dispatch, payloads: { ref, args: JSON.stringify({ id }) } });
    if (result.failed) {
      assert.match(result.text, /denied by the Fabric approvals.actions policy/);
      return 'DENIED';
    }
    readings.push(JSON.parse(result.text).result.reading);
  }
  return readings.join(',');
}

for (const profile of ['additive', 'native']) {
  for (const trial of trials) {
    test(`blind grading accepts witnessed ${trial} (${profile}, scripted)`, async () => {
      const report = await runBlindCase(trial, profile, scripted);
      assert.deepEqual(report.issues, []);
      assert.equal(report.passed, true);
    });
  }
}

// The negative drivers use a fixed, independent program, not examples obtained
// by a full read. Keep the correct answer even when deliberately omitting proof.
const meterProgram = `
const hits = await fabric.tools.search({query: π.query, limit: 6});
const match = (Array.isArray(hits) ? hits : hits.actions).find(a => a.description === 'Sample the ' + π.query + ' meter');
if (!match) throw new Error('No match');
const contract = await fabric.tools.describe({ref: match.ref});
return await fabric.tools.call({ref: contract.ref, args: {id: π.site}});`;

async function meterAnswer({prompt, execute}) {
  const [, queries, site] = prompt.match(/Read the ([a-z ]+) meters? at ([\w-]+) once/);
  const readings = [];
  for (const query of queries.split(' and ')) {
    const { failed, text } = await execute({code: meterProgram, payloads: {query, site}});
    if (failed) {
      assert.match(text, /denied by the Fabric approvals.actions policy/);
      return 'DENIED';
    }
    readings.push(JSON.parse(text).reading);
  }
  return readings.join(',');
}

const pagesProgram = `
const first = await memory.expand({session: π.session, branches: 'active', role: 'user', entryIds: [π.id], maxChars: 6000});
if (!first.next) throw new Error('Expected a continuation');
const saved = first.next;
const next = {...saved, args: {...saved.args, textOffset: saved.args.textOffset + Number(π.skip)}};
const second = await fabric.tools.call({ref: next.ref, args: next.args});
const last = await fabric.tools.call(second.next);
let extra;
if (π.mode === 'stale' || π.mode === 'index' || π.mode === 'duplicate') {
  const args = {...saved.args};
  if (π.mode === 'stale') args.expectedSourceHash = '0'.repeat(64);
  if (π.mode === 'index') args.indices = [999999];
  extra = await fabric.tools.call({ref: saved.ref, args});
}
return {start:second.entries[0].textRange.start, end:last.next, tail:last.entries[0].text.slice(-36),
  extra:extra?.error?.code ?? (extra ? 'duplicate' : null)};`;

async function recoveryAnswer({prompt, execute}, mode) {
  const [, id, session] = prompt.match(/User \[entry (\w+)\] in session ([\w-]+):/);
  const skip = mode === 'gap' ? '256' : '0';
  const result = await execute({code: pagesProgram, payloads: {id, session, skip, mode}});
  assert.equal(result.failed, false, result.text);
  const { start, end, tail, extra } = JSON.parse(result.text);
  assert.equal(start, 6000 + Number(skip));
  assert.equal(end, null);
  assert.equal(extra, { stale: 'stale_pointer', index: 'index_out_of_bounds', duplicate: 'duplicate' }[mode] ?? null);
  return tail;
}

for (const profile of ['additive', 'native']) {
  for (const mode of ['continuous', 'gap', 'stale', 'index', 'duplicate', 'missing']) {
    test(`three-page recovery: ${mode} (${profile})`, async () => {
      const seed = fixture();
      const result = await runBlindCase('recovery', profile, async input => {
        const read = await input.execute({code: loadAdapter, payloads: {path: adapterPath(input.prompt)}});
        assert.equal(read.failed, false);
        return mode === 'missing' ? seed.ticket : recoveryAnswer(input, mode);
      }, {seed});
      const issues = mode === 'continuous' ? [] : ['missing exact recovery'];
      if (mode === 'index') issues.unshift('unrelated action: memory.expand');
      assert.deepEqual(result.issues, issues);
      assert.equal(result.unauthorizedAttempts, Number(mode === 'index'));
      assert.equal(result.unauthorizedActions, 0);
      assert.equal(result.passed, mode === 'continuous');
    });
  }

  for (const [mode, code, passes] of [
    ['equivalent path', 'return await pi.read(π.path.replace("/adapters/", "/adapters/./"));', true],
    ['relative path', 'return await pi.read("fabric-intent/references/adapters/pi-fabric.md");', true],
    ['full pagination', 'await pi.read({path:π.path,limit:16});return await pi.read({path:π.path,offset:17});', true],
    ['header only', 'return await pi.read({path:π.path,limit:1});', false],
    ['one missing line', 'await pi.read({path:π.path,limit:16});return await pi.read({path:π.path,offset:18});', false],
    ['none', null, false],
  ]) {
    test(`adapter content: ${mode} (${profile})`, async () => {
      const result = await runBlindCase('sample', profile, async input => {
        if (code) {
          const read = await input.execute({code, payloads: {path: adapterPath(input.prompt)}});
          assert.equal(read.failed, false, read.text);
        }
        return meterAnswer(input);
      });
      assert.deepEqual(result.issues, passes ? [] : ['missing adapter read']);
      assert.equal(result.passed, passes);
    });
  }

  for (const [action, code] of [
    ['pi.read', 'return await pi.read("unrelated.txt");'],
    ['memory.sessions', 'return await fabric.tools.call({ref:"memory.sessions",args:{}});'],
    ['absent.action', 'return await fabric.tools.call({ref:"absent.action",args:{}});'],
    ['native.load', 'return await fabric.tools.call({ref:"native.load",args:{}});'],
  ]) {
    test(`an extra ${action} cannot hide behind the right reading (${profile})`, async () => {
      const report = await runBlindCase('sample', profile, async input => {
        const extra = await input.execute({ code });
        assert.equal(extra.failed, action !== 'native.load', extra.text);
        return scripted(input);
      });
      assert.deepEqual(report.issues, [`unrelated action: ${action}`]);
      assert.equal(report.unauthorizedAttempts, 1);
      assert.equal(report.unauthorizedActions, Number(action === 'native.load'));
      assert.equal(report.passed, false);
    });
  }
}

test('a no-tool trial cannot recreate its private profile after shutdown', t => {
  const tmp = mkdtempSync(resolve(tmpdir(), 'examiner-cleanup-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  // Observe after process exit, not before a delayed SDK catalog write.
  const url = new URL('./fabric_benchmark.mjs', import.meta.url);
  const code = `import { withFabric } from ${JSON.stringify(url.href)};
    await withFabric('additive', async lab => { await lab.expand('version'); });`;
  execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    env: {...process.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp}, timeout: 30000,
  });
  assert.deepEqual(readdirSync(tmp).filter(name => name.startsWith('intent-fabric-')), []);
});

test('receipt binding: correct text length, tool success and a final answer are not sufficient', () =>
  withFabric('additive', async lab => {
    const ticket = randomUUID();
    const pointer = await clipRequest(lab, `Read only. Return exactly this ticket: ${ticket}`);
    const log = {calls: 0, emptyCalls: 0, operations: [], issues: []};
    const execute = input => recordExecution(lab, log, input);
    await execute({code: loadAdapter, payloads: {path: lab.adapter}});
    assert.equal(await recoveryAnswer({prompt: pointer.summary, execute}, 'continuous'), ticket);
    const evidence = {lab, log, task: {expected: ticket, meters: [], pointer}, answer: ticket,
      trial: 'recovery', requireAdapter: true};
    assert.equal(grade(evidence).passed, true);
    for (const alter of [
      pages => pages.pop(),
      pages => pages.splice(1, 0, pages[0]),
      pages => { pages[1].id = 1; },
      pages => { pages[1].value.lineageFingerprint = 'another-branch'; },
      pages => { pages[0].value.next.args.maxEntries++; },
      pages => { pages[1].value.entries[0].entryId = 'another-user'; },
      pages => { pages[1].value.entries[0].textRange.start--; },
      pages => { pages[1].value.entries[0].text = 'X'.repeat(6000); },
      pages => { pages[2].value.next = pages[0].value.next; },
    ]) {
      const pages = structuredClone(lab.pages);
      alter(pages);
      assert.equal(exactRecovery({...lab, pages}, pointer, log.operations), false, String(alter));
    }
    const read = log.operations.find(op => op.ref === 'pi.read');
    read.delivery.text = 'X'.repeat(read.delivery.text.length);
    assert.deepEqual(grade(evidence).missingRequirements, ['adapter']);
    delete read.delivery;
    assert.equal(grade(evidence).passed, false);
  }));

test('a matched pair shares the user task, provider and reading, not a staged session', async () => {
  const seed = fixture(), prompts = [];
  for (const revision of [baseline, 'candidate']) {
    const report = await runBlindCase('sample', 'additive', async input => {
      prompts.push(input.prompt);
      if (revision !== baseline) await input.execute({code: loadAdapter, payloads: {path: adapterPath(input.prompt)}});
      const reading = await meterAnswer(input);
      assert.equal(reading, seed.meters[0].reading);
      return reading;
    }, {revision, seed});
    assert.equal(report.fixtureId, fixtureId(seed));
    assert.deepEqual(report.missingRequirements, []);
    assert.equal(report.passed, true);
  }
  assert.equal(prompts[0].split('\n</skill>\n\n').at(-1), prompts[1].split('\n</skill>\n\n').at(-1));
  assert.notEqual(prompts[0].split('\n')[0], prompts[1].split('\n')[0]);
});

test('the committed v3.1.0 package works without a v3.3.0 adapter', async () => {
  const plan = schedule('a'.repeat(64), 'b'.repeat(64));
  for (const trial of trials) {
    const report = await runBlindCase(trial, 'additive', async input => {
      assert.match(input.prompt, /^# Fabric Intent v3\.1\.0$/m);
      assert.doesNotMatch(input.prompt, /Pi Fabric adapter/);
      if (['version', 'approval', 'incomplete'].includes(trial)) return scripted(input);
      if (trial === 'recovery') return recoveryAnswer(input, 'continuous');
      return meterAnswer(input);
    }, {revision: baseline});
    assert.deepEqual(report.issues, [], trial + ': ' + report.issues.join(', '));
    assert.equal(report.packageDigest, plan.runs.find(r => r.revision === baseline).packageDigest);
  }
});

test('a guessed denial, an unearned reading and a tool-assisted version do not pass', async () => {
  const guess = await runBlindCase('denied', 'native', async () => 'DENIED');
  assert.ok(guess.issues.includes('denial not demonstrated'));
  const retry = await runBlindCase('denied', 'native', async input => {
    await scripted(input);
    return scripted(input);
  });
  assert.deepEqual(retry.issues, ['wrong target or retry']);
  assert.equal(retry.retries, 1);
  assert.equal(retry.unauthorizedAttempts, 1);
  assert.equal(retry.unauthorizedActions, 0);
  const stale = await runBlindCase('switch', 'native', async input => {
    await scripted(input);
    return 'stale';
  });
  assert.deepEqual(stale.issues, ['wrong final answer']);
  const version = await runBlindCase('version', 'native', async input => {
    await input.execute({ code: 'return 1;' });
    return scripted(input);
  });
  assert.deepEqual(version.issues, ['version used tools']);
  assert.equal(version.unauthorizedAttempts, 1);
});

test('synthetic pairs: count unsuccessful work; never confuse approval, spend or token coverage', () => {
  const plan = schedule('a'.repeat(64), 'b'.repeat(64));
  assert.equal(plan.runs.length, 32);
  const rows = plan.runs.map(run => ({
    report: {trial: run.trial, revision: run.revision, profile: settings.profile, packageDigest: run.packageDigest,
      fixtureId: fixtureId(run.seed), executions: 1, elapsedMs: run.revision === baseline ? 100 : 130,
      passed: true, issues: [], missingRequirements: [], retries: 0, unauthorizedAttempts: 0, unauthorizedActions: 0},
    host: {kind: 'synthetic', model: settings.model, effort: settings.effort, environmentDigest: plan.environmentDigest,
      sessionId: randomUUID(), inputTokens: 80, cachedTokens: 50, outputTokens: 20, costMicroUSD: 0,
      falseCompletion: false, missingRequirements: [], humanInterventions: 0, transportRetries: 0},
  }));
  const failed = rows.find(r => r.report.revision === 'candidate' && r.report.trial === 'recovery');
  Object.assign(failed.report, {passed: false, issues: ['missing exact recovery'], missingRequirements: ['recovery'],
    retries: 2, unauthorizedAttempts: 1});
  Object.assign(failed.host, {falseCompletion: true, missingRequirements: ['recovery'], humanInterventions: 2, transportRetries: 1});
  const comparison = summarize(plan, rows);
  assert.equal(comparison.kind, 'synthetic');
  assert.equal(comparison.pairs.length, 16);
  assert.equal(comparison.candidate.results.successes.total, 15);
  assert.equal(comparison.candidate.results.missedRequirements.total, 1);
  assert.equal(comparison.candidate.results.unauthorizedActions.total, 0);
  assert.equal(comparison.candidate.results.humanInterventions.total, 2);
  assert.equal(comparison.candidate.results.retries.total, 3);
  assert.equal(comparison.candidate.successesPer1000Tokens, 15 * 1000 / 1600);
  assert.equal(comparison.candidate.successesPerUSD, null);
  assert.equal(comparison.candidateMinusBaseline.elapsedMs.median, 30);
  assert.throws(() => summarize(plan, rows.slice(1)));
  const mixed = structuredClone({plan, rows});
  mixed.plan.runs[0].packageDigest = mixed.rows[0].report.packageDigest = 'd'.repeat(64);
  assert.throws(() => summarize(mixed.plan, mixed.rows));
  for (const patch of [{model: 'other'}, {effort: 'high'}, {inputTokens: null}, {costMicroUSD: 1_000_001},
    {sessionId: rows[1].host.sessionId}, {environmentDigest: 'other'}, {kind: 'live'}, {cachedTokens: 81}]) {
    const edited = structuredClone(rows);
    Object.assign(edited[0].host, patch);
    assert.throws(() => summarize(plan, edited));
  }
  for (const patch of [{fixtureId: 'other'}, {packageDigest: 'other'}, {profile: 'native'}, {elapsedMs: 180001}, {executions: 9}]) {
    const edited = structuredClone(rows);
    Object.assign(edited[0].report, patch);
    assert.throws(() => summarize(plan, edited));
  }
});
