# Scoped reviews

Use only when helpful or required during active Intent work. Honor requested
reviews even for simple questions. Otherwise answer simple questions directly.
Stay on Main for version checks or “do it yourself”. Stop affected
assignments on request. Approval requires the human Pi TUI. Never install or
enable the extension for the user. A grant confers no disclosure authority,
spending budget or permission to act.

## Choose a reviewer

From a fresh root `fabric_exec` use `await fabric.tools.call({ref:'intent.workers', args:{}})`
in TypeScript or `await tools.call(ref="intent.workers", args={})` in Python.
Disabled status grants no access. Check the live grant,
task restriction, route and effort. A grant may have no eligible route.
Respect reapproval, refusal and cancellation. Never substitute a model,
effort or unguarded path. If unavailable, keep optional work on Main and
report any required opinion blocked.

## Check the assembled brief

Reviewers have no tools or project access. Share the smallest authorized
excerpt or fixture, a concrete question and the limits. Check the final
text against corrections, evidence, exclusions and the result needed.
Substitute intended values yourself. Paths and `{previous}` are literal.
Preserve sufficient wording. Restate changed rules and essential facts after
summaries. Changing the revision alone leaves the brief unchanged.

Choose a stable `boundary` for data allowed in one history. Never relabel
material to evade limits. Use fresh workers for independent reviews and
different boundaries. Check live limits. A prompt can contain 32,000 UTF-16
units, a parsed reply body 4,000. Each provider request allows 4,096 generation
tokens including reasoning. Ask a focused question without suggesting a verdict.

One assignment can send a primary request and multiple paid summaries.
For a strict call limit, require a human grant with `--max-requests N` and
check `requestBudget.remaining` across all reviewers. Never exceed a narrower
user limit. If the grant cannot enforce it, stay on Main. The cap covers model
requests, not money. Count all `requests`, including failures. Add `summaryUsage`
to primary `usage` only when reported. Missing usage or charges are unknown.

## Assign and verify

Use the same kernel API to call `intent.assign` with
`{grant, worker, boundary, task, revision, operation, model, thinking, prompt}`.
Use distinct operation IDs of 1–64 letters, digits, dots, underscores or
hyphens starting alphanumeric. One outstanding assignment per conversation.
For independent reviews use separate roots or catch each failure inside the
batch (e.g. `Promise.allSettled` in TypeScript). An output limit on one review
should leave its siblings running. Honor collective cancellation. For background
chains set `background: true` on the root tool and await results inside.
Match the full grant, operation, worker, run, task, revision, model,
effort and boundary. Ignore stale and duplicate evidence.

- Continue with `replyTo` naming the latest run. Keep worker, boundary,
  model and effort fixed. Resolve QUESTION or BLOCKED on the same task.
  For READY_FOR_REVIEW, verify independently before relying on the result.
  Main applies changes and declares completion.
- After input changes or Main compaction, inspect outstanding sends, wait
  for current input and recheck the brief and permissions in a fresh root.
  Superseded replies retain receipts. Never use obsolete text.
- Stop an active participant via `agents.stop` with ID `provider:intent:<run>`
  using the full run ID. Stop owning background tasks separately. Discard
  history via `intent.retire` with `{grant,worker,replyTo:latestRun}`.

## Recovering a failed review

Check [recovery](recovery.md) on interruption, clipping, refusal, failed
stop or uncertain delivery. Never resend automatically. A local stop
cannot retract disclosure. Preserve the original operation for reconciliation.
