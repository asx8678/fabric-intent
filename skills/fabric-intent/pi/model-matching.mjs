// Pure minimum-cost bipartite matching. A model with spare capacity contributes
// several columns, never more than the number of jobs. Absence is not a high
// cost: a forbidden edge must remain impossible however good the alternatives.
const tierCost = { local: 0, included: 0, economy: 1, standard: 2, premium: 3 };

function cost(job, route, copy, diversify) {
  const p = route.preferences ?? {};
  const quality = p.verified ? Math.round(100 * (1 - p.passed / p.verified)) : 50;
  const latency = p.latencyMs == null ? 50 : Math.min(100, Math.round(p.latencyMs / 100));
  const strength = job.prefer && !p.strengths?.includes(job.prefer) ? 300 : 0;
  const escalation = job.escalateFrom ? 100 - (p.escalationPriority ?? 0) : 0;
  return (diversify ? (copy + (route.priorUses ?? 0)) * 10000 : 0) + (tierCost[route.tier] ?? 2) * 200 +
    strength + quality + latency + escalation;
}

// Shortest augmenting path (rectangular Hungarian algorithm). Ties follow
// stable job and model order. Returns a complete assignment or null, never a
// best-effort prefix. The caller has already checked grant and task eligibility.
export function matchModels(jobs, routes, eligible, { distinctModels = false, diversify = false } = {}) {
  if (!jobs.length) return [];
  const columns = [null];
  const seen = new Set();
  for (const route of [...routes].sort((a,b) => a.model < b.model ? -1 : a.model > b.model ? 1 : 0)) {
    if (seen.has(route.model)) throw Error('Duplicate candidate model');
    seen.add(route.model);
    const cap = Math.min(jobs.length, route.remaining ?? jobs.length, distinctModels ? 1 : jobs.length);
    for (let copy = 0; copy < cap; copy++) columns.push({ route, copy });
  }
  if (columns.length <= jobs.length) return null;
  const matrix = jobs.map(job => columns.map(col => col && eligible(job, col.route)
    ? cost(job, col.route, col.copy, diversify) : Infinity));
  const width = columns.length;
  const u = new Array(jobs.length + 1).fill(0), v = new Array(width).fill(0);
  const owner = new Array(width).fill(0), via = new Array(width);
  for (let i = 1; i <= jobs.length; i++) {
    owner[0] = i;
    const dist = new Array(width).fill(Infinity), used = new Set();
    let j = 0;
    do {
      used.add(j);
      const row = owner[j];
      let next = 0, delta = Infinity;
      for (let k = 1; k < width; k++) {
        if (used.has(k)) continue;
        const d = matrix[row - 1][k] - u[row] - v[k];
        if (d < dist[k]) { dist[k] = d; via[k] = j; }
        if (dist[k] < delta) { delta = dist[k]; next = k; }
      }
      if (!Number.isFinite(delta)) return null;
      for (let k = 0; k < width; k++) {
        if (used.has(k)) { u[owner[k]] += delta; v[k] -= delta; }
        else dist[k] -= delta;
      }
      j = next;
    } while (owner[j]);
    do { owner[j] = owner[via[j]]; j = via[j]; } while (j);
  }
  const result = new Array(jobs.length);
  for (let k = 1; k < width; k++) if (owner[k]) result[owner[k] - 1] = columns[k].route;
  return result;
}
