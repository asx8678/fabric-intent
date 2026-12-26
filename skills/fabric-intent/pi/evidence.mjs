import { hasText } from './text.mjs';
import { proofMatches, validProofs } from './gdp.mjs';

// The caller pins the expected contract. Evaluate only the declared observations.
export function indexChecks(c) {
  if (!c || ![c.operation, c.contract, c.revision].every(hasText) ||
      !["local", "shared"].includes(c.mode) || !Array.isArray(c.requirements) || !c.requirements.length ||
      !Array.isArray(c.checks)) return null;
  if (c.engineering !== undefined && typeof c.engineering !== "boolean") return null;
  if (c.engineering ? !validProofs(c.proofs) : c.proofs !== undefined) return null;
  const required = new Set(c.requirements), covered = new Set(), checks = new Map();
  if (required.size !== c.requirements.length) return null;
  // Full coverage by nonblank IDs also rules out blank and sparse requirements.
  for (let i = 0; i < c.checks.length; i++) {
    const check = c.checks[i];
    if (!hasText(check?.rid) || !required.has(check.rid) ||
        ![check.id, check.source, check.expected].every(hasText) ||
        check.source.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') === 'gdpwired' ||
        checks.has(check.id)) return null;
    covered.add(check.rid);
    checks.set(check.id, check);
  }
  return covered.size === required.size ? checks : null;
}

export function compareRows(c, checks, rows) {
  if (!Array.isArray(rows) || rows.length !== checks.size) return "HOLD";
  // The pin is fixed across resource calls, but each snapshot needs its own coverage.
  const seen = new Set(), refs = new Set();
  let verdict = "ACCEPT";
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], id = r?.id;
    const check = checks.get(id);
    if (!check || seen.has(id) || r.operation !== c.operation ||
        r.contract !== c.contract || r.revision !== c.revision ||
        r.rid !== check.rid || r.source !== check.source || !hasText(r.ref) || refs.has(r.ref) ||
        r.status !== "observed" || !hasText(r.actual)) return "HOLD";
    seen.add(id);
    refs.add(r.ref);
    if (r.actual !== check.expected) verdict = "REVISE";
  }
  return verdict;
}

export function evaluate(c, rows, receipt) {
  const checks = indexChecks(c);
  if (checks && c.engineering) {
    try { if (!proofMatches(receipt, JSON.stringify(c))) return "HOLD"; }
    catch { return "HOLD"; }
  }
  return checks ? compareRows(c, checks, rows) : "HOLD";
}
