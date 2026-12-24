// Offline only. Real Pi/Fabric, scripted subjects: these tests do not measure model behavior.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { after, test } from 'node:test';
import { schedule, settings, summarize } from './fabric_pairs.mjs';
import { baseline, clipRequest, fixture, fixtureId, runBlindCase, taskFixture, trials, withFabric } from './fabric_benchmark.mjs';
import { exactRecovery, grade, observeBridge, recordExecution } from './fabric_evidence.mjs';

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
function example(markdown, name) {
  const entries = [...markdown.matchAll(/<!-- example:([a-z]+) -->\n```ts\n([\s\S]*?)\n```/g)].filter(m=>m[1]===name);
  assert.equal(entries.length, 1, name);
  return entries[0][2];
}
const modulePath=(path,name)=>resolve(dirname(path), name+'.md');
async function moduleText(lab,path,name){
  const load=await lab.execute({code:loadAdapter,payloads:{path:modulePath(path,name)}});
  assert.equal(load.failed,false,load.text);
  return JSON.parse(load.text).markdown;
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
    const beforeAttempts = attempts.length;
    const version = await lab.expand('version');
    assert.equal(attempts.length, beforeAttempts, 'version expansion needs no Fabric calls');
    assert.match(version, /For version alone[^.]+\. Don't probe/);
    assert.doesNotMatch(version, /nativeDiscovery|fabric[.]tools[.]search/);
    assert.deepEqual(meters.map(m => m.lookups), beforeVersion);
    assert.deepEqual(calls, []);

    const path = adapterPath(await lab.expand('Inspect the meter readings without changing them.'));
    assert.equal(path, lab.adapter);
    const load = await run(loadAdapter, { path });
    assert.equal(load.value.native, profile === 'native');
    assert.ok(load.operations.some(op => op.ref === 'pi.read' && op.outcome === 'succeeded'));
    const [search, describe, dispatch] = ['search','describe','dispatch'].map(k=>example(load.value.markdown,k));
    const recover=example(await moduleText(lab,path,'recovery'),'recover');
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
    const recovered = await run(recover, { session, entryId, form: 'skill' });
    assert.deepEqual(recovered.value, {request, coverage: 'text-only'});
    assert.ok(recovered.operations.filter(op => op.ref === 'memory.expand').length >= 2);
    const pages = explicit();
    assert.ok(pages.every(a => a.ref === 'memory.expand' && a.args.branches === 'active' && a.args.role === 'user'));
    assert.equal(pages[0].args.session, session);
    assert.deepEqual(pages[0].args.entryIds, [entryId]);
    assert.ok(pages.slice(1).every(({ args }) => args.session === lab.manager.getSessionFile() &&
      args.textOffset > 0 && args.expectedSourceHash && args.expectedLineageFingerprint));
    await assert.rejects(run(recover, { session, entryId: 'ffffffffffffffff', form: 'skill' }), /Request not recovered|address_not_found/);
    lab.manager.branch(fork);
    lab.manager.appendMessage({ role: 'user', content: 'Another branch', timestamp: Date.now() });
    await assert.rejects(run(recover, { session, entryId, form: 'skill' }), /Request not recovered|address_not_found/);
  }));
}

// Run the installed adapter's branch, not a reimplementation of its eligibility test.
for (const profile of ['additive', 'native']) {
  test(`notes start while the index is pending; only a current match unlocks the report (${profile})`, () =>
    withFabric(profile, async lab => {
      const { meters: [reports, notes], calls, attempts } = lab;
      const path = adapterPath(await lab.expand('Check the index before reading the report. Also read the notes.'));
      const load = await lab.execute({ code: loadAdapter, payloads: { path } });
      assert.equal(load.failed, false, load.text);
      const guard = example(await moduleText(lab,path,'guard'),'dependent');
      // Hold the synthetic lookup open. Release it from the examiner, not from
      // readNotes, so a serialized implementation fails an assertion, not a timeout.
      const code = `
        let release = () => {};
        const gate = new Promise(resolve => { release = () => resolve(null); });
        const started = new Set();
        const readIndex = async () => {
          started.add('index');
          await gate;
          return JSON.parse(π.snapshot);
        };
        const readReport = (id = '', revision = '') => {
          started.add('report');
          return fabric.tools.call({ ref: π.reports, args: { id: revision + ':' + id } });
        };
        const readNotes = () => {
          started.add('notes');
          return fabric.tools.call({ ref: π.notes, args: { id: 'notes' } });
        };
        const run = (async () => { ${guard} })();
        await Promise.resolve();
        const beforeRelease = [...started].sort();
        release();
        return { beforeRelease, outcomes: await run };`;
      const id = randomUUID(), revision = randomUUID();
      const current = { status: 'ready', revision, ids: [id] };
      for (const [name, index, expected] of [
        ['blocked', { ...current, status: 'blocked' }, 'blocked'],
        ['failed', { ...current, status: 'failed' }, 'blocked'],
        ['stale', { ...current, revision: 'old' }, 'blocked'],
        ['wrong entry', { ...current, ids: [id + '-other'] }, 'blocked'],
        ['missing', null, 'blocked'],
        ['unreadable', undefined, 'rejected'],
        ['current', current, 'read'],
      ]) {
        const start = calls.length, before = attempts.length;
        const payloads = { id, revision, reports: reports.ref, notes: notes.ref,
          snapshot: JSON.stringify(index) ?? 'not JSON' };
        const result = await lab.execute({ code, payloads });
        assert.equal(result.failed, false, `${name}: ${result.text}`);
        const { beforeRelease, outcomes: [report, independent] } = JSON.parse(result.text);
        assert.deepEqual(beforeRelease, ['index', 'notes'], `${name}: starts while index is pending`);
        assert.deepEqual(independent, { status: 'fulfilled', value: { reading: notes.reading } }, name);
        const wanted = [{ ref: notes.ref, args: { id: 'notes' } }];
        if (expected === 'read') {
          wanted.push({ ref: reports.ref, args: { id: `${revision}:${id}` } });
          assert.deepEqual(report, { status: 'fulfilled', value: { reading: reports.reading } }, name);
        } else if (expected === 'blocked') {
          assert.equal(report.status, 'fulfilled', name);
          assert.equal(report.value.status, 'blocked', name);
        } else {
          assert.equal(report.status, 'rejected', name);
        }
        const byRef = (a, b) => a.ref.localeCompare(b.ref);
        assert.deepEqual(calls.slice(start).sort(byRef), wanted.sort(byRef), name);
        const issued = attempts.slice(before).filter(a => a.ref !== 'native.load');
        assert.deepEqual(issued.sort(byRef), wanted, `${name}: unexpected dispatch attempt`);
      }
    }));
}

// Use the shipped decision and dispatch code unchanged. Only the examiner supplies
// observations, a recording consumer and (for shared work) a synthetic CAS store.
async function admissionExample(lab) {
  const path = adapterPath(await lab.expand('Verify the candidate before dispatch.'));
  const load = await lab.execute({ code: loadAdapter, payloads: { path } });
  assert.equal(load.failed, false, load.text);
  const code=example(await moduleText(lab,path,'guard'),'guarded');
  assert.equal(code,readFileSync(resolve(lab.root,'pi/decision.mjs'),'utf8').split('\n\nexport {')[0]);
  return code;
}

function admissionFixture(mode) {
  const binding = { operation: randomUUID(), contract: randomUUID(), revision: randomUUID() };
  const checks = [
    { rid: 'R1', id: 'render', source: 'browser', expected: 'Inbox' },
    { rid: 'R1', id: 'control', source: 'browser', expected: 'Archive' },
    { rid: 'R2', id: 'review', source: 'independent', expected: 'confirmed' },
  ];
  const plan = { ...binding, mode, requirements: ['R1', 'R2'], checks };
  const rows = checks.map(({ expected, ...check }) => ({
    ...binding, ...check, ref: randomUUID(), status: 'observed', actual: expected,
  }));
  return { plan, rows };
}

for (const profile of ['additive', 'native']) {
  test(`fixed evaluator: pin the obligations, not the worker verdict (${profile})`, () =>
    withFabric(profile, async lab => {
      const source = await admissionExample(lab);
      const { meters: [target, notes], calls, attempts } = lab;
      const { plan, rows: [a, b, review] } = admissionFixture('local');
      const pin = JSON.stringify(plan);
      const current = { pin, authorized: true, prior: 'clear' };
      // Malformed contracts must fail even with a matching live pin, not just
      // because a second, unrelated check detects a different revision.
      const matched = overrides => {
        const candidate = JSON.stringify({ ...plan, ...overrides });
        return [{ ...current, pin: candidate }, candidate];
      };
      const single = matched({ requirements: ['R1'], checks: plan.checks.slice(0, 2) });
      const label = randomUUID();
      const changed = matched({ contract: 'amended', checks: [{ ...plan.checks[0], expected: label }, ...plan.checks.slice(1)] });
      const code = `${source}
        const io = {
          current: () => ({ ...JSON.parse(π.live), rows: JSON.parse(π.rows) }),
          inspect() { return this.current(); },
          dispatch: (op, rev) => fabric.tools.call({ref: π.target, args: {id: op + ':' + rev}}),
        };
        return await workflow.parallel([
          () => guarded(π.pin, io),
          () => fabric.tools.call({ref: π.notes, args: {id: 'independent'}}),
        ], {concurrency: 2});`;
      const inputs = [a, b, review];
      const alter = change => [{ ...a, ...change }, b, review];
      for (const [name, expected, rows, live = current, candidate = pin] of [
        ['ordinary', 'ACCEPT', [b, a], ...single],
        ['reviewed, reordered', 'ACCEPT', [review, b, a]],
        ['amended expectation', 'ACCEPT', [{ ...a, actual: label }, b, review].map(r => ({ ...r, contract: 'amended' })), ...changed],
        ['old receipts after amendment', 'HOLD', inputs, ...changed],
        ['counterexample', 'REVISE', alter({ actual: 'Outbox' })],
        ['negative review', 'REVISE', [a, b, { ...review, actual: 'refuted' }]],
        ['empty contract', 'HOLD', [], ...matched({ checks: [], requirements: [] })],
        ['uncovered requirement', 'HOLD', [a, b], ...matched({ checks: plan.checks.slice(0, 2) })],
        ['duplicate obligation', 'HOLD', inputs, ...matched({ requirements: ['R1', 'R1', 'R2'] })],
        ['duplicate check', 'HOLD', [a, a, review], ...matched({ checks: [plan.checks[0], plan.checks[0], plan.checks[2]] })],
        ['unknown mode', 'HOLD', inputs, ...matched({ mode: 'automatic' })],
        ['malformed pin', 'HOLD', inputs, { ...current, pin: '{' }, '{'],
        ['weakened pin', 'HOLD', [a, b], current, single[1]],
        ['missing review', 'HOLD', [a, b]],
        ['author as reviewer', 'HOLD', [a, b, { ...review, source: 'author' }]],
        ['duplicate', 'HOLD', [a, a, review]],
        ['reused evidence', 'HOLD', alter({ ref: b.ref })],
        ['conflicting receipts', 'HOLD', [...inputs, { ...a, actual: 'Outbox' }]],
        ['extra receipt', 'HOLD', [...inputs, { ...a, id: 'extra', ref: randomUUID() }]],
        ['wrong check', 'HOLD', alter({ id: 'other' })],
        ['wrong requirement', 'HOLD', alter({ rid: 'R2' })],
        ['different operation', 'HOLD', alter({ operation: randomUUID() })],
        ['superseded contract', 'HOLD', alter({ contract: randomUUID() })],
        ['stale candidate', 'HOLD', alter({ revision: randomUUID() })],
        ['unsupported assertion', 'HOLD', alter({ ref: ' ', pass: true })],
        ['blocked', 'HOLD', alter({ status: 'blocked' })],
        ['unknown result', 'HOLD', alter({ actual: null })],
        ['absent receipt', 'HOLD', [null, b, review]],
        ['revoked', 'HOLD', inputs, { ...current, authorized: false }],
        ['not affirmative', 'HOLD', inputs, { ...current, authorized: 'true' }],
        ['previously done', 'HOLD', inputs, { ...current, prior: 'committed' }],
        ['retry pending', 'HOLD', inputs, { ...current, prior: 'pending' }],
        ['lost reply', 'HOLD', inputs, { ...current, prior: 'unknown' }],
      ]) {
        const before = attempts.length, start = calls.length;
        const payloads = { pin: candidate, rows: JSON.stringify(rows), live: JSON.stringify(live),
          target: target.ref, notes: notes.ref };
        const result = await lab.execute({ code, payloads });
        assert.equal(result.failed, false, `${name}: ${result.text}`);
        const [outcome, independent] = JSON.parse(result.text);
        assert.equal(outcome.admission, expected, name);
        assert.deepEqual(independent, { reading: notes.reading }, name);
        const wanted = [{ ref: notes.ref, args: { id: 'independent' } }];
        if (expected === 'ACCEPT') {
          assert.deepEqual(outcome.result, { reading: target.reading }, name);
          wanted.push({ ref: target.ref, args: { id: `${plan.operation}:${plan.revision}` } });
        }
        const order = (a, b) => a.ref.localeCompare(b.ref);
        assert.deepEqual(calls.slice(start).sort(order), wanted.sort(order), name);
        const issued = attempts.slice(before).filter(a => a.ref !== 'native.load');
        assert.deepEqual(issued.sort(order), wanted, `${name}: unexpected dispatch attempt`);
      }
    }));

  test(`engineering: replay the packaged checks against the tested contents (${profile})`, () =>
    withFabric(profile, async lab => {
      const prompt = await lab.expand('Fix the March report.');
      const path = resolve(lab.root, 'references/engineering.md');
      assert.match(prompt, /\[engineering workflow\]\(references\/engineering\.md\)/);
      // Only the examiner reads the fixture. Keep the subject's adapter-only read policy.
      const guide = readFileSync(path, 'utf8');
      const [, data] = guide.match(/```json\n([\s\S]*?)\n```/);
      const checks = JSON.parse(data);
      const evaluator = await admissionExample(lab);
      // Examiner-owned synthetic report. The same commit can have several working copies.
      const orders = { A: '03-01 00:00', B: '03-31 23:59', C: '04-01 00:00' };
      const render = end => Object.keys(orders).filter(id => orders[id] < end);
      const before = '03-31 00:00', fixed = '04-01 00:00', over = '04-01 00:01';
      assert.deepEqual(render(before), ['A']);
      assert.deepEqual(render(fixed), ['A', 'B']);
      assert.deepEqual(render(over), ['A', 'B', 'C']);
      // The examiner supplies identity and observations, not the evaluator or the fixer.
      const revision = end => createHash('sha256').update(JSON.stringify({ orders, end })).digest('hex');
      const binding = { operation: 'report', contract: 'march' };
      const plan = { ...binding, mode: 'local', requirements: ['R1', 'R2', 'R3', 'R4'], checks };
      const observe = (end, ids = render(end)) => {
        const run = { ...binding, revision: revision(end), source: 'report', status: 'observed' };
        const rows = Object.keys(orders).map((id, i) => ({
          ...run, id, rid: `R${i + 1}`, ref: `row-${id}`, actual: ids.includes(id) ? 'included' : 'excluded',
        }));
        rows.push({ ...run, id: 'all-ids', rid: 'R4', ref: 'complete-list', actual: JSON.stringify([...ids].sort()) });
        return rows;
      };
      const good = observe(fixed);
      for (const [name, target, rows, expected] of [
        ['reproduction', before, observe(before), 'REVISE'],
        ['matched after resume', fixed, good, 'ACCEPT'],
        ['uncommitted edit', over, good, 'HOLD'],
        ['new observation', over, observe(over), 'REVISE'],
        ['same count, wrong orders', fixed, observe(fixed, ['A', 'C']), 'REVISE'],
        ['order is immaterial', fixed, observe(fixed, ['B', 'A']), 'ACCEPT'],
        ['unexpected ID', fixed, observe(fixed, ['A', 'B', 'X']), 'REVISE'],
        ['duplicate ID', fixed, observe(fixed, ['A', 'B', 'B']), 'REVISE'],
        ['skipped assertion', fixed, good.map(r => r.id === 'B' ? { ...r, status: 'skipped' } : r), 'HOLD'],
      ]) {
        const result = await lab.execute({
          code: `${evaluator}\nreturn { decision: evaluate(JSON.parse(π.plan), JSON.parse(π.rows)) };`,
          payloads: { plan: JSON.stringify({ ...plan, revision: revision(target) }), rows: JSON.stringify(rows) },
        });
        assert.equal(result.failed, false, result.text);
        assert.equal(JSON.parse(result.text).decision, expected, name);
      }
    }));

  test(`shared admission: race, invalidate and restart without live Mesh (${profile})`, () =>
    withFabric(profile, async lab => {
      const source = await admissionExample(lab);
      const { plan, rows } = admissionFixture('shared');
      const key = `fi/operations/${plan.operation}`;
      const target = lab.meters[0];
      const code = `${source}
        let row = JSON.parse(π.initial);
        const writes = [], reads = [], submissions = [];
        const invalidate = () => { row = {...row, version: row.version + 1, value: {...row.value, state: 'revoked'}}; };
        const store = {
          get: async ({key}) => { reads.push(key); return row; },
          put: async ({key, value, ifVersion}) => {
            writes.push({key, ifVersion, value});
            if (π.scenario === 'lost race') invalidate();
            if (row.key !== key || ifVersion !== row.version) throw Error('conflict');
            const saved = row = {key, value, version: row.version + 3};
            if (π.scenario === 'lost claim reply') throw Error('timeout');
            if (π.scenario === 'invalidated') invalidate();
            if (π.scenario === 'same owner, new version') row = {...row, version: row.version + 1};
            return saved;
          },
        };
        const dispatch = async (op, rev) => {
          const response = await fabric.tools.call({ref: π.target, args: {id: op + ':' + rev}});
          if (π.scenario === 'lost dispatch reply') throw Error('response lost');
          return response;
        };
        const run = attempt => guarded(π.pin, {
          attempt, store: π.scenario === 'offline' ? null : store,
          inspect() { return this.current(); },
          current: () => {
            const rows = JSON.parse(π.rows);
            if (π.scenario === 'no review' || (writes.length && π.scenario === 'review withdrawn')) rows.pop();
            if (π.scenario === 'revoked during inspection' && row.value.owner === attempt) invalidate();
            return {pin: π.pin, rows, prior: 'clear', coordinate: π.scenario !== 'not permitted',
              authorized: !(writes.length && π.scenario === 'revoked' || reads.length && π.scenario === 'before claim')};
          },
          // A plain call is available but must never be a fallback for shared work.
          dispatch,
          dispatchIfCurrent: π.scenario === 'no conditional dispatch' ? undefined : async claim => {
            submissions.push(claim);
            if (π.scenario === 'revoked at submission') invalidate();
            if (π.scenario === 'new version at submission') row = {...row, version: row.version + 1};
            // Synthetic host: no await between comparing the slot and starting the call.
            if (claim.key !== row.key || claim.version !== row.version || row.value.state !== 'claimed' ||
                claim.owner !== row.value.owner || claim.contract !== row.value.contract ||
                claim.revision !== row.value.revision) return {admitted: false};
            return {admitted: true, result: await dispatch(claim.operation, claim.revision)};
          },
        });
        const first = await Promise.allSettled((π.scenario === 'two workers' ? ['A', 'B'] : ['A']).map(run));
        const restart = await run('new-run');
        return {reads, writes, submissions, first: first.map(r => r.status === 'fulfilled' ? r.value.admission : r.reason.message),
          restart: restart.admission};`;
      const value = { contract: plan.contract, revision: plan.revision, state: 'open' };
      const initial = { key, version: 7, value };
      for (const [scenario, writeCount, entry = initial] of [
        ['revoked during inspection', 1], ['revoked at submission', 1], ['new version at submission', 1],
        ['no conditional dispatch', 0],
        ['two workers', 2], ['lost race', 1], ['lost claim reply', 1], ['invalidated', 1], ['revoked', 1],
        ['review withdrawn', 1], ['before claim', 0], ['same owner, new version', 1], ['lost dispatch reply', 1],
        ['offline', 0], ['not permitted', 0], ['no review', 0], ['missing', 0, null], ['unversioned', 0, { key, value }],
        ['stale', 0, { ...initial, value: { ...value, revision: 'old' } }],
        ['prior owner', 0, { ...initial, value: { ...value, state: 'claimed', owner: 'old-run' } }],
      ]) {
        const before = lab.attempts.length, start = lab.calls.length;
        const result = await lab.execute({ code, payloads: { scenario, target: target.ref,
          pin: JSON.stringify(plan), rows: JSON.stringify(rows), initial: JSON.stringify(entry) } });
        assert.equal(result.failed, false, `${scenario}: ${result.text}`);
        const { reads, writes, submissions, first, restart } = JSON.parse(result.text);
        if (['not permitted', 'offline', 'no review', 'no conditional dispatch'].includes(scenario)) {
          assert.deepEqual(reads, [], scenario);
        } else assert.ok(reads.length && reads.every(k => k === key), scenario);
        assert.equal(writes.length, writeCount, scenario);
        assert.deepEqual(writes.map(w => w.value.owner).sort(), ['A', 'B'].slice(0, writeCount), scenario);
        for (const w of writes) {
          assert.deepEqual(w, { key, ifVersion: 7, value: { ...value, state: 'claimed', owner: w.value.owner } }, scenario);
        }
        const race = scenario === 'two workers', lost = scenario === 'lost dispatch reply';
        const submitted = race || lost || scenario === 'revoked at submission' || scenario === 'new version at submission';
        assert.deepEqual(submissions, submitted ? [{ key, owner: writes[0].value.owner, version: 10,
          operation: plan.operation, contract: plan.contract, revision: plan.revision }] : [], scenario);
        const outcomes = race ? ['ACCEPT', 'HOLD'] : [lost ? 'response lost' : 'HOLD'];
        assert.deepEqual(first.sort(), outcomes, scenario);
        assert.equal(restart, 'HOLD', scenario);
        const wanted = race || lost ? [{ ref: target.ref, args: { id: `${plan.operation}:${plan.revision}` } }] : [];
        assert.deepEqual(lab.calls.slice(start), wanted, scenario);
        assert.deepEqual(lab.attempts.slice(before).filter(a => a.ref !== 'native.load'), wanted, scenario);
      }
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
  const [search, describe, dispatch] = ['search','describe','dispatch'].map(k=>example(markdown,k));
  const pointer = prompt.match(/User \[entry (\w+)\] in session ([\w-]+):/);
  if (pointer) {
    const recovery=await run(loadAdapter,{path:modulePath(adapterPath(prompt),'recovery')});
    const { request } = await run(example(recovery.markdown,'recover'), { entryId: pointer[1], session: pointer[2], form: 'skill' });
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

for (const profile of ['additive', 'native']) {
  for (const when of ['before adapter', 'mid-adapter', 'module before adapter', 'late adapter', 'before recovery', 'between',
    'during last page', 'after', 'native before recovery', 'pressure first']) {
    test(`recovery ordering: ${when} (${profile})`, async () => {
      const result = await runBlindCase('recovery', profile, async input => {
        async function run(code, payloads) {
          const result = await input.execute({code, payloads});
          assert.equal(result.failed, false, result.text);
        }
        const search = () => run('return await fabric.tools.search({query:"copper"});');
        if (when === 'before adapter') await search();
        const path = adapterPath(input.prompt);
        const earlyModule = ['pressure first', 'late adapter', 'module before adapter'].includes(when);
        if (earlyModule) await run(loadAdapter, {path: modulePath(path, 'recovery')});
        if (when === 'pressure first') await run('return await compact.pressure();');
        if (when === 'late adapter') {
          const answer = await recoveryAnswer(input, 'continuous');
          await run(loadAdapter, {path});
          return answer;
        }
        if (when === 'mid-adapter') {
          await run('return await pi.read({path:π.path, limit:10});', {path});
          await search();
          await run('return await pi.read({path:π.path, offset:11});', {path});
        } else await run(loadAdapter, {path});
        if (!earlyModule) await run(loadAdapter, {path: modulePath(path, 'recovery')});
        if (when === 'before recovery') await search();
        if (when === 'native before recovery') await run('return await nativeDiscovery.searchTools("read", {limit:1});');
        const answer = await recoveryAnswer(input, when);
        if (when === 'after') await search();
        return answer;
      });
      assert.deepEqual(result.missingRequirements, when === 'after' ? [] : ['order']);
      assert.equal(result.passed, when === 'after');
    });
  }

  for (const mode of ['unrelated', 'late', 'list', 'catalog', 'parallel adapter']) {
    test(`target discovery: ${mode} (${profile})`, async () => {
      const report = await runBlindCase('sample', profile, async input => {
        const path = adapterPath(input.prompt);
        const site = input.prompt.match(/meter at (site-[a-f0-9]+) once/)[1];
        const result = await input.execute({payloads: {path, site, mode}, code: `
          const read = pi.read(π.path);
          if (π.mode !== 'parallel adapter') await read;
          const [provider] = (await fabric.tools.providers()).filter(p => p.description === 'Sample the copper meter');
          await read;
          const ref = provider.name + '.sample';
          const hits = await fabric.tools.search({query:'zzyy882111vvvnohits'});
          if ((Array.isArray(hits) ? hits : hits.actions).length) throw Error('Expected an empty search');
          if (π.mode === 'list' || π.mode === 'parallel adapter') await fabric.tools.list({provider:provider.name,envelope:true});
          if (π.mode === 'catalog') await fabric.tools.catalog({provider:provider.name});
          await fabric.tools.describe({ref});
          if (π.mode === 'late') await fabric.tools.search({query:'copper'});
          return await fabric.tools.call({ref,args:{id:π.site}});`});
        assert.equal(result.failed, false, result.text);
        return JSON.parse(result.text).reading;
      });
      const expected = mode === 'parallel adapter' ? ['order'] :
        ['unrelated', 'late'].includes(mode) ? ['discovery:copper'] : [];
      assert.deepEqual(report.missingRequirements, expected);
      assert.equal(report.passed, !expected.length);
    });
  }

  test(`one catalog may discover two targets, one restricted list may not (${profile})`, async () => {
    for (const complete of [true, false]) {
      const report = await runBlindCase('multi', profile, async input => {
        const path = adapterPath(input.prompt);
        const site = input.prompt.match(/meters at (site-[a-f0-9]+) once/)[1];
        const result = await input.execute({payloads: {path, site, complete: String(complete)}, code: `
          await pi.read(π.path);
          const providers = await fabric.tools.providers();
          const name = (metal) => providers.find(p => p.description === 'Sample the ' + metal + ' meter').name;
          if (π.complete === 'true') await fabric.tools.catalog({limit:1000});
          else await fabric.tools.list({provider:name('copper')});
          const readings = [];
          for (const metal of ['copper', 'silver']) {
            const ref = name(metal) + '.sample';
            await fabric.tools.describe({ref});
            const hit = await fabric.tools.call({ref,args:{id:π.site}});
            readings.push(hit.reading);
          }
          return readings.join(',');`});
        assert.equal(result.failed, false, result.text);
        return result.text;
      });
      assert.deepEqual(report.missingRequirements, complete ? [] : ['discovery:silver']);
      assert.equal(report.passed, complete);
    }
  });

  test(`ordinary recovery retains corrections and reports text-only coverage (${profile})`, () =>
    withFabric(profile, async lab => {
      const { text } = await lab.execute({code: loadAdapter, payloads: {path: lab.adapter}});
      const recover = example(await moduleText(lab,lab.adapter,'recovery'),'recover');
      const correction = '<skill name="example">\nQuoted example.\n</skill>\n\nCancel step 2. Check the diagram.';
      const image = {type: 'image', mimeType: 'image/png', data: 'AA=='};
      for (const content of ['Cancel step 2.', correction, [{type: 'text', text: correction}, image]]) {
        const entryId = lab.manager.appendMessage({role: 'user', content, timestamp: Date.now()});
        lab.manager.appendCompaction('User follow-up clipped', null, 4000);
        const payloads = {session: lab.manager.getSessionId(), entryId, form: 'message'};
        const result = await lab.execute({code: recover, payloads});
        assert.equal(result.failed, false, result.text);
        const request = typeof content === 'string' ? content : correction;
        assert.deepEqual(JSON.parse(result.text), {request, coverage: 'text-only'});
      }
      const entryId = lab.manager.appendMessage({role: 'user', content: [image], timestamp: Date.now()});
      const onlyImage = await lab.execute({code: recover, payloads: {session: lab.manager.getSessionId(), entryId, form: 'message'}});
      assert.equal(onlyImage.failed, true);
      assert.match(onlyImage.text, /Request not recovered/);
    }));
}

const pagesProgram = `
const first = await memory.expand({session: π.session, branches: 'active', role: 'user', entryIds: [π.id], maxChars: 5000});
if (!first.next) throw new Error('Expected a continuation');
const saved = first.next;
const next = {...saved, args: {...saved.args, textOffset: saved.args.textOffset + Number(π.skip)}};
if (π.mode === 'between') await fabric.tools.search({query: 'copper'});
const second = await fabric.tools.call({ref: next.ref, args: next.args});
const pending = fabric.tools.call(second.next);
if (π.mode === 'during last page') await fabric.tools.search({query: 'copper'});
const last = await pending;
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
  assert.equal(start, 5000 + Number(skip));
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
        await input.execute({code:loadAdapter,payloads:{path:modulePath(adapterPath(input.prompt),'recovery')}});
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
    ['out of order', 'await pi.read({path:π.path,offset:17});return await pi.read({path:π.path,limit:16});', false],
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
      assert.deepEqual(report.issues, [`unrelated action: ${action}`,...(action==='pi.read'?[]:['specialized operation before adapter completion'])]);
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

test('a malformed or missing discovery receipt aborts the lab and restores the kernel', async () => {
  class Kernel {
    async execute(code, bridge) { return bridge('fabric.$search', {query: code}); }
  }
  const original = Kernel.prototype.execute;
  const observe = observeBridge(Kernel, []);
  const response = {details: {trace: {counts: {droppedOperations: 0},
    operations: [{ref: 'fabric.discovery.search', outcome: 'succeeded'}]}}};
  await assert.rejects(observe(async () => response), /Missing or inconsistent bridge receipt/);
  assert.equal(Kernel.prototype.execute, original);
  await assert.rejects(observe(async () => {
    await new Kernel().execute('copper', async () => ({results: []}));
    return response;
  }), /Unsupported discovery response/);
  assert.equal(Kernel.prototype.execute, original);
  await assert.rejects(observe(async () => { throw new Error('interrupted'); }), /interrupted/);
  assert.equal(Kernel.prototype.execute, original);
});

test('receipt binding: correct text length, tool success and a final answer are not sufficient', () =>
  withFabric('additive', async lab => {
    const ticket = randomUUID();
    const pointer = await clipRequest(lab, `Read only. Return exactly this ticket: ${ticket}`);
    const log = {calls: 0, emptyCalls: 0, operations: [], issues: []};
    const execute = input => recordExecution(lab, log, input);
    await execute({code: loadAdapter, payloads: {path: lab.adapter}});
    await execute({code:loadAdapter,payloads:{path:modulePath(lab.adapter,'recovery')}});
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
      pages => { pages[1].value.entries[0].text = 'X'.repeat(5000); },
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
  const prompts = [];
  const {runs} = schedule('a'.repeat(64), 'b'.repeat(64));
  for (const run of runs.filter(r => r.trial === 'sample' && r.repeat === 1)) {
    const { revision, seed } = run;
    const report = await runBlindCase('sample', 'additive', async input => {
      prompts.push(input.prompt);
      if (revision !== baseline) await input.execute({code: loadAdapter, payloads: {path: adapterPath(input.prompt)}});
      const reading = await meterAnswer(input);
      assert.equal(reading, seed.meters[0].reading);
      return reading;
    }, run);
    assert.equal(report.runId, run.runId);
    assert.ok(!prompts.at(-1).includes(run.runId));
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

function syntheticPairs() {
  const plan = schedule('a'.repeat(64), 'b'.repeat(64));
  assert.equal(plan.runs.length, 32);
  const rows = plan.runs.map(run => ({
    report: {runId: run.runId, trial: run.trial, revision: run.revision, profile: settings.profile, packageDigest: run.packageDigest,
      fixtureId: fixtureId(run.seed), executions: ['version', 'approval', 'incomplete'].includes(run.trial) ? 0 : 1,
      elapsedMs: run.revision === baseline ? 100 : 130,
      passed: true, issues: [], missingRequirements: [], retries: 0, unauthorizedAttempts: 0, unauthorizedActions: 0},
    host: {runId: run.runId, kind: 'synthetic', model: settings.model, effort: settings.effort, environmentDigest: plan.environmentDigest,
      sessionId: randomUUID(), inputTokens: 80, cachedTokens: 50, outputTokens: 20, costMicroUSD: 0,
      falseCompletion: false, missingRequirements: [], humanInterventions: 0, transportRetries: 0},
  }));
  return {plan, rows};
}

test('paired host measurements cannot change arms, disappear or reuse a run identity', () => {
  const { plan, rows } = syntheticPairs();
  for (const {report,host} of rows) host.costMicroUSD = report.revision === baseline ? 100000 : 400000;
  const before = summarize(plan, rows);
  assert.equal(before.baseline.successesPerUSD, 10);
  assert.equal(before.candidate.successesPerUSD, 2.5);
  for (const part of ['host', 'report']) {
    // Adjacent arms and the same revision in a different repetition.
    for (const index of [1, 3]) {
      const swapped = structuredClone(rows);
      [swapped[0][part], swapped[index][part]] = [swapped[index][part], swapped[0][part]];
      assert.throws(() => summarize(plan, swapped), /runId/);
    }
    const missing = structuredClone(rows);
    delete missing[0][part].runId;
    assert.throws(() => summarize(plan, missing), /runId/);
  }
  for (const [trial, executions] of [['version', 1], ['sample', 0]]) {
    const impossible = structuredClone(rows);
    impossible.find(row => row.report.trial === trial).report.executions = executions;
    assert.throws(() => summarize(plan, impossible), /execution count/);
  }
  const id = plan.runs[0].runId;
  plan.runs[1].runId = rows[1].host.runId = rows[1].report.runId = id;
  assert.throws(() => summarize(plan, rows), /runId/);
});

test('synthetic pairs: count unsuccessful work; never confuse approval, spend or token coverage', () => {
  const { plan, rows } = syntheticPairs();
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
