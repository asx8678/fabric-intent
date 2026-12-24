function hasText(x) {
  return typeof x === "string" && /[^\s\p{Cc}\p{Cf}]/u.test(x);
}

function evaluate(c, rows) {
  if (!c || ![c.operation, c.contract, c.revision].every(hasText) ||
      !["local", "shared"].includes(c.mode) || !Array.isArray(c.requirements) ||
      !c.requirements.length || !c.requirements.every(hasText) ||
      !Array.isArray(c.checks) || !Array.isArray(rows) || rows.length !== c.checks.length) return "HOLD";
  const required = new Set(c.requirements), covered = new Set(), pending = new Map();
  if (required.size !== c.requirements.length) return "HOLD";
  for (const check of c.checks) {
    if (!required.has(check?.rid) || ![check.id, check.source, check.expected].every(hasText) ||
        pending.has(check.id)) return "HOLD";
    covered.add(check.rid);
    pending.set(check.id, check);
  }
  if (covered.size !== required.size) return "HOLD";
  const refs = new Set();
  let verdict = "ACCEPT";
  for (const r of rows) {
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

async function guarded(pin, io) {
  const hold = reason => ({admission: "HOLD", reason});
  let c, admission, claim, putStarted = false;
  if (typeof pin !== "string") return hold("invalid pin");
  try { c = JSON.parse(pin); } catch { return hold("invalid pin"); }
  const shared = c?.mode === "shared";
  if (typeof (shared ? io?.dispatchIfCurrent : io?.dispatch) !== "function") return hold("missing binding");
  if (typeof io.current !== "function") return hold("missing synchronous authority");
  const decide = live => live?.pin === pin && live.authorized === true && live.prior === "clear" &&
    (!shared || live.coordinate === true) ? evaluate(c, live.rows) : "HOLD";
  // Never await the last check: the resource call must start on this same turn.
  const confirm = snapshot => {
    const first = decide(snapshot);
    if (first === "HOLD") return first;
    const current = decide(io.current());
    // A stale mismatch neither authorizes dispatch nor proves a current defect.
    return first === "REVISE" && current === "ACCEPT" ? "HOLD" : current;
  };
  try {
    const {store, attempt} = shared ? io : {};
    if (shared && (!store || typeof store.get !== "function" || typeof store.put !== "function" ||
        !hasText(attempt) || !/^[a-zA-Z0-9_-]+$/.test(c.operation)))
      return hold("coordination");
    admission = confirm(await io.inspect());
    if (admission !== "ACCEPT") return {admission};
    if (shared) {
      const key = "fi/operations/" + c.operation;
      const matches = row => row?.key === key && Number.isSafeInteger(row.version) && row.version > 0 &&
        row.value?.contract === c.contract && row.value.revision === c.revision;
      const entry = await store.get({key});
      if (!matches(entry) || entry.value.state !== "open" || entry.value.owner !== undefined)
        return hold("not claimable");
      const ifVersion = entry.version, value = {...entry.value, state: "claimed", owner: attempt};
      admission = confirm(await io.inspect());
      if (admission !== "ACCEPT") return {admission};
      putStarted = true;
      const saved = await store.put({key, ifVersion, value});
      const owns = row => matches(row) && row.value.state === "claimed" && row.value.owner === attempt;
      if (!owns(saved) || saved.version <= ifVersion) return hold("claim uncertain; reconcile");
      claim = {key, owner: attempt, version: saved.version, operation: c.operation,
        contract: c.contract, revision: c.revision};
      admission = confirm(await io.inspect());
      if (admission !== "ACCEPT") return hold("claim written; reconcile");
      const current = await store.get({key});
      if (!owns(current) || current.version !== claim.version) return hold("check owner; reconcile");
    }
    admission = confirm(await io.inspect());
    if (admission !== "ACCEPT") return claim ? hold("claim written; reconcile") : {admission};
  } catch { return hold(claim ? "claim written; reconcile" : putStarted ? "claim uncertain; reconcile" : "inspection or store read failed"); }
  if (!shared) return {admission, result: await io.dispatch(c.operation, c.revision)};
  const reply = await io.dispatchIfCurrent(claim);
  if (reply?.admitted !== true) return hold("shared dispatch not confirmed; reconcile");
  return {admission, result: reply.result};
}

export {evaluate, guarded, hasText}
