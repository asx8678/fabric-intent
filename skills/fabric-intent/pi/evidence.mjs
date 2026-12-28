import { visibleText } from './text.mjs';
import { lossless, proofMatches, validProofs } from './gdp.mjs';

// Match original code units exactly; never normalize an observed value.
const hasText = value => visibleText(value) && value.isWellFormed();

// Host-owned expectations are additional obligations, not labels on candidate checks.
// Only accept plain snapshots that survive the exact JSON proof pin.
function validGroundTruth(g) {
  return g && lossless(g) && Object.keys(g).length === 4 &&
    [g.authority, g.revision, g.observerRevision].every(hasText) &&
    Array.isArray(g.checks) && g.checks.length > 0 && g.checks.every(check =>
      check && Object.keys(check).length === 4 && [check.rid, check.id, check.source, check.expected].every(hasText));
}

function currentGroundTruth(pinned, live) {
  if (pinned === undefined) return live === undefined;
  return validGroundTruth(live) && JSON.stringify(live) === JSON.stringify(pinned);
}

// The caller pins the expected contract. Evaluate only the declared observations.
export function indexChecks(c) {
  if (!c || !lossless(c) || ![c.operation, c.contract, c.revision].every(hasText) ||
      !["local", "shared"].includes(c.mode) || !Array.isArray(c.requirements) || !c.requirements.length ||
      !Array.isArray(c.checks)) return null;
  if (c.engineering !== undefined && typeof c.engineering !== "boolean") return null;
  if (c.engineering ? !validProofs(c.proofs) : c.proofs !== undefined) return null;
  const truth = c.groundTruth;
  if (truth !== undefined && !validGroundTruth(truth)) return null;
  const required = new Set(c.requirements), covered = new Set(), checks = new Map();
  if (required.size !== c.requirements.length) return null;
  // Full coverage by nonblank IDs also rules out blank and sparse requirements.
  const all = truth === undefined ? c.checks : [...c.checks, ...truth.checks];
  for (let i = 0; i < all.length; i++) {
    const check = all[i];
    if (!hasText(check?.rid) || !required.has(check.rid) ||
        ![check.id, check.source, check.expected].every(hasText) ||
        check.source.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') === 'gdpwired' ||
        checks.has(check.id)) return null;
    covered.add(check.rid);
    checks.set(check.id, check);
  }
  return covered.size === required.size ? checks : null;
}

export function compareRows(c, checks, rows, groundTruth) {
  if (!currentGroundTruth(c.groundTruth, groundTruth) ||
      !Array.isArray(rows) || rows.length !== checks.size) return "HOLD";
  // The pin is fixed across resource calls, but each snapshot needs its own coverage.
  const seen = new Set(), refs = new Set();
  const grounded = groundTruth && new Set(groundTruth.checks.map(check => check.id));
  let verdict = "ACCEPT";
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], id = r?.id;
    const check = checks.get(id);
    if (!check || seen.has(id) || r.operation !== c.operation ||
        r.contract !== c.contract || r.revision !== c.revision ||
        r.rid !== check.rid || r.source !== check.source || !hasText(r.ref) || refs.has(r.ref) ||
        r.status !== "observed" || !hasText(r.actual)) return "HOLD";
    // A fresh policy lookup cannot make an observation from a previous reader current.
    if (grounded?.has(id) && (r.authority !== groundTruth.authority ||
        r.authorityRevision !== groundTruth.revision || r.observerRevision !== groundTruth.observerRevision))
      return "HOLD";
    seen.add(id);
    refs.add(r.ref);
    if (r.actual !== check.expected) verdict = "REVISE";
  }
  return verdict;
}

export function evaluate(c, rows, receipt, groundTruth) {
  try {
    const checks = indexChecks(c);
    if (!checks || (c.engineering && !proofMatches(receipt, JSON.stringify(c)))) return "HOLD";
    return compareRows(c, checks, rows, groundTruth);
  } catch { return "HOLD"; }
}
