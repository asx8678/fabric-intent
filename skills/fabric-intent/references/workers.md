# Scoped reviewers

Use only if helpful or required. Stay on Main for simple requests, version
checks and “do it yourself”. Do not enable or install workers for the user.
If unavailable keep optional work on Main and report required coverage blocked.

## Quickstart (Main happy path)

1. **Discover live grant & routes** in a fresh root `fabric_exec`:
   `await fabric.tools.call({ref:'intent.workers',args:{}})` (TS) or
   `await tools.call(ref="intent.workers", args={})` (Python).
2. **Verify eligibility:** `enabled:true`, `availability:'available'`, matching
   `task`, `roleProfile`, route/role/effort with no `blocked` reason, and enough
   budget (`requestBudget.remaining`, route `remaining`, `maxParallel`,
   `maxCouncilRounds - councilRoundsUsed`).
3. **Check brief & limits:** send only authorized text (workers have no files or
   tools). Prompt ≤32,000 UTF-16 units; route `maxTokens` ≤4,096; parsed reply
   body ≤4,000 UTF-16 units.
4. **Dispatch via the packaged program** in [workflows](workflows.md) (it
   handles `deliveryProtocol: 2` negotiation, two-step receipt confirmation,
   `briefHash` prerequisite binding, and pagination automatically).
5. **Verify independently on Main:** treat worker replies as advisory input;
   Main verifies evidence, edits code, and reports results.

**Terms:** a grant is the human-approved selection; scope restricts its use.
A route is a provider/model plus supported efforts. A seat is one review; a wave
starts together. A root is one outer `fabric_exec` call. Reservation holds
attempts and names; admission holds slots. A checkpoint is a saved reply, not a
proof. A receipt records a run. A boundary identifies shared disclosure history;
`inputId` identifies the current input.

## Check authority

`focus:[worker,...]` can omit old ready rows; include every proposed name.
`UNAVAILABLE` still occupies a name. Ask the human for `/intent-workers explain`
when exclusions are unclear. Discovery, status and planning never grant access.

- Do not guess, downgrade, switch Main or substitute models. Honor `explicit`
  routes only in the human-approved task and model. Check disclosure and cost
  separately. Neither a profile nor a worker authorizes implementation.
- `reviewAuthorization` is a human-saved automatic policy (no second enable).
  Otherwise only the human confirms a manual TUI grant. A fresh interactive
  prompt while idle resets automatic task counters, not model caps. Steering or
  compaction changes `inputId`, not the budget. After suspension rediscover the
  new grant: counters survive, histories and old authority do not.
- Seats claimed before the first finishes share one Council round; even an
  unsent finish closes membership, and only a send charges a round. A reusable
  worker may incur paid summaries; require a host cap for tighter call limits.
  Count **all** attempts including failures. Missing `usage`, `summaryUsage` or
  cost is unknown, never zero.

## Check the assembled brief

Before planning a reservation or preparing a send, read the final question
and material as a tool-free recipient with no repository or Main transcript.
Supply only authorized text. Resolve chat-only decisions (e.g. “option B”)
with the actual rule and evidence; a path alone cannot supply a missing fact.
Include relevant corrections, exclusions, a bounded question and what would
settle it. Distinguish observations from proposed checks. Restate essential
facts after summaries. Paths and `{previous}` stay literal. Preserve an
already sufficient brief. This is a Main check, not a second model request.

If indispensable material is absent or not authorized, hold that assignment;
continue independent work. Recheck the final assembled size against the live
limits below. Remove irrelevant detail, never truncate required evidence.
Finish changes **before** preparation. Never rewrite an approved payload;
if the request changes, reconcile the old operation and follow the fresh
input and approval rules. Changing a revision does not change the brief.

Use [workflows](workflows.md) for batches or the packaged `assign` action.
IDs: 1–64 ASCII letters, digits, dots, hyphens or underscores, first
alphanumeric. Use live `limits` and `opinionLimits`; current maxima are prompt
≤32,000 UTF-16 units, route `maxTokens` ≤4,096 (including reasoning), and parsed
reply body ≤4,000 UTF-16 units. One pending assignment per worker; **new
operation per attempt**. Never reuse reserved IDs.

| Role | Rules |
|---|---|
| `worker` (default) | Continue with the latest `replyTo` run, fixed model, effort and boundary. A ready reply needs confirmed delivery even on the same task. Resolve questions and blocks only on their original task. |
| `secondOpinion`, `council` | Independent, fresh name, no `replyTo`. Add `role`, `question` ≤1,000 UTF-16 units and supporting material only in `prompt`. Check combined `opinionLimits`. |
| `activation:'escalation'` | Only for unresolved issues; independent roles only (never `worker`). Set `escalateFrom` to another model's latest eligible delivered run in this grant, task, revision and boundary; omit `escalateFrom` on non-escalation routes. Rediscover; never infer from list position. No automatic forwarding. |

## Raw-caller protocol (low-level)

Prefer the [packaged program](workflows.md). Direct raw callers (`intent.assign`
takes `{grant,worker,boundary,task,revision,operation,model,thinking,prompt}`)
must follow the full delivery and binding contract in the **same root**:

1. **Preflight & negotiate before spending:** verify `intent.confirm` requires
   three strings (`grant`, `run`, `handoff`) and `intent.workers` accepts
   `received` (string array) and `deliveryProtocol` (integer). Negotiate
   `deliveryProtocol: 2` on `intent.workers` (or inline on `reserve`/`assign`/
   `recover`); the host rejects un-negotiated legacy callers before spending.
2. **Confirm ready receipts in two steps:** after receiving an unchanged
   `READY_FOR_REVIEW` body, call `intent.confirm({grant,run,handoff})` and
   require `confirmed === run` plus a nonempty `delivery` ID. Echo `delivery`
   once via `intent.workers({focus:[worker],received:[delivery]})` and confirm
   the exact live run is current and no longer `deliveryPending`.
   For a question or block, require `diagnosticVerified:true` for the
   exact current run in focused status in this root before showing text or
   usage. Recover an unverified reserved reply without a new send.
3. **Handle withdrawal & supersession:** never persist `handoff` or `delivery`.
   Plain status reads or middleware previews never confirm delivery. If input or
   scope changes during confirmation, `confirmed` can be `null` — discard the
   copied text and keep local IDs/phases for reconciliation. Pending,
   superseded, retired, clipped, unverified, question or blocked replies cannot
   authorize dependent work. For escalation also exclude
   `supersededForEscalation`; a newer withheld run never displaces a delivered
   one, and late recovery never outranks a newer delivered completion.
4. **Bind prerequisites & verify full sets:** compare the **whole** required set
   to distinct live `READY_FOR_REVIEW` runs matching grant, worker, operation,
   task, revision, boundary, model, role, effort, current `inputId`, and the
   host-recorded canonical `briefHash` (`requires[].briefHash` on bridged
   reservations). Recheck after pauses.
5. **Stop & retire:** stop active work via `agents.stop` with
   `provider:intent:<full run>` and separately stop any owning background task.
   `intent.retire` takes `{grant,worker,replyTo:latestRun}`. Local stops cannot
   undo disclosure. Follow [recovery](recovery.md); never auto-resend.
