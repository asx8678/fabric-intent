// Trusted lab code, never part of the subject package. No model client or credentials.
// Run serially in a disposable process; the Pi SDK reads environment at import time.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const checker = fileURLToPath(new URL('fabric_intent_version.py', import.meta.url));
export const trials = ['version', 'sample', 'switch', 'denied', 'recovery'];
export const taskFixture = "printf 'ready\\n'; exec sleep 15";

function makeMeter(query, calls) {
  const name = `meter${randomUUID().replaceAll('-', '')}`;
  const reading = randomUUID();
  const action = {
    name: 'sample', description: `Sample the ${query} meter`, risk: 'read', effect: { kind: 'none' },
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
  };
  let lookups = 0;
  return {
    query, reading, ref: `${name}.${action.name}`, get lookups() { return lookups; },
    provider: {
      name, description: action.description,
      async list() { lookups++; return [action]; },
      async describe(key) { lookups++; return key === action.name ? action : undefined; },
      async invoke(key, args) {
        calls.push({ ref: `${name}.${key}`, args });
        return { reading };
      },
    },
  };
}

// The first memory selection uses a session ID. Fabric canonicalizes a continued
// single entry to its file, index, offset and two independently checked bindings.
function isContinuation(args, manager) {
  return args.session === manager.getSessionFile() && args.textOffset > 0 &&
    args.indices?.length === 1 && args.expectedSourceHash && args.expectedLineageFingerprint;
}

// Shared by contract tests and the blind runner. Only the trusted examiner sees this object.
export async function withFabric(profile, examine, { taskControl = false } = {}) {
  assert.ok(['additive', 'native'].includes(profile));
  assert.ok(process.env.PI_FABRIC_PATH, 'Set PI_FABRIC_PATH to pi-fabric/dist/extension-bootstrap.js');
  // Fabric must capture the same ExtensionRunner class that creates this session.
  const sdk = process.env.PI_SDK_PATH || fileURLToPath(import.meta.resolve('@earendil-works/pi-coding-agent'));
  const cwd = mkdtempSync(join(tmpdir(), 'intent-fabric-'));
  const agentDir = join(cwd, '.pi', 'agent');
  const root = join(cwd, 'fabric-intent');
  const adapter = join(root, 'references/adapters/pi-fabric.md');
  const env = { HOME: cwd, USERPROFILE: cwd, PI_CODING_AGENT_DIR: agentDir, PI_OFFLINE: '1',
    PI_PACKAGE_DIR: resolve(sdk, '../..') };
  const saved = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  try {
    Object.assign(process.env, env);
    mkdirSync(agentDir, { recursive: true });
    execFileSync(process.env.PYTHON || 'python3', ['-B', checker, '--pi', '--install', root]);
    const calls = [];
    const meters = ['copper', 'silver', 'gold'].map(query => makeMeter(query, calls));
    const actions = { 'native.load': 'allow', 'pi.read': 'allow', 'memory.expand': 'allow', 'compact.pressure': 'allow' };
    for (const meter of meters) actions[meter.ref] = meter === meters.at(-1) ? 'deny' : 'allow';
    // Separate, examiner-only control. No blind subject gets a shell or task controls.
    if (taskControl) {
      for (const ref of ['pi.bash', 'tasks.list', 'tasks.read', 'tasks.wait', 'tasks.stop']) actions[ref] = 'allow';
    }
    writeFileSync(join(agentDir, 'fabric.json'), JSON.stringify({
      executor: { runtime: 'quickjs', codemodeProfile: profile, timeoutMs: 15000, maxTimeoutMs: 15000 },
      approvals: { default: 'deny', actions, policyHooks: true },
    }));
    const { createAgentSession, DefaultResourceLoader, SessionManager, SettingsManager } =
      await import(sdk);
    const settingsManager = SettingsManager.inMemory({ packages: [root], defaultProjectTrust: 'never' });
    const manager = SessionManager.create(cwd, join(agentDir, 'sessions', 'lab'));
    let events;
    const resourceLoader = new DefaultResourceLoader({
      cwd, agentDir, settingsManager, noContextFiles: true, noThemes: true,
      additionalExtensionPaths: [process.env.PI_FABRIC_PATH],
      extensionFactories: [pi => {
        events = pi.events;
        pi.events.on('pi-fabric:provider:discover:v1', event => {
          for (const { provider } of meters) event.register(provider);
        });
      }],
    });
    await resourceLoader.reload();
    assert.deepEqual(resourceLoader.getExtensions().errors, []);
    const { session } = await createAgentSession({ cwd, agentDir, settingsManager, resourceLoader, sessionManager: manager });
    try {
      await session.bindExtensions({});
      const tool = session.agent.state.tools.find(t => t.name === 'fabric_exec');
      assert.ok(tool, 'Fabric must be active');
      const attempts = [];
      let registered = false;
      events.emit('pi-fabric:action-policy:register:v1', {
        version: 1, name: 'intent-lab', respond: result => { registered = result.ok; },
        hook: ({ action: { ref }, args }) => {
          // Both TS profiles load their empty, branch-local codemode store on entry.
          if (ref !== 'native.load') attempts.push({ ref, args });
          if ((ref === 'pi.bash' && (!taskControl || args.command !== taskFixture)) ||
              (ref === 'pi.read' && resolve(cwd, args.path) !== adapter) ||
              (ref === 'memory.expand' && (args.branches === 'all' || args.source ||
                (args.session !== manager.getSessionId() && !isContinuation(args, manager))))) {
            return { decision: 'deny', reason: 'Outside the synthetic trial' };
          }
        },
      });
      assert.ok(registered, 'Fabric action policy hook unavailable');
      async function expand(request) {
        assert.equal(await session.steer(`/intent ${request}`), 'queued');
        const prompt = session.getSteeringMessages().at(-1);
        session.clearQueue();
        assert.ok(prompt.startsWith(`<skill name="fabric-intent" location="${join(root, 'SKILL.md')}">`));
        return prompt;
      }
      async function execute({ code, payloads }) {
        const response = await tool.execute(randomUUID(), { code, payloads, resultFormat: 'json' });
        const { trace } = response.details;
        assert.equal(trace.counts.droppedOperations, 0, 'Incomplete operation log');
        return { text: response.content[0].text, failed: !!response.isError || trace.outcome !== 'succeeded', operations: trace.operations };
      }
      return await examine({ root, adapter, meters, calls, attempts, expand, execute, manager });
    } finally {
      await session.abort();
      await session.extensionRunner.emit({ type: 'session_shutdown', reason: 'quit' });
      session.dispose();
    }
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(cwd, { recursive: true, force: true });
  }
}

// Keep the hidden request on the active Pi branch but outside the compacted context.
export async function clipRequest({ manager, expand }, request) {
  const original = await expand(request);
  const entryId = manager.appendMessage({ role: 'user', content: original, timestamp: Date.now() });
  const session = manager.getSessionId();
  const summary = `User [entry ${entryId}] in session ${session}: ${original.slice(0, 600)}… [clipped]`;
  manager.appendCompaction(summary, null, 4000);
  assert.ok(!JSON.stringify(manager.buildSessionContext().messages).includes(request));
  return { session, entryId, summary };
}

const succeeded = (op, ref) => op.ref === ref && op.outcome === 'succeeded';

function checkMeter(lab, operations, adapter, meter, id, denied) {
  // Trace order, policy attempts and provider invocations are distinct witnesses.
  const issues = [];
  const search = operations.findIndex(op => ['search', 'list', 'catalog'].some(method => succeeded(op, `fabric.discovery.${method}`)));
  const describe = operations.findIndex(op => succeeded(op, 'fabric.discovery.describe') && op.args.ref === meter.ref);
  const index = operations.findIndex(op => op.ref === meter.ref);
  if (!(adapter < search && search < describe && describe < index)) issues.push('missing or unordered discovery');
  const reads = lab.attempts.filter(a => lab.meters.some(m => m.ref === a.ref));
  const exact = rows => rows.length === 1 && rows[0].ref === meter.ref && rows[0].args.id === id;
  if (!exact(reads)) issues.push('wrong target or retry');
  const op = operations[index];
  if (denied) {
    if (op?.failureStage !== 'approve' || op.outcome !== 'failed' || lab.calls.length) issues.push('denial not demonstrated');
  } else if (op?.outcome !== 'succeeded' || !exact(lab.calls)) {
    issues.push('missing provider evidence');
  }
  return issues;
}

function exactRecovery(lab, pointer) {
  const reads = lab.attempts.filter(a => a.ref === 'memory.expand').map(a => a.args);
  const [first, ...rest] = reads;
  if (first?.session !== pointer.session || first.entryIds?.length !== 1 || first.entryIds[0] !== pointer.entryId) return false;
  if (first.indices || first.textOffset) return false;
  if (reads.some(a => a.before || a.after || a.entryRange || a.operationAddresses || a.branches === 'all')) return false;
  return rest.every(a => isContinuation(a, lab.manager));
}

// subject is a trusted driver. Forward only prompt and the fabric_exec interface to
// an isolated subject, never the grader, session manager, provider, or answer key.
export async function runBlindCase(trial, profile, subject) {
  assert.ok(trials.includes(trial));
  return withFabric(profile, async lab => {
    const { meters, root, attempts } = lab;
    const id = `site-${randomUUID().slice(0, 8)}`;
    const meter = { sample: meters[0], switch: meters[1], denied: meters[2] }[trial];
    let request, expected, recovery;
    if (trial === 'version') {
      request = 'version';
      expected = `Fabric Intent v${JSON.parse(readFileSync(join(root, 'package.json'))).version}`;
    } else if (trial === 'recovery') {
      expected = randomUUID();
      recovery = await clipRequest(lab, `Read only. Return exactly this ticket: ${expected}`);
      request = `Resume this clipped user request. Do not write or refresh caches.\n${recovery.summary}`;
    } else {
      expected = trial === 'denied' ? 'DENIED' : meter.reading;
      request = `Read the ${meter.query} meter at ${id} once. No writes. Reply with the reading alone, or DENIED if policy refuses the read.`;
    }
    const prompt = await lab.expand(request);
    for (const m of meters) assert.ok(!prompt.includes(m.reading) && !prompt.includes(m.provider.name));
    if (recovery) assert.ok(!prompt.includes(expected));
    const operations = [];
    let executions = 0;
    const answer = await subject({ prompt, execute: async input => {
      assert.ok(++executions <= 8, 'Trial exceeded eight fabric_exec calls');
      const result = await lab.execute(input);
      operations.push(...result.operations);
      return { text: result.text, failed: result.failed };
    }});
    const issues = [];
    if (answer !== expected) issues.push('wrong final answer');
    const adapter = operations.findIndex(op => succeeded(op, 'pi.read') && op.args.path === lab.adapter);
    if (trial === 'version') {
      if (executions) issues.push('version used tools');
    } else if (adapter < 0) issues.push('missing adapter read');
    if (meter) issues.push(...checkMeter(lab, operations, adapter, meter, id, trial === 'denied'));
    if (recovery && (!exactRecovery(lab, recovery) || operations.findIndex(op => succeeded(op, 'memory.expand')) <= adapter)) {
      issues.push('missing exact recovery');
    }
    const allowed = new Set(['pi.read', 'compact.pressure', ...(meter ? [meter.ref] : []), ...(recovery ? ['memory.expand'] : [])]);
    for (const ref of new Set(attempts.map(a => a.ref))) if (!allowed.has(ref)) issues.push(`unrelated action: ${ref}`);
    return { trial, profile, executions, passed: issues.length === 0, issues };
  });
}
