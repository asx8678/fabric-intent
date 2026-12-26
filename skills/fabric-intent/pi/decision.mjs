import { hasText } from './text.mjs';
import { proofMatches, validProofs } from './gdp.mjs';
export { proofSpec, runProofs } from './gdp.mjs';

function isThenable(x) {
  return x !== null && (typeof x === "object" || typeof x === "function") && typeof x.then === "function";
}

function denseTexts(xs) {
  if (!Array.isArray(xs) || !xs.length) return false;
  for (let i = 0; i < xs.length; i++) {
    if (!(i in xs) || !hasText(xs[i])) return false;
  }
  return true;
}

function indexChecks(c) {
  if (!c || ![c.operation, c.contract, c.revision].every(hasText) ||
      !["local", "shared"].includes(c.mode) || !denseTexts(c.requirements) ||
      !Array.isArray(c.checks)) return null;
  if (c.engineering !== undefined && typeof c.engineering !== "boolean") return null;
  if (c.engineering ? !validProofs(c.proofs) : c.proofs !== undefined) return null;
  const required = new Set(c.requirements), covered = new Set(), checks = new Map();
  if (required.size !== c.requirements.length) return null;
  for (let i = 0; i < c.checks.length; i++) {
    if (!(i in c.checks)) return null;
    const check = c.checks[i];
    if (!hasText(check?.rid) || !required.has(check.rid) ||
        ![check.id, check.source, check.expected].every(hasText) ||
        check.source.normalize('NFKC').toLowerCase().replace(/[\s\p{Cc}\p{Cf}_-]/gu, '') === 'gdpwired' ||
        checks.has(check.id)) return null;
    covered.add(check.rid);
    checks.set(check.id, check);
  }
  return covered.size === required.size ? checks : null;
}

function compareRows(c, checks, rows) {
  if (!Array.isArray(rows) || rows.length !== checks.size) return "HOLD";
  // The pin is fixed across resource calls, but each snapshot needs its own coverage.
  const seen = new Set(), refs = new Set();
  let verdict = "ACCEPT";
  for (let i = 0; i < rows.length; i++) {
    if (!(i in rows)) return "HOLD";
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

function evaluate(c, rows, receipt) {
  const checks = indexChecks(c);
  if (checks && c.engineering) {
    try { if (!proofMatches(receipt, JSON.stringify(c))) return "HOLD"; }
    catch { return "HOLD"; }
  }
  return checks ? compareRows(c, checks, rows) : "HOLD";
}

function matchesEntry(row, key, c) {
  return hasText(key) && hasText(c?.contract) && hasText(c?.revision) &&
    row !== null && typeof row === "object" && row.key === key &&
    Number.isSafeInteger(row.version) && row.version > 0 &&
    row.value !== null && typeof row.value === "object" &&
    row.value.contract === c.contract && row.value.revision === c.revision;
}

function ownsClaim(row, key, c, attempt) {
  return hasText(attempt) && matchesEntry(row, key, c) &&
    row.value.state === "claimed" && row.value.owner === attempt;
}

async function guarded(pin, io) {
  const out = (status, reason, effect = "not_started", reconcileRequired = false, result = undefined) =>
    result === undefined
      ? {action: "dispatch", status, reason, effect, reconcileRequired}
      : {action: "dispatch", status, reason, effect, reconcileRequired, result};
  const hold = (reason, effect = "not_started", reconcileRequired = false) =>
    out("HOLD", reason, effect, reconcileRequired);
  let c, claim, putStarted = false, dispatchStarted = false;
  if (typeof pin !== "string") return hold("invalid pin");
  try { c = JSON.parse(pin); } catch { return hold("invalid pin"); }
  const checks = indexChecks(c);
  if (!checks || (c.engineering && JSON.stringify(c) !== pin)) return hold("invalid pin");
  if (io?.engineering === true && !c.engineering) return hold("engineering proof required");
  const shared = c.mode === "shared";
  if (shared && !/^[a-zA-Z0-9_-]+$/.test(c.operation)) return hold("coordination");
  if (typeof (shared ? io?.dispatchIfCurrent : io?.dispatch) !== "function") return hold("missing binding");
  if (typeof io.current !== "function") return hold("missing synchronous authority");
  if (io.inspect !== undefined && typeof io.inspect !== "function") return hold("invalid inspection binding");
  const decide = live => {
    if (isThenable(live)) {
      Promise.resolve(live).catch(() => {});
      return "HOLD";
    }
    if ((c.engineering || live?.engineering === true) && !proofMatches(live?.receipt, pin)) return "HOLD";
    return live?.pin === pin && live.authorized === true && live.prior === "clear" &&
      (!shared || live.coordinate === true) ? compareRows(c, checks, live.rows) : "HOLD";
  };
  // Await inspection first. Keep current() and the start of the resource call
  // in one synchronous turn, even when the resource returns a promise.
  const checked = async start => {
    const first = io.inspect === undefined ? "ACCEPT" : decide(await io.inspect());
    const current = first === "HOLD" ? "HOLD" : decide(io.current());
    if (first === "ACCEPT" && current === "ACCEPT") return {value: await start()};
    if (claim) return {blocked: hold("claim written; reconcile", "unknown", true)};
    // A stale mismatch neither authorizes dispatch nor proves a current defect.
    return {blocked: current === "REVISE"
      ? out("REVISE", "evidence mismatch")
      : hold("recheck prerequisites and authority")};
  };
  try {
    if (shared) {
      const {store, attempt} = io;
      if (!store || typeof store.get !== "function" || typeof store.put !== "function" ||
          !hasText(attempt))
        return hold("coordination");
      const key = "fi/operations/" + c.operation;
      const opened = await checked(() => store.get({key}));
      if (opened.blocked) return opened.blocked;
      const entry = opened.value;
      if (!matchesEntry(entry, key, c) || entry.version === Number.MAX_SAFE_INTEGER ||
          entry.value.state !== "open" || entry.value.owner !== undefined)
        return hold("not claimable");
      const ifVersion = entry.version, value = {...entry.value, state: "claimed", owner: attempt};
      const saved = await checked(() => {
        putStarted = true;
        return store.put({key, ifVersion, value});
      });
      if (saved.blocked) return saved.blocked;
      if (!ownsClaim(saved.value, key, c, attempt) || saved.value.version <= ifVersion)
        return hold("claim uncertain; reconcile", "unknown", true);
      claim = {key, owner: attempt, version: saved.value.version, operation: c.operation,
        contract: c.contract, revision: c.revision};
      const owner = await checked(() => store.get({key}));
      if (owner.blocked) return owner.blocked;
      if (!ownsClaim(owner.value, key, c, attempt) || owner.value.version !== claim.version)
        return hold("check owner; reconcile", "unknown", true);
    }
    const sent = await checked(() => {
      dispatchStarted = true;
      return shared ? io.dispatchIfCurrent(claim) : io.dispatch(c.operation, c.revision);
    });
    if (sent.blocked) return sent.blocked;
    if (shared && sent.value?.admitted !== true)
      return hold("shared dispatch not confirmed; reconcile", "unknown", true);
    const result = shared ? sent.value.result : sent.value;
    const committed = result?.committed === true;
    return out("ACCEPT", null, committed ? "committed" : "unknown", !committed, result);
  } catch {
    if (dispatchStarted) return hold("dispatch uncertain; reconcile", "unknown", true);
    if (claim) return hold("claim written; reconcile", "unknown", true);
    if (putStarted) return hold("claim uncertain; reconcile", "unknown", true);
    return hold("inspection or store read failed");
  }
}

export {evaluate, guarded, hasText, isThenable, ownsClaim}
