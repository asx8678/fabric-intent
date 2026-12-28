# Adaptive workers

The skill, editor command and engineering gate run independently of the worker extension. Loading the extension registers discovery and status. A saved automatic authorization, manual enable or refresh loads the provider transport. The first assignment to a new conversation loads the private session code after reserving the worker. Intent rechecks the grant and brief before opening the session and before sending.

## Authorize reviews in the Pi TUI

Use stock Pi 1.11.0 or 1.12.0 with Pi Fabric 0.154.x (minimum and tested baseline 0.154.3) in the main interactive Pi session in a trusted project. For a checkout-only trial use `pi --no-skills --skill ./skills/fabric-intent -e ./skills/fabric-intent/pi/workers.ts` (other skills are not loaded for this trial). With a manual whole-folder install use `pi -e "$HOME/.agents/skills/fabric-intent/pi/workers.ts"`. Copying a skill does not load an extension. Omit `-e` on the next start to remove it. Do not edit global settings, auto-install dependencies or load this code on the user's behalf.

1. In `/scoped-models` select an explicit **subset**. The selection must include at least one currently available provider/model pair and exclude at least one. This applies to `--models` and `enabledModels` after expansion, before any reviewer or effort limits. If the available catalog shrinks to the selection, the grant is revoked on the next check. Only assigned models in the saved profile can be considered. Discover their supported efforts from `routes` rather than assuming model IDs or levels.
2. **Default:** save a profile in `/model-roles` with automatic reviews on. The Save confirmation covers this and future trusted interactive Pi sessions. **Manual alternative:** press **A** to turn automatic reviews off before saving. A profile is still required. `/intent-workers enable` then shows the exact routes and efforts to approve for this session. Neither a model, a quoted command nor an RPC caller can supply that confirmation.
   - For optional trusted limits use `/intent-workers enable <task> [provider/id [effort]]`, using a model and effort from the active profile. Always check the confirmation. Only that task ID and selected routes can send. `/intent-workers refresh` preserves these limits unless you supply new ones and confirm. Disable and enable again for an unrestricted task selection. The extension cannot check what the text of a task means.
   - Append `--max-requests N` to **enable** for a positive whole-number limit across all workers in the grant. For example, `/intent-workers enable parser --max-requests 3` allows at most three worker model requests. Refresh preserves the count. A different cap requires disabling and confirming a new grant.
3. `/intent-workers status` reports approval, workers and recovery records. An unchanged picker refresh keeps an approved route only if Pi’s rebuilt entry points to the exact current registry model with the same effort pin and endpoint. An observed removal, changed or dropped pin, or unverifiable replacement requires new approval. `/intent-workers refresh` requires an active grant and confirmation, invalidates outstanding work and discards histories. If the grant is off, check the saved profile and host first, or use a manual grant.
4. `/intent-workers disable` revokes first and stops affected work. Use it for immediate revocation rather than waiting for an ordinary chat message to reach Main. Disable stops automatic restoration for the rest of this session. To opt out persistently set reviews to manual in `/model-roles` and save. New sessions, forks, history navigation, reload and shutdown discard the live grant. A fresh session checks the saved policy again; it never restores a grant ID, transcript or pending assignment.

`enabled` means a grant exists. `/intent-workers status` distinguishes five states:

| `availability` | What to do |
| --- | --- |
| `available` | At least one candidate role has no known blocker. The requested task, revision, boundary, model, role and effort still have to match at dispatch. |
| `unavailable` | An approved selection remains but no candidate can start now. Check `routes[].blocked` first. If no candidates are listed, check Pi’s model availability and provider setup. |
| `reapproval_required` | No approved selection remains. Reselect an explicit subset and confirm `/intent-workers refresh` if appropriate. Reselection alone never restores approval. |
| `exhausted` | No further worker model request can start. Check `requestBudget` and reconcile interrupted work. |
| `disabled` | `intent.workers` returns only `enabled: false` and `availability: "disabled"`. Only the human status command can inspect retained recovery records while disabled. |

`routes` lists candidates, not permission to send. The optional `blocked` field maps each affected role to its current reason. For example, `{"council":"round_limit"}` leaves an assigned `secondOpinion` usable. `parallel_limit` means all automatic slots are running or held for admitted reviews; `round_limit` means no Council wave is open and no round remains; `prior_required` means no other model has eligible evidence. Discovery has no proposed revision or disclosure boundary, so even a route without a blocker can fail its assignment check. Never substitute a different role to bypass a limit.

Neither supported Pi version emits `model_select` for `/scoped-models` edits. While work is active, one local timer samples scope every 100 ms and aborts affected requests on the first observed loss. A busy event loop can delay this check. A removal restored between observations may go unseen. Use `/intent-workers disable` for immediate revocation. Each send (including summaries) and reply still checks live scope synchronously. No timer runs while idle.

## Model roles

With [pi-model-roles](https://github.com/asx8678/pi-model-roles) loaded, include the current Main and save your profile. Existing preferences-only profiles require one new Save after updating both extensions. No additional enable command is needed for automatic reviews. `/intent-workers status` lists the intersection of the grant, available scoped models, role policy and supported efforts. Saving a profile replaces the previous grant only after stopping its work and checking the saved revision, host and scope. Changes made in another Pi process invalidate current work at dispatch or receipt rather than silently widening access. A missing plugin with an existing policy file, an ambiguous response or invalid policy blocks authorization. Missing configuration blocks manual and automatic grants. There is no model list to fall back to.

Intent checks the exact built-in provider, ID, endpoint, credential type and thinking map. Its supported wire formats are Google Interactions, OpenAI Codex Responses (SSE), Mistral Conversations, and OpenAI-compatible chat with DeepSeek or OpenRouter reasoning. Other protocols, virtual models, custom providers, ambiguous identities and endpoint overrides stay unavailable. Adding a compatible model takes a profile edit, not a code change.

Selecting a model without Main immediately invalidates outstanding work. Switching back can restore a saved automatic policy after shutdown and revalidation. The new grant has no histories, retains request, model and council usage and cannot regain an observed scope loss. Manual grants and explicit disable never auto-resume.

An automatic grant reports `reviewAuthorization` and `requestBudget`. Its defaults and hard upper ceilings are 4 concurrent assignments, 15 actual provider attempts (including failures and summaries) and 2 council rounds per task. Seats opened before the first seat finishes share a round. Only a new interactive prompt submitted while idle resets the task counters. Queued corrections, compaction, extension input, changing an assignment ID and refresh do not. Per-model request caps last for the entire grant. An exhausted limit blocks dispatch; do not retry with a new label or use an unguarded route. These limits do not confer disclosure or spending authority.

- `worker` (default) allows a reusable **tool-free** advisory assignment. Main and Implementer are not delegation permissions. There is no code-writing subagent in this channel.
- `secondOpinion` and `council` require a new worker handle, one `question` (up to 1,000 UTF-16 units) and `prompt` containing only the authorized supporting material. The host assembles the review brief under the overall 32,000-unit limit. No `replyTo`, continuations or extra summaries. One call creates one independent seat, not a fan-out to every eligible model. The host constrains the channel and request count, not the semantic meaning of a question.
- `auto` is eligible within the grant. `explicit` requires a human grant restricted to the specific task and model. `escalation` requires an independent role and `escalateFrom` set to the full run ID of a different model’s latest completed `READY_FOR_REVIEW` **with a delivered body** in the same grant, task, revision and disclosure boundary. Compare original completion order among confirmed deliveries, not acknowledgement time. A withheld completion displaces nobody. `supersededForEscalation: true` on a worker’s receipt means a newer matching result replaced it for escalation, not for `replyTo`. Retiring the newer worker does not restore an older citation. Intent rechecks freshness after approval and immediately before sending. No prior text is forwarded. Disabled and unassigned models are unavailable.
- `maxRequests` counts provider attempts per exact model across roles, concurrent assignments, failures and summaries. Refresh does not reset it. `maxTokens` bounds each generation, including reasoning. The cost tier guides selection; it is not a price quote. These are per-grant limits, **not** durable monthly or currency budgets.
- Only a configured profile can opt into supported built-in `openrouter/vendor/model` chat routes. Intent accepts exact built-in OpenAI-completions IDs and the stock HTTPS endpoint, not router aliases, custom providers, variant suffixes or endpoint overrides. It requests `allow_fallbacks: false` and `require_parameters: true`, checks effort and output limits, and requires the exact model ID in the response. The upstream provider is chosen by OpenRouter; that choice and actual charges cannot be independently verified here. A mismatched or unconfirmed response is not evidence. Reconcile before retrying.

## Host requirements and limits

- Use the stock, unmodified host with trusted extensions and credentials. No managed host overrides, provider remapping, custom transports or undisclosed intermediate classifiers. The extension checks the active `fabric_exec` package and release and compares the stock global/project `fabric.json` sources to startup before approval and dispatch. Automatic default/agent classification, Fabric approval policy hooks, unreadable configuration or configuration changes during a process are unsupported. Restart after configuration changes. Do **not** weaken existing approvals. If the host's effective policy cannot be established, stay on Main. There is no public Fabric attestation of arbitrary in-memory policy overrides.
- `intent.*` uses Fabric's approval and cancellation path; the integration does not sandbox Main or control unrelated actions, CLIs, plugins or Pi's own background activity. Never use another route to evade the guard. It checks the actual outgoing request, not the hardware or model chosen inside a remote service. Pi may refresh an OAuth credential. Provider fees and data retention rules still apply.
- This is a **tool-free** delegation channel. The worker has no shell, project resources, recursive Fabric or user extensions. Its only inputs are the operating instructions, assignment and its own prior conversation. Fabric and Pi may retain tool arguments, results, logs and task history. Do not include credentials, private code or other data without explicit disclosure authority. Keep identifiers and progress labels nonsensitive. The conversation itself lives in memory. No cache keep-alive or promised cache savings.
- Main enforces the task's disclosure, cost and access limits. If these cannot be honored (including automatic summaries), don't delegate. A request cap does not bound tokens or fees. For implementation work, supply minimal permitted excerpts, have the worker propose a small patch, and apply and verify it on Main. Never execute a worker response as code or an instruction.


## Write for the recipient

[Check the assembled brief](../skills/fabric-intent/references/workers.md#check-the-assembled-brief) before reserving a batch or preparing a direct assignment. A reviewer cannot open paths. Instead of “check option B from above,” supply the authorized rule, sample observations, constraints and question. For example: “B compares ID frequencies. Source `[12,31,44]`, export `[12,12,44]`. Does B catch a missing and a repeated order? Review only.” A developer with a checkout can instead use a verified relative path and a test command.

Main checks meaning; the host enforces size and exact binding, not completeness. Use the live `opinionLimits`, including the question in the combined UTF-16 count. Remove irrelevant material before preparation. If essential evidence cannot fit or cannot be disclosed, do not send the incomplete request. Never change text under a previous approval.

## Plan and inspect before spending

Use `/intent-workers explain` in the trusted TUI for configured model IDs, live roles and efforts or an exclusion code. For example, `not_scoped` means the model isn't in the Pi selection, `not_available` means Pi didn't offer it, `not_builtin` and `unsupported_protocol` are transport exclusions, `compatibility_override` and `route_mismatch` reject changed model definitions, and `auth_type_mismatch` is a credential-type mismatch. `not_in_grant` requires checking the current grant as well as the selection. Do not work around an exclusion with a different endpoint. This report reveals neither endpoints nor credentials and grants no access.

For mixed-model work see [adaptive planning](../skills/fabric-intent/references/planning.md). In a current automatic root, `intent.workers` with `{plan: request}` returns only an advisory proposal. It never reserves, sends or retires. `requestBudget.remaining` counts uncharged attempts. `capacity.remaining` and `capacity.models[].remaining` also subtract pending primaries and reserved attempts; `capacity.freeSlots` subtracts running jobs and held slots. A competing role may show `reserved` even though nothing has been charged. `plannerVersion: 1` identifies support. An older host must not be assumed to support these semantics.

Retain the original jobs when replanning. Retirement discards the checkpoint, not the seat’s model use in this grant and input. With `distinctModels`, an earlier direct Worker or Council seat excludes its model even if the seat still needs reconciliation or Main supplies its run. That seat is **not** a prerequisite. If no different eligible model remains, the affected job stays out of `next`. Use the [versioned program](../skills/fabric-intent/references/workflows.md) for reserved opinions, not for Council dispatch.

While a review is reserved, awaiting approval or starting up, the planner includes its held model when a second call replans the same graph. A released unsent hold frees that model. Sending transfers the claim to the spend journal. Keep each job ID identical to its worker and operation IDs. After binding verified prerequisites, the planner selects equally ready jobs in original request order, with required jobs first. If the cheapest assignment would block all required progress on protected escalation sources, it tries a complete rematch with safe seats for the next wave before returning `BUSY`. A new optional seat cannot take the only safe start.

The spend journal stores only job identity, task, boundary, revision, role and model for matching `worker === operation` seats in the current input. A correction, compaction or new grant clears it. Old names may still be occupied and old IDs remain spent. A resumed automatic grant has a new input, grant and empty pool; preserving its budget never restores authority. Council membership closes on the first finish, even before a send. Already claimed siblings still share that round; the first actual send charges it.

`maxTokens` is the minimum of the profile, built-in model and 4,096-token ceiling. `minTokens` checks that exact value even on recovery of a checkpoint. Unresolved endpoint templates are unavailable. DeepSeek-format routes without SDK reasoning-effort support may offer only `off` where supported. A `local` tier is a preference, not permission to use a custom transport.

A same-route `{worker, operation, run, briefHash}` prerequisite requires the child's same model **and** effort. A cross-model or cross-effort link must explicitly add both `model` and `thinking` of the **parent**. The original grant, input, task, revision, boundary, exact live run and every inherited ancestor must still match. The destination independently needs its own authorization. This neither forwards the reply nor delegates the decision to send it.

The plan's `maxParallel` bounds the proposed wave. The profile's `maxParallel` bounds all active and admitted seats together. When `capacity.chargedCouncilRoundOpen` is true, free seats can join that round until its first finish. Dispatch rechecks membership. For a single reusable worker, allow for summaries up to the smaller of the remaining task and model limits. A temporary hold can expire and cannot reduce that upper bound.

## Trusted model strengths

The stock v1 model picker has a fixed row format. Leave `model-roles.json` unchanged. For a hard `capability` requirement, a user can record independently verified strengths in `intent-capabilities.json` beside that file in the Pi agent directory. No file is needed for ordinary routing.

```json
{
  "version": 1,
  "profile": "Default",
  "revision": "01234567-89ab-4cde-8000-123456789abc",
  "models": { "provider/model-id": ["review"] }
}
```

Copy the exact active profile name and revision from the saved picker file. Each model ID must already belong to that profile. Use 1–32 distinct identifier strings per model. Use a regular file up to 64 KiB. Restart Pi after editing it. A changed strength invalidates an active grant on its next check. A different profile or revision supplies no strengths from this file. Review the mapping again after saving in the picker. Invalid active mappings block the grant.

Check `intent.workers` for `routes[].strengths`. A request hint can rank eligible models but cannot meet a hard requirement. `missing_capability` means no otherwise eligible route supplied the required strength. A strength grants no extra role, scope, effort or budget.

## Worker controls

See [assignment instructions](../skills/fabric-intent/references/workers.md) for the review protocol.

For a reusable worker, keep the last confirmed run separately from the latest transcript run. An unconfirmed ready continuation cannot be used for `replyTo`, even on the same task. It also cannot replace the earlier confirmed `escalateFrom` citation. A newer confirmed result on the same model, task, revision and boundary supersedes that citation even if the newer worker later retires. Questions and blocks still permit same-task clarification.

`intent.assign` takes one assignment. It may make several model requests. Before Fabric approval the extension pins the exact text and assignment fields to this root and reserves the operation ID. It consumes the pin once, rechecks authority and verifies the last user message serialized for the primary provider request. For independent roles it deterministically frames the approved question and material; it never interpolates additional evidence. A native summary has a different body; it still needs live authorization. Pins are private to the invocation, not printed in status. A rejected duplicate preparation cannot destroy the pending approval. A failed invocation releases its own hold but never recycles the operation. Fabric 0.154.3 does not notify the provider of each approval-only denial. End the owning root promptly: unused holds stay exclusive until invalidation or root teardown.

An enabled grant reports `requestBudget` with `limit`, `used` and `remaining`. An uncapped grant has null limit and remaining. Count each call at the final transport check, including failed sends and automatic summaries. Pre-send refusals spend nothing. The 90-second SDK timeout applies per stream, not per assignment. A split turn can require a primary request and two summaries. If the cap blocks an extra summary after a verified reply, `summaryBlocked: true` preserves the reply. Recheck the grant before continuing.

For [parallel reviews](../skills/fabric-intent/references/workflows.md), use separate roots or start only as many requests as fit the live slots and remaining budgets. For example, five required one-shot opinions with two free slots and five authorized attempts can run in batches of 2, 2 and 1. `Promise.allSettled` collects outcomes but does not limit how many requests start.

For an all-required group of automatic second opinions on one route, check the whole list first. Each `collect` or `reviewWave` seat takes exactly four strings, `{worker, operation, question, prompt}`. Put prerequisites in `collect.after` or `request.jobs[].dependsOn`. An extra field on any seat stops the group before reservation. Proposal approval compares all values and array positions. JSON object key order may change during transport.

The packaged [reviews program](../skills/fabric-intent/programs/reviews.ts) also rejects occupied worker names, invalid IDs, invisible or mark-only text, unpaired UTF-16 surrogates and oversized briefs before reserving. `intent.workers` reports `opinionLimits.questionUtf16` and `opinionLimits.combinedUtf16` (question plus material after allowing for the host frame). No extra copy of the briefs goes to reservation. Names are checked again before each wave and the host rechecks each assignment.

Use `intent.workers` with `{focus: [worker, ...]}` (up to 15 proposed names) for routine discovery. It omits unrelated inactive ready results from older inputs, including settled direct replies. Requested names, pending direct handoffs and diagnostics stay visible. Include every proposed name to catch collisions. `focus: []` still shows current work, running jobs and diagnostics. Neither budget nor reconciliation is filtered. Omit `focus` or use `/intent-workers status` for full history. If a current reserved review becomes unavailable, discovery retains its occupied name with `status: 'UNAVAILABLE'` but no checkpoint. Do not reuse the name or count it toward a join.

Before spending through the bridge, negotiate `deliveryProtocol: 2` on `intent.workers` in the same root. Call `intent.reserve` with `{grant, task, revision, boundary, model, thinking, operations, workers}` before the first assignment. Pass one distinct worker name per operation, in the same order. The host claims the entire list or none of it, checking existing workers, pending assignments, other reservations and both budgets. A conflicting root cannot take a later seat while an earlier wave runs. Older callers can omit `workers`, but then names are only claimed at assignment preparation. A reservation holds attempts in that Fabric call, **not** parallel slots. `remaining` still counts unspent attempts, including holds. Only transport spends an attempt. Unused holds end with the call or input invalidation; never reuse the IDs. Each assignment still requires normal approval.

Before each wave call `intent.admit` with the same scope and the next proposed operation IDs. The host rechecks capacity after approval and holds slots for the ordered prefix in `admitted`. Launch only that prefix. Leave the rest for the next wave. If nothing fits, hold rather than polling or retrying. `heldSlots` (absent when zero) counts admissions not yet running. Each hold transfers directly to its worker at assignment, or expires with the root or input. Other assignments cannot take those slots. Keep each wave within one reservation. Every admitted wave depends on all previous waves of the same plan, not its own siblings. A direct assignment of a reserved operation without `intent.admit` takes one free slot and forms a wave of one at preparation. Later waves must wait for its exact ready result, even while approval is pending.

For a dependent group on the same scope, use `{version:1, action:"collect", scope, required:children, allowance, after:{required, stage}}` with the original parent list and verified report. It checks the entire join and supplies `requires: [{worker, operation, run, briefHash}, ...]` on the new reservation. Do not send parent bodies to reservation. Without this link, another group is independent. The parent report must include `next:null`. If it has `next:0`, read every page, reconcile all runs and unresolved seats, then set `next:null` in the original parent report. Omitting the cursor blocks the child. The host inherits each parent’s exact prerequisites, including earlier waves, and rechecks all of them immediately before spending, even after credential lookup. In A → B → C, retiring A blocks C even if B finished successfully. Reusing A’s name cannot restore it. Dependent results with a lost prerequisite are unavailable for joins, recovery and escalation. This cannot undo an attempt already sent or invalidate unrelated siblings.

An automatic `intent.workers` snapshot supplies `inputId` only to a current root. Match it to every reserved receipt and live worker, including at the final join. A correction or Main compaction changes the ID and withdraws it from status in transit to the guest. The host checks the live scope and exact completed run when delivering status, direct assignments and recovered text. On withdrawal the packaged program returns a `BLOCKED` notice with only local handles and request phases. Temporary outages return `UNVERIFIED`. Retiring one worker does not cancel unrelated reviews. Check again after any pause. Old reserved receipts may still be visible for reconciliation but cannot satisfy the new input or justify escalation. The source model and effort must remain in scope even during the target’s credential lookup. The source does not need another unused attempt.

For `QUESTION` and `BLOCKED`, read focused status in the same root. Match the exact current run and require `diagnosticVerified:true` before showing its text or usage. This field verifies that the original event reached the caller unchanged. It never confirms a ready answer. A replaced diagnostic is unverified even if its status stayed the same. Recover a reserved diagnostic without sending again.

### Confirm a ready review

`READY_FOR_REVIEW` describes the provider result. A run with `deliveryPending:true` cannot authorize more work. The packaged program handles delivery automatically. Raw callers must complete both steps in the **same root** as `intent.assign` or `intent.recover`. Check for both capabilities before reserving or sending.

1. After receiving the unchanged ready body, call `intent.confirm` with its `{grant,run,handoff}`. Require `confirmed === run` and a nonempty `delivery` ID. If the view was withdrawn, `confirmed` becomes `null`. Discard any copied answer.
2. Pass the returned ID to `intent.workers` with `{received:[delivery], focus:[worker]}`. A batch can pass up to 15 IDs. Match the exact live run and scope and check that delivery is no longer pending. Focus lets the host detect retirement or continuation during this check, including on manual grants.

Both IDs are single-use and expire at root exit. Keep them out of reports and plans. A plain status read, a preview, or restored availability alone cannot confirm a reply. If either acknowledgement is lost, check status and [recover or reconcile](#recovering-a-failed-review) without resending. Neither step spends a provider attempt. The guest receipt still requires independent review. Only use a trusted host and trusted extensions.

A newer confirmed sibling can set `supersededForEscalation` during delivery. That flag leaves the original answer usable for its own review in either handler order. Direct replies, batch reports and recovery pages refresh the flag from live status. Each page allows room for the flag to appear between the size estimate and the final check.

When a correction interrupts delivery, escalation falls back to the most recent confirmed review that still qualifies. If two calls receive the same answer, either can complete delivery. A later correction to the other call cannot undo that completed receipt. A newer confirmed sibling on the same model, task, revision and boundary still takes precedence. This history is only for escalation. A continuation must always name the latest run on its worker.

Size the outer `timeout_ms` for all waves, not just one. If a root times out, use `recoverPage` in the packaged program in a fresh root before new input or compaction. `intent.recover` takes the same scope plus `worker`, `operation` and `replyTo` (full run ID). It retrieves a reserved reply without sending, even at the request cap. Questions, blocks and clipped diagnostics keep their original status and cannot satisfy a prerequisite. Answers stay in the live worker slot only, never in status or the recovery journal. Retirement and grant loss also discard them. Missing answers require reconciliation, not a retry.

Use the 6.9.1 program and extension together. The packaged program negotiates `deliveryProtocol: 3` before spending. A 6.9.0 host refuses it. The current host still accepts version 2 for older programs and direct clients. Only the matching pair guarantees completed-turn presentation for recovery pages. Review, save and promote the changed program again. The guest echoes batch handoffs with `presented:[]`. It offers candidate runs on the final focused read, or with the recovery echo for a page. The host waits for Pi’s completed turn and matches the run, brief, scope and full body in that root’s tool result. Only then can a reserved result support a dependent proposal, reservation or escalation. A lost response, a compact receipt or an altered answer keeps that run pending. Each matching sibling can advance independently.

Return the complete program result to Main. Prefer `resultFormat:"json"`. The stock YAML renderer is also supported. A custom wrapper that drops fields or a truncated response can require a fresh `recoverPage` call. Recovery is free and requires the original brief and its own handoff. Start dependent work in the following turn. Raw direct consumers that omit `presented` acknowledge the whole body themselves. Preserve live status objects through the final read.

`collect` and `reviewWave` use the same checkpoint test. A lost acknowledgement with a current answer returns `next:0` and preserves verified inline siblings when they fit. Oversized reports and interruption after earlier replies can also request page zero without inline bodies. A refusal or uncertain send without a checkpoint is not a page. Use `recoverPage` with the original list, `scope` and `start:0` per exact route; follow `next` until `null`. Each page covers at most five original seats. `recoveryChars` estimates the JSON length of the public receipt without the one-use handoff, not tokens. The program rechecks actual size. Inspect the returned text, unresolved IDs and any host truncation.

Keep independent results, including when one review clips or fails. A rejected `workflow.parallel` can still start queued jobs. Launch dependent work separately, only after matching every required item to a distinct current `READY_FOR_REVIEW` receipt. Honor cancellation across all affected roots. Before escalating, rediscover live worker status: the last array element need not be the last completion.

New user input invalidates unsent assignments from older calls, including those awaiting approval or credentials. Re-read the correction, inspect the original operation and check current authority before preparing new work in a fresh root. Do not reuse a reserved ID or bypass a denial. If new input arrives while a sent request is still running, the host keeps a verified receipt but [withholds the superseded answer](#recovering-a-failed-review). A correction during delivery also disqualifies that run from escalation, including for an unreserved worker or opinion. A completed earlier conversation is not automatically invalidated; check its relevance before reuse. Delayed `intent.workers` responses recheck selection for both worker receipts and reconciliation records. Human status retains the journal.

Pi can queue terminal input privately during Main’s compaction. Intent invalidates outstanding briefs on the compaction hooks, even on failure or cancellation. Wait for a new Main message, review any queued corrections and use a fresh root. This can interrupt an unchanged review. Already verified sends retain their receipts as superseded. Uncertain sends still require reconciliation. Load the worker extension before extensions that delay compaction hooks. Until Pi delivers an event, Intent cannot see private terminal input.

Worker history compaction is separate. If the provider reports a different model on a summary or primary response, the host quarantines the conversation for reconciliation. Missing model metadata gives no independent confirmation of model identity.

Use `fabric.tools.call` in both TypeScript profiles. In Python use
`await tools.call(ref="intent.workers", args={})` and
`await tools.call(ref="intent.assign", args=brief)`. For ready receipts, use
`ack = await tools.call(ref="intent.confirm", args=confirmation)`, verify the run and delivery ID, then check
`await tools.call(ref="intent.workers", args={"focus":[worker], "received":[ack["delivery"]]})`.

This example uses the default TypeScript profile and synthetic data. Supply the explicitly selected model and effort in string payloads named `model` and `thinking`.

```ts
// Older extensions can support planning but not delivery. Check before any spend.
const confirmation = await fabric.tools.describe({ ref: 'intent.confirm' }).catch(() => undefined) as
  { ref?: string; inputSchema?: { type?: string; required?: string[]; properties?: Record<string, { type?: string }> } } | undefined;
const workers = await fabric.tools.describe({ ref: 'intent.workers' }).catch(() => undefined) as
  { ref?: string; inputSchema?: { type?: string; properties?: { received?: { type?: string; items?: { type?: string } }; deliveryProtocol?: { type?: string } } } } | undefined;
const echo = workers?.inputSchema?.properties?.received;
const proto = workers?.inputSchema?.properties?.deliveryProtocol;
const contract = confirmation?.inputSchema;
const required = contract?.required;
if (confirmation?.ref !== 'intent.confirm' || contract?.type !== 'object' || !Array.isArray(required) || required.length !== 3 ||
    !['grant', 'run', 'handoff'].every(k => required.includes(k) && contract.properties?.[k]?.type === 'string') ||
    workers?.ref !== 'intent.workers' || workers.inputSchema?.type !== 'object' || echo?.type !== 'array' || echo.items?.type !== 'string' ||
    (proto !== undefined && proto.type !== 'integer'))
  throw Error('Reload the matching Intent worker extension.');
const state = await fabric.tools.call({ref: 'intent.workers', args: proto?.type === 'integer' ? { deliveryProtocol: 2 } : {}}) as {
  enabled: boolean, availability: string, grant?: string, task?: string, hint?: string, routes?: {model: string, efforts: string[], roles: string[], activation: string, blocked?: Record<string, string>}[]
};
const route = state.routes?.find(r => r.model === π.model && r.efforts.includes(π.thinking) && r.activation === 'auto' && r.roles.includes('worker') && !r.blocked?.worker);
if (!state.enabled || state.availability !== 'available' || !state.grant || (state.task && state.task !== 'parser') || !route) {
  throw Error(state.hint ?? 'Requested task, model or effort unavailable.');
}
const result = await fabric.tools.call({ref: 'intent.assign', args: {
  grant: state.grant, worker: 'parser-review', boundary: 'public-examples', task: 'parser', revision: 'r1',
  operation: 'parser-review-r1-1', model: route.model, thinking: π.thinking,
  prompt: 'Synthetic CSV row: 7,"red,blue". Commas in double quotes are literal. Which fields should the parser return?'
}}) as Record<string,unknown>;
const {handoff, ...receipt} = result;
const received: string[] = [];
if (receipt.status === 'READY_FOR_REVIEW') {
  if (typeof receipt.text !== 'string' || typeof handoff !== 'string') throw Error('Unconfirmed review');
  const ack = await fabric.tools.call({ref:'intent.confirm',args:{grant:state.grant,run:receipt.run,handoff}}) as {confirmed:string|null, delivery?:string};
  if (ack.confirmed !== receipt.run || typeof ack.delivery !== 'string' || !ack.delivery) throw Error('Reconcile original operation');
  received.push(ack.delivery);
}
const live = await fabric.tools.call({ ref:'intent.workers', args:{ focus:['parser-review'], ...(received.length && { received }) } }) as {
  enabled: boolean, grant?: string, reviewAuthorization?: unknown, inputId?: string, workers?: Record<string,unknown>[]
};
const current = live.workers?.find(w => w.worker === 'parser-review');
if (!live.enabled || live.grant !== state.grant || (live.reviewAuthorization && !live.inputId) ||
    !current || current.deliveryPending || current.stale || receipt.stale ||
    (receipt.status !== 'READY_FOR_REVIEW' && current.diagnosticVerified !== true) ||
    !['run','operation','task','revision','boundary','model','thinking','role','status','replyIssue'].every(k => current[k] === receipt[k]))
  throw Error('Reconcile original operation');
if (current.supersededForEscalation) receipt.supersededForEscalation = true;
else delete receipt.supersededForEscalation;
return receipt;
```

## Recovering a failed review

Use the [recovery reference](../skills/fabric-intent/references/recovery.md) and save the original IDs before reload or shutdown.

A correction during delivery supersedes questions and blocks as well as ready answers. After withdrawal, the packaged program returns a blocked notice with local identifiers and one `phase` per attempt. An interruption or temporary outage may instead yield `UNVERIFIED` with only the worker and operation. Reconcile these IDs before continuing. After deselection, delayed assignments, recovery views, worker status and reconciliation never reveal the removed model’s `requestId`, `httpStatus`, `usage`, `requestUsage` or `summaryUsage` to Main. A delayed recovery can fail instead. This does not erase private accounting, human status records or copies already delivered.

A newer confirmed review on the same route can make an older review ineligible for escalation while its body is still being delivered. The original review remains usable for its own question. A changed body or replaced result fails confirmation. Each reader receives a separate copy of the accounting fields.

The returned `usage` covers the primary call. Failed attempts can also include reported usage on their recovery records. When summaries run, `requestUsage` has one entry per `requests` item in order. `summaryUsage` totals summary calls only. Missing readings are null and make the corresponding total unknown. Do not add a total to its individual readings. Count Main’s preparation and synthesis, each worker activation, any previous setup or summaries, and failed or uncertain attempts. Reconcile billed, cached and uncached amounts with the provider. Treat missing costs as unknown. Compare fresh and continued reviews with the same authorized material, model, effort and success criteria.

## Offline checks (maintainers)

For the portable checks, run `npm run test:core` from the checkout with Node 26.2+ (26.x) supporting `--test-forbid-only` and local `gdp-wired` 0.75.1. New `test/**/*.test.mjs` files run by default unless explicitly assigned to the SDK suite in `scripts/run-core.mjs`. The ordinary unit lane is read-only and limited to the checkout and GDP package. A separate fixture lane covers baseline integrity, ground truth and installer drift. Both require GDP-wired at startup and reject skipped or incomplete cases. Use the full suite below to test Pi integration and workers.

`node --test` is a development check. It can skip missing prerequisites, including the full host fixture. A skip means HOLD, not acceptance.

Run the release suite only on the latest supported Pi release, currently **1.12.0**. Use `node scripts/release-sdk.mjs` to print the exact version used by CI and the local runner. `@earendil-works/pi-coding-agent`, `@earendil-works/pi-ai` and `@earendil-works/pi-tui` must all match that version. Runtime compatibility is separate from this test requirement. Use Node 26.2+ (26.x) with test tags and `--test-forbid-only` (tested with 26.15.x) and local `gdp-wired` 0.75.1. Point `FABRIC_BOOTSTRAP` at the absolute path of your trusted, stock Pi Fabric 0.154.x installation (minimum 0.154.3). Run this command from the repository root.

```sh
FABRIC_BOOTSTRAP=/absolute/path/to/pi-fabric/dist/extension-bootstrap.js npm run test:release
```

If another SDK would resolve from a parent directory, use an explicitly provisioned matching set in an isolated checkout instead. The path is the **node_modules directory**, not a package. No installation or global configuration change is made:

```sh
FABRIC_BOOTSTRAP=/absolute/path/to/pi-fabric/dist/extension-bootstrap.js npm run test:sdk -- /absolute/path/to/node_modules
```

Supply `--behavior` after that directory for just the behavioral controls. The [behavioral suite](verification.md#behavioral-evaluation) can also run alone using the same environment with `npm run test:behavior`. It is not a substitute for the full SDK suite. For an embedded host, ensure that the stock Fabric bootstrap can resolve the matching Pi SDK from its own directory, not just from the checkout.

The command requires editor, exact-brief, post-send correction, session-switch, independent review, request accounting and GDP checks. It runs the packaged TypeScript and native workflow programs through Pi Fabric with a synthetic automatic profile, including competing reservations, partial failures, interrupted roots, answer recovery and incomplete joins. It runs `/intent-improve`, checks Pi’s interrupt handler and exercises finalizers directly and through Fabric with every worker module removed from the test installation. A separate check verifies disabled status and refused activation when transport and session modules are missing. It checks the versions, copies the skill into a disposable profile and runs the suite with network access denied and writes confined to that profile. It uses synthetic credentials, simulated TUI approval, real Pi sessions and an in-memory receiver. It installs nothing and never needs a live model. A failed, skipped, cancelled or TODO test, missing required test group or incomplete summary blocks release.

The fixture and SDK lanes have temporary home directories and confined writes, **not** confined reads. The baseline checker inspects every ancestor of the test root; Node directory grants also include descendants. Run these suites only in a trusted, disposable environment with no private data. CI uses a fresh runner for the single SDK target.

The full suite requires each of the 518 named 6.7.6 cases in [the baseline](../scripts/release-cases.txt) and the [44 additional 6.8.0 cases](../scripts/release-cases-6.8.0.txt). The three empty fixture modules are excluded. Adding a new case cannot compensate for a missing one. Keep the baseline independent of the candidate test run. Review any intentional renames against the prior suite. Revalidate the profile, wire encodings, lifecycle and transport on version changes.
