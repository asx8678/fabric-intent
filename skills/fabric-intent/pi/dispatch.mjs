import { hasText } from './text.mjs';
import { proofMatches } from './gdp.mjs';
import { indexChecks, compareRows } from './evidence.mjs';

export function isThenable(x) {
  return x !== null && (typeof x === "object" || typeof x === "function") && typeof x.then === "function";
}

// current() must be synchronous. Handle a rejected promise without waiting
// for it, even if the returned object also exposes plausible evidence.
export function discardAsyncObservation(live) {
  if (!isThenable(live)) return false;
  Promise.resolve(live).catch(() => {});
  return true;
}

function matchesEntry(row, key, c) {
  return hasText(key) && hasText(c?.contract) && hasText(c?.revision) &&
    row !== null && typeof row === "object" && row.key === key &&
    Number.isSafeInteger(row.version) && row.version > 0 &&
    row.value !== null && typeof row.value === "object" &&
    row.value.contract === c.contract && row.value.revision === c.revision;
}

export function ownsClaim(row, key, c, attempt) {
  return hasText(attempt) && matchesEntry(row, key, c) &&
    row.value.state === "claimed" && row.value.owner === attempt;
}

// An eligible snapshot cannot reserve a remote effect. The service must
// atomically admit an operation ID at most once, including for local dispatch.
export async function guarded(pin, io) {
  const out = (status, reason, effect = "not_started", result) => ({
    action: "dispatch", status, reason, effect, reconcileRequired: effect === "unknown",
    ...(result === undefined ? {} : { result }),
  });
  const hold = reason => out("HOLD", reason);
  const reconcile = reason => out("HOLD", reason, "unknown");
  let c, claim, uncertain;
  if (typeof pin !== "string") return hold("invalid pin");
  try { c = JSON.parse(pin); } catch { return hold("invalid pin"); }
  const checks = indexChecks(c);
  if (!checks || (c.engineering && JSON.stringify(c) !== pin)) return hold("invalid pin");
  if (io?.engineering === true && !c.engineering) return hold("engineering proof required");
  if (io?.requireGroundTruth === true && !c.groundTruth) return hold("ground truth required");
  const shared = c.mode === "shared";
  if (shared && !/^[a-zA-Z0-9_-]+$/.test(c.operation)) return hold("coordination");
  if (typeof (shared ? io?.dispatchIfCurrent : io?.dispatch) !== "function") return hold("missing binding");
  if (typeof io.current !== "function") return hold("missing synchronous authority");
  if (io.inspect !== undefined && typeof io.inspect !== "function") return hold("invalid inspection binding");
  const decide = live => {
    if (discardAsyncObservation(live)) return "HOLD";
    if ((c.engineering || live?.engineering === true) && !proofMatches(live?.receipt, pin)) return "HOLD";
    return live?.pin === pin && live.authorized === true && live.prior === "clear" &&
      (!shared || live.coordinate === true) ? compareRows(c, checks, live.rows, live.groundTruth) : "HOLD";
  };
  // Await inspection first. Keep current() and the start of the resource call
  // in one synchronous turn, even when the resource returns a promise.
  const checked = async start => {
    const first = io.inspect === undefined ? "ACCEPT" : decide(await io.inspect());
    const current = first === "HOLD" ? "HOLD" : decide(io.current());
    if (first === "ACCEPT" && current === "ACCEPT") return {value: await start()};
    if (claim) return {blocked: reconcile(uncertain)};
    // A stale mismatch neither authorizes dispatch nor proves a current defect.
    return {blocked: current === "REVISE"
      ? out("REVISE", "evidence mismatch")
      : hold("recheck prerequisites and authority")};
  };
  try {
    if (shared) {
      const {store, attempt} = io;
      if (typeof store?.get !== "function" || typeof store.put !== "function" || !hasText(attempt))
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
        uncertain = "claim uncertain; reconcile";
        return store.put({key, ifVersion, value});
      });
      if (saved.blocked) return saved.blocked;
      if (!ownsClaim(saved.value, key, c, attempt) || saved.value.version <= ifVersion)
        return reconcile(uncertain);
      uncertain = "claim written; reconcile";
      claim = {key, owner: attempt, version: saved.value.version, operation: c.operation,
        contract: c.contract, revision: c.revision};
      const owner = await checked(() => store.get({key}));
      if (owner.blocked) return owner.blocked;
      if (!ownsClaim(owner.value, key, c, attempt) || owner.value.version !== claim.version)
        return reconcile("check owner; reconcile");
    }
    const sent = await checked(() => {
      uncertain = "dispatch uncertain; reconcile";
      return shared ? io.dispatchIfCurrent(claim) : io.dispatch(c.operation, c.revision);
    });
    if (sent.blocked) return sent.blocked;
    if (shared && sent.value?.admitted !== true)
      return reconcile("shared dispatch not confirmed; reconcile");
    const result = shared ? sent.value.result : sent.value;
    const committed = result?.committed === true;
    return out("ACCEPT", null, committed ? "committed" : "unknown", result);
  } catch {
    return uncertain ? reconcile(uncertain) : hold("inspection or store read failed");
  }
}
