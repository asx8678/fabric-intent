import { keyOf, sameRoute, WORKER_LIMITS } from './worker-policy.mjs';

const fields = new Set(['strengths','latencyMs','verified','passed','escalationPriority']);
export function validPreferences(p) {
  if (p === undefined) return true;
  const count = n => Number.isSafeInteger(n) && n >= 0;
  return p && typeof p === 'object' && !Array.isArray(p) && Object.keys(p).every(k => fields.has(k)) &&
    (p.strengths === undefined || (Array.isArray(p.strengths) && p.strengths.length <= 32 &&
      p.strengths.every(x => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(x)))) &&
    (p.latencyMs === undefined || count(p.latencyMs)) &&
    (p.escalationPriority === undefined || (count(p.escalationPriority) && p.escalationPriority <= 100)) &&
    ((p.verified === undefined && p.passed === undefined) || (count(p.verified) && count(p.passed) && p.passed <= p.verified));
}

// Human-only report. Do not probe out-of-scope providers, reveal endpoints,
// return credentials, or use this diagnostic catalog to expand a grant.
export function explainRoutes(ctx, policy, grant, routes, catalog) {
  const selected = new Map(ctx.scopedModels.map(s => [keyOf(s.model), s]));
  const reasons = new Map(), review = new Set();
  for (const row of policy.models) {
    const { model, activation, roles } = row;
    let reason;
    if (activation === 'disabled') reason = 'disabled';
    else if (!roles.some(r => ['secondOpinion','council'].includes(r) || (r === 'worker' && activation !== 'escalation'))) reason = 'no_review_role';
    else if (activation === 'explicit' && !(grant?.task && grant.model === model)) reason = 'explicit_only';
    else if (grant?.model && model !== grant.model) reason = 'grant_restricted';
    else if (!selected.has(model)) reason = 'not_scoped';
    if (reason) reasons.set(model, reason);
    else review.add(model);
  }
  const available = ctx.modelRegistry.getAvailable();
  const candidates = available.filter(m => review.has(keyOf(m)));
  if (selected.size !== ctx.scopedModels.length || (available.length > 0 && available.every(m => selected.has(keyOf(m))))) {
    for (const key of review) reasons.set(key,'explicit_subset_required');
    candidates.length = 0;
  }
  const exact = catalog(ctx, candidates, reasons);
  return policy.models.map(row => {
    const { model } = row, active = routes.find(r => r.model === model);
    if (active) return { model, roles: active.roles, efforts: active.efforts, blocked: active.blocked };
    const route = exact.find(r => r.key === model), pin = selected.get(model)?.thinkingLevel;
    let reason = reasons.get(model);
    if (!reason && !route) reason = 'not_available';
    if (!reason && !sameRoute(selected.get(model).model,route.model)) reason = 'scope_mismatch';
    if (!reason && !route.efforts.some(e => (!pin || pin === e) && (!grant?.thinking || grant.thinking === e) &&
        (row.thinking === 'auto' || row.thinking === e))) reason = 'effort_mismatch';
    const maxTokens = route && Math.min(row.maxTokens, route.model.maxTokens, WORKER_LIMITS.maxGenerationTokens);
    if (!reason && !(Number.isSafeInteger(maxTokens) && maxTokens > 0)) reason = 'token_limit';
    if (!reason && !grant) reason = 'no_grant';
    if (!reason && !grant.choices.some(c => c.key === model)) reason = 'not_in_grant';
    if (!reason && (grant.budget.exhausted || (row.maxRequests !== null && grant.budget.usedFor(model) >= row.maxRequests))) reason = 'request_limit';
    return { model, reason: reason ?? 'unavailable' };
  });
}
