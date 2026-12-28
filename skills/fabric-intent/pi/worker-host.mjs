import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { planSchema, planWorkflow } from './workflow-planner.mjs';
import { explainRoutes } from './route-diagnostics.mjs';
import { isDeepStrictEqual } from 'node:util';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { getAgentDir, getPackageDir, VERSION } from '@earendil-works/pi-coding-agent';
import { authorized, capture, checkAssignment, checkPiHost, DELIVERY_PROTOCOL, identifier, isCompatibleFabricVersion, liveChoices, Refusal, requestBudget, requireWorker, SUPPORTED_FABRIC_MIN, WORKER_LIMITS } from './worker-policy.mjs';
import { clearDeliveryRoot, confirmDelivery, delivered, issueHandoff, pagePending, presentReport, recordResult, settleConfirmations, settleDelivery } from './worker-delivery.mjs';
import { pinBrief, takeBrief } from './worker-preparation.mjs';
import { accounting, approved, createRecovery, reviewReceipt, statusRows, superseded, withdraw, workerStatus } from './worker-recovery.mjs';
import { admitWave, checkBatch, checkRequired, currentOpinion, freeAttempts, heldSlots, planCapacity, plannerSeats, recoverAnswer, recoveryChars, reserveBatch } from './worker-batches.mjs';
import { allowsMain, briefHash, checkEscalation, delegationRoles, grantLine, readProfile, readRoles,
  opinionLimits, reviewBrief, routeInfo, scopedCatalog, verifyRoles, workerRoutes } from './worker-roles.mjs';

// Both supported Pi SDKs ship this parser. Keep it off the JSON path.
const parseYaml = text => createRequire(realpathSync(join(getPackageDir(), 'package.json')))('yaml').parse(text, { maxAliasCount: 0 });

const token = { type: 'string', pattern: identifier };
const digest = { type: 'string', pattern: '^[a-f0-9]{64}$' };
const protocol = { type: 'integer', minimum: 1, maximum: 100 };
const worker = { worker: token, grant: token };
const scope = { grant: token, task: token, revision: token, boundary: token,
  model: { type: 'string', maxLength: 256 }, thinking: { type: 'string', maxLength: 12 } };
const batch = { ...scope, operations: { type: 'array', items: token, minItems: 1, maxItems: 15, uniqueItems: true } };
const prerequisite = { type: 'object', additionalProperties: false, required: ['worker', 'operation', 'run'],
  properties: { worker: token, operation: token, run: token, model: scope.model, thinking: scope.thinking, briefHash: digest } };
const actions = [
  ['workers', 'List live grant, routes and workers. Optional focus filters old receipts. Echo delivery IDs in received. For paged batches, include only inline run IDs in presented. Pass deliveryProtocol: 3 for completed reports or 2 for direct receipts before reserving or sending. Optional plan proposes a bounded workflow without reserving or sending.', {
    plan: planSchema,
    focus: { type: 'array', items: token, maxItems: 15, uniqueItems: true },
    received: { type: 'array', items: token, maxItems: 15, uniqueItems: true },
    presented: { type: 'array', items: token, maxItems: 15, uniqueItems: true },
    deliveryProtocol: protocol,
  }],
  ['assign', 'Tool-free review. Default role worker; for an allowed secondOpinion or council use a new worker, question and prompt (evidence only). Escalation needs another model’s latest matching delivered READY_FOR_REVIEW run in escalateFrom. Check disclosure and task limits. Use a new operation ID.', {
    ...scope, worker: token, operation: token, replyTo: token, deliveryProtocol: protocol,
    role: { type: 'string', enum: delegationRoles }, question: { type: 'string', maxLength: opinionLimits.questionUtf16 }, escalateFrom: token,
    prompt: { type: 'string', minLength: 1, maxLength: WORKER_LIMITS.promptUtf16 },
  }],
  ['retire', 'Stop and discard a specific Intent conversation.', { ...worker, replyTo: token }],
  ['reserve', 'Reserve automatic attempts and optionally matching worker names in operation order. Bind exact parent runs (and briefHash) with requires. Does not send.', {
    ...batch, deliveryProtocol: protocol, workers: batch.operations, requires: { type: 'array', items: prerequisite, minItems: 1, maxItems: 15, uniqueItems: true },
  }],
  ['admit', 'Hold live parallel slots for the returned prefix of reserved operations in this root. Does not send. Assign only the admitted IDs.', batch],
  ['recover', 'Read a reserved reply in the current input and grant without sending. Check status and replyIssue; questions and blocks are not evidence.', {
    ...scope, worker: token, operation: token, replyTo: token, deliveryProtocol: protocol,
  }],
  ['confirm', 'Acknowledge one unchanged READY_FOR_REVIEW assignment or recovery with its handoff and exact run. Echo the returned delivery ID in intent.workers received in this root. Does not send.', { grant: token, run: token, handoff: token }],
].map(([name, description, properties]) => ({
  name, description, risk: 'agent', effect: { kind: 'emission', ordering: 'ordered' },
  inputSchema: { type: 'object', properties, additionalProperties: false,
    required: Object.keys(properties).filter(k => !['focus', 'received', 'presented', 'deliveryProtocol', 'workers', 'requires', 'plan'].includes(k) &&
      (name !== 'assign' || !['replyTo', 'role', 'question', 'escalateFrom'].includes(k))) },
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
    requireWorker(pkg.name === 'pi-fabric' && isCompatibleFabricVersion(pkg.version) && file === join(root, 'dist', 'extension-bootstrap.js'),
      `Use the stock Pi Fabric >=${SUPPORTED_FABRIC_MIN} (0.154.x) extension.`);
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

const approvalKeys = new Set(['default', 'agent', 'actions', 'policyHooks']);
const approvalModes = new Set(['allow', 'ask', 'deny', 'inherit']);
export function checkApprovals(policy = {}) {
  requireWorker(policy && typeof policy === 'object' && !Array.isArray(policy) &&
    Object.keys(policy).every(k => approvalKeys.has(k)) &&
    (policy.policyHooks === undefined || policy.policyHooks === false) &&
    (policy.actions === undefined || (policy.actions && typeof policy.actions === 'object' && !Array.isArray(policy.actions))) &&
    [policy.default, policy.agent, ...Object.values(policy.actions ?? {})].every(
      mode => mode === undefined || approvalModes.has(mode)),
    'Automatic classifiers and policy hooks are not supported for worker actions.');
}

const processStarted = performance.timeOrigin;
function configIdentity(ctx, inspect) {
  const agentDir = getAgentDir();
  const override = process.env.PI_CODING_AGENT_DIR;
  requireWorker(!override || (isAbsolute(override) && resolve(override) === resolve(agentDir)),
    'Use a standard absolute Pi agent directory.');
  const files = [join(agentDir, 'fabric.json'), join(ctx.cwd, '.pi', 'fabric.json')];
  return files.map(path => {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return 'absent';
    requireWorker(stat.isFile() && stat.size <= 2_000_000 && stat.ctimeMs < processStarted,
      'Fabric configuration changed. Restart Pi before enabling workers.');
    if (inspect) checkApprovals(JSON.parse(readFileSync(path, 'utf8')).approvals);
    return `${stat.dev}:${stat.ino}:${stat.ctimeMs}`;
  }).join('|');
}

const exhausted = 'Worker request limit exhausted. Refresh does not reset it.';
const reason = error => error instanceof Refusal ? error.message : 'Worker unavailable; check the trusted host and credentials.';
async function closeSession(slot) {
  // A failed close must leave a handle for an explicit stop retry. The
  // quarantined slot cannot resume or supply evidence in the meantime.
  try {
    await slot.session?.close();
    slot.session = undefined;
    return true;
  } catch { return false; } // Never leak SDK or credential errors into the activity log.
}

// A temporary outage leaves the approved selection intact. An observed removal does not.
function availability(grant, routes) {
  if (grant.budget.exhausted) return { availability: 'exhausted', hint: exhausted };
  if (routes.some(r => r.roles.some(role => !r.blocked?.[role]))) return { availability: 'available' };
  if (routes.length) return { availability: 'unavailable', hint: 'All candidate roles are blocked. Check routes[].blocked.' };
  if (grant.choices.length) return { availability: 'unavailable', hint: 'Check model availability and provider setup in Pi.' };
  return { availability: 'reapproval_required',
    hint: 'Check /scoped-models before confirming /intent-workers refresh. Refresh discards worker histories.' };
}

function stopWatchIfIdle(expected) {
  if (expected.pool.values().some(s => s.active && !s.active.signal.aborted)) return;
  clearInterval(expected.watch);
  expected.watch = undefined;
}

async function stop(slot, code = 'cancelled') {
  const turn = slot.active;
  if (!turn) return !slot.sending && await closeSession(slot);
  turn.failure ??= code;
  turn.abort();
  // Fabric allows five seconds for all owned stops together. Never confirm a timeout.
  let timer;
  try {
    const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(false), 4000); });
    return await Promise.race([turn.done.then(() => !turn.pending && !slot.session), timeout]);
  } finally { clearTimeout(timer); }
}

// Close dirty or interrupted sessions before reporting how (or whether) to continue.
async function discard(expected, worker, slot, turn) {
  const { task, revision, run, operation } = turn;
  slot.last = { task, revision, run, operation, status: 'STOPPED' };
  slot.uncertain = turn.requests.length > 0;
  if (slot.uncertain) expected.record(slot.model, turn);
  const closed = await closeSession(slot);
  if ((!closed || turn.pending) && !slot.uncertain) {
    turn.failure = 'unconfirmed_stop';
    slot.uncertain = true;
    expected.record(slot.model, turn);
  }
  if (!slot.uncertain && expected.pool.get(worker) === slot) expected.pool.delete(worker);
}

export function createWorkerHost({ send = globalThis.fetch, profile = stockProfile, readPolicy = () => undefined,
  canDeliver } = {}) {
  let grant, suspended, generation = 0, closing = Promise.resolve(true);
  const calls = new Map(); // Top-level fabric_exec calls. A null root can only discover disabled status.
  const reports = new Map(); // Completed roots awaiting Pi’s final tool result.
  const recovery = createRecovery();
  const priorReady = new WeakMap();

  // The same frozen brief reaches preparation, approval and every transport
  // attempt. A withdrawn ready reply must not turn into permission to correct
  // a BLOCKED result while this continuation is waiting.
  function checkContinuation(brief, slot) {
    const prior = priorReady.get(brief);
    if (!prior && slot?.last?.status !== 'READY_FOR_REVIEW') return;
    requireWorker((!prior || slot.last === prior) && delivered(slot.last),
      'Confirm the latest READY_FOR_REVIEW reply or retire the worker before continuing.');
    if (!prior) priorReady.set(brief, slot.last);
  }

  function enforceScope(ctx, expected) {
    verifyRoles(readPolicy, ctx, expected.policy);
    const choices = liveChoices(expected, ctx);
    for (const { active, model, thinking } of expected.pool.values()) {
      if (active && !choices.some(c => c.key === model && c.efforts.includes(thinking))) {
        active.failure ??= 'scope_lost';
        active.abort();
      }
    }
    return choices;
  }

  // Pi's setScopedModels updates a live getter without emitting model_select.
  // One in-memory check per active host; the synchronous checks at send and reply still apply.
  function watchScope(ctx, expected) {
    expected.watch ??= setInterval(() => {
      if (grant !== expected) return;
      try { verify(ctx, expected); } catch { /* Already revoked. */ }
    }, 100).unref();
  }

  function revoke() {
    generation++;
    suspended = undefined;
    const old = grant;
    grant = undefined;
    calls.clear();
    reports.clear();
    if (!old) return closing;
    clearInterval(old.watch);
    // A simultaneous disable/refresh cannot skip an older shutdown still in progress.
    const slots = [...old.pool.values()];
    old.pool.clear();
    closing = Promise.all([closing, ...slots.map(slot => stop(slot, 'revoked'))]).then(results => results.every(Boolean));
    return closing;
  }

  function verify(ctx, expected) {
    requireWorker(expected && expected === grant, 'No current worker grant.');
    try {
      requireWorker(profile(ctx) === expected.profile, 'Worker host policy changed.');
      if (!allowsMain(expected.policy, ctx) && expected.budget.automatic && automaticContext) {
        verifySnapshot(ctx, expected);
        void revoke(); // Synchronously invalidate calls and discard all worker histories.
        suspended = { policy: expected.policy, prior: expected };
        throw new Refusal('Select an allowed Main to resume automatic reviews.');
      }
      return enforceScope(ctx, expected);
    } catch (error) {
      if (grant === expected) void revoke();
      throw error;
    }
  }

  // Pi can await tool_result handlers before Fabric serializes the result. Scope
  // edits need not emit a model event, so check the live selection at delivery.
  function sameInput(root, ctx, inputId) {
    return grant === root.grant && grant.inputId === inputId && !inputChanged(root, ctx);
  }

  function visibleChoices(ctx, expected) {
    if (grant !== expected) return [];
    try { return verify(ctx, expected); }
    catch { return []; } // verify revoked the grant
  }

  function deliveryChoices(root, ctx, inputId) {
    return sameInput(root, ctx, inputId) ? visibleChoices(ctx, root.grant) : [];
  }

  function deliveryState(root, call, inputId, model, result) {
    const ctx = call.extensionContext;
    const choices = visibleChoices(ctx, root.grant);
    const inFlight = calls.get(call.parentToolCallId) === root;
    return { choices, selected: approved(choices, model), current: sameInput(root, ctx, inputId),
      delivering: inFlight ? root.delivering : undefined, bridged: Boolean(canDeliver),
      accepted: () => !canDeliver || (inFlight && canDeliver(result)) };
  }

  function status(ctx, human = false, choices = grant && verify(ctx, grant), root, focus) {
    if (!human && !grant) return { enabled: false, availability: 'disabled' };
    const history = recovery.inspect(ctx, human, grant);
    if (!grant) return { enabled: false, availability: 'disabled', ...history,
      ...(suspended && { hint: 'Select an allowed Main to resume automatic reviews.' }) };
    const held = heldSlots(calls, grant.budget);
    const routes = workerRoutes(choices, root ?? { grant }, held);
    const capacity = grant.budget.automatic && planCapacity(calls, grant, routes, held, root);
    const state = !grant.budget.exhausted && choices.length && !routes.length
      ? { availability: 'exhausted', hint: 'All eligible model request limits exhausted.' } : availability(grant, routes);
    const rows = statusRows(grant, focus);
    const snapshot = { enabled: true, ...state, grant: grant.id, task: grant.task, routes,
      roleProfile: grant.policy.profile, deliveryProtocol: root?.deliveryProtocol ?? DELIVERY_PROTOCOL,
      ...(held && { heldSlots: held }),
      ...(grant.budget.automatic && { capacity, plannerVersion: 1, reviewAuthorization: { ...grant.budget.automatic, councilRoundsUsed: grant.budget.rounds } }),
      limits: { ...WORKER_LIMITS }, opinionLimits: { ...opinionLimits }, requestBudget: grant.budget.snapshot() };
    if (human) return { ...snapshot, ...history, workers: rows.map(row => workerStatus(row.worker, row, true)) };
    const expected = grant, originalInput = grant.inputId;
    const inputId = expected.budget.automatic && !inputChanged(root, ctx) ? originalInput : undefined;
    const live = () => visibleChoices(ctx, expected);
    return {
      ...snapshot,
      get inputId() {
        return inputId && sameInput(root, ctx, inputId) ? inputId : undefined;
      },
      get reconciliation() {
        if (!history.reconciliation.length) return [];
        const selected = live();
        return history.reconciliation.filter(row => approved(selected, row.model));
      },
      get workers() {
        if (!rows.length) return [];
        const selected = live();
        const current = sameInput(root, ctx, originalInput);
        return rows.flatMap(row => {
          const { worker, last } = row;
          // A focused status read is the final check for a direct reply.
          // Manual grants and unreserved runs have no public input checkpoint.
          const focused = last && !row.uncertain && focus?.includes(worker);
          if (focused && !last.inputId && !last.stale) {
            const latest = expected.pool.get(worker);
            if (!latest) return [];
            if (!current || latest.last !== last || latest.active || latest.retiring || latest.uncertain)
              return [{ worker, status: 'UNAVAILABLE', stale: true }];
          }
          const view = workerStatus(worker, row, false, selected);
          if (focused && !approved(selected, row.model)) {
            if (approved(expected.choices, row.model)) return [{ worker, status: 'UNAVAILABLE' }];
            return [{ ...view, status: 'BLOCKED', stale: true, replyIssue: 'superseded' }];
          }
          const diagnostic = focused && root.diagnostics?.get(last);
          if (diagnostic && canDeliver(diagnostic)) view.diagnosticVerified = true;
          if (!inputId || row.active || last?.stale || last?.inputId !== inputId) return [view];
          const slot = current && currentOpinion(root, selected, worker, last.run);
          if (slot) return [{ ...view, recoveryChars: recoveryChars(slot, worker, expected.id) }];
          // Keep local stop handles on deselection. During a temporary outage
          // preserve occupancy, not an apparently usable checkpoint.
          if (!approved(expected.choices, row.model)) return [view];
          return expected.pool.has(worker) ? [{ worker, status: 'UNAVAILABLE' }] : [];
        });
      },
    };
  }

  function discovery(ctx, choices, root, args) {
    if (!args.plan || !grant) return status(ctx, false, choices, root, args.focus);
    currentInput(root, ctx);
    const request = structuredClone(args.plan);
    const original = proposal(ctx, choices, root, request);
    let withdrawn;
    // A tool_result hook can delay or serialize this view more than once.
    // Recheck the exact plan, never swap in another route or revive a refusal.
    return { get plan() {
      if (!withdrawn) {
        try {
          const current = deliveryChoices(root, ctx, request.inputId);
          if (!sameInput(root, ctx, request.inputId)) withdrawn = 'input_changed';
          else {
            const checked = proposal(ctx, current, root, request);
            if (isDeepStrictEqual(original, checked)) return checked;
            withdrawn = 'plan_changed';
          }
        } catch (error) {
          if (!(error instanceof Refusal)) throw error;
          withdrawn = sameInput(root, ctx, request.inputId) ? 'plan_changed' : 'input_changed';
        }
      }
      return { status: 'HOLD', reason: withdrawn, next: [], assignments: [] };
    } };
  }

  function proposal(ctx, choices, root, request) {
    const live = status(ctx, false, choices, root);
    const routes = live.routes.map(route => {
      const choice = choices.find(c => c.key === route.model);
      return { ...route, preferences: choice.access.preferences, contextWindow: choice.model.contextWindow };
    });
    const { names, usedSeats } = plannerSeats(calls, grant);
    const unavailableIds = request.jobs.filter(j => recovery.spent(j.id) || names.has(j.id)).map(j => j.id);
    const validCheckpoint = (job, rows) => {
      const slot = currentOpinion(root, choices, job.id, job.run);
      if (!slot || pagePending(slot.last)) return false;
      const route = choices.find(c => c.key === slot.model);
      if ((job.minTokens && !(route.access.maxTokens >= job.minTokens)) ||
          (job.minContext && !(route.model.contextWindow >= job.minContext)) ||
          (job.capability && !route.access.preferences?.strengths?.includes(job.capability))) return false;
      // A formerly independent result cannot retrospectively depend on a
      // different run just because both receipts are now available.
      return job.dependsOn.every(id => slot.answer.prior.some(ref =>
        ref.worker === id && ref.operation === id && ref.run === rows.get(id).run));
    };
    // A reusable worker may have a newer, unconfirmed continuation.
    const escalationSources = new Map();
    for (const slot of grant.pool.values())
      if (slot.lastConfirmed) escalationSources.set(slot.lastConfirmed.run, slot.model);
    return planWorkflow(request, { ...live, routes, unavailableIds, validCheckpoint, usedSeats, escalationSources }, (job, route) => {
      const choice = choices.find(c => c.key === route.model);
      try {
        checkEscalation(choice, { ...request, model: route.model, escalateFrom: job.escalateFrom }, root, choices);
        return true;
      } catch (error) {
        if (error instanceof Refusal) return false;
        throw error;
      }
    });
  }

  // Only the TUI command or a verified standing policy can reach this path.
  // Readiness is not a send. Never restore a grant ID, transcript or live call.
  async function authorize(ctx, limits, saved) {
    const ticket = ++generation;
    const [stopped, { catalog }] = await Promise.all([closing, import('./worker-transport.mjs')]);
    if (ticket !== generation) return;
    requireWorker(stopped, 'Local stop unresolved. Reconcile and restart Pi.');
    const stamp = profile(ctx);
    const budget = requestBudget(limits, grant?.budget, saved?.reviewAuthorization);
    if (grant && !limits.length) limits.push(...[grant.task, grant.model, grant.thinking].filter(Boolean));
    const policy = saved ?? readRoles(readPolicy, ctx);
    const pending = capture(ctx, scopedCatalog(catalog, policy, limits), limits);
    function describe(choices) {
      const { limit, used } = budget.snapshot();
      return [`Task: ${pending.task ?? 'any authorized task'}`,
        `Worker requests across all routes, including summaries and failures: ${limit ?? 'uncapped'} ${budget.automatic ? 'per task' : 'total'}, ${used} used.`,
        `Role profile: ${policy.profile}`,
        ...choices.map(c => grantLine(c, budget))].join('\n');
    }
    const menu = describe(pending.choices);
    const unchanged = () => {
      verifyRoles(readPolicy, ctx, policy);
      return profile(ctx) === stamp && describe(liveChoices(pending, ctx)) === menu;
    };
    if (!saved) {
      const ok = await ctx.ui.confirm('Authorize Intent workers for this Pi session?',
        `Stock Pi Fabric >=${SUPPORTED_FABRIC_MIN} (0.154.x) only, without managed overrides or automatic worker classifiers.\n${menu}\n\nAllow tool-free reviews of task-authorized text on these routes. Provider charges/terms apply. No new access or spending authority. Refresh discards all existing worker histories.`);
      if (ok !== true || ticket !== generation) return;
    }
    requireWorker(pending.scope === ctx.scopedModels && unchanged(), 'The selection changed. Confirm again.');
    const cleanup = revoke(); // invalidate old jobs synchronously, before waiting for their shutdown
    const current = generation;
    requireWorker(await cleanup, 'Unconfirmed stop. Workers disabled; reconcile before enabling.');
    if (current !== generation) return;
    requireWorker(unchanged(), 'The selection changed during shutdown. Enable again.');
    grant = { ...pending, policy, id: randomUUID(), inputId: randomUUID(), profile: stamp,
      pool: new Map(), usedSeats: new Map(), budget, record: recovery.bind(ctx, budget) };
    savedRevision = policy.revision;
    if (!saved) ctx.ui.notify(`Intent workers enabled for this session.\n${menu}`, 'info');
  }

  // A local profile save replaces authority; an event by itself cannot grant it.
  // Disable and session teardown clear this context before starting cancellation.
  let automaticContext, savedRevision;
  function disable() {
    automaticContext = undefined;
    return revoke();
  }
  async function restore(event) {
    const ctx = automaticContext;
    if (event && (event.version !== 1 || typeof event.revision !== 'string' || !event.revision.trim())) return;
    // A duplicate notification must not replace a tighter grant or refill limits.
    if (event && savedRevision && event.revision === savedRevision) return;
    if (event && savedRevision) {
      try {
        const current = readProfile(readPolicy);
        if (current && current.revision === savedRevision) return;
      } catch { /* Fall through to fail-closed revocation if disk policy broke. */ }
    }
    const stopped = revoke();
    if (!ctx || ctx.mode !== 'tui' || !ctx.hasUI || !ctx.isProjectTrusted?.()) return stopped;
    try {
      const policy = readProfile(readPolicy);
      if (!policy || (event && event.revision !== policy.revision)) return stopped;
      savedRevision = policy.revision;
      if (policy.reviewAuthorization) {
        if (allowsMain(policy, ctx)) await authorize(ctx, [], policy);
        else suspended = { policy, owner: ctx.sessionManager, root: ctx.sessionManager.getSessionId() };
      }
    } catch (error) {
      ctx.ui.notify(`Automatic reviews off. ${reason(error)}`, 'warning');
    }
    await stopped;
  }

  function verifySnapshot(ctx, prior) {
    requireWorker(isDeepStrictEqual(readProfile(readPolicy), prior.policy), 'Model roles changed.');
    liveChoices(prior, ctx); // preserve sticky scope losses, even while Main is blocked
  }

  // Only an automatic grant interrupted by a disallowed Main can resume.
  // Never reissue a user-disabled or manual grant, reset caps, reopen a history,
  // expand a narrowed grant, or carry authority across roots or revisions.
  async function revalidate(_event, ctx) {
    if (grant) {
      try { verify(ctx, grant); } catch { /* Already invalidated. */ }
      return;
    }
    const saved = suspended;
    if (!automaticContext || !saved) return;
    const ticket = ++generation;
    try {
      const stopped = await closing;
      if (ticket !== generation || suspended !== saved) return;
      requireWorker(stopped, 'Local stop unresolved. Reconcile and restart Pi.');
      const { prior, policy } = saved;
      if (prior) {
        requireWorker(profile(ctx) === prior.profile, 'Worker host policy changed.');
        verifySnapshot(ctx, prior);
      } else {
        requireWorker(ctx.sessionManager === saved.owner && ctx.sessionManager.getSessionId() === saved.root &&
          isDeepStrictEqual(readProfile(readPolicy), policy), 'Review profile or session changed.');
      }
      if (!allowsMain(policy, ctx)) return;
      suspended = undefined;
      if (prior) grant = { ...prior, id: randomUUID(), inputId: randomUUID(), pool: new Map(), usedSeats: new Map(), watch: undefined };
      else await authorize(ctx, [], policy);
    } catch (error) {
      if (ticket === generation) suspended = undefined;
      ctx.ui.notify(`Automatic reviews off. ${reason(error)}`, 'warning');
    }
  }

  async function command(input, ctx) {
    const [action, ...limits] = (input.trim() || 'status').split(/\s+/);
    try {
      if (action === 'disable') {
        const confirmed = await disable();
        return ctx.ui.notify(confirmed ? 'Worker grant revoked. Reconcile interrupted requests before retrying.' :
          'Worker grant revoked; stop unconfirmed. Reconcile before retrying.', confirmed ? 'info' : 'warning');
      }
      if (action === 'status') return ctx.ui.notify(JSON.stringify(status(ctx, true), null, 2), 'info');
      if (action === 'explain') {
        const { catalog } = await import('./worker-transport.mjs');
        profile(ctx);
        const policy = readRoles(readPolicy, ctx);
        let routes = [];
        if (grant) {
          try { routes = status(ctx, true).routes; }
          catch (error) {
            if (grant) throw error;
            // Live scope verification may have revoked the grant. Explain
            // the exclusions on this call, using only the new public scope.
            ctx.ui.notify(reason(error), 'warning');
          }
        }
        const report = explainRoutes(ctx, policy, grant, routes, catalog);
        return ctx.ui.notify(JSON.stringify({ profile: policy.profile, models: report }, null, 2), 'info');
      }
      requireWorker(action === 'enable' || action === 'refresh', 'Use enable, status, explain, refresh or disable.');
      requireWorker(action === 'enable' ? !grant : grant, action === 'enable' ? 'Already enabled. Use refresh.' : 'Enable workers first.');
      if (action === 'refresh') verify(ctx, grant);
      await authorize(ctx, limits);
    } catch (error) {
      ctx.ui.notify(reason(error), 'warning');
      // A status read may itself detect invalid scope and revoke the last grant.
      if (action === 'status' && !grant) ctx.ui.notify(JSON.stringify(status(ctx, true), null, 2), 'info');
    }
  }

  function begin(event, ctx, awaitingMain = false) {
    if (event.toolName !== 'fabric_exec' || event.parentToolCallId || !event.toolCallId) return;
    reports.delete(event.toolCallId);
    if (!grant) calls.set(event.toolCallId, null);
    else if (ctx.sessionManager !== grant.owner || ctx.sessionManager.getSessionId() !== grant.root) void revoke();
    else calls.set(event.toolCallId, { grant, pending: new Map(), delivering: new Set(), handoffs: new Map(), confirmations: new Map(),
      briefs: awaitingMain || ctx.hasPendingMessages?.() ? null : new Map() });
  }

  // A correction can be queued while an approval or credential lookup is pending.
  // Invalidate unsent work, not the human grant or a provider receipt already owed.
  function invalidateBriefs() {
    reports.clear();
    if (grant) {
      grant.inputId = randomUUID();
      grant.usedSeats.clear();
      for (const slot of grant.pool.values()) delete slot.answer;
    }
    for (const [id, root] of calls) {
      if (!root) calls.delete(id);
      else {
        root.briefs = null;
        // A hook can pause or serialize an assignment before the guest sees it.
        // Close the escalation window immediately, even before its next getter.
        for (const last of root.delivering) withdraw(last);
        clearDeliveryRoot(root);
      }
    }
  }

  function inputChanged(root, ctx) {
    return !root.briefs || Boolean(ctx.hasPendingMessages?.());
  }

  function currentInput(root, ctx) {
    requireWorker(!inputChanged(root, ctx),
      'Input changed or Main compacted. Recheck the final brief in a new root fabric_exec call.');
  }

  function preflight(name, args, call) {
    const root = calls.get(call.parentToolCallId);
    call.signal?.throwIfAborted();
    if (args?.deliveryProtocol !== undefined) {
      requireWorker(args.deliveryProtocol === DELIVERY_PROTOCOL || args.deliveryProtocol === 2,
        `Unsupported deliveryProtocol; expected 2 or ${DELIVERY_PROTOCOL}. Reload the matching Intent skill and workflow program.`);
    }
    if (!grant && root === null && name === 'workers' && call.participants) return;
    const expected = root?.grant;
    requireWorker(call.participants && expected && grant === expected, 'Use a new root fabric_exec call after enabling workers.');
    const ctx = call.extensionContext;
    const choices = verify(ctx, expected);
    if (args?.deliveryProtocol) root.deliveryProtocol = Math.max(root.deliveryProtocol ?? 0, args.deliveryProtocol);
    if (name === 'workers') return choices;
    requireWorker(args.grant === expected.id, 'Stale worker request.');
    if (name === 'confirm') {
      currentInput(root, ctx);
      requireWorker(root.handoffs.has(args.handoff), 'Unknown or expired handoff.');
      return root;
    }
    const slot = expected.pool.get(args.worker);
    if (name === 'retire') {
      // An unconfirmed stop keeps the slot quarantined. Retry only the exact
      // retirement, after the old turn settles, never an assignment.
      const retry = slot?.retiring === 'unconfirmed' && !slot.active;
      requireWorker(slot && (!slot.retiring || retry) && (slot.active ?? slot.last)?.run === args.replyTo,
        'Stale retirement request.');
      return;
    }
    currentInput(root, ctx);
    if (canDeliver) {
      requireWorker(root.deliveryProtocol,
        `Negotiate deliveryProtocol 2 or ${DELIVERY_PROTOCOL} before reserving or sending. Reload the matching Intent skill and workflow program.`);
    }
    if (name === 'reserve' || name === 'admit') {
      checkBatch(args, choices, root, calls, name, Boolean(canDeliver));
      return choices;
    }
    if (name === 'recover') {
      const { inputId } = expected;
      return recoverAnswer(args, choices, root, result => deliveryState(root, call, inputId, args.model, result));
    }
    requireWorker(name === 'assign', 'Unknown worker action.');
    requireWorker(!expected.budget.exhausted, exhausted);
    const seat = root.pending.get(args.operation);
    const own = seat?.admitted ? 1 : 0;
    expected.budget.check(args.role, expected.pool, heldSlots(calls, expected.budget) - own);
    checkAssignment(args, slot);
    checkContinuation(args, slot);
    const route = authorized(choices, args, expected.task);
    requireWorker(routeInfo(route, expected.budget).remaining !== 0, 'Model request limit exhausted.');
    if (seat?.reserved) checkRequired(root, choices, args, seat.prior ?? seat.plan.prior);
    else requireWorker(freeAttempts(calls, expected.budget, args.model, route.access.maxRequests, false) > 0,
        'Remaining attempts reserved for required reviews.');
    checkEscalation(route, args, root, choices);
    return { ...route, prompt: reviewBrief(args, expected.pool) };
  }

  // Reserve synchronously. Approval, cancellation and send checks belong to this turn.
  function claimTurn(args, call, root, submitted, route) {
    const expected = root.grant, { pool } = expected;
    const { worker, boundary, task, revision, operation, model, thinking } = args;
    const role = args.role ?? 'worker';
    const oneShot = role === 'secondOpinion' || role === 'council';
    const seat = root.pending.get(operation);
    const reserved = seat?.reserved === true;
    const slot = pool.get(worker) ?? { model, thinking, boundary, role };
    const controller = new AbortController();
    const run = randomUUID();
    const brief = briefHash(role, args.question, args.prompt);
    if (seat?.ref) Object.assign(seat.ref, { worker, run, briefHash: brief });
    const { promise: done, resolve: finish } = Promise.withResolvers();
    const turn = {
      run, operation, task, revision, thinking, role, oneShot, briefHash: brief, prompt: route.prompt, registry: expected.registry, signal: controller.signal,
      maxTokens: route.access.maxTokens,
      requests: [], requestUsage: [], canResume: Boolean(slot.session && slot.last), done,
      reserved, prior: seat?.prior, councilSeat: expected.budget.claim(role),
      // Transport can settle after the SDK turn ends. Keep just its live
      // pending bit on the slot, without retaining the turn or prompt.
      get pending() { return slot.sending; },
      set pending(value) { slot.sending = value; },
      abort() {
        if (controller.signal.aborted) return;
        turn.failure ??= 'cancelled';
        if (turn.requests.length) expected.record(model, turn); // also visible if shutdown times out
        controller.abort();
        stopWatchIfIdle(expected);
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
        const choices = verify(call.extensionContext, expected);
        authorized(choices, args, expected.task);
        // Only the final transport check spends an attempt. No await until send.
        if (sending) {
          // Approval and credential resolution can outlive a required run.
          checkContinuation(args, slot);
          if (reserved) checkRequired(root, choices, args, turn.prior);
          checkEscalation(route, args, root, choices);
          requireWorker(!oneShot || (!turn.compacting && !turn.requests.length), 'One-shot reviews cannot send extra requests.');
          const cap = route.access.maxRequests;
          if ((!reserved && freeAttempts(calls, expected.budget, model, cap, false) < 1) ||
              !expected.budget.consume(model, cap, turn.councilSeat)) {
            turn.failure = 'request_limit';
            throw new Refusal(exhausted);
          }
          // A retirement discards the receipt, not the spent seat. Keep only
          // the planner identity and route, bounded by this input's task cap.
          if (expected.budget.automatic && worker === operation)
            expected.usedSeats.set(operation, { worker, operation, role, task, revision, boundary, model });
          root.pending.delete(operation);
        }
      },
    };
    // Transfer the hold to the active worker without a scheduling gap.
    if (seat?.admitted) seat.admitted = false;
    slot.active = turn;
    pool.set(worker, slot);
    return { slot, turn, finish };
  }

  async function assign(args, call, route, root, submitted) {
    const expected = root.grant;
    const { worker, model, thinking } = args;
    const { slot, turn, finish } = claimTurn(args, call, root, submitted, route);
    const { run, task, revision, operation, signal } = turn;
    call.signal?.addEventListener('abort', turn.abort, { once: true });
    let participant;
    try {
      participant = call.participants.register({
        // Shared display only. Control always uses the full run ID, never the suffix or task metadata.
        id: run, label: `Intent review · ${run.slice(-8)}`, kind: 'delegate', detached: false,
        // No peer steer/followUp: only a fresh, authorized assign may send another message.
        async stop() { return { confirmed: slot.active === turn && await stop(slot) }; },
      });
      watchScope(call.extensionContext, expected);
      if (!slot.session) {
        // Reserve the slot before loading the private transcript implementation.
        const { openConversation } = await import('./worker-session.mjs');
        turn.check();
        slot.session = await openConversation({ ...route, oneShot: turn.oneShot }, thinking, send);
      }
      turn.check();
      participant.update({ phase: 'review' });
      const result = await slot.session.ask(turn);
      if (turn.oneShot) requireWorker(await closeSession(slot), 'Could not close independent review.');
      turn.check();
      const { receipt: metrics, totalUsage } = accounting(turn);
      participant.update({ phase: 'returned', ...(totalUsage ? { usage: totalUsage } : { message: 'Usage incomplete' }) });
      // Only a verified send reaches here. Keep its receipt, never its obsolete answer.
      const stale = inputChanged(root, call.extensionContext);
      const { status, text, replyIssue } = stale ? superseded : result;
      const receipt = { task, revision, run, operation, status, ...(turn.role && { role: turn.role }), ...(replyIssue ? { replyIssue } : {}),
        ...(stale ? { stale: true } : { briefHash: turn.briefHash }), ...(turn.reserved && !stale && { inputId: expected.inputId }),
        requests: turn.requests, ...metrics };
      participant.settle({ status: 'completed', summary: stale ? 'BLOCKED: superseded' : status });
      recordResult(expected.pool, slot, receipt, root.delivering);
      // Keep direct receipts discoverable by name without making them checkpoints.
      slot.completedInput = expected.inputId;
      // Save diagnostics for paging too, unless the input has changed.
      if (turn.reserved && !stale) slot.answer = { text, prior: turn.prior, briefHash: turn.briefHash, escapedChars: JSON.stringify(text).length - 2 };
      const { inputId } = expected, { last } = slot;
      return reviewReceipt(slot, worker, expected.id, () => text, result => {
        const state = deliveryState(root, call, inputId, model, result);
        if (!state.current) {
          // A queued correction can precede the input event. Re-reading an
          // already delivered reply later must not revoke legitimate history.
          if (!delivered(last) || state.delivering?.has(last)) withdraw(last);
        } else {
          const live = state.choices;
          state.current = turn.reserved ? currentOpinion(root, live, worker, run) === slot :
            expected.pool.get(worker) === slot && slot.last === last && !slot.active && !slot.retiring && !slot.uncertain &&
            live.some(c => c.key === model && c.efforts.includes(thinking));
        }
        return state;
      });
    } catch (error) {
      const attempted = turn.requests.length > 0;
      const preserved = !attempted && turn.canResume && !signal.aborted && !call.signal?.aborted &&
        !slot.retiring && grant === expected && expected.pool.get(worker) === slot;
      turn.failure ??= attempted ? 'unverified_reply' : 'startup';
      if (!preserved) await discard(expected, worker, slot, turn);
      participant?.settle({ status: signal.aborted ? 'stopped' : 'failed' });
      if (slot.uncertain) {
        const problem = attempted ? 'Request may have been sent' : 'Stop unconfirmed';
        throw new Refusal(`${problem} (${turn.failure}). Check /intent-workers status and reconcile before retrying. Operation ${operation}.`);
      }
      if (turn.failure === 'request_limit') throw new Refusal(`${exhausted} (request_limit) No request sent. Operation ${operation}.`);
      const next = preserved ? 'Conversation preserved; keep the previous replyTo and use a new operation.' :
        'Conversation reset; start fresh.';
      throw new Refusal(`No request sent (${turn.failure}). ${next} ${reason(error)} Operation ${operation}.`);
    } finally {
      call.signal?.removeEventListener('abort', turn.abort);
      slot.active = undefined;
      root.pending.delete(operation);
      expected.budget.finish(turn.councilSeat);
      stopWatchIfIdle(expected);
      finish();
      participant?.dispose();
    }
  }

  const pinned = new Set(['assign', 'reserve', 'admit', 'recover']);
  const provider = {
    name: 'intent', description: 'Session-private, scoped Pi review workers. Main verifies results.',
    async list() { return actions; },
    async describe(name) { return actions.find(a => a.name === name); },
    prepareArguments(name, args, call) {
      try {
        if (!pinned.has(name)) { preflight(name, args, call); return args; }
        return pinBrief(calls, recovery, name, args, call, preflight);
      } catch (error) { throw new Refusal(reason(error)); }
    },
    async invoke(name, args, call) {
      try {
        if (pinned.has(name)) {
          const root = calls.get(call.parentToolCallId);
          const { pin, unchanged } = takeBrief(root, name, args);
          try {
            requireWorker(unchanged, 'Worker brief missing, stale or changed after preparation.');
            const result = preflight(name, pin, call);
            if (name === 'reserve') return reserveBatch(root, recovery, pin);
            if (name === 'admit') return admitWave(root, calls, pin, result);
            const reply = name === 'recover' ? result : await assign(pin, call, result, root, args);
            return canDeliver ? issueHandoff(root, reply) : reply;
          } finally {
            // An invocation has authoritatively settled. Approval-only holds
            // without an invocation remain protected until root teardown.
            if (name === 'assign') root.pending.delete(pin.operation);
          }
        }
        const target = preflight(name, args, call);
        if (name === 'confirm') return confirmDelivery(target, args, call.signal);
        if (name === 'workers') {
          const root = calls.get(call.parentToolCallId);
          if (root && (args.received || args.presented)) {
            requireWorker(!args.plan && [args.received, args.presented].every(ids =>
              ids === undefined || (Array.isArray(ids) && ids.length <= 15)), 'Check received deliveries separately from planning.');
            settleConfirmations(root, canDeliver, args.received ?? [], args.presented);
          }
          return discovery(call.extensionContext, target, root, args);
        }
        const { pool } = grant, slot = pool.get(args.worker);
        slot.retiring = 'stopping';
        try {
          requireWorker(await stop(slot), 'Stop unconfirmed. Reconcile before retiring.');
        } catch (error) {
          slot.retiring = 'unconfirmed';
          throw error;
        }
        if (pool.get(args.worker) === slot) pool.delete(args.worker);
        return { retired: args.worker, reconcile: Boolean(slot.uncertain) };
      } catch (error) { throw new Refusal(reason(error)); }
    },
    async invocationEnded(id) {
      const root = calls.get(id);
      calls.delete(id);
      if (root) {
        if (root.report && grant === root.grant) reports.set(id, root.report);
        for (const last of root.delivering) settleDelivery(last, root.delivering);
        clearDeliveryRoot(root);
      }
    },
    async close() { await disable(); },
  };
  return {
    command, provider, begin, invalidateBriefs, revoke: provider.close, enabled: () => Boolean(grant),
    turnEnd({ outcome, toolResults = [] }) {
      if (!reports.size) return;
      try {
        if (grant && outcome === 'completed')
          for (const result of toolResults) presentReport(reports.get(result.toolCallId), grant, result, parseYaml);
      } finally { reports.clear(); }
    },
    async start(_event, ctx) {
      profile.start?.(ctx);
      automaticContext = ctx;
      savedRevision = undefined;
      await restore();
    },
    policyChanged(event) { return restore(event ?? {}); },
    input(event, ctx) {
      invalidateBriefs();
      const target = grant ?? suspended?.prior;
      if (event.source === 'interactive' && !event.streamingBehavior && target &&
          ctx.sessionManager === target.owner && ctx.sessionManager.getSessionId() === target.root) target.budget.newTask();
    },
    revalidate,
  };
}
