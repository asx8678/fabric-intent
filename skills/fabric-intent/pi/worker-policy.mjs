import { visibleText } from './text.mjs';

// Session-private capability state. Never round-trip a grant through Main, a worker or a transcript.
export class Refusal extends Error {}
export function requireWorker(condition, reason) {
  if (!condition) throw new Refusal(reason);
}

// Expand only after the isolated release suite passes on the exact SDK pair.
export const SUPPORTED_PI_VERSIONS = Object.freeze(['1.11.0', '1.12.0']);
// Tested baseline; accept compatible 0.154.x patch releases >= 0.154.3.
export const SUPPORTED_FABRIC_MIN = '0.154.3';
export function isCompatibleFabricVersion(version) {
  if (typeof version !== 'string') return false;
  const match = /^0\.154\.(\d+)$/.exec(version);
  return Boolean(match && Number(match[1]) >= 3);
}
// Delivery protocol v2 requires two-step handoff confirmation + same-root delivery echo.
export const DELIVERY_PROTOCOL = 2;

export function checkPiHost(version, ctx, lineage) {
  requireWorker(SUPPORTED_PI_VERSIONS.includes(version),
    `Intent workers require Pi ${SUPPORTED_PI_VERSIONS.join(' or ')}; found ${version}.`);
  requireWorker(ctx.mode === 'tui' && ctx.hasUI === true, 'Run /intent-workers in the interactive Pi TUI.');
  requireWorker(!lineage, 'Run /intent-workers in the main Pi session, not a subagent.');
  requireWorker(ctx.isProjectTrusted() === true, 'Intent workers require a trusted project.');
}

export const keyOf = model => `${model.provider}/${model.id}`;
export const sameRoute = (model, route) => model?.provider === route.provider && model.id === route.id &&
  model.api === route.api && model.baseUrl === route.baseUrl && !model.headers;
const valid = s => typeof s === 'string' && s.length > 0 && s.trim() === s && !/[\s\x00-\x1f]/u.test(s);
const validModel = m => valid(m?.provider) && !m.provider.includes('/') && valid(m.id);
const levels = new Set(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);

// Manual grants share a lifetime counter. A saved automatic grant also has
// a human-input window. A worker's task label never starts a new window.
export function requestBudget(limits, previous, automatic) {
  const flag = limits.findIndex(arg => arg.startsWith('--'));
  let limit = automatic?.maxRequestsPerTask ?? null, used = 0, rounds = 0, wave;
  const byModel = new Map();
  if (flag !== -1) {
    requireWorker(!previous && limits[flag] === '--max-requests' && flag === limits.length - 2 && /^[1-9]\d*$/.test(limits.at(-1)) &&
      Number.isSafeInteger(Number(limits.at(-1))), 'Append --max-requests N to enable only. Use a positive integer.');
    limit = Number(limits.pop());
    limits.pop();
  }
  return previous ?? {
    automatic,
    get exhausted() { return limit !== null && used >= limit; },
    get rounds() { return rounds; },
    get chargedCouncilRoundOpen() { return wave?.charged === true; },
    newTask() {
      if (!automatic) return;
      used = rounds = 0;
      wave = undefined; // Per-model counters still apply across this grant.
    },
    freeSlots(pool, held = 0) {
      if (!automatic) return Infinity;
      let free = automatic.maxParallel - held;
      for (const slot of pool.values()) if (slot.active) free--;
      return Math.max(0, free);
    },
    blockers(pool, held) {
      if (!automatic) return {};
      return { parallel: !this.freeSlots(pool, held),
        council: !this.chargedCouncilRoundOpen && rounds >= automatic.maxCouncilRounds };
    },
    check(role, pool, held) {
      const blocked = this.blockers(pool, held);
      requireWorker(!blocked.parallel, 'Automatic review parallel limit reached.');
      requireWorker(role !== 'council' || !blocked.council, 'Council round limit reached for this task.');
    },
    // Parallel seats claimed before the first result share a round. A later
    // result-dependent seat starts another. Charge only at the network boundary.
    claim(role) {
      if (automatic && role === 'council') return wave ??= { charged: false };
    },
    finish(seat) { if (seat && wave === seat) wave = undefined; },
    snapshot() { return { limit, used, remaining: limit === null ? null : limit - used }; },
    usedFor(model) { return byModel.get(model) ?? 0; },
    consume(model, cap = null, seat) {
      const count = this.usedFor(model);
      if (this.exhausted || (cap !== null && count >= cap)) return false;
      if (seat && !seat.charged) {
        requireWorker(rounds < automatic.maxCouncilRounds, 'Council round limit reached for this task.');
        seat.charged = true;
        rounds++;
      }
      if (model) byModel.set(model, count + 1);
      used++;
      return true;
    },
  };
}

const subsetRequired = 'Select an explicit subset in /scoped-models; empty or all is not a worker grant.';
function snapshot(ctx) {
  const scope = ctx.scopedModels;
  requireWorker(Array.isArray(scope) && scope.length, subsetRequired);
  const entries = new Map();
  for (const item of scope) {
    const m = item?.model;
    requireWorker(validModel(m) &&
      (item.thinkingLevel === undefined || levels.has(item.thinkingLevel)) && !entries.has(keyOf(m)), 'Invalid or ambiguous Pi scope.');
    entries.set(keyOf(m), item);
  }
  // Startup patterns can expand to every model without being normalized to [] by the TUI.
  // Compare keys before filtering to supported reviewers, and use this same snapshot for routing.
  const available = ctx.modelRegistry?.getAvailable?.();
  requireWorker(Array.isArray(available), 'Cannot verify the available Pi catalog.');
  requireWorker(available.length, 'No models are available. Check provider setup in Pi.');
  const selected = [];
  for (const model of available) {
    requireWorker(validModel(model), 'Invalid Pi catalog entry.');
    if (entries.has(keyOf(model))) selected.push(model);
  }
  requireWorker(selected.length && selected.length < available.length, subsetRequired);
  // Only scoped routes need provider and effort checks. Keep duplicates for catalog rejection.
  return { scope, entries, available: selected };
}

export function capture(ctx, catalog, limits = []) {
  const [task, model, thinking] = limits;
  requireWorker(limits.length <= 3 && (task === undefined || id.test(task)),
    'Use enable [task [provider/id [effort]]].');
  const { scope, entries, available } = snapshot(ctx);
  const choices = catalog(ctx, available).flatMap(route => {
    const item = entries.get(route.key);
    if (!item || (model && route.key !== model) || !sameRoute(item.model, route.model)) return [];
    const efforts = route.efforts.filter(e => (!thinking || thinking === e) &&
      (item.thinkingLevel === undefined || item.thinkingLevel === e));
    return efforts.length ? [{ ...route, efforts, entry: item, selectedModel: item.model, pin: item.thinkingLevel }] : [];
  });
  requireWorker(choices.length, 'No supported exact model and effort in live Pi scope.');
  const root = ctx.sessionManager.getSessionId();
  requireWorker(valid(root) && ctx.cwd && ctx.modelRegistry, 'Missing root session identity.');
  return { scope, choices, catalog, task, model, thinking, owner: ctx.sessionManager, root, registry: ctx.modelRegistry, cwd: ctx.cwd };
}

export function liveChoices(grant, ctx, catalog = grant?.catalog) {
  requireWorker(grant && grant.owner === ctx.sessionManager && grant.registry === ctx.modelRegistry &&
    grant.root === ctx.sessionManager.getSessionId() && grant.cwd === ctx.cwd, 'Worker grant is not for this root.');
  const { entries, available } = snapshot(ctx);
  const routes = catalog(ctx, available);
  // Pi rebuilds every selection wrapper on a catalog refresh, even without edits.
  // A replacement must point to the exact live registry object, not a lookalike.
  // Filter the remaining grant, never the original selection: observed loss is sticky.
  grant.choices = grant.choices.filter(c => {
    const current = entries.get(c.key);
    if (!current || current.thinkingLevel !== c.pin) return false;
    const m = current.model;
    if (!sameRoute(m, c.model)) return false;
    return (current === c.entry && m === c.selectedModel) ||
      (available.includes(m) && ctx.modelRegistry.find?.(m.provider, m.id) === m);
  });
  return grant.choices.flatMap(c => {
    const now = routes.find(r => r.key === c.key);
    const efforts = c.efforts.filter(e => now?.efforts.includes(e));
    return efforts.length ? [{ ...c, efforts }] : [];
  });
}

export function authorized(choices, request, task) {
  requireWorker(task === undefined || task === request.task, 'Task outside the current grant.');
  const route = choices.find(c => c.key === request.model);
  requireWorker(route?.efforts.includes(request.thinking), 'Model or effort no longer authorized. Check /intent-workers status.');
  const role = request.role === undefined ? 'worker' : request.role;
  requireWorker(route.access?.roles?.includes(role), 'Model not authorized for this role. Check /model-roles.');
  return route;
}

// Wire generation tokens and JavaScript string lengths have different units.
export const WORKER_LIMITS = Object.freeze({
  promptUtf16: 32000, maxGenerationTokens: 4096, replyBodyUtf16: 4000,
});

export const identifier = '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$';
const id = new RegExp(identifier);
export function checkAssignment(args, worker) {
  for (const field of ['worker', 'boundary', 'operation', 'task', 'revision']) {
    requireWorker(typeof args[field] === 'string' && id.test(args[field]), `Invalid ${field}.`);
  }
  requireWorker(visibleText(args.prompt) && args.prompt.isWellFormed() && args.prompt.length <= WORKER_LIMITS.promptUtf16,
    'Expected a bounded text assignment.');
  requireWorker(!worker?.active && !worker?.uncertain && !worker?.retiring, 'Worker busy or quarantined. Reconcile first.');
  if (!worker) {
    requireWorker(args.replyTo === undefined, 'Conversation no longer exists.');
    return;
  }
  requireWorker((worker.role ?? 'worker') === 'worker' && (args.role ?? 'worker') === 'worker',
    'Independent reviews cannot be resumed or converted to workers.');
  requireWorker(worker.boundary === args.boundary, 'Use a fresh conversation for a different disclosure boundary.');
  requireWorker(worker.model === args.model && worker.thinking === args.thinking, 'Start fresh for a different model or effort.');
  requireWorker(worker.last && args.replyTo === worker.last.run, 'A continuation must name the latest run.');
  // The host verifies delivery of a ready reply against its private receipt.
  if (worker.last.status !== 'READY_FOR_REVIEW')
    requireWorker(['QUESTION', 'BLOCKED'].includes(worker.last.status) && worker.last.task === args.task,
      'Resolve the outstanding question or retire the worker first.');
}

export const REPLY_BODY_LIMIT = WORKER_LIMITS.replyBodyUtf16;

// Only parse verified, nonempty replies. A worker cannot declare completion.
export function outcome(text) {
  const match = /^(QUESTION|BLOCKED|READY_FOR_REVIEW)\s*:\s*([\s\S]+)$/u.exec(text.trim());
  // JSON can carry lone surrogates. Never let a lossy reply unlock a dependent review.
  if (!match || !visibleText(match[2]) || !match[2].isWellFormed()) return { status: 'BLOCKED', replyIssue: 'invalid_format',
    text: 'Unexpected worker response format. Review before continuing.' };

  const [, status, body] = match;
  if (body.length <= REPLY_BODY_LIMIT) return { status, text: body };
  // If the last available unit starts a surrogate pair, leave both units out.
  const splitPair = body.codePointAt(REPLY_BODY_LIMIT - 1) > 0xffff;
  return { status: 'BLOCKED', replyIssue: 'truncated',
    text: body.slice(0, splitPair ? REPLY_BODY_LIMIT - 1 : REPLY_BODY_LIMIT) };
}
