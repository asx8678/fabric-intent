import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { getAgentDir, VERSION } from '@earendil-works/pi-coding-agent';
import { authorized, capture, checkAssignment, checkPiHost, identifier, liveChoices, Refusal, requireWorker, WORKER_LIMITS } from './worker-policy.mjs';
import { catalog } from './worker-transport.mjs';
import { openConversation } from './worker-session.mjs';

const token = { type: 'string', pattern: identifier };
const worker = { worker: token, grant: token };
const actions = [
  ['workers', 'List authorized Intent routes, private worker handles and current grant.', {}],
  ['assign', 'Request a tool-free opinion. Check the final prompt against the latest task, exclusions and disclosure limits before submitting. Use a new operation ID; replyTo must identify the last run for reuse.', {
    ...worker, boundary: token, operation: token, task: token, revision: token, replyTo: token,
    model: { type: 'string', maxLength: 128 }, thinking: { type: 'string', maxLength: 12 },
    prompt: { type: 'string', minLength: 1, maxLength: WORKER_LIMITS.promptUtf16 },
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
  checkPiHost(VERSION, ctx, process.env.PI_FABRIC_LINEAGE);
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
  const calls = new Map(); // Top-level fabric_exec calls. A null root can only discover disabled status.
  const operations = new Set(); // A timeout or uncertain delivery never frees an operation ID.
  const pool = new Map();
  // Recovery metadata belongs to the originating root, not the grant or conversation.
  // A revoked caller still cannot invoke the provider. The human can inspect /intent-workers status.
  const journals = new WeakMap();
  let scopeWatch;

  function journal(ctx) {
    if (ctx.mode !== 'tui' || !ctx.hasUI) return;
    const entry = journals.get(ctx.sessionManager);
    if (entry && entry.root === ctx.sessionManager.getSessionId() && entry.cwd === ctx.cwd) return entry.records;
  }

  function record(expected, model, turn) {
    const { operation, run, task, requests, failure } = turn;
    expected.records.set(operation, { task, operation, run, model, status: 'RECONCILE', code: failure, requests });
  }

  function stopWatchIfIdle() {
    if (!scopeWatch) return;
    for (const { active } of pool.values()) if (active && !active.signal.aborted) return;
    clearInterval(scopeWatch);
    scopeWatch = undefined;
  }

  function enforceScope(ctx, expected) {
    const choices = liveChoices(expected, ctx, catalog);
    for (const slot of pool.values()) {
      if (slot.active && !choices.some(c => c.key === slot.model && c.efforts.includes(slot.thinking))) {
        slot.active.failure ??= 'scope_lost';
        slot.active.abort();
      }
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

  async function stop(slot, code = 'cancelled') {
    const turn = slot.active;
    if (!turn) return !slot.failedStop && await closeSession(slot.session);
    turn.failure ??= code;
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
    closing = Promise.all([closing, ...slots.map(slot => stop(slot, 'revoked'))]).then(results => results.every(Boolean));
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

  function status(ctx, human = false) {
    if (!human && !grant) return { enabled: false, availability: 'disabled' };
    const routes = grant && routesForMain(verify(ctx, grant));
    const approved = model => grant?.choices.some(c => c.key === model);
    const reconciliation = [...(journal(ctx)?.values() ?? [])]
      .filter(row => human || ((!grant?.task || grant.task === row.task) && approved(row.model)))
      .map(({ task, ...receipt }) => structuredClone(receipt));
    if (!grant) return { enabled: false, availability: 'disabled', reconciliation };
    function latest(slot) {
      if (!slot.active && (human || approved(slot.model))) return slot.last;
      // Keep local stop and retirement handles after deselection, without provider receipts.
      const { run, operation, task, revision, status } = slot.active ?? slot.last;
      return slot.active ? { status: 'RUNNING', run, operation, task, revision } : { status, run, operation };
    }
    // Verification removes lost selections from the grant, but not temporarily unavailable routes.
    const access = routes.length ? { availability: 'available' }
      : grant.choices.length ? { availability: 'unavailable', hint: 'Check model availability and provider setup in Pi.' }
      : { availability: 'reapproval_required',
          hint: 'Check /scoped-models before confirming /intent-workers refresh. Refresh discards worker histories.' };
    return { enabled: true, ...access, grant: grant.id, task: grant.task, routes,
      limits: { ...WORKER_LIMITS }, reconciliation, workers: [...pool].map(([worker, s]) => ({
      worker, boundary: s.boundary, model: s.model, thinking: s.thinking,
      ...latest(s),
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
      if (action === 'status') return ctx.ui.notify(JSON.stringify(status(ctx, true), null, 2), 'info');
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
      const records = journal(ctx) ?? new Map();
      journals.set(pending.owner, { root: pending.root, cwd: pending.cwd, records });
      grant = { ...pending, id: randomUUID(), profile: stamp, records };
      ctx.ui.notify(`Intent workers enabled for this session.\n${menu}`, 'info');
    } catch (error) {
      ctx.ui.notify(reason(error), 'warning');
      // A status read may itself detect invalid scope and revoke the last grant.
      if (action === 'status' && !grant) ctx.ui.notify(JSON.stringify(status(ctx, true), null, 2), 'info');
    }
  }

  function begin(event, ctx, awaitingMain = false) {
    if (event.toolName !== 'fabric_exec' || event.parentToolCallId || !event.toolCallId) return;
    if (!grant) calls.set(event.toolCallId, null);
    else if (ctx.sessionManager !== grant.owner || ctx.sessionManager.getSessionId() !== grant.root) void revoke();
    else calls.set(event.toolCallId, { grant, briefs: new Map(), stale: awaitingMain || Boolean(ctx.hasPendingMessages?.()) });
  }

  // A correction can be queued while an approval or credential lookup is pending.
  // Invalidate unsent work, not the human grant or a provider receipt already owed.
  function invalidateBriefs() {
    for (const [id, root] of calls) {
      if (!root) { calls.delete(id); continue; }
      root.stale = true;
      root.briefs.clear();
    }
  }

  function inputChanged(root, ctx) {
    return root.stale || Boolean(ctx.hasPendingMessages?.());
  }

  function currentInput(root, ctx) {
    requireWorker(!inputChanged(root, ctx),
      'Input changed or Main compacted. Recheck the final brief in a new root fabric_exec call.');
  }

  function preflight(name, args, call) {
    const root = calls.get(call.parentToolCallId);
    call.signal?.throwIfAborted();
    if (!grant && root === null && name === 'workers' && call.participants) return;
    const expected = root?.grant;
    requireWorker(call.participants && expected && grant === expected, 'Use a new root fabric_exec call after enabling workers.');
    const ctx = call.extensionContext;
    const choices = verify(ctx, expected);
    if (name === 'workers') return;
    requireWorker(args.grant === expected.id, 'Stale worker request.');
    const slot = pool.get(args.worker);
    if (name === 'retire') {
      requireWorker(slot && (slot.active ?? slot.last)?.run === args.replyTo, 'Stale retirement request.');
      return;
    }
    requireWorker(name === 'assign', 'Unknown worker action.');
    currentInput(root, ctx);
    checkAssignment(args, slot);
    return authorized(choices, args, expected.task);
  }

  // Close dirty or interrupted sessions before reporting how (or whether) to continue.
  async function discard(expected, worker, slot, turn) {
    const { task, revision, run, operation } = turn;
    slot.last = { task, revision, run, operation, status: 'STOPPED' };
    slot.uncertain = turn.requests.length > 0;
    if (slot.uncertain) record(expected, slot.model, turn);
    slot.failedStop = !await closeSession(slot.session) || turn.pending === true;
    slot.session = undefined;
    if (slot.failedStop && !slot.uncertain) {
      turn.failure = 'unconfirmed_stop';
      slot.uncertain = true;
      record(expected, slot.model, turn);
    }
    if (!slot.uncertain && pool.get(worker) === slot) pool.delete(worker);
  }

  async function assign(args, call, route, root, submitted) {
    const expected = root.grant;
    const { worker, boundary, task, revision, operation, model, thinking } = args;
    const slot = pool.get(worker) ?? { model, thinking, boundary };
    const controller = new AbortController();
    const run = randomUUID();
    let finish;
    const turn = {
      run, operation, task, revision, thinking, prompt: args.prompt, registry: expected.registry, signal: controller.signal,
      requests: [], canResume: Boolean(slot.session && slot.last),
      done: new Promise(resolve => { finish = resolve; }),
      abort() {
        if (controller.signal.aborted) return;
        turn.failure ??= 'cancelled';
        if (turn.requests.length) record(expected, model, turn); // also visible if shutdown times out
        controller.abort();
        stopWatchIfIdle();
        void slot.session?.abort().catch(() => {});
      },
      check(sending = false) {
        controller.signal.throwIfAborted();
        call.signal?.throwIfAborted();
        requireWorker(slot.active === turn && pool.get(worker) === slot && calls.get(call.parentToolCallId) === root,
          'Stale worker assignment.');
        if (sending || !turn.requests.length) {
          currentInput(root, call.extensionContext);
          requireWorker(isDeepStrictEqual(args, { ...submitted }), 'Worker brief changed after approval.');
        }
        authorized(verify(call.extensionContext, expected), { model, thinking, task }, expected.task);
      },
    };
    // Claim synchronously before SDK startup. A second assignment cannot pass preflight during an await.
    slot.active = turn;
    pool.set(worker, slot);
    call.signal?.addEventListener('abort', turn.abort, { once: true });
    let participant;
    try {
      participant = call.participants.register({
        // Shared display only. Control always uses the full run ID, never the suffix or task metadata.
        id: run, label: `Intent review · ${run.slice(-8)}`, kind: 'delegate', detached: false,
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
      // Only a verified send reaches here. Keep its receipt, never its obsolete answer.
      const stale = inputChanged(root, call.extensionContext);
      const { status, text, replyIssue } = stale
        ? { status: 'BLOCKED', replyIssue: 'superseded', text: 'Input changed or Main compacted after dispatch. Recheck the current request.' }
        : result;
      const receipt = { task, revision, run, operation, status, ...(replyIssue ? { replyIssue } : {}),
        ...(stale ? { stale: true } : {}), requests: structuredClone(turn.requests) };
      participant.settle({ status: 'completed', summary: stale ? 'BLOCKED: superseded' : status });
      slot.last = receipt;
      return { ...receipt, worker, boundary, model, thinking, grant: expected.id, usage, text,
        truncated: replyIssue === 'truncated' };
    } catch (error) {
      const attempted = turn.requests.length > 0;
      const preserved = !attempted && turn.canResume && !controller.signal.aborted && !call.signal?.aborted &&
        !slot.retiring && grant === expected && pool.get(worker) === slot;
      turn.failure ??= attempted ? 'unverified_reply' : 'startup';
      if (!preserved) await discard(expected, worker, slot, turn);
      participant?.settle({ status: controller.signal.aborted ? 'stopped' : 'failed' });
      const prefix = `Operation ${operation} (${turn.failure}).`;
      if (slot.uncertain) {
        const problem = attempted ? 'Request may have been sent' : 'Stop unconfirmed';
        throw new Refusal(`${prefix} ${problem}; reconcile before retrying. Check /intent-workers status.`);
      }
      const recovery = preserved ? 'Conversation preserved; keep the previous replyTo and use a new operation.' :
        'Conversation reset; start fresh.';
      throw new Refusal(`${prefix} ${reason(error)} No request sent. ${recovery}`);
    } finally {
      call.signal?.removeEventListener('abort', turn.abort);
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
      try {
        if (name !== 'assign') { preflight(name, args, call); return args; }
        // All assignment fields are scalars. Keep our own snapshot, never an alias
        // of the object reviewed by Fabric or one supplied back after approval.
        const pin = Object.freeze({ ...args });
        const root = calls.get(call.parentToolCallId);
        root?.briefs.delete(pin.operation);
        preflight(name, pin, call);
        requireWorker(!operations.has(pin.operation), 'Unknown or duplicate operation. Reconcile before retrying.');
        operations.add(pin.operation);
        root.briefs.set(pin.operation, pin);
        return { ...pin };
      } catch (error) { throw new Refusal(reason(error)); }
    },
    async invoke(name, args, call) {
      try {
        if (name === 'assign') {
          const root = calls.get(call.parentToolCallId);
          const pin = root?.briefs.get(args.operation);
          root?.briefs.delete(args.operation); // Consume even on mismatch, cancellation or refusal.
          requireWorker(pin && isDeepStrictEqual(pin, { ...args }), 'Worker brief missing, stale or changed after preparation.');
          const route = preflight(name, pin, call);
          return await assign(pin, call, route, root, args);
        }
        preflight(name, args, call);
        if (name === 'workers') return status(call.extensionContext);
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
    command, provider, begin, invalidateBriefs, revoke: provider.close, enabled: () => Boolean(grant),
    async start(_event, ctx) { profile.start?.(ctx); await revoke(); },
    revalidate(_event, ctx) {
      if (grant) {
        try { verify(ctx, grant); } catch { /* verify already revoked the stale root. */ }
      }
    },
  };
}
