# Scoped reviewers

Use only if helpful or required. Stay on Main for simple requests, version
checks and “do it yourself”. Do not enable or install workers for the user.
If unavailable keep optional work on Main and report required coverage blocked.

**Terms:** a grant is the human-approved selection; scope restricts its use.
A route is a provider/model plus supported efforts (reasoning levels). A seat
is one review; a wave is the group starting together. A root is one outer
`fabric_exec` call. Reservation holds attempts and names; admission holds
slots. A checkpoint is a saved reply, not a proof. A receipt records a run.
A boundary identifies what may share a history; `inputId` identifies the
current input. Council seats are independent opinions counted in rounds.

## Check authority

In a fresh root `fabric_exec` use `await fabric.tools.call({ref:'intent.workers',args:{}})`
(TypeScript) or `await tools.call(ref="intent.workers", args={})` (Python).
`focus:[worker,...]` can omit old ready rows; include every proposed name.
`UNAVAILABLE` still occupies a name. Ask the human for `/intent-workers explain`
when exclusions are unclear. Discovery, status and planning never grant access.

- Require enabled, `availability:'available'`, a live grant, `roleProfile`,
  matching task, scoped route, role, effort and no relevant `blocked` reason.
  Do not guess, downgrade, switch Main or substitute models. Honor `explicit`
  routes only in the human-approved task and model. Check disclosure and cost
  separately. Neither a profile nor a worker authorizes implementation.
- `reviewAuthorization` is a human-saved automatic policy. No second enable.
  Otherwise only the human can confirm a manual TUI grant. A fresh interactive
  prompt while idle resets automatic task counters, not model caps. Steering or
  compaction changes the input, not the budget. After suspension rediscover the
  new grant: counters survive, histories and old authority do not.
- Respect user limits, task `requestBudget.remaining`, model `remaining`,
  `maxParallel` including held slots and `maxCouncilRounds` minus
  `councilRoundsUsed`. Seats claimed before the first seat finishes share one
  round; even an unsent finish closes membership. Only a send charges a round.
  A reusable worker may incur several paid summaries. Require a host cap that
  enforces any tighter call limit. Count **all** attempts including failures.
  Missing `usage`, `summaryUsage` or cost is unknown, never zero.

## Check the assembled brief

Send only authorized text: workers have no files, tools or project context.
Check the final question, excerpts, corrections and exclusions. Paths and
`{previous}` stay literal. Preserve sufficient wording. Restate essential
facts after summaries. Changing a revision does not change the brief.

Use [workflows](workflows.md) for batches or the packaged `assign` action.
Raw `intent.assign` takes `{grant,worker,boundary,task,revision,operation,model,
thinking,prompt}`. Use stable boundaries per disclosure history. IDs: 1–64
ASCII letters, digits, dots, hyphens or underscores, first alphanumeric.
Use live `limits` and `opinionLimits`; the values below are current maxima.
One pending assignment per worker; **new operation per attempt**. Never reuse
reserved IDs. Prompt ≤32,000 UTF-16 units. Route `maxTokens` includes reasoning
and cannot exceed 4,096. Parsed reply body ≤4,000 UTF-16 units.

| Role | Rules |
|---|---|
| `worker` (default) | Continue with the latest `replyTo` run, fixed model, effort and boundary. A ready reply needs confirmed delivery even on the same task. Resolve questions and blocks only on their original task. |
| `secondOpinion`, `council` | Independent, fresh name, no `replyTo`. Add `role`, `question` ≤1,000 UTF-16 units and supporting material only in `prompt`. Check combined `opinionLimits`. |
| `activation:'escalation'` | Only for unresolved issues; independent roles only (never `worker`). Set `escalateFrom` to another model's latest eligible delivered run in this grant, task, revision and boundary; omit `escalateFrom` on non-escalation routes. Rediscover; never infer from list position. No automatic forwarding. |

## Delivery and verification

The packaged program checks both confirmation steps before dispatch.
**Raw callers** must check that `intent.confirm` requires exactly three strings
(`grant`, `run`, `handoff`) and that `intent.workers` accepts an array of strings
in `received` before reserving or sending. Only after
receiving the original body, call `intent.confirm` in that same root with
`{grant,run,handoff}` from the receipt. Require `confirmed === run`. Echo the
returned `delivery` ID once via `intent.workers` with `{focus:[worker],received:[delivery]}`
in that root. Check that the exact run is current and no longer pending.
Never persist either ID. A plain status read or middleware preview cannot
confirm delivery. Pending, superseded, retired, clipped, unverified,
question or blocked replies cannot authorize dependent work. For escalation
also exclude `supersededForEscalation`. A newer withheld run does not displace
a delivered one; late recovery cannot outrank a newer delivered completion.

For a question or block, check the same run in focused status in this root.
Require `diagnosticVerified:true` before using its text or accounting. Otherwise
reconcile the operation. A diagnostic never satisfies a prerequisite.

If the input or scope changes during confirmation, `confirmed` can be
`null`. Discard the copied answer. The packaged direct actions recheck the
exact live run after confirmation and return a supersession notice on
withdrawal. Keep the local IDs and request phases for reconciliation.

Compare the **whole** required set to distinct live `READY_FOR_REVIEW` runs:
grant, worker, operation, task, revision, boundary, model, role and effort must
match. Require current `inputId` on reserved opinions. Recheck after pauses;
Main verifies independently, edits and reports. Stop via `agents.stop` with
`provider:intent:<full run>` and separately stop any owning background task.
`intent.retire` takes `{grant,worker,replyTo:latestRun}`. Local stops cannot
undo disclosure. Follow [recovery](recovery.md); never auto-resend.
