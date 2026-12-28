import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { WORKER_LIMITS, SUPPORTED_PI_VERSIONS } from '../skills/fabric-intent/pi/worker-policy.mjs';
import { RELEASE_PI_VERSION } from '../scripts/release-sdk.mjs';
import { briefHash } from '../skills/fabric-intent/pi/worker-roles.mjs';
import { nativeGuest } from '../scripts/build-guest.mjs';
import { cases } from '../scripts/benchmark.mjs';
import { version } from '../skills/fabric-intent/pi/version.mjs';
import reporter, { releaseFailure, requiredGroups, requiredCases, baselineCases } from '../scripts/release-reporter.mjs';

const tagged = requiredGroups.map(tag => ({
  type: 'test:pass', data: { tags: [tag], details: { type: 'test' } },
}));
const passes = [...tagged, ...requiredCases.map(name => ({
  type: 'test:pass', data: { name, tags: [], details: { type: 'test' } },
}))];
const summary = (n, changes = {}) => ({ type: 'test:summary', data: { success: true,
  counts: { tests: n, passed: n, failed: 0, cancelled: 0, skipped: 0, todo: 0, ...changes } } });

test('release requires every check group and a complete successful run', async () => {
  const n = passes.length;
  assert.deepEqual(await Array.fromAsync(reporter([...passes, summary(n)])), ['PASS\n']);
  const failed = summary(n);
  failed.data.success = false;
  assert(await releaseFailure([...passes, failed]));
  assert(await releaseFailure(passes));
  assert(await releaseFailure([summary(0)]));
  for (const pass of tagged) {
    const partial = passes.filter(p => p !== pass);
    assert.match(await releaseFailure([...partial, summary(n - 1)]), /Missing required checks/);
    const skip = { ...pass, data: { ...pass.data, skip: 'HOLD' } };
    assert(await releaseFailure([...partial, skip, summary(n, { skipped: 1, passed: n - 1 })]));
  }
  for (const field of ['skipped', 'cancelled', 'failed', 'todo']) {
    assert(await releaseFailure([...passes, summary(n + 1, { passed: n, [field]: 1 })]));
  }
});

test('the current ground-truth regression cannot disappear behind another passing case', { tags: ['release-current'] }, async () => {
  const name = 'invalid or stripped ground truth blocks before any resource callback';
  const index = passes.findIndex(e => e.data.name === name);
  assert(index >= 0 && !baselineCases.includes(name));
  const replacement = passes.find(e => baselineCases.includes(e.data.name));
  const failure = await releaseFailure([...passes.with(index, replacement), summary(passes.length)]);
  assert.equal(failure, `Missing release cases: ${name}.`);
});

test('release catches a lost case even with every group and an unchanged count', async () => {
  const name = 'serializing a result without guest confirmation never delivers it';
  const index = passes.findIndex(e => e.data.name === name);
  assert(index >= 0);
  const replaced = passes.with(index, passes.at(-1));
  assert.match(await releaseFailure([...replaced, summary(replaced.length)]), /Missing release cases: serializing/);
  assert.equal(await releaseFailure([...passes, tagged[0], summary(passes.length + 1)]), undefined);
});

for (const profile of ['saved', 'native']) test(`release requires all 13 ${profile} final-result cases even with identical tags and totals`,
  { tags: [`release-final-${profile}`] }, async () => {
    const other = profile === 'saved' ? 'native' : 'saved';
    const names = baselineCases.filter(name => name.startsWith(profile + ' ') &&
      /direct assignment and recovery distinguish|rechecks copied rows at final status|verifies same-status questions/.test(name));
    assert.equal(names.length, 13);
    // Replace one profile's results with duplicates from the other. No group
    // disappears and the summary still counts the same number of passes.
    const check = omitted => {
      const events = passes.map(e => {
        if (!omitted.includes(e.data.name)) return e;
        const name = e.data.name.replace(profile, other);
        assert(requiredCases.includes(name));
        return { ...e, data: { ...e.data, name } };
      });
      return releaseFailure([...events, summary(passes.length)]);
    };
    assert.equal(await check([]), undefined);
    for (const omitted of [names, ...names.map(name => [name])])
      assert.equal(await check(omitted), `Missing release cases: ${omitted.join(', ')}.`);
  });

test('raw guide checks cannot replace the six saved and native confirmation checks', { tags: ['release-confirmation'] }, async () => {
  const group = 'confirmation-preflight';
  const raw = ['current', 'retired', 'legacy'].map(mode =>
    `the raw worker guide checks the host and final receipt, mode=${mode}`);
  const packaged = ['saved', 'native'].flatMap(format => ['absent', 'incompatible', 'legacy'].map(mode =>
    `${format} program rejects ${mode} confirmation before reservation, admission or assignment`));
  // Keep every other passing case and group. Only the raw examples carry this tag after deletion.
  const events = passes.filter(e => !e.data.tags.includes(group)).map(e =>
    raw.includes(e.data.name) || packaged.includes(e.data.name) ? { ...e, data: { ...e.data, tags: [group] } } : e);
  const check = rows => releaseFailure([...rows, summary(rows.length)]);
  assert.equal(await check(events), undefined);
  const remaining = events.filter(e => !packaged.includes(e.data.name));
  assert.equal(events.length - remaining.length, 6);
  assert.equal(remaining.filter(e => e.data.tags.includes(group)).length, 3);
  const failure = await check(remaining);
  assert.match(failure, /^Missing release cases:/);
  for (const name of packaged) assert(failure.includes(name), name);
});

test('candidate publishes coherent version, API, limits, links and benchmark coverage', {tags:['candidate-contract']}, () => {
  const root = new URL('../',import.meta.url);
  const read = file => readFileSync(new URL(file,root),'utf8');
  const lock=JSON.parse(read('package-lock.json'));
  assert.equal(lock.version, version); assert.equal(lock.packages[''].version, version);
  const pkg = JSON.parse(read('package.json'));
  assert.deepEqual(lock.packages[''].engines, pkg.engines);
  const gdpVersion = pkg.dependencies['gdp-wired'];
  assert.equal(lock.packages['node_modules/gdp-wired'].version, gdpVersion);
  assert(read('bun.lock').includes(`"gdp-wired@${gdpVersion}"`), 'Check bun.lock gdp-wired pin');
  for (const name of ['pi/gdp.mjs', 'examples/local-proof.mjs', 'references/gdp-wired.md'])
    assert(read(`skills/fabric-intent/${name}`).includes(gdpVersion), `Check GDP compatibility in ${name}`);
  const slug = line => line.replace(/^#+ /, '').toLowerCase().replace(/[^\w\s-]/g, '').replaceAll(' ', '-');
  const checkLinks = (file, boundary) => {
    const doc = read(file);
    for (const [, path, anchor] of doc.matchAll(/\]\(([^)#]*)(?:#([^)]+))?\)/g)) {
      if (/^https?:\/\//.test(path)) continue;
      const target = path ? new URL(path, new URL(file, root)) : new URL(file, root);
      assert((!boundary || target.href.startsWith(new URL(boundary, root).href)) && existsSync(target), `${file}: ${path}`);
      if (anchor) assert(readFileSync(target, 'utf8').split('\n').some(line => line.startsWith('#') &&
        slug(line) === anchor), `${file}: #${anchor}`);
    }
  };
  const skill='skills/fabric-intent/', dir=skill+'references/';
  const files=readdirSync(new URL(dir, root)).filter(f=>f.endsWith('.md')).map(f=>dir+f);
  for (const file of [skill+'SKILL.md', ...files]) checkLinks(file, skill);
  for (const file of readdirSync(new URL('docs/', root)).filter(f=>f.endsWith('.md')).map(f=>'docs/'+f))
    checkLinks(file);
  const guide=read(dir+'workers.md'), recovery=read(dir+'recovery.md');
  for (const n of Object.values(WORKER_LIMITS)) assert(guide.includes(n.toLocaleString('en-US')));
  for (const code of ['output_limit','invalid_format','truncated','deliveryPending','RECONCILE','credentials','startup','http_error','unexpected_tool',
    'unverified_reply','unconfirmed_stop','compaction','empty_reply','response_error','scope_lost','request_limit','summaryBlocked']) assert(recovery.includes(code));
  const workflows=read(dir+'workflows.md'), program=read(skill+'programs/reviews.ts');
  assert.equal(read(skill+'programs/reviews.native.js'),nativeGuest(program),'Run npm run build:guest');
  for (const action of ['propose','reviewWave','collect','recoverPage','assign','recover']) {
    assert(workflows.includes('`'+action+'`') && program.includes(`case '${action}'`));
  }
  assert(!workflows.includes('function sendWave'));assert(workflows.includes('requirePromoted:true'));
  assert(read('README.md').includes('Fabric Intent v'+version));
  const verification=read('docs/verification.md');
  assert(verification.includes(`prints ${cases.length} task IDs`));
  const workersDoc = read('docs/workers.md');
  const latest = SUPPORTED_PI_VERSIONS.toSorted((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1);
  assert.equal(RELEASE_PI_VERSION, latest);
  assert(workersDoc.includes(RELEASE_PI_VERSION));
  assert(workersDoc.includes('intent.confirm'));
  assert(!workersDoc.includes('timeoutMs'));
  for (const method of ['proveDecision','proveSteps','proveRule','proveLeadsTo']) assert(verification.includes(method));
});

test('the package, installed skill and optional commands agree on the release', () => {
  const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  assert.equal(JSON.parse(read('package.json')).version, version);
  // Keep an optional Unreleased section available while working on the next patch.
  const latest = read('CHANGELOG.md').match(/^## \[(\d+\.\d+\.\d+)\] - \d{4}-\d{2}-\d{2}$/m);
  assert.equal(latest?.[1], version, 'Latest dated changelog entry must match the package');
  assert(read('README.md').includes(`**Upgrading to ${version}**`));
  const skill = read('skills/fabric-intent/SKILL.md');
  assert(skill.includes(`  version: "${version}"`));
  assert(skill.includes(`# Fabric Intent v${version}\n`));
  assert(skill.includes(`return exactly \`Fabric Intent v${version}\``));
});

test('packaged native workflow validates commands, defers confirm past page overflow, rejects paginated parents and distinguishes parallel_limit', async () => {
  const src = readFileSync(new URL('../skills/fabric-intent/programs/reviews.native.js', import.meta.url), 'utf8');
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const confirmSchema = {
    ref: 'intent.confirm',
    inputSchema: { type: 'object', required: ['grant', 'run', 'handoff'],
      properties: { grant: { type: 'string' }, run: { type: 'string' }, handoff: { type: 'string' } } },
  };
  const workersSchema = {
    ref: 'intent.workers',
    inputSchema: { type: 'object', properties: { received: { type: 'array', items: { type: 'string' }, maxItems: 15 } } },
  };
  const runNative = (command, call) => new AsyncFunction('π', 'fabric', 'workflow', src)(
    { request: JSON.stringify(command) },
    { tools: { call, describe: async ({ ref }) => ref === 'intent.confirm' ? confirmSchema : ref === 'intent.workers' ? workersSchema : undefined } },
    { parallel: (fns) => Promise.all(fns.map(fn => fn())) },
  );
  const scope = { grant: 'g1', task: 't1', revision: 'r1', boundary: 'b1', model: 'm/1', thinking: 'high' };
  const seat = id => ({ worker: id, operation: id, question: 'Ok?', prompt: 'data' });

  await assert.rejects(runNative({ version: 2, action: 'collect' }, () => {}), /Expected Intent reviews v1/);
  for (const bad of [
    { version: 1, action: 'toString' },
    { version: 1, action: 'propose', request: null },
    { version: 1, action: 'reviewWave', request: null, approved: {}, seats: [] },
    { version: 1, action: 'assign', args: null },
    { version: 1, action: 'collect', scope: null, required: [], allowance: 1 },
    { version: 1, action: 'collect', scope, required: 'bad', allowance: 1 },
    { version: 1, action: 'collect', scope, required: [seat('a')], allowance: 1, after: {} },
    { version: 1, action: 'recoverPage', scope, required: 'bad', start: 0 },
  ]) await assert.rejects(runNative(bad, () => {}), /Invalid Intent reviews/);

  // 6.9.0 has both fields but refuses versions other than 2. The new
  // program must stop on that first check even with a stale inline version.
  const ids = { type: 'array', items: { type: 'string' }, maxItems: 15 };
  const props = workersSchema.inputSchema.properties;
  Object.assign(props, { deliveryProtocol: { type: 'integer' }, presented: ids });
  const attempts = [];
  const oldHost = ({ ref, args }) => {
    attempts.push([ref, args.deliveryProtocol]);
    throw Error('Unsupported deliveryProtocol; expected 2');
  };
  const group = await runNative({ version: 1, action: 'collect', scope, required: [seat('a')], allowance: 1 }, oldHost);
  assert.equal(group.covered, false);
  await assert.rejects(runNative({ version: 1, action: 'assign',
    args: { ...scope, ...seat('a'), deliveryProtocol: 2 } }, oldHost), /expected 2/);
  assert.deepEqual(attempts, [['intent.workers', 3], ['intent.assign', 3]]);
  delete props.deliveryProtocol;
  delete props.presented;

  // A pending or omitted cursor must stop the child before any tool call.
  for (const cursor of [{ next: 0 }, {}]) {
    const stage = { covered: true, rows: [{ worker: 'parent', operation: 'parent', run: 'r-p' }], notStarted: [], ...cursor };
    const paged = await runNative({
      version: 1, action: 'collect', scope, required: [seat('child')], allowance: 1,
      after: { required: [seat('parent')], stage },
    }, () => assert.fail('must not call host tools'));
    assert.equal(paged.covered, false);
    assert.equal(paged.reason, 'Incomplete prerequisite');
  }

  // Global parallel_limit reports 'Insufficient slots or attempts', not 'Check grant'.
  const blocked = (availability, reason) => runNative({ version: 1, action: 'collect', scope, required: [seat('a')], allowance: 1 }, ({ ref }) => {
    assert.equal(ref, 'intent.workers');
    return {
      enabled: true, availability, grant: 'g1', roleProfile: 'p', inputId: 'in1',
      reviewAuthorization: { maxParallel: 1 }, requestBudget: { remaining: 5 },
      opinionLimits: { questionUtf16: 1000, combinedUtf16: 31811 },
      workers: [{ worker: 'busy', status: 'RUNNING' }],
      routes: [{ model: 'm/1', activation: 'auto', roles: ['secondOpinion'], efforts: ['high'], blocked: { secondOpinion: reason }, remaining: 5 }],
    };
  });
  const busy = await blocked('unavailable', 'parallel_limit');
  assert.equal(busy.covered, false);
  assert.equal(busy.reason, 'Insufficient slots or attempts');
  assert.equal((await blocked('unavailable', 'request_limit')).reason, 'Check grant');
  assert.equal((await blocked('available', 'request_limit')).reason, 'Route unavailable');

  // recoverPage must NOT call intent.confirm for a row dropped due to pageChars overflow.
  const confirmed = [];
  const big = 'x'.repeat(16000);
  const page = await runNative({ version: 1, action: 'recoverPage', scope, required: [seat('s1'), seat('s2')], start: 0 }, ({ ref, args }) => {
    if (ref === 'intent.workers') return {
      enabled: true, availability: 'available', grant: 'g1', roleProfile: 'p', inputId: 'in1',
      workers: [
        { worker: 's1', operation: 's1', run: 'run-1', inputId: 'in1', role: 'secondOpinion', ...scope, status: 'READY_FOR_REVIEW', recoveryChars: 100, deliveryPending: !confirmed.includes('run-1') },
        { worker: 's2', operation: 's2', run: 'run-2', inputId: 'in1', role: 'secondOpinion', ...scope, status: 'READY_FOR_REVIEW', recoveryChars: 100, deliveryPending: !confirmed.includes('run-2') },
      ],
      routes: [], requestBudget: { remaining: 5 },
    };
    if (ref === 'intent.recover') {
      return { ...scope, worker: args.worker, operation: args.operation, run: args.replyTo, inputId: 'in1', role: 'secondOpinion',
        status: 'READY_FOR_REVIEW', text: big, handoff: 'h-' + args.replyTo };
    }
    if (ref === 'intent.confirm') { confirmed.push(args.run); return { confirmed: args.run, delivery: 'd-' + args.run }; }
    throw Error('unexpected tool ' + ref);
  });
  assert.deepEqual(confirmed, ['run-1']);
  assert.deepEqual(page.rows.map(r => r.worker), ['s1']);
  assert.equal(page.next, 1);

  // Oversized first row must also NOT call intent.confirm.
  const firstConfirmed = [];
  const oversized = await runNative({ version: 1, action: 'recoverPage', scope, required: [seat('huge')], start: 0 }, ({ ref, args }) => {
    if (ref === 'intent.workers') return {
      enabled: true, availability: 'available', grant: 'g1', roleProfile: 'p', inputId: 'in1',
      workers: [{ worker: 'huge', operation: 'huge', run: 'run-huge', inputId: 'in1', role: 'secondOpinion', ...scope, status: 'READY_FOR_REVIEW', deliveryPending: true }],
      routes: [], requestBudget: { remaining: 5 },
    };
    if (ref === 'intent.recover') return { ...scope, worker: 'huge', operation: 'huge', run: 'run-huge', inputId: 'in1', role: 'secondOpinion',
      status: 'READY_FOR_REVIEW', text: 'x'.repeat(31000), handoff: 'h-huge' };
    if (ref === 'intent.confirm') { firstConfirmed.push(args.run); return { confirmed: args.run, delivery: 'd-' + args.run }; }
    throw Error('unexpected tool ' + ref);
  });
  assert.deepEqual(firstConfirmed, []);
  assert.deepEqual(oversized.rows, []);
  assert.deepEqual(oversized.unresolved, ['huge']);

  // Failed intent.workers echo retains delivery IDs for the next status check in the same root,
  // and pure-JS SHA-256 briefHash matches host node:crypto across multilingual Unicode & emoji.
  const unicodeSeat = { worker: 'u1', operation: 'u1', question: 'مراجعة 😀 日本語?', prompt: 'Data café 👩🏾‍💻' };
  const expectedHash = briefHash('secondOpinion', unicodeSeat.question, unicodeSeat.prompt);
  const echoedBatches = [];
  let failEchoOnce = true;
  const retryPage = await runNative({ version: 1, action: 'recoverPage', scope, required: [unicodeSeat, seat('u2')], start: 0 }, ({ ref, args }) => {
    if (ref === 'intent.workers') {
      if (args.received?.length) {
        echoedBatches.push([...args.received]);
        if (failEchoOnce) { failEchoOnce = false; throw Error('transient echo error'); }
      }
      return {
        enabled: true, availability: 'available', grant: 'g1', roleProfile: 'p', inputId: 'in1',
        workers: [
          { worker: 'u1', operation: 'u1', run: 'run-u1', inputId: 'in1', role: 'secondOpinion', ...scope,
            briefHash: expectedHash, status: 'READY_FOR_REVIEW', recoveryChars: 100, deliveryPending: echoedBatches.length < 2 },
          { worker: 'u2', operation: 'u2', run: 'run-u2', inputId: 'in1', role: 'secondOpinion', ...scope,
            briefHash: briefHash('secondOpinion', 'Ok?', 'data'), status: 'READY_FOR_REVIEW', recoveryChars: 100, deliveryPending: true },
        ],
        routes: [], requestBudget: { remaining: 5 },
      };
    }
    if (ref === 'intent.recover') {
      if (args.worker === 'u2') throw Error('transient recover error');
      return { ...scope, worker: 'u1', operation: 'u1', run: 'run-u1', inputId: 'in1', role: 'secondOpinion',
        briefHash: expectedHash, status: 'READY_FOR_REVIEW', text: 'ok', handoff: 'h-u1' };
    }
    if (ref === 'intent.confirm') return { confirmed: args.run, delivery: 'd-' + args.run };
    throw Error('unexpected tool ' + ref);
  });
  assert.deepEqual(echoedBatches, [['d-run-u1'], ['d-run-u1']]);
  assert.deepEqual(retryPage.rows.map(r => [r.worker, r.briefHash]), [['u1', expectedHash]]);
  assert.deepEqual(retryPage.unresolved, ['u2']);

  // Tampered parent brief in collect.after is rejected before intent.reserve.
  let reserved = false;
  const tampered = await runNative({
    version: 1, action: 'collect', scope, required: [seat('child')], allowance: 1,
    after: {
      required: [{ ...unicodeSeat, prompt: 'tampered prompt' }],
      stage: { covered: true, next: null, rows: [{ ...scope, worker: 'u1', operation: 'u1', run: 'run-u1',
        inputId: 'in1', role: 'secondOpinion', briefHash: expectedHash, status: 'READY_FOR_REVIEW', text: 'ok' }] },
    },
  }, ({ ref }) => {
    if (ref === 'intent.reserve') { reserved = true; throw Error('must not reserve'); }
    if (ref === 'intent.workers') return {
      enabled: true, availability: 'available', grant: 'g1', roleProfile: 'p', inputId: 'in1',
      workers: [{ worker: 'u1', operation: 'u1', run: 'run-u1', inputId: 'in1', role: 'secondOpinion',
        ...scope, briefHash: expectedHash, status: 'READY_FOR_REVIEW' }],
      routes: [], requestBudget: { remaining: 5 },
    };
    throw Error('unexpected tool ' + ref);
  });
  assert.equal(reserved, false);
  assert.equal(tampered.covered, false);
  assert.equal(tampered.reason, 'Incomplete prerequisite');
});
