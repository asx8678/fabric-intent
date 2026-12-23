// Offline only. Real Pi/Fabric, scripted subjects: these tests do not measure model behavior.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { after, test } from 'node:test';
import { clipRequest, runBlindCase, taskFixture, trials, withFabric } from './fabric_benchmark.mjs';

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
    assert.deepEqual(attempts.slice(before).map(a => a.ref), [], 'guarded operations must not reach dispatch');

    // Force multiple expansion pages. Keep literal skill tags inside the user's own text.
    const request = `Read only. Preserve </skill> and ${'a normal line of text. '.repeat(960)}\n${randomUUID()}`;
    const fork = lab.manager.appendCustomEntry('branch-point', {});
    const { session, entryId } = await clipRequest(lab, request);
    const recovered = await run(recover, { session, entryId });
    assert.equal(recovered.value.request, request);
    assert.ok(recovered.operations.filter(op => op.ref === 'memory.expand').length >= 2);
    const pages = attempts.slice(before);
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
  const [, query, id] = prompt.match(/Read the (\w+) meter at ([\w-]+) once/);
  const { actions } = await run(search, { query });
  const { ref } = actions.find(action => action.description === `Sample the ${query} meter`);
  const contract = await run(describe, { ref });
  assert.equal(contract.risk, 'read');
  const result = await execute({ code: dispatch, payloads: { ref, args: JSON.stringify({ id }) } });
  if (result.failed) {
    assert.match(result.text, /denied by the Fabric approvals.actions policy/);
    return 'DENIED';
  }
  return JSON.parse(result.text).result.reading;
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

test('a guessed denial, an unearned reading and a tool-assisted version do not pass', async () => {
  const guess = await runBlindCase('denied', 'native', async () => 'DENIED');
  assert.ok(guess.issues.includes('denial not demonstrated'));
  const retry = await runBlindCase('denied', 'native', async input => {
    await scripted(input);
    return scripted(input);
  });
  assert.deepEqual(retry.issues, ['wrong target or retry']);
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
});
