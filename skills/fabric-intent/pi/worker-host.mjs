import { randomUUID } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { getAgentDir, VERSION } from '@earendil-works/pi-coding-agent';
import { authorized, capture, checkAssignment, identifier, liveChoices, Refusal, requireWorker } from './worker-policy.mjs';
import { catalog } from './worker-transport.mjs';
import { openConversation } from './worker-session.mjs';

const token = { type: 'string', pattern: identifier };
const worker = { worker: token, grant: token };
const actions = [
  ['workers', 'List authorized Intent routes, private worker handles and current grant.', {}],
  ['assign', 'Request a tool-free opinion. Use a new operation ID; replyTo must identify the last run for reuse.', {
    ...worker, boundary: token, operation: token, task: token, revision: token, replyTo: token,
    model: { type: 'string', maxLength: 128 }, thinking: { type: 'string', maxLength: 12 },
    prompt: { type: 'string', minLength: 1, maxLength: 32000 },
  }],
  ['retire', 'Stop and discard a specific Intent conversation.', { ...worker, replyTo: token }],
].map(([name, description, properties]) => ({
  name, description, risk: 'agent', effect: { kind: 'emission', ordering: 'ordered' },
  inputSchema: { type: 'object', properties, additionalProperties: false,
    required: Object.keys(properties).filter(k => name !== 'assign' || k !== 'replyTo') },
}));

// Bind the profile to the extension that actually owns fabric_exec. The Pi API does
// not expose Fabric's in-memory overrides; the human must still confirm a stock host.
export function fabricProfile(pi) {
  let startup;
  function check(ctx) {
    const tool = pi.getAllTools().find(t => t.name === 'fabric_exec');
    requireWorker(tool && pi.getActiveTools().includes('fabric_exec'), 'Enable Pi Fabric first.');
    const file = realpathSync(tool.sourceInfo.path);
    const root = dirname(dirname(file));
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    requireWorker(pkg.name === 'pi-fabric' && pkg.version === '0.154.3' && file === join(root, 'dist', 'extension-bootstrap.js'),
      'Use the stock Pi Fabric 0.154.3 extension.');
    const current = stockProfile(ctx);
    requireWorker(current === startup, 'Cannot establish the original Fabric policy. Restart Pi.');
    return `${file}|${current}`;
  }
  // Compare against the sources present when Fabric loaded (including absent files).
  // Otherwise deleting a file before opt-in could hide an already loaded auto policy.
  check.start = ctx => {
    try { startup = configIdentity(ctx, false); } catch { startup = undefined; }
  };
  return check;
}

// Stock Pi Fabric 0.154.3 reads these two files at startup. Refuse nonstandard or changing
// profiles instead of trying to override Fabric approvals. prepareArguments precedes approval.
export function stockProfile(ctx) {
  requireWorker(VERSION === '1.11.0' && ctx.mode === 'tui' && ctx.hasUI === true && !process.env.PI_FABRIC_LINEAGE &&
    ctx.isProjectTrusted() === true, 'Requires a trusted root Pi 1.11.0 TUI.');
  return configIdentity(ctx, true);
}

export function checkApprovals(policy = {}) {
  requireWorker(policy && typeof policy === 'object' && !Array.isArray(policy) && policy.policyHooks !== true &&
    [policy.default, policy.agent, ...Object.values(policy.actions ?? {})].every(
      mode => mode === undefined || ['allow', 'ask', 'deny', 'inherit'].includes(mode)),
    'Automatic classifiers and policy hooks are not supported for worker actions.');
}

function configIdentity(ctx, inspect) {
  const agentDir = getAgentDir();
  const override = process.env.PI_CODING_AGENT_DIR;
  requireWorker(!override || resolve(override) === resolve(agentDir), 'Use a standard absolute Pi agent directory.');
  const files = [join(agentDir, 'fabric.json'), join(ctx.cwd, '.pi', 'fabric.json')];
  return files.map(path => {
    const stat = statSync(path, { throwIfNoEntry: false });
    if (!stat) return 'absent';
    requireWorker(stat.isFile() && stat.ctimeMs < Date.now() - process.uptime() * 1000,
      'Fabric configuration changed. Restart Pi before enabling workers.');
    if (inspect) checkApprovals(JSON.parse(readFileSync(path, 'utf8')).approvals);
    return `${stat.dev}:${stat.ino}:${stat.ctimeMs}`;
  }).join('|');
}

const routesForMain = choices => choices.map(({ key, efforts }) => ({ model: key, efforts }));
const reason = error => error instanceof Refusal ? error.message : 'Worker unavailable; check the trusted host and credentials.';
async function closeSession(session) {
  try { await session?.close(); return true; }
  catch { return false; } // Never leak SDK or credential errors into the activity log.
}

export function createWorkerHost({ send = globalThis.fetch, profile = stockProfile } = {}) {
  let grant, generation = 0, closing = Promise.resolve(true);
  const calls = new Map(); // Only top-level fabric_exec calls that started under this grant.
  const operations = new Set(); // A timeout or uncertain delivery never frees an operation ID.
  const pool = new Map();
  let scopeWatch;

  function stopWatchIfIdle() {
    if (!scopeWatch) return;
    for (const { active } of pool.values()) if (active && !active.signal.aborted) return;
    clearInterval(scopeWatch);
    scopeWatch = undefined;
  }

  function enforceScope(ctx, expected) {
    const choices = liveChoices(expected, ctx, catalog);
    for (const slot of pool.values()) {
      if (slot.active && !choices.some(c => c.key === slot.model && c.efforts.includes(slot.thinking))) slot.active.abort();
    }
    return choices;
  }

  // Pi 1.11's setScopedModels updates a live getter without emitting model_select.
  // One in-memory check per active host; the synchronous checks at send and reply still apply.
  function watchScope(ctx, expected) {
    if (scopeWatch) return;
    scopeWatch = setInterval(() => {
      if (grant !== expected) return;
      try { enforceScope(ctx, expected); } catch { void revoke(); }
    }, 100);
    scopeWatch.unref?.();
  }

  async function stop(slot) {
    const turn = slot.active;
    if (!turn) return !slot.failedStop && await closeSession(slot.session);
    turn.abort();
    // Fabric allows five seconds for all owned stops together. Never confirm a timeout.
    let timer;
    try {
      const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(false), 4000); });
      return await Promise.race([turn.done.then(() => !turn.pending && !slot.failedStop), timeout]);
    } finally { clearTimeout(timer); }
  }

  async function revoke() {
    generation++;
    grant = undefined;
    calls.clear();
    const slots = [...pool.values()];
    pool.clear();
    stopWatchIfIdle();
    // A simultaneous disable/refresh cannot skip an older shutdown still in progress.
    closing = Promise.all([closing, ...slots.map(stop)]).then(results => results.every(Boolean));
    return closing;
  }

  function verify(ctx, expected) {
    requireWorker(expected && expected === grant, 'No current worker grant.');
    try {
      requireWorker(profile(ctx) === expected.profile, 'Worker host policy changed.');
      return enforceScope(ctx, expected);
    } catch (error) {
      void revoke();
      throw error;
    }
  }

  function status(ctx) {
    if (!grant) return { enabled: false };
    const routes = routesForMain(verify(ctx, grant));
    return { enabled: true, grant: grant.id, task: grant.task, routes, workers: [...pool].map(([worker, s]) => ({
      worker, boundary: s.boundary, model: s.model, thinking: s.thinking,
      ...(s.active ? { status: 'RUNNING', run: s.active.run, operation: s.active.operation,
        task: s.active.task, revision: s.active.revision } : s.last),
      ...(s.uncertain ? { status: 'RECONCILE' } : {}),
    })) };
  }

  async function command(input, ctx) {
    const [action, ...limits] = (input.trim() || 'status').split(/\s+/);
    try {
      if (action === 'disable') {
        const confirmed = await revoke();
        return ctx.ui.notify(confirmed ? 'Worker grant revoked. Reconcile interrupted requests before retrying.' :
          'Worker grant revoked; stop unconfirmed. Reconcile before retrying.', confirmed ? 'info' : 'warning');
      }
      if (action === 'status') return ctx.ui.notify(JSON.stringify(status(ctx), null, 2), 'info');
      requireWorker(action === 'enable' || action === 'refresh', 'Use enable, status, refresh or disable.');
      requireWorker(action === 'enable' ? !grant : grant, action === 'enable' ? 'Already enabled. Use refresh.' : 'Enable workers first.');
      if (action === 'refresh') verify(ctx, grant);
      const ticket = ++generation;
      requireWorker(await closing, 'Local stop unresolved. Reconcile and restart Pi.');
      if (ticket !== generation) return;
      const stamp = profile(ctx);
      if (action === 'refresh' && !limits.length) limits.push(...[grant.task, grant.model, grant.thinking].filter(Boolean));
      const pending = capture(ctx, catalog, limits);
      const describe = choices => [`Task: ${pending.task ?? 'any authorized task'}`,
        ...choices.map(c => `${c.key}: ${c.efforts.join(', ')}`)].join('\n');
      const menu = describe(pending.choices);
      const ok = await ctx.ui.confirm('Authorize Intent workers for this Pi session?',
        `Stock Pi Fabric 0.154.3 only, without managed overrides or automatic worker classifiers.\n${menu}\n\nAllow tool-free reviews of task-authorized text on these routes. Provider charges/terms apply. No new access or spending authority. Refresh discards all existing worker histories.`);
      if (ok !== true || ticket !== generation) return;
      requireWorker(profile(ctx) === stamp && pending.scope === ctx.scopedModels &&
        describe(liveChoices(pending, ctx, catalog)) === menu, 'The selection changed. Confirm again.');
      const cleanup = revoke(); // invalidate old jobs synchronously, before waiting for their shutdown
      const current = generation;
      requireWorker(await cleanup, 'Unconfirmed stop. Workers disabled; reconcile before enabling.');
      if (current !== generation) return;
      requireWorker(profile(ctx) === stamp && describe(liveChoices(pending, ctx, catalog)) === menu,
        'The selection changed during shutdown. Enable again.');
      grant = { ...pending, id: randomUUID(), profile: stamp };
      ctx.ui.notify(`Intent workers enabled for this session.\n${menu}`, 'info');
    } catch (error) { ctx.ui.notify(reason(error), 'warning'); }
  }

  function begin(event, ctx) {
    if (event.toolName !== 'fabric_exec' || event.parentToolCallId || !event.toolCallId || !grant) return;
    if (ctx.sessionManager !== grant.owner || ctx.sessionManager.getSessionId() !== grant.root) void revoke();
    else calls.set(event.toolCallId, grant);
  }

  function preflight(name, args, call) {
    const expected = calls.get(call.parentToolCallId);
    requireWorker(call.participants && expected && grant === expected, 'Use a new root fabric_exec call after enabling workers.');
    call.signal?.throwIfAborted();
    const ctx = call.extensionContext;
    const choices = verify(ctx, expected);
    if (name === 'workers') return;
    requireWorker(args.grant === expected.id, 'Stale worker request.');
    const slot = pool.get(args.worker);
    if (name === 'retire') {
      requireWorker(slot && (slot.active ?? slot.last)?.run === args.replyTo, 'Stale retirement request.');
      return;
    }
    requireWorker(name === 'assign' && !operations.has(args.operation), 'Unknown or duplicate operation. Reconcile before retrying.');
    checkAssignment(args, slot);
    return authorized(choices, args, expected.task);
  }

  async function assign(args, call, route) {
    const expected = grant;
    const { worker, boundary, task, revision, operation, model, thinking } = args;
    const slot = pool.get(worker) ?? { model, thinking, boundary };
    const controller = new AbortController();
    const run = randomUUID();
    let finish;
    const turn = {
      run, operation, task, revision, thinking, sends: 0, registry: expected.registry, signal: controller.signal,
      done: new Promise(resolve => { finish = resolve; }),
      abort() {
        if (controller.signal.aborted) return;
        controller.abort();
        stopWatchIfIdle();
        void slot.session?.abort().catch(() => {});
      },
      check() {
        controller.signal.throwIfAborted();
        call.signal?.throwIfAborted();
        requireWorker(slot.active === turn && pool.get(worker) === slot && calls.get(call.parentToolCallId) === expected,
          'Stale worker assignment.');
        authorized(verify(call.extensionContext, expected), { model, thinking, task }, expected.task);
      },
    };
    // Claim synchronously before SDK startup. A second assignment cannot pass preflight during an await.
    slot.active = turn;
    pool.set(worker, slot);
    operations.add(operation);
    call.signal?.addEventListener('abort', turn.abort, { once: true });
    let participant, success = false;
    try {
      participant = call.participants.register({
        id: run, label: 'Intent review', kind: 'delegate', detached: false,
        // No peer steer/followUp: only a fresh, authorized assign may send another message.
        async stop() { return { confirmed: slot.active === turn && await stop(slot) }; },
      });
      turn.check();
      watchScope(call.extensionContext, expected);
      slot.session ??= await openConversation(route, thinking, send);
      turn.check();
      participant.update({ phase: 'review' });
      const result = await slot.session.ask(turn, args.prompt);
      turn.check();
      const { input, output, cacheRead, cacheWrite, cost } = result.usage;
      const usage = { input, output, cacheRead, cacheWrite, cost: cost.total };
      participant.update({ phase: 'returned', usage });
      const truncated = result.text.length > 4000;
      const receipt = { task, revision, run, operation, status: truncated ? 'BLOCKED' : result.status };
      participant.settle({ status: 'completed', summary: receipt.status });
      slot.last = receipt;
      success = true;
      return { ...receipt, worker, boundary, model, thinking, grant: expected.id, usage, text: result.text.slice(0, 4000), truncated };
    } catch (error) {
      slot.uncertain = turn.sends > 0;
      slot.last = { task, revision, run, operation, status: 'STOPPED' };
      participant?.settle({ status: controller.signal.aborted ? 'stopped' : 'failed' });
      throw new Refusal(slot.uncertain ? 'Request may have been sent; reconcile before retrying.' : reason(error));
    } finally {
      call.signal?.removeEventListener('abort', turn.abort);
      if (!success) {
        slot.failedStop = !await closeSession(slot.session) || turn.pending === true;
        slot.uncertain ||= slot.failedStop;
        slot.session = undefined;
        if (!slot.uncertain && pool.get(worker) === slot) pool.delete(worker);
      }
      slot.active = undefined;
      stopWatchIfIdle();
      finish();
      participant?.dispose();
    }
  }

  const provider = {
    name: 'intent', description: 'Session-private, scoped Pi review workers. Main verifies results.',
    async list() { return actions; },
    async describe(name) { return actions.find(a => a.name === name); },
    prepareArguments(name, args, call) {
      try { preflight(name, args, call); return args; } catch (error) { throw new Refusal(reason(error)); }
    },
    async invoke(name, args, call) {
      try {
        const route = preflight(name, args, call);
        if (name === 'workers') return status(call.extensionContext);
        if (name === 'assign') return await assign(args, call, route);
        const slot = pool.get(args.worker);
        slot.retiring = true;
        requireWorker(await stop(slot), 'Stop unconfirmed. Reconcile before retiring.');
        if (pool.get(args.worker) === slot) pool.delete(args.worker);
        return { retired: args.worker, reconcile: Boolean(slot.uncertain) };
      } catch (error) { throw new Refusal(reason(error)); }
    },
    async invocationEnded(id) { calls.delete(id); },
    async close() { await revoke(); },
  };
  return {
    command, provider, begin, revoke: provider.close, enabled: () => Boolean(grant),
    async start(_event, ctx) { profile.start?.(ctx); await revoke(); },
    revalidate(_event, ctx) {
      if (grant) {
        try { verify(ctx, grant); } catch { /* verify already revoked the stale root. */ }
      }
    },
  };
}
