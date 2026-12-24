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
  let c, claim, putStarted = false, dispatchStarted = false;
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
          !hasText(attempt) || !hasText(c.operation) || !/^[a-zA-Z0-9_-]+$/.test(c.operation))
        return hold("coordination");
      const key = "fi/operations/" + c.operation;
      const opened = await checked(() => store.get({key}));
      if (opened.blocked) return opened.blocked;
      const entry = opened.value;
      if (entry?.key !== key || !Number.isSafeInteger(entry.version) || entry.version <= 0 ||
          entry.value?.contract !== c.contract || entry.value.revision !== c.revision ||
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
