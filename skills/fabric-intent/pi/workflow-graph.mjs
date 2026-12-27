import { identifier, requireWorker } from './worker-policy.mjs';

const token = new RegExp(identifier);
const id = s => typeof s === 'string' && token.test(s);
const strings = (xs, valid) => Array.isArray(xs) && xs.length <= 64 && xs.every(valid) && new Set(xs).size === xs.length;
const positive = n => Number.isSafeInteger(n) && n > 0;
const jobFields = new Set(['id', 'thinking', 'role', 'models', 'dependsOn', 'required', 'run', 'cancelled',
  'escalateFrom', 'minTokens', 'minContext', 'capability', 'prefer']);

// Build a stable topological order without trusting input order. A dependency
// of a required review is required too, even when marked optional in isolation.
export function workflowGraph(jobs) {
  requireWorker(Array.isArray(jobs) && jobs.length > 0 && jobs.length <= 15, 'Expected 1–15 review jobs.');
  const byId = new Map();
  for (const raw of jobs) {
    requireWorker(id(raw?.id) && !byId.has(raw.id) && Object.keys(raw).every(k => jobFields.has(k)),
      'Invalid or duplicate job.');
    const job = { role: 'secondOpinion', required: true, dependsOn: [], ...raw };
    requireWorker(['secondOpinion', 'council', 'worker'].includes(job.role) && id(job.thinking) &&
      strings(job.dependsOn, id) && typeof job.required === 'boolean' &&
      (job.models === undefined || (strings(job.models, m => typeof m === 'string' && m.length <= 256 && m.includes('/')) && job.models.length)) &&
      ['run','escalateFrom','capability','prefer'].every(k => job[k] === undefined || id(job[k])) &&
      ['minContext','minTokens'].every(k => job[k] === undefined || positive(job[k])) &&
      (job.cancelled === undefined || typeof job.cancelled === 'boolean') && !(job.cancelled && job.run), 'Invalid job constraints.');
    byId.set(job.id, job);
  }
  const visiting = new Set(), done = new Set(), order = [];
  function visit(job) {
    requireWorker(job && !visiting.has(job.id), 'Unknown or cyclic prerequisite.');
    if (done.has(job.id)) return;
    visiting.add(job.id);
    for (const parent of job.dependsOn) visit(byId.get(parent));
    visiting.delete(job.id);
    done.add(job.id);
    order.push(job);
  }
  for (const job of byId.values()) visit(job);
  for (const job of [...order].reverse()) if (job.required)
    for (const parent of job.dependsOn) byId.get(parent).required = true;
  return order;
}
