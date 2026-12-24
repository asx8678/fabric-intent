# Close the evidence loop

Keep independent worker reports separate and reconcile them on read. For
authorized Mesh sharing, key reports by run, R-ID, revision, worker and attempt.
Check sources and inputs, not arrival order. Stale reports are history, not
current evidence. Hold only disputed conclusions pending a check that can
settle them. An exclusive reservation needs a single owner or an atomic claim
on a shared key, not a separate grant per worker.

Inspect the actual return contract: native shell `exit_code`, native MCP
`isError`, Fabric `ok` or exceptions, agent status **and** report, and
domain-specific postconditions. Bind each observation to its R-ID, source and
final revision. Recheck after relevant changes, including a counterexample and
a valid control. Report what was demonstrated, contradicted or remains unknown.

For example, inside a program with three already authorized read functions,
fetch a report only if the index lists the requested ID at the pinned revision.
Notes are independent. Supply `id` and `revision` from the request, not the
index. The functions below are application-specific, not Fabric APIs.

<!-- example:dependent -->
```ts
const report = async () => {
  const index = await readIndex();
  if (!π.revision || index?.status !== "ready" || index.revision !== π.revision ||
      !π.id || !Array.isArray(index.ids) || !index.ids.includes(π.id)) {
    return { status: "blocked", reason: "No verified index entry" };
  }
  return readReport(π.id, π.revision);
};
return await Promise.allSettled([report(), readNotes()]);
```

Inspect each outcome separately: even a fulfilled promise can carry a blocker.

## Fixed acceptance evaluator

For a guarded operation use this block unchanged inside `fabric_exec`. Vary
**data**, not predicates. Pin the [contract](../verification.md#acceptance-contract)
before checks. Run independent, permitted checks with bounded `workflow.parallel`
or `Promise.allSettled`; inspect each result. Call `guarded` inside the dependent
branch, never queue the action alongside the checks. No `eval` or generated
commands. This guards cooperating calls, not other tools or external commits.

- `pin` is the exact JSON string of `{operation, contract, revision, mode,
  requirements, checks}`. Use a stable operation token, immutable contract ID,
  final candidate identity, explicit `local` or `shared` mode, distinct R-IDs
  and checks `{rid, id, source, expected}` with unique IDs. A mandatory review
  is its own check with an independently verified source. Change the contract
  ID when requirements, checks or scope change, not the operation token.
- `rows` are reconciled observations, not raw worker claims. Each carries
  `{operation, contract, revision, rid, id, source, ref, status, actual}`.
  Use distinct evidence references (artifact plus observation), and canonical
  nonempty strings for expected and actual values. Only set `observed` after
  checking provenance, finality and the actual result. Preserve unresolved
  conflicts; never pick a winner to fill a slot. Reject ambiguous input before
  encoding it. Keep prior revisions as history, not current rows.
- `io` is trusted application code, **not** a Fabric API or payload. Preauthorize
  its reads. Each `inspect()` returns a fresh `{pin, rows, authorized, prior,
  coordinate}` from current evidence, the live grant and authoritative effect
  records. Don't echo the proposed pin, cache a verdict or rerun paid checks.
  `prior: "clear"` requires confirmed safety to start, not just no local receipt.
  If fresh observations aren't available, hold the call; don't invent `io`.
- **Local:** `dispatch(operation, revision)` is the one reviewed call.
- **Shared:** supply `dispatchIfCurrent({key, owner, version, operation, contract,
  revision})` only when the host can atomically check the exact claimed record
  and admit the operation once under live authority. Reject a changed version
  even for the same owner.
  Return `{admitted: true, result}` on admission or `{admitted: false}` on
  refusal. A separate Mesh read followed by a call is **not** atomic. Without
  this binding hold before claiming; never fall back to local dispatch.
  Admission still doesn't guarantee delivery or commit-time authorization.

For example, if `R1` requires `Inbox`, a verified `Outbox` on the target is
**REVISE**. A matching label from the wrong build is **HOLD**. If a required
review is withdrawn after a claim, the final inspection must reflect that too.

<!-- example:guarded -->
```ts
function evaluate(c, rows) {
  const text = x => typeof x === "string" && x.trim() !== "";
  if (!c || ![c.operation, c.contract, c.revision].every(text) ||
      !["local", "shared"].includes(c.mode) || !Array.isArray(c.requirements) ||
      !c.requirements.length || !c.requirements.every(text) ||
      !Array.isArray(c.checks) || !Array.isArray(rows) || rows.length !== c.checks.length) return "HOLD";
  const required = new Set(c.requirements), covered = new Set(), pending = new Map();
  if (required.size !== c.requirements.length) return "HOLD";
  for (const check of c.checks) {
    if (!required.has(check?.rid) || ![check.id, check.source, check.expected].every(text) ||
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
        r.rid !== check.rid || r.source !== check.source || !text(r.ref) || refs.has(r.ref) ||
        r.status !== "observed" || !text(r.actual)) return "HOLD";
    pending.delete(r.id);
    refs.add(r.ref);
    if (r.actual !== check.expected) verdict = "REVISE";
  }
  return verdict;
}

async function guarded(pin, io) {
  const hold = reason => ({admission: "HOLD", reason});
  let c, admission, claim;
  if (typeof pin !== "string") return hold("invalid pin");
  try { c = JSON.parse(pin); } catch { return hold("invalid pin"); }
  const shared = c?.mode === "shared";
  if (typeof (shared ? io?.dispatchIfCurrent : io?.dispatch) !== "function") return hold("missing binding");
  const decide = live => live?.pin === pin && live.authorized === true && live.prior === "clear" &&
    (!shared || live.coordinate === true) ? evaluate(c, live.rows) : "HOLD";
  try {
    const {store, attempt} = shared ? io : {};
    if (shared && (!store || typeof attempt !== "string" || !attempt.trim() || !/^[a-zA-Z0-9_-]+$/.test(c.operation)))
      return hold("coordination");
    admission = decide(await io.inspect());
    if (admission !== "ACCEPT") return {admission};
    if (shared) {
      const key = "fi/operations/" + c.operation;
      const matches = row => row?.key === key && Number.isSafeInteger(row.version) && row.version > 0 &&
        row.value?.contract === c.contract && row.value.revision === c.revision;
      const entry = await store.get({key});
      if (!matches(entry) || entry.value.state !== "open" || entry.value.owner !== undefined)
        return hold("not claimable");
      const ifVersion = entry.version, value = {...entry.value, state: "claimed", owner: attempt};
      admission = decide(await io.inspect());
      if (admission !== "ACCEPT") return {admission};
      const saved = await store.put({key, ifVersion, value});
      const owns = row => matches(row) && row.value.state === "claimed" && row.value.owner === attempt;
      if (!owns(saved) || saved.version <= ifVersion) return hold("claim uncertain; reconcile");
      claim = {key, owner: attempt, version: saved.version, operation: c.operation,
        contract: c.contract, revision: c.revision};
      admission = decide(await io.inspect());
      if (admission !== "ACCEPT") return {admission};
      const current = await store.get({key});
      if (!owns(current) || current.version !== claim.version) return hold("check owner");
    }
    admission = decide(await io.inspect());
    if (admission !== "ACCEPT") return {admission};
  } catch { return hold("inspection or claim uncertain; reconcile"); }
  if (!shared) return {admission, result: await io.dispatch(c.operation, c.revision)};
  const reply = await io.dispatchIfCurrent(claim);
  if (reply?.admitted !== true) return hold("shared dispatch not confirmed; reconcile");
  return {admission, result: reply.result};
}
```

With reviewed `io` and the `pin` payload, use `return await guarded(π.pin, io);`.
For evidence alone use `evaluate(contractObject, rows)`; never infer permission
from its verdict. Admission isn't an effect receipt. Inspect `result` and actual
effects separately. On rejection or lost response stop and reconcile, never
infer non-execution or retry blindly.

