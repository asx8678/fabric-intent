import { visibleText } from './text.mjs';

export const windowMs = 60_000;
const perLookupMs = 30_000;

// Fail closed on missing evidence. A file listing, an image caption, or a
// continuation notice for an otherwise blank page is not a text source.
function hasSource(result) {
  const parts = result?.content;
  if (!Array.isArray(parts) || parts.length !== 1 || parts[0]?.type !== 'text' ||
      typeof parts[0].text !== 'string') return false;
  // Pi can return an image-processing diagnostic as a text-only success.
  if (/^Read image file .* \[image\//.test(parts[0].text)) return false;
  const truncated = result.details?.truncation;
  if (truncated?.firstLineExceedsLimit || result.details?.imageUnsupportedByModel) return false;
  const value = truncated?.content ?? parts[0].text;
  return typeof value === 'string' && parts[0].text.startsWith(value) && visibleText(value.replace(/\n\n\[\d+ more lines? in file\. Use offset=\d+ to continue\.\]$/, ''));
}

// One ledger per foreground rewrite. Store IDs and outcomes, not paths, queries
// or source material. There are at most eight entries, including finished ones.
export function research(limit, now = () => performance.now()) {
  const roots = new Map(), attempts = [];
  // Some providers restart call IDs on each turn. Only retire terminal IDs.
  // An unfinished call stays blocked, including any delayed child events.
  function nextTurn() {
    for (const [id, row] of roots) {
      if (row.outcome === 'active') row.expired = true;
      else roots.delete(id);
    }
  }
  let deadline, limited = false;
  function admit(id, tool, input) {
    const wanted = input.timeout_ms === undefined ? perLookupMs : input.timeout_ms;
    if (!Number.isInteger(wanted) || wanted < 1) return 'Use a positive whole number of milliseconds for the lookup timeout.';
    if (!id || roots.has(id)) return 'Expected a new lookup ID.';
    const at = now();
    const left = deadline === undefined ? windowMs : Math.floor(deadline - at);
    if (attempts.length >= limit || left < 1) {
      limited = true;
      return 'Research limit reached. Stop lookups and use only the available evidence.';
    }
    // Reserve synchronously, before another tool can race this attempt. No refunds.
    input.timeout_ms = Math.min(perLookupMs, wanted, left);
    deadline ??= at + windowMs;
    const row = { tool, expiresAt: at + input.timeout_ms, outcome: 'active' };
    attempts.push(row);
    roots.set(id, row);
  }
  function child({ parentToolCallId, toolCallId, toolName }) {
    const root = roots.get(parentToolCallId);
    if (!root || root.expired || root.outcome !== 'active' || !toolCallId || root.child || root.tool !== toolName) return false;
    // A delayed child must not start after its parent's shorter timeout.
    const at = now();
    if (at >= deadline) { limited = true; return false; }
    if (at >= root.expiresAt) return false;
    root.child = toolCallId;
    return true;
  }
  function finish(event) {
    const { parentToolCallId, toolCallId, toolName, isError } = event;
    const row = roots.get(parentToolCallId ?? toolCallId);
    if (!row || row.expired || row.outcome !== 'active') return false;
    if (parentToolCallId !== undefined) {
      if (!row.child || row.child !== toolCallId || row.tool !== toolName || row.inner) return false;
      row.inner = isError === true ? 'failed' : isError === false ? 'completed' : 'unknown';
      row.source = row.tool === 'read' && row.inner === 'completed' && hasSource(event.result);
      return false;
    }
    if (toolName !== undefined && toolName !== 'fabric_exec') return false;
    row.outcome = isError === true || row.inner === 'failed' ? 'failed'
      : toolName === 'fabric_exec' && isError === false && row.inner === 'completed' ? 'completed' : 'unknown';
    return true;
  }
  function snapshot() {
    const counts = { limit, used: attempts.length, active: 0, completed: 0, failed: 0, unknown: 0, source: false, limited };
    for (const row of attempts) {
      counts[row.outcome]++;
      if (row.outcome === 'completed' && row.source) counts.source = true;
    }
    return counts;
  }
  return { admit, child, finish, snapshot, nextTurn };
}
