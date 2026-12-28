import { identifier, requireWorker } from './worker-policy.mjs';
import { workflowGraph } from './workflow-graph.mjs';
import { matchModels } from './model-matching.mjs';
import { validPreferences } from './route-diagnostics.mjs';

const token = new RegExp(identifier);
const text = { type: 'string', pattern: identifier };
const flag = { type: 'boolean' };
const count = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
const digest = { type: 'string', pattern: '^[a-f0-9]{64}$' };
const jobSchema = { type: 'object', additionalProperties: false, required: ['id', 'thinking'], properties: {
  id: text, thinking: text, role: { type: 'string', enum: ['secondOpinion', 'worker', 'council'] },
  models: { type: 'array', minItems: 1, maxItems: 64, uniqueItems: true, items: { type: 'string', maxLength: 256 } },
  dependsOn: { type: 'array', maxItems: 14, uniqueItems: true, items: text }, required: flag, cancelled: flag,
  run: text, briefHash: digest, escalateFrom: text, minTokens: count, minContext: count, capability: text, prefer: text,
} };
export const planSchema = { type: 'object', additionalProperties: false,
  required: ['grant', 'inputId', 'task', 'revision', 'boundary', 'allowance', 'jobs'], properties: {
    grant: text, inputId: text, task: text, revision: text, boundary: text,
    allowance: { ...count, minimum: 0 }, maxParallel: count, distinctModels: flag, diversify: flag,
    jobs: { type: 'array', minItems: 1, maxItems: 15, items: jobSchema },
    preferences: { type: 'array', maxItems: 64, items: { type: 'object', additionalProperties: false,
      required: ['model'], properties: { model: { type: 'string', maxLength: 256 },
        strengths: { type: 'array', maxItems: 32, items: text }, latencyMs: { ...count, minimum: 0 },
        verified: { ...count, minimum: 0 }, passed: { ...count, minimum: 0 },
        escalationPriority: { type: 'integer', minimum: 0, maximum: 100 } } } },
  } };

// A direct seat uses a model even though it can never be a dependency.
// Bind occupancy to the original job and scope, not a caller-supplied run.
function sameSeat(request, job, row) {
  return row?.operation === job.id && row.worker === job.id && row.role === job.role &&
    ['task', 'revision', 'boundary'].every(k => row[k] === request[k]);
}

function verified(request, job, row) {
  return sameSeat(request, job, row) && row.role === 'secondOpinion' && row.inputId === request.inputId &&
    row.status === 'READY_FOR_REVIEW' && !row.deliveryPending && !row.stale && !row.replyIssue && !row.truncated &&
    row.run === job.run && row.thinking === job.thinking && (!job.models || job.models.includes(row.model)) &&
    (!job.briefHash || row.briefHash === job.briefHash);
}

function validateRequest(request, live) {
  requireWorker(request && Object.keys(request).every(k => Object.hasOwn(planSchema.properties,k)) &&
    ['grant','inputId','task','revision','boundary'].every(k => typeof request[k] === 'string' && token.test(request[k])) &&
    Number.isSafeInteger(request.allowance) && request.allowance >= 0 &&
    (request.maxParallel === undefined || (Number.isSafeInteger(request.maxParallel) && request.maxParallel > 0)) &&
    ['distinctModels','diversify'].every(k => request[k] === undefined || typeof request[k] === 'boolean'), 'Invalid plan scope or limits.');
  requireWorker(live.enabled && live.roleProfile && live.reviewAuthorization && live.capacity && live.grant === request.grant &&
    live.inputId === request.inputId && (!live.task || live.task === request.task), 'Recheck automatic grant, input and task.');
  const graph = workflowGraph(request.jobs);
  const hints = new Map();
  requireWorker(request.preferences === undefined || (Array.isArray(request.preferences) && request.preferences.length <= 64), 'Invalid preferences.');
  for (const hint of request.preferences ?? []) {
    requireWorker(hint && typeof hint === 'object' && !Array.isArray(hint), 'Invalid model preferences.');
    const {model, ...p} = hint;
    requireWorker(typeof model === 'string' && model.length <= 256 && model.includes('/') && !hints.has(model) && validPreferences(p), 'Invalid model preferences.');
    hints.set(model, p);
  }
  return { ...graph, hints };
}

function candidateRoutes(request, live, used, hints) {
  const capacity = new Map(live.capacity.models.map(m => [m.model, m.remaining]));
  return live.routes.filter(r => !request.distinctModels || !used.has(r.model)).map(r => ({
    ...r,
    // Request preferences can affect ranking only. Capability requirements
    // must come from the host's profile, never a caller's proposed strengths.
    capabilities: r.preferences?.strengths,
    preferences: { ...r.preferences, ...hints.get(r.model) },
    priorUses: used.get(r.model) ?? 0,
    // Temporary holds can disappear before a worker requests a summary.
    // Only charged attempts reduce its worst-case spend on this route.
    spendLimit: Math.min(live.requestBudget.remaining, r.remaining ?? Infinity),
    remaining: Math.min(r.remaining ?? Infinity, capacity.get(r.model) ?? 0),
  }));
}

function supports(job, route, parents, canEscalate) {
  const reason = route.blocked?.[job.role];
  if (!route.roles.includes(job.role) || !route.efforts.includes(job.thinking) ||
      (job.models && !job.models.includes(route.model)) || (reason && reason !== 'parallel_limit')) return false;
  if ((job.minTokens && !(route.maxTokens >= job.minTokens)) ||
      (job.minContext && !(route.contextWindow >= job.minContext))) return false;
  // Only reserved automatic opinions can form checkpoint edges. Escalations
  // are separate consultations on an explicitly identified unresolved issue.
  if (!job.escalateFrom) return route.activation === 'auto';
  return route.activation === 'escalation' && !parents.has(job.id) && !job.dependsOn.length && canEscalate(job, route);
}

// Pick only the seats that cannot wait for a later round. Try them in job
// order, rematching the whole group so pins and model caps still apply.
function joinRound(seats, count, assign, start = 0, now = []) {
  if (now.length === count) return assign(now);
  for (let i = start; i <= seats.length - (count - now.length); i++) {
    const match = joinRound(seats, count, assign, i + 1, [...now, seats[i]]);
    if (match) return match;
  }
  return null;
}

// Pure proposal over a single trusted host snapshot. No discovery, approvals,
// budget mutations or dispatch. Recompute after each wave; never retry an ID.
export function planWorkflow(request, live, canEscalate = () => false) {
  const { jobs, remaining, hints } = validateRequest(request, live);
  const rows = new Map(), occupied = new Map(live.workers.map(w => [w.worker, w]));
  const parents = new Set(jobs.flatMap(j => j.dependsOn));
  const used = new Map();
  const width = Math.min(request.maxParallel ?? Infinity, live.reviewAuthorization.maxParallel);
  const free = Math.min(width, live.capacity.freeSlots);
  const allowance = Math.min(request.allowance, live.capacity.remaining, live.requestBudget.remaining);
  const describe = (j, state, details = {}) => rows.set(j.id, {
    id: j.id, required: j.required, state,
    ...(j.dependsOn.length && { dependsOn: [...j.dependsOn] }), ...details,
  });
  const block = (j, reason) => describe(j, j.required ? 'blocked' : 'skipped', { reason });
  for (const job of jobs) {
    const entry = occupied.get(job.id);
    // The host supplies this input's held and spent seats. Old pool entries can
    // still block name reuse, but cannot reintroduce occupancy after reset.
    const seat = live.usedSeats ? live.usedSeats.get(job.id) : entry;
    if (sameSeat(request, job, seat)) {
      requireWorker(!request.distinctModels || !used.has(seat.model), 'Repeated workflow model.');
      used.set(seat.model, (used.get(seat.model) ?? 0) + 1);
    }
    if (job.cancelled) block(job, 'cancelled');
    else if (job.run) {
      if (!verified(request, job, entry) || job.escalateFrom ||
          !job.dependsOn.every(id => rows.get(id)?.state === 'verified') ||
          (live.validCheckpoint && !live.validCheckpoint(job, rows))) block(job, 'invalid_checkpoint');
      else describe(job, 'verified', { model: entry.model, thinking: entry.thinking, run: entry.run, ...(entry.briefHash && { briefHash: entry.briefHash }) });
    } else if (entry || live.unavailableIds?.includes(job.id)) block(job, 'reconcile_id');
  }
  const routes = candidateRoutes(request, live, used, hints);
  const candidates = new Map();
  for (const job of remaining(rows)) {
    if (job.dependsOn.some(id => ['blocked','skipped'].includes(rows.get(id)?.state))) block(job, 'prerequisite');
    else if (job.role !== 'secondOpinion' && (job.dependsOn.length || parents.has(job.id))) block(job, 'not_checkpointable');
    else if (job.role === 'worker' && jobs.length !== 1) block(job, 'summary_budget');
    else {
      const supported = routes.filter(r => supports(job, r, parents, canEscalate));
      const affordable = job.role === 'worker' ? supported.filter(r => r.spendLimit <= request.allowance) : supported;
      const eligible = job.capability ? affordable.filter(r => r.capabilities?.includes(job.capability)) : affordable;
      if (!supported.length) block(job, 'no_eligible_route');
      else if (!affordable.length) block(job, 'summary_budget');
      else if (!eligible.length) block(job, 'missing_capability');
      else candidates.set(job, new Set(eligible));
    }
  }
  const pending = [...candidates.keys()];
  const { maxCouncilRounds, councilRoundsUsed } = live.reviewAuthorization;
  // An open, already charged round can take only its currently free slots.
  // Starting a fresh or as yet uncharged round uses one of the rounds left.
  const rounds = Math.max(0, maxCouncilRounds - councilRoundsUsed);
  const joining = live.capacity.chargedCouncilRoundOpen === true;
  const councilCapacity = rounds * width + (joining ? free : 0);
  const laterRounds = joining ? rounds : Math.max(0, rounds - 1);
  const selected = pending.filter(j => j.required);
  const requiredCouncil = selected.filter(j => j.role === 'council');
  const mustJoin = joining ? Math.max(0, requiredCouncil.length - rounds * width) : 0;
  // A new delivery on the cited model supersedes its earlier run. The host
  // retains the confirmed citation even after a continuation asks a question.
  const sources = live.escalationSources ?? new Map(live.workers.map(w => [w.run, w.model]));
  const protectedModels = new Set(selected.filter(j => j.escalateFrom).map(j => sources.get(j.escalateFrom)));
  const safe = r => !protectedModels.has(r.model);
  const readyNow = job => job.dependsOn.every(id => rows.get(id)?.state === 'verified');
  // The required jobs stay at the front of every trial matching. One safe
  // ordinary job is enough for progress; Council must fit this round too.
  const immediate = selected.filter(readyNow);
  const ordinary = immediate.filter(j => j.role !== 'council');
  const councilNow = immediate.filter(j => j.role === 'council');
  const needed = Math.max(1, requiredCouncil.length - laterRounds * width);
  function canStart(match) {
    const usable = j => safe(match[selected.indexOf(j)]);
    return (!mustJoin && ordinary.some(usable)) || (needed <= free && councilNow.filter(usable).length >= needed);
  }
  function solve(group) {
    if (group.length > allowance) return null;
    const council = group.filter(j => j.role === 'council');
    if (council.length > councilCapacity) return null;
    const assign = now => matchModels(group, routes, (job, route) =>
      candidates.get(job).has(route) && (!now.includes(job) || safe(route)), request);
    if (mustJoin && protectedModels.size) {
      // On the last round even optional seats must be safe or be skipped.
      return rounds ? joinRound(requiredCouncil, mustJoin, assign) : assign(council);
    }
    const best = assign([]);
    if (!best || !free || !protectedModels.size || canStart(best)) return best;
    // A cheap cross-assignment can strand every citation. Constrain only
    // the next seat(s), rematching the entire group under the original caps.
    return joinRound(ordinary, 1, assign) ??
      (needed <= free ? joinRound(councilNow, needed, assign) : null) ?? best;
  }
  let match = solve(selected);
  if (!match) for (const job of pending) block(job, 'required_group_does_not_fit');
  else {
    const preserveStart = free > 0 && protectedModels.size > 0 && canStart(match);
    for (const job of pending.filter(j => !j.required)) {
      if (job.dependsOn.some(id => rows.get(id)?.state === 'skipped')) { block(job, 'prerequisite'); continue; }
      const trial = solve([...selected, job]);
      if (!trial || (preserveStart && !canStart(trial))) block(job, 'optional_limit');
      else { selected.push(job); match = trial; }
    }
    for (const [i, job] of selected.entries()) {
      const r = match[i], ready = readyNow(job);
      const requires = ready ? job.dependsOn.map(id => {
        const { run, model, thinking, briefHash } = rows.get(id);
        return { worker: id, operation: id, run, model, thinking, ...(briefHash && { briefHash }) };
      }) : [];
      describe(job, ready ? 'ready' : 'waiting', { role: job.role, model: r.model, thinking: job.thinking,
        mode: job.role === 'secondOpinion' && !job.escalateFrom ? 'reserve' : 'direct',
        ...(job.escalateFrom && { escalateFrom: job.escalateFrom }), ...(requires.length && { requires }) });
    }
  }
  const assignments = jobs.map(j => rows.get(j.id));
  const ready = selected.map(j => rows.get(j.id)).filter(r => r.state === 'ready');
  // Starting even one Council seat can close a round. Defer that role if
  // the free slots now plus all later waves cannot cover the required seats.
  // Optional seats never delay a required one; unrelated roles can still run.
  const available = ready.filter(safe);
  const council = available.filter(r => r.role === 'council');
  const seats = Math.min(free, council.filter(r => r.required).length);
  const deferCouncil = requiredCouncil.length > seats + laterRounds * width;
  const wave = mustJoin ? council : deferCouncil ? available.filter(r => r.role !== 'council') : available;
  // Never mix a direct consultation with an all-reserved wave.
  const next = wave.filter(r => r.mode === wave[0].mode && r.role === wave[0].role).slice(0, free).map(r => r.id);
  const status = assignments.some(r => r.state === 'blocked') ? 'HOLD' : next.length ? 'READY'
    : ready.length ? 'BUSY' : 'COMPLETE';
  const { grant, inputId, task, revision, boundary } = request;
  return { status, grant, inputId, task, revision, boundary, assignments, next };
}
