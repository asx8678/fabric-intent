# Recover without retrying

Keep the original operation, grant, task, revision, boundary, route, effort,
worker and full run. Use distinct workers and operations and the original
question and prompt. A changed brief leaves the answer unresolved. Report the impact, what remains verified and the next
safe action. Missing data is not proof of no send. Keep independent results.

| Observation | Action |
|---|---|
| `next:0`, lost acknowledgement, timeout or oversized report | Before new input or compaction use [recoverPage](workflows.md) in a fresh root with original scope and seats. Start at index 0, follow `next` until **null**, not falsy. Check actual sizes and unresolved IDs. Inline siblings may remain; oversized reports omit bodies. Pages do not send or establish coverage. |
| `deliveryPending:true` | The run cannot authorize a continuation, dependent work or escalation. A lost `handoff` or `delivery` ID expires at root exit. Recover a reserved reply with `recoverPage` in a fresh root. For an unreserved ready reply, reconcile and retire the worker if either ID is lost. Do not resend. |
| `confirmed:null` | The reply was withdrawn during confirmation. Discard the copied text and recheck the scope and input. Keep the operation ID, run and request phases. |
| `UNVERIFIED` or `next:null` without a checkpoint | Reconcile every missing operation. A refusal alone is not a page. No automatic retry. |
| `stale`, `replyIssue:superseded`, changed input, scope, grant or compaction | Discard obsolete text, not receipts. Wait for current input and check the new scope and brief. Never restore old authority. |
| `QUESTION` or `BLOCKED` | Resolve only with authorized information. Preserve other evidence. A fresh independent consultation needs its own authority and new IDs. |
| `invalid_format` or `truncated` | Bad prefix, invisible or invalid body, or clipped text. Not complete evidence. Check the reply-body limit separately from generation tokens. |
| `No request sent` | Only if confirmed, no pending effect and still authorized: repair the cause and use a new operation. For `Conversation preserved`, keep the prior `replyTo` and scope. For `Conversation reset`, start fresh. |
| `RECONCILE`, unresolved stop or ambiguous send | Do not resend. Match `operation`, `run`, model, failure `code`, every request `phase`, `httpStatus` and available `requestId` in `/intent-workers status`. Check provider history and pending work. IDs correlate, not deduplicate. HOLD unresolved effects. |

`startup` or `credentials` can precede a primary send; check earlier attempts
before concluding none occurred. `unconfirmed_stop` means local shutdown is
uncertain. `unexpected_tool`, `compaction` and `unverified_reply` never supply
evidence. `http_error` covers other unsuccessful HTTP responses. Check provider
records for prior sends; no code alone is a billing receipt.

After an unconfirmed retirement, wait for the turn and any pending request to
settle. Reconcile the original operation, then retry `intent.retire` with the
same grant, worker and full run in `replyTo`. This closes only that worker,
preserves the reconciliation record and sends no new request.

`request_limit` may follow an earlier spend; `summaryBlocked:true` preserves a
verified primary reply when a cap blocks an extra summary. `authentication` (401), `forbidden`
(403), `rate_limit` (429) and `provider_error` describe provider responses.
`output_limit` means generation exhausted, including reasoning. `empty_reply`
means no visible text at all. Neither these nor `timeout`, `transport`,
`model_mismatch` or `response_error` prove no charge. `scope_lost`, `revoked`
and `cancelled` are local stops. Do not change effort, route, or retry silently.

Human status retains minimal records in memory for the original root session,
including after retirement, refresh and disable. Save needed IDs before leaving
or reloading. `intent.workers` limits provider receipts to approved tasks and
available models. A local stop handle is not permission to resume.
