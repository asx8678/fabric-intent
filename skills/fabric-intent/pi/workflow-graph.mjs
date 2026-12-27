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
  // Kahn's algorithm with original-position priority at *each* selection.
  // At most 15 jobs; scanning is simpler than maintaining a sorted queue.
  const jobsInOrder = [...byId.values()];
  const done = new Set(), order = [];
  while (order.length < byId.size) {
    const job = jobsInOrder.find(j => !done.has(j.id) && j.dependsOn.every(id => done.has(id)));
    requireWorker(job, 'Unknown or cyclic prerequisite.');
    job.dependsOn = jobsInOrder.filter(j => job.dependsOn.includes(j.id)).map(j => j.id);
    done.add(job.id);
    order.push(job);
  }
  for (const job of [...order].reverse()) if (job.required)
    for (const parent of job.dependsOn) byId.get(parent).required = true;
  return order;
}
