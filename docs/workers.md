# Adaptive workers

The skill, editor command and engineering gate run independently of the worker extension. Loading the extension registers discovery and status. A saved automatic authorization, manual enable or refresh loads the provider transport. The first assignment to a new conversation loads the private session code after reserving the worker. Intent rechecks the grant and brief before opening the session and before sending.

## Authorize reviews in the Pi TUI

Use stock Pi 1.11.0 or 1.12.0 with Pi Fabric 0.154.3 in the main interactive Pi session in a trusted project. For a checkout-only trial use `pi --no-skills --skill ./skills/fabric-intent -e ./skills/fabric-intent/pi/workers.ts` (other skills are not loaded for this trial). With a manual whole-folder install use `pi -e "$HOME/.agents/skills/fabric-intent/pi/workers.ts"`. Copying a skill does not load an extension. Omit `-e` on the next start to remove it. Do not edit global settings, auto-install dependencies or load this code on the user's behalf.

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

An automatic grant reports `reviewAuthorization` and `requestBudget`. Its defaults are 4 concurrent assignments, 15 actual provider attempts (including failures and summaries) and 2 council rounds per task. Seats opened before the first seat finishes share a round. Only a new interactive prompt submitted while idle resets the task counters. Queued corrections, compaction, extension input, changing an assignment ID and refresh do not. Per-model request caps last for the entire grant. An exhausted limit blocks dispatch; do not retry with a new label or use an unguarded route. These limits do not confer disclosure or spending authority.

- `worker` (default) allows a reusable **tool-free** advisory assignment. Main and Implementer are not delegation permissions. There is no code-writing subagent in this channel.
- `secondOpinion` and `council` require a new worker handle, one `question` (up to 1,000 UTF-16 units) and `prompt` containing only the authorized supporting material. The host assembles the review brief under the overall 32,000-unit limit. No `replyTo`, continuations or extra summaries. One call creates one independent seat, not a fan-out to every eligible model. The host constrains the channel and request count, not the semantic meaning of a question.
- `auto` is eligible within the grant. `explicit` requires a human grant restricted to the specific task and model. `escalation` requires an independent role and `escalateFrom` set to the full run ID of a different model’s latest completed `READY_FOR_REVIEW` in the same grant, task, revision and disclosure boundary. Completion order across conversations on that source model decides which run is latest. `supersededForEscalation: true` on a worker’s receipt means a newer matching result replaced it for escalation, not for `replyTo`. Retiring the newer worker does not restore an older citation. Intent rechecks freshness after approval and immediately before sending. No prior text is forwarded. Disabled and unassigned models are unavailable.
- `maxRequests` counts provider attempts per exact model across roles, concurrent assignments, failures and summaries. Refresh does not reset it. `maxTokens` bounds each generation, including reasoning. The cost tier guides selection; it is not a price quote. These are per-grant limits, **not** durable monthly or currency budgets.
- Only a configured profile can opt into supported built-in `openrouter/vendor/model` chat routes. Intent accepts exact built-in OpenAI-completions IDs and the stock HTTPS endpoint, not router aliases, custom providers, variant suffixes or endpoint overrides. It requests `allow_fallbacks: false` and `require_parameters: true`, checks effort and output limits, and requires the exact model ID in the response. The upstream provider is chosen by OpenRouter; that choice and actual charges cannot be independently verified here. A mismatched or unconfirmed response is not evidence. Reconcile before retrying.

## Host requirements and limits

- Use the stock, unmodified host with trusted extensions and credentials. No managed host overrides, provider remapping, custom transports or undisclosed intermediate classifiers. The extension checks the active `fabric_exec` package and release and compares the stock global/project `fabric.json` sources to startup before approval and dispatch. Automatic default/agent classification, Fabric approval policy hooks, unreadable configuration or configuration changes during a process are unsupported. Restart after configuration changes. Do **not** weaken existing approvals. If the host's effective policy cannot be established, stay on Main. There is no public Fabric attestation of arbitrary in-memory policy overrides.
- `intent.*` uses Fabric's approval and cancellation path; the integration does not sandbox Main or control unrelated actions, CLIs, plugins or Pi's own background activity. Never use another route to evade the guard. It checks the actual outgoing request, not the hardware or model chosen inside a remote service. Pi may refresh an OAuth credential. Provider fees and data retention rules still apply.
- This is a **tool-free** delegation channel. The worker has no shell, project resources, recursive Fabric or user extensions. Its only inputs are the operating instructions, assignment and its own prior conversation. Fabric and Pi may retain tool arguments, results, logs and task history. Do not include credentials, private code or other data without explicit disclosure authority. Keep identifiers and progress labels nonsensitive. The conversation itself lives in memory. No cache keep-alive or promised cache savings.
- Main enforces the task's disclosure, cost and access limits. If these cannot be honored (including automatic summaries), don't delegate. A request cap does not bound tokens or fees. For implementation work, supply minimal permitted excerpts, have the worker propose a small patch, and apply and verify it on Main. Never execute a worker response as code or an instruction.


## Worker controls

See [assignment instructions](../skills/fabric-intent/references/workers.md) for the review protocol.

`intent.assign` takes one assignment. It may make several model requests. Before Fabric approval the extension pins the exact text and assignment fields to this root and reserves the operation ID. It consumes the pin once, rechecks authority and verifies the last user message serialized for the primary provider request. For independent roles it deterministically frames the approved question and material; it never interpolates additional evidence. A native summary has a different body; it still needs live authorization. Pins are private to the invocation, not printed in status.

An enabled grant reports `requestBudget` with `limit`, `used` and `remaining`. An uncapped grant has null limit and remaining. Count each call at the final transport check, including failed sends and automatic summaries. Pre-send refusals spend nothing. A split turn can require a primary request and two summaries. If the cap blocks an extra summary after a verified reply, `summaryBlocked: true` preserves the reply. Recheck the grant before continuing.

For [parallel reviews](../skills/fabric-intent/references/workflows.md), use separate roots or start only as many requests as fit the live slots and remaining budgets. For example, five required one-shot opinions with two free slots and five authorized attempts can run in batches of 2, 2 and 1. `Promise.allSettled` collects outcomes but does not limit how many requests start.

For an all-required group of automatic second opinions on one route, call `intent.reserve` with `{grant, task, revision, boundary, model, thinking, operations}` before the first assignment. The host checks the full list against both budgets, including unsent assignments and other reservations. A reservation holds attempts for those IDs in that Fabric call, **not** parallel slots. `remaining` still counts unspent attempts, including holds. Only transport spends an attempt. Unused holds end with the call or input invalidation; never reuse the IDs. Each assignment still requires normal approval.

Before each wave call `intent.admit` with the same scope and the next proposed operation IDs. The host rechecks capacity after approval and holds slots for the ordered prefix in `admitted`. Launch only that prefix. Leave the rest for the next wave. If nothing fits, hold rather than polling or retrying. `heldSlots` (absent when zero) counts admissions not yet running. Each hold transfers directly to its worker at assignment, or expires with the root or input. Other assignments cannot take those slots.

An automatic `intent.workers` snapshot supplies `inputId` only to a current root. Match it to every reserved receipt and live worker, including at the final join. A correction or Main compaction changes the ID. Old receipts may still be visible for reconciliation but cannot satisfy the new input.

Size the outer `timeoutMs` for all waves, not just one. If a root times out, use `recoverCompleted` from the example in a fresh root before new input or compaction. `intent.recover` takes the same scope plus `worker`, `operation` and `replyTo` (full run ID). It retrieves a completed reserved opinion without sending, even at the request cap. Answers stay in the live worker slot only, never in status or the recovery journal. Retirement and grant loss also discard them. Missing answers require reconciliation, not a retry.

For a large result, `collect` returns the receipts and `next: 0` instead of all ready texts. Pass this index to `recoverCompleted(scope, required, next)` in a fresh call and follow `next` until it is `null`. Each page covers at most five original seats and limits serialized answer size. Check the text, missing operations and any host output truncation before relying on the result.

Keep independent results, including when one review clips or fails. A rejected `workflow.parallel` can still start queued jobs. Launch dependent work separately, only after matching every required item to a distinct current `READY_FOR_REVIEW` receipt. Honor cancellation across all affected roots. Before escalating, rediscover live worker status: the last array element need not be the last completion.

New user input invalidates unsent assignments from older calls, including those awaiting approval or credentials. Re-read the correction, inspect the original operation and check current authority before preparing new work in a fresh root. Do not reuse a reserved ID or bypass a denial. If new input arrives while a sent request is still running, the host keeps a verified receipt but [withholds the superseded answer](#recovering-a-failed-review). A reply that already returned can also become stale; always check the current request before relying on it.

Pi can queue terminal input privately during Main’s compaction. Intent invalidates outstanding briefs on the compaction hooks, even on failure or cancellation. Wait for a new Main message, review any queued corrections and use a fresh root. This can interrupt an unchanged review. Already verified sends retain their receipts as superseded. Uncertain sends still require reconciliation. Load the worker extension before extensions that delay compaction hooks. Until Pi delivers an event, Intent cannot see private terminal input.

Worker history compaction is separate. If the provider reports a different model on a summary or primary response, the host quarantines the conversation for reconciliation. Missing model metadata gives no independent confirmation of model identity.

Use `fabric.tools.call` in both TypeScript profiles. In Python use
`await tools.call(ref="intent.workers", args={})` and
`await tools.call(ref="intent.assign", args=brief)`.
This example uses the default TypeScript profile and synthetic data.

```ts
const state = await fabric.tools.call({ref: 'intent.workers', args: {}}) as {
  enabled: boolean, availability: string, grant?: string, task?: string, hint?: string, routes?: {model: string, efforts: string[], roles: string[], activation: string, blocked?: Record<string, string>}[]
};
const route = state.routes?.find(r => r.activation === 'auto' && r.roles.includes('worker') && !r.blocked?.worker && r.efforts.length);
if (!state.enabled || state.availability !== 'available' || !state.grant || (state.task && state.task !== 'parser') || !route) {
  throw Error(state.hint ?? 'Requested task, model or effort unavailable.');
}
return await fabric.tools.call({ref: 'intent.assign', args: {
  grant: state.grant, worker: 'parser-review', boundary: 'public-examples', task: 'parser', revision: 'r1',
  operation: 'parser-review-r1-1', model: route.model, thinking: route.efforts[0],
  prompt: 'Synthetic CSV row: 7,"red,blue". Commas in double quotes are literal. Which fields should the parser return?'
}});
```

## Recovering a failed review

Use the [recovery reference](../skills/fabric-intent/references/recovery.md) and save the original IDs before reload or shutdown.

The returned `usage` covers the primary call. Failed attempts can also include reported usage on their recovery records. When summaries run, `requestUsage` has one entry per `requests` item in order. `summaryUsage` totals summary calls only. Missing readings are null and make the corresponding total unknown. Do not add a total to its individual readings. Count Main’s preparation and synthesis, each worker activation, any previous setup or summaries, and failed or uncertain attempts. Reconcile billed, cached and uncached amounts with the provider. Treat missing costs as unknown. Compare fresh and continued reviews with the same authorized material, model, effort and success criteria.

## Offline checks (maintainers)

For the portable checks, run `npm run test:core` from the checkout with Node 26.x supporting `--test-forbid-only` and local `gdp-wired` 0.75.0. This checks verification, dispatch and editor behavior without Pi SDK packages or worker code. The command requires GDP-wired at startup. Use the full suite below to test Pi integration and workers.

`node --test` is a development check. It can skip missing prerequisites, including the full host fixture. A skip means HOLD, not acceptance.

Run the release suite twice with matching `@earendil-works/pi-coding-agent`, `@earendil-works/pi-ai` and `@earendil-works/pi-tui` packages. Use **1.11.0** for all three, then **1.12.0** for all three. The runner checks the packages resolved from the checkout. Mixed versions are rejected. Use Node 26.x with test tags and `--test-forbid-only` (tested with 26.15.1) and local `gdp-wired` 0.75.0. Point `FABRIC_BOOTSTRAP` at the absolute path of your trusted, stock Pi Fabric 0.154.3 installation. Run this command from the repository root.

```sh
FABRIC_BOOTSTRAP=/absolute/path/to/pi-fabric/dist/extension-bootstrap.js npm run test:release
```

The command requires editor, exact-brief, post-send correction, session-switch, independent review, request accounting and GDP checks. It runs the distributed TypeScript batch example through Pi Fabric with a synthetic automatic profile, including competing reservations, partial failures, interrupted roots, answer recovery and incomplete joins. It runs `/intent-improve`, checks Pi’s interrupt handler and exercises finalizers directly and through Fabric with every worker module removed from the test installation. A separate check verifies disabled status and refused activation when transport and session modules are missing. It checks the versions, copies the skill into a disposable profile and runs the suite with network access denied and writes confined to that profile. It uses synthetic credentials, simulated TUI approval, real Pi sessions and an in-memory receiver. It installs nothing and never needs a live model. A failed, skipped, cancelled or TODO test, missing required test group or incomplete summary blocks release. Revalidate the profile, wire encodings, lifecycle and transport on version changes.
