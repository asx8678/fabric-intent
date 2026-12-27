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

const approved = (grant, model) => grant.choices.some(c => c.key === model);

export const superseded = Object.freeze({ status: 'BLOCKED', stale: true, replyIssue: 'superseded',
  text: 'Review no longer current. Recheck the input and worker scope before continuing.' });

// Pi may await tool_result hooks after the provider returns. Keep the accounting
// receipt, but never cache a successful check across that delivery boundary.
export function assignmentResult(row, current) {
  let withdrawn = false;
  function read() {
    if (!withdrawn && !current()) withdrawn = true;
    return withdrawn ? superseded : row;
  }
  const result = {
    ...row,
    get status() { return read().status; },
    get replyIssue() { return read().replyIssue; },
    get stale() { return read().stale; },
    get text() { return read().text; },
  };
  // One live check per JSON snapshot, not one per field. Never reuse that
  // snapshot for a later read, even if a tool_result hook serialized it first.
  return Object.defineProperty(result, 'toJSON', { value: () => ({ ...row, ...read() }) });
}

// Main retains stop and retirement handles after deselection, never provider receipts.
export function workerStatus(worker, slot, human, grant) {
  const { model, boundary, thinking, active, last } = slot;
  const { run, operation, task, revision, status } = active ?? last;
  const receipt = active ? { task, revision, status: 'RUNNING' }
    : human || approved(grant, model) ? structuredClone(last) : { status };
  return { worker, boundary, model, thinking, ...(slot.role && { role: slot.role }), run, operation, ...receipt,
    ...(slot.uncertain ? { status: 'RECONCILE' } : {}) };
}

// Focus is a projection, not retirement. Filter before cloning receipts. Keep
// current or explicitly requested names, all running jobs and diagnostics.
export function statusRows(grant, human, focus) {
  const names = focus && new Set(focus);
  const rows = [];
  for (const [worker, slot] of grant.pool) {
    const last = slot.last;
    if (names && !names.has(worker) && !slot.active && !slot.uncertain && !slot.retiring &&
        last?.inputId && last.inputId !== grant.inputId && last.status === 'READY_FOR_REVIEW') continue;
    rows.push(workerStatus(worker, slot, human, grant));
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
        .filter(row => human || ((!grant.task || grant.task === row.task) && approved(grant, row.model)))
        .map(({ task, ...receipt }) => structuredClone(receipt));
      const requestBudget = journal?.budget.snapshot();
      return { reconciliation, ...(human && requestBudget?.limit ? { requestBudget } : {}) };
    },
  };
}
