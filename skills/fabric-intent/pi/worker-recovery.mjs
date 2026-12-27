import { requireWorker } from './worker-policy.mjs';

function total(rows) {
  if (!rows.length || rows.some(row => !row)) return null;
  return Object.fromEntries(Object.keys(rows[0]).map(key =>
    [key, rows.some(row => row[key] === null) ? null : rows.reduce((n, row) => n + row[key], 0)]));
}

// The position of each reading matches the actual transport attempt, including
// incomplete streams. Never turn a partial sum into a reported total.
export function accounting(turn) {
  const rows = turn.requests.map((_, i) => turn.requestUsage[i] ?? null);
  const summaries = rows.filter((_, i) => turn.requests[i].phase === 'summary');
  return {
    totalUsage: total(rows),
    receipt: {
      usage: rows[turn.requests.findIndex(r => r.phase === 'primary')] ?? null,
      ...(summaries.length ? { requestUsage: rows, summaryUsage: total(summaries) } : {}),
      ...(turn.summaryBlocked ? { summaryBlocked: true } : {}),
    },
  };
}

export const approved = (choices, model) => choices.some(c => c.key === model);

// Delivery belongs to an exact private run, not to the name of a worker.
// Do not retain answer bodies or expose a caller-writable acknowledgement.
const deliveries = new WeakMap();
export function delivered(last, root) {
  return deliveries.has(last) || root?.handoffs?.get(last)?.accepted() === true;
}

// Within a Fabric call the next wave can use its own successful handoffs.
// Other roots must wait for the final middleware verdict. Keep no payloads.
export function settleDeliveries(root) {
  for (const [last, handoff] of root.handoffs) {
    if (!last.stale && handoff.accepted()) deliveries.set(last, handoff.token);
  }
  root.handoffs.clear();
}

export function withdraw(last) {
  deliveries.delete(last);
  last.status = superseded.status;
  last.stale = true;
  last.replyIssue = superseded.replyIssue;
}

export const superseded = Object.freeze({ status: 'BLOCKED', stale: true, replyIssue: 'superseded',
  text: 'Review no longer current. Recheck the input and worker scope before continuing.' });

// A completed answer may still be recoverable after a failed handoff. Only
// a current body read can deliver it. Status, preflight and sizing cannot.
export function reviewReceipt({ last, boundary, model, thinking }, worker, grant, readText, access, recovering = false) {
  const receipt = structuredClone(last);
  const attempts = receipt.requests.map(({ phase }) => ({ phase }));
  const token = {};
  let withdrawn = last.stale;
  function read() {
    const { selected, current, inFlight, accepted, handoffs } = access ? access(result) : { selected: true, current: true };
    if (!current && !withdrawn) {
      withdrawn = true;
      // A hook can inspect a reply before the final serialization. A later
      // failed read must not undo a different delivery or legitimate history.
      if (inFlight && deliveries.get(last) === token) deliveries.delete(last);
    }
    return { reply: withdrawn ? superseded : last, selected, accepted, handoffs };
  }
  function view(source) {
    const row = {
      ...receipt, worker, boundary, model, thinking, grant,
      get status() { return source().reply.status; },
      get supersededForEscalation() { return source().reply.supersededForEscalation; },
      get replyIssue() { return source().reply.replyIssue; },
      get truncated() { return source().reply.replyIssue === 'truncated'; },
      get stale() { return source().reply.stale; },
      get text() {
        const { reply, accepted, handoffs } = source();
        if (recovering) requireWorker(!reply.stale, 'Review changed before delivery.');
        if (reply.stale) return superseded.text;
        const text = readText();
        if (reply.status === 'READY_FOR_REVIEW' && accepted?.() && !deliveries.has(last)) {
          // A redundant recovery cannot replace a valid handoff with a rejected one.
          if (!handoffs) deliveries.set(last, token);
          else if (!handoffs.get(last)?.accepted()) handoffs.set(last, { token, accepted: () => !withdrawn && accepted() });
        }
        return text;
      },
    };
    // Keep only the locally recorded attempts if the model leaves scope.
    for (const key of ['requests', 'usage', 'requestUsage', 'summaryUsage']) {
      if (!Object.hasOwn(receipt, key)) continue;
      const local = key === 'requests' ? attempts : undefined;
      Object.defineProperty(row, key, { enumerable: true, get: () => source().selected ? receipt[key] : local });
    }
    return row;
  }
  const result = view(read);
  if (!access) return result;
  // One live check per JSON snapshot, including for the provider fields.
  return Object.defineProperty(result, 'toJSON', { value() {
    const snapshot = read();
    return { ...view(() => snapshot) };
  } });
}

// Main retains stop and retirement handles after deselection, never provider receipts.
export function workerStatus(worker, slot, human, choices, root) {
  const { model, boundary, thinking, active, last } = slot;
  const { run, operation, task, revision, status } = active ?? last;
  const receipt = active ? { task, revision, status: 'RUNNING' }
    : human || approved(choices, model) ? structuredClone(last) : { status };
  if (!active && status === 'READY_FOR_REVIEW' && !delivered(last, root)) receipt.deliveryPending = true;
  return { worker, boundary, model, thinking, ...(slot.role && { role: slot.role }), run, operation, ...receipt,
    ...(slot.uncertain ? { status: 'RECONCILE' } : {}) };
}

// Pin the exact runs, not their eligibility. Read the original receipt again
// at delivery for withdrawal and supersession, never a replacement slot.last.
export function statusRows(grant, focus) {
  const names = focus && new Set(focus);
  const rows = [];
  for (const [worker, slot] of grant.pool) {
    const { model, boundary, thinking, role, last, active, uncertain } = slot;
    if (names && !names.has(worker) && !active && !uncertain && !slot.retiring &&
        last?.inputId && last.inputId !== grant.inputId && last.status === 'READY_FOR_REVIEW') continue;
    const running = active && { run: active.run, operation: active.operation, task: active.task, revision: active.revision };
    rows.push({ worker, model, boundary, thinking, role, last: active ? undefined : last, active: running, uncertain });
  }
  return rows;
}

// Operation IDs stay spent after timeout or revocation. Each grant receives a
// write-only recorder tied to its original root, even if shutdown finishes late.
export function createRecovery() {
  const operations = new Set();
  const journals = new WeakMap();
  function current(ctx) {
    if (ctx.mode !== 'tui' || !ctx.hasUI) return;
    const entry = journals.get(ctx.sessionManager);
    if (entry && entry.root === ctx.sessionManager.getSessionId() && entry.cwd === ctx.cwd) return entry;
  }
  return {
    spent(id) { return operations.has(id); },
    reserve(ids) {
      requireWorker(ids.every(id => !operations.has(id)), 'Unknown or duplicate operation. Reconcile before retrying.');
      for (const id of ids) operations.add(id);
    },
    bind(ctx, budget) {
      const records = current(ctx)?.records ?? new Map();
      journals.set(ctx.sessionManager, { root: ctx.sessionManager.getSessionId(), cwd: ctx.cwd, records, budget });
      return (model, turn) => {
        const { operation, run, task, requests, failure } = turn;
        const { receipt } = accounting(turn);
        records.set(operation, { task, operation, run, model, ...(turn.role && { role: turn.role }), status: 'RECONCILE', code: failure, requests,
          ...(receipt.usage || receipt.requestUsage || budget.snapshot().limit ? receipt : {}) });
      };
    },
    inspect(ctx, human, grant) {
      const journal = current(ctx);
      const reconciliation = [...(journal?.records.values() ?? [])]
        .filter(row => human || ((!grant.task || grant.task === row.task) && approved(grant.choices, row.model)))
        .map(({ task, ...receipt }) => structuredClone(receipt));
      const requestBudget = journal?.budget.snapshot();
      return { reconciliation, ...(human && requestBudget?.limit ? { requestBudget } : {}) };
    },
  };
}
