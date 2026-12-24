function hasText(x) {
  return typeof x === "string" && /[^\s\p{Cc}\p{Cf}]/u.test(x);
}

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

function evaluate(c, rows) {
  if (!c || ![c.operation, c.contract, c.revision].every(hasText) ||
      !["local", "shared"].includes(c.mode) || !denseTexts(c.requirements) ||
      !Array.isArray(c.checks) || !Array.isArray(rows) || rows.length !== c.checks.length) return "HOLD";
  const required = new Set(c.requirements), covered = new Set(), pending = new Map();
  if (required.size !== c.requirements.length) return "HOLD";
  for (let i = 0; i < c.checks.length; i++) {
    if (!(i in c.checks)) return "HOLD";
    const check = c.checks[i];
    if (!hasText(check?.rid) || !required.has(check.rid) ||
        ![check.id, check.source, check.expected].every(hasText) ||
        pending.has(check.id)) return "HOLD";
    covered.add(check.rid);
    pending.set(check.id, check);
  }
  if (covered.size !== required.size) return "HOLD";
  const refs = new Set();
  let verdict = "ACCEPT";
  for (let i = 0; i < rows.length; i++) {
    if (!(i in rows)) return "HOLD";
    const r = rows[i];
    const check = pending.get(r?.id);
    if (!check || r.operation !== c.operation || r.contract !== c.contract || r.revision !== c.revision ||
        r.rid !== check.rid || r.source !== check.source || !hasText(r.ref) || refs.has(r.ref) ||
        r.status !== "observed" || !hasText(r.actual)) return "HOLD";
    pending.delete(r.id);
    refs.add(r.ref);
    if (r.actual !== check.expected) verdict = "REVISE";
  }
  return verdict;
}

function ownsClaim(row, key, c, attempt) {
  return row !== null && typeof row === "object" && row.key === key &&
    Number.isSafeInteger(row.version) && row.version > 0 &&
    row.value?.contract === c.contract && row.value.revision === c.revision &&
    row.value.state === "claimed" && row.value.owner === attempt;
}

async function guarded(pin, io) {
  const out = (status, reason, effect = "not_started", reconcileRequired = false, result = undefined) =>
    result === undefined
      ? {action: "dispatch", status, reason, effect, reconcileRequired}
      : {action: "dispatch", status, reason, effect, reconcileRequired, result};
  const hold = (reason, effect = "not_started", reconcileRequired = false) =>
    out("HOLD", reason, effect, reconcileRequired);
  let c, admission, claim, putStarted = false;
  if (typeof pin !== "string") return hold("invalid pin");
  try { c = JSON.parse(pin); } catch { return hold("invalid pin"); }
  const shared = c?.mode === "shared";
  if (typeof (shared ? io?.dispatchIfCurrent : io?.dispatch) !== "function") return hold("missing binding");
  if (typeof io.current !== "function") return hold("missing synchronous authority");
  if (io.inspect !== undefined && typeof io.inspect !== "function") return hold("invalid inspection binding");
  const decide = live => {
    if (isThenable(live)) {
      Promise.resolve(live).catch(() => {});
      return "HOLD";
    }
    return live?.pin === pin && live.authorized === true && live.prior === "clear" &&
      (!shared || live.coordinate === true) ? evaluate(c, live.rows) : "HOLD";
  };
  // Never await after io.current(): the resource call must start on this same turn.
  const confirm = snapshot => {
    const first = decide(snapshot);
    if (first === "HOLD") return first;
    const current = decide(io.current());
    // A stale mismatch neither authorizes dispatch nor proves a current defect.
    return first === "REVISE" && current === "ACCEPT" ? "HOLD" : current;
  };
  const checkNow = async () => io.inspect === undefined ? decide(io.current()) : confirm(await io.inspect());
  const rejectAdmission = status => status === "REVISE"
    ? out("REVISE", "evidence mismatch", "not_started", false)
    : hold("recheck prerequisites and authority");
  try {
    const {store, attempt} = shared ? io : {};
    if (shared && (!store || typeof store.get !== "function" || typeof store.put !== "function" ||
        !hasText(attempt) || !/^[a-zA-Z0-9_-]+$/.test(c.operation)))
      return hold("coordination");
    if (shared) {
      const key = "fi/operations/" + c.operation;
      const matches = row => row?.key === key && Number.isSafeInteger(row.version) && row.version > 0 &&
        row.value?.contract === c.contract && row.value.revision === c.revision;
      admission = await checkNow();
      if (admission !== "ACCEPT") return rejectAdmission(admission);
      const entry = await store.get({key});
      if (!matches(entry) || entry.value.state !== "open" || entry.value.owner !== undefined)
        return hold("not claimable");
      const ifVersion = entry.version, value = {...entry.value, state: "claimed", owner: attempt};
      admission = await checkNow();
      if (admission !== "ACCEPT") return rejectAdmission(admission);
      putStarted = true;
      const saved = await store.put({key, ifVersion, value});
      if (!ownsClaim(saved, key, c, attempt) || saved.version <= ifVersion)
        return hold("claim uncertain; reconcile", "unknown", true);
      claim = {key, owner: attempt, version: saved.version, operation: c.operation,
        contract: c.contract, revision: c.revision};
      admission = await checkNow();
      if (admission !== "ACCEPT") return hold("claim written; reconcile", "unknown", true);
      const current = await store.get({key});
      if (!ownsClaim(current, key, c, attempt) || current.version !== claim.version)
        return hold("check owner; reconcile", "unknown", true);
      admission = await checkNow();
      if (admission !== "ACCEPT") return hold("claim written; reconcile", "unknown", true);
    } else {
      admission = await checkNow();
      if (admission !== "ACCEPT") return rejectAdmission(admission);
    }
  } catch {
    return hold(
      claim ? "claim written; reconcile" : putStarted ? "claim uncertain; reconcile" : "inspection or store read failed",
      claim || putStarted ? "unknown" : "not_started",
      Boolean(claim || putStarted)
    );
  }
  try {
    if (!shared) {
      const result = await io.dispatch(c.operation, c.revision);
      const committed = result?.committed === true;
      return out("ACCEPT", null, committed ? "committed" : "unknown", !committed, result);
    }
    const reply = await io.dispatchIfCurrent(claim);
    if (reply?.admitted !== true) return hold("shared dispatch not confirmed; reconcile", "unknown", true);
    const committed = reply.result?.committed === true;
    return out("ACCEPT", null, committed ? "committed" : "unknown", !committed, reply.result);
  } catch {
    return hold("dispatch uncertain; reconcile", "unknown", true);
  }
}

export {evaluate, guarded, hasText, isThenable, ownsClaim}
