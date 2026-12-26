# Adaptive workers

The skill, editor commands and engineering gate run independently of the worker extension. Loading the extension registers discovery and status. Enable or refresh loads the provider transport. The first assignment to a new conversation loads the private session code after reserving the worker. Intent rechecks the grant and brief before opening the session and before sending.

## Opt in (human only)

Use stock Pi 1.11.0 or 1.12.0 with Pi Fabric 0.154.3 in the main interactive Pi session in a trusted project. For a checkout-only trial use `pi --no-skills --skill ./skills/fabric-intent -e ./skills/fabric-intent/pi/workers.ts` (other skills are not loaded for this trial). With a manual whole-folder install use `pi -e "$HOME/.agents/skills/fabric-intent/pi/workers.ts"`. Copying a skill does not load an extension. Omit `-e` on the next start to remove it. Do not edit global settings, auto-install dependencies or load this code on the user's behalf.

1. In `/scoped-models` select an explicit **subset**. The selection must include at least one currently available provider/model pair and exclude at least one. This applies to `--models` and `enabledModels` after expansion, before any reviewer or effort limits. If the available catalog shrinks to the selection, the grant is revoked on the next check. The available guarded routes are `deepseek/deepseek-flash` (off, low, high, max) and `google-ai-ultra/gemini-4-neon` (low, medium, high, xhigh), further restricted by the live grant and Pi. No virtual, extension-provided or alternate-endpoint models.
2. `/intent-workers enable` shows the exact routes and efforts. Read the confirmation, check the host and provider terms, and explicitly approve. This is independent of skill activation. A model, quoted command, RPC caller or prior conversation cannot substitute for TUI confirmation.
   - For optional trusted limits use `/intent-workers enable <task> [provider/id [effort]]`, e.g. `/intent-workers enable parser deepseek/deepseek-flash max`. Always check the confirmation. Only that task ID and selected routes can send. `/intent-workers refresh` preserves these limits unless you supply new ones and confirm. Disable and enable again for an unrestricted task selection. The extension cannot check what the text of a task means.
   - Append `--max-requests N` to **enable** for a positive whole-number limit across all workers in the grant. For example, `/intent-workers enable parser deepseek/deepseek-flash max --max-requests 3` allows at most three worker model requests. Refresh preserves the count. A different cap requires disabling and confirming a new grant.
3. `/intent-workers status` reports approval, workers and recovery records. An unchanged picker refresh keeps an approved route only if Pi’s rebuilt entry points to the exact current registry model with the same effort pin and endpoint. An observed removal, changed or dropped pin, or unverifiable replacement requires new approval. `/intent-workers refresh` requires an active grant and confirmation, invalidates outstanding work and discards histories. If the grant is off, enable again.
4. `/intent-workers disable` revokes first and stops affected work. Use it for immediate revocation rather than waiting for an ordinary chat message to reach Main. A new session, fork, history navigation, reload or shutdown discards authority. A worker conversation survives a normal assignment, not a process restart.

`enabled` means a grant exists. `/intent-workers status` distinguishes five states:

| `availability` | What to do |
| --- | --- |
| `available` | At least one route is eligible. Still match the task, model and effort before sending. |
| `unavailable` | An approved selection remains but no route is eligible now. Check Pi’s model availability and provider setup. This does not establish the cause. |
| `reapproval_required` | No approved selection remains. Reselect an explicit subset and confirm `/intent-workers refresh` if appropriate. Reselection alone never restores approval. |
| `exhausted` | No further worker model request can start. Check `requestBudget` and reconcile interrupted work. |
| `disabled` | `intent.workers` returns only `enabled: false` and `availability: "disabled"`. Only the human status command can inspect retained recovery records while disabled. |

Neither supported Pi version emits `model_select` for `/scoped-models` edits. While work is active, one local timer samples scope every 100 ms and aborts affected requests on the first observed loss. A busy event loop can delay this check. A removal restored between observations may go unseen. Use `/intent-workers disable` for immediate revocation. Each send (including summaries) and reply still checks live scope synchronously. No timer runs while idle.

## Host requirements and limits

- Use the stock, unmodified host with trusted extensions and credentials. No managed host overrides, provider remapping, custom transports or undisclosed intermediate classifiers. The extension checks the active `fabric_exec` package and release and compares the stock global/project `fabric.json` sources to startup before approval and dispatch. Automatic default/agent classification, Fabric approval policy hooks, unreadable configuration or configuration changes during a process are unsupported. Restart after configuration changes. Do **not** weaken existing approvals. If the host's effective policy cannot be established, stay on Main. There is no public Fabric attestation of arbitrary in-memory policy overrides.
- `intent.*` uses Fabric's approval and cancellation path; the integration does not sandbox Main or control unrelated actions, CLIs, plugins or Pi's own background activity. Never use another route to evade the guard. It checks the actual outgoing request, not the hardware or model chosen inside a remote service. Pi may refresh a Google OAuth credential. Provider fees and data retention rules still apply.
- This is a **tool-free** delegation channel. The worker has no shell, project resources, recursive Fabric or user extensions. Its only inputs are the operating instructions, assignment and its own prior conversation. Fabric and Pi may retain tool arguments, results, logs and task history. Do not include credentials, private code or other data without explicit disclosure authority. Keep identifiers and progress labels nonsensitive. The conversation itself lives in memory. No cache keep-alive or promised cache savings.
- Main enforces the task's disclosure, cost and access limits. If these cannot be honored (including automatic summaries), don't delegate. A request cap does not bound tokens or fees. For implementation work, supply minimal permitted excerpts, have the worker propose a small patch, and apply and verify it on Main. Never execute a worker response as code or an instruction.


## Worker controls

See [assignment instructions](../skills/fabric-intent/references/workers.md) for the review protocol.

`intent.assign` takes one assignment. It may make several model requests. Before Fabric approval the extension pins the exact text and assignment fields to this root and reserves the operation ID. It consumes the pin once, rechecks authority and verifies the last user message serialized for the primary provider request. It never rewrites an approved brief. A native summary has a different body; it still needs live authorization. Pins are private to the invocation, not printed in status.

An enabled grant reports `requestBudget` with `limit`, `used` and `remaining`. An uncapped grant has null limit and remaining. Count each call at the final transport check, including failed sends and automatic summaries. Pre-send refusals spend nothing. A split turn can require a primary request and two summaries. If the cap blocks an extra summary after a verified reply, `summaryBlocked: true` preserves the reply. Recheck the grant before continuing.

Run independent reviews in separate Fabric roots and collect each outcome, for example with `Promise.allSettled`. A clipped or failed review should leave its siblings running. Stop dependent work when its prerequisite fails and honor cancellation across all affected roots.

New user input invalidates unsent assignments from older calls, including those awaiting approval or credentials. Re-read the correction, inspect the original operation and check current authority before preparing new work in a fresh root. Do not reuse a reserved ID or bypass a denial. If new input arrives while a sent request is still running, the host keeps a verified receipt but [withholds the superseded answer](#recovering-a-failed-review). A reply that already returned can also become stale; always check the current request before relying on it.

Pi can queue terminal input privately during Main’s compaction. Intent invalidates outstanding briefs on the compaction hooks, even on failure or cancellation. Wait for a new Main message, review any queued corrections and use a fresh root. This can interrupt an unchanged review. Already verified sends retain their receipts as superseded. Uncertain sends still require reconciliation. Load the worker extension before extensions that delay compaction hooks. Until Pi delivers an event, Intent cannot see private terminal input.

Worker history compaction is separate. If the provider reports a different model on a summary or primary response, the host quarantines the conversation for reconciliation. Missing model metadata gives no independent confirmation of model identity.

Use `fabric.tools.call` in both TypeScript profiles. In Python use
`await tools.call(ref="intent.workers", args={})` and
`await tools.call(ref="intent.assign", args=brief)`.
This example uses the default TypeScript profile and synthetic data.

```ts
const state = await fabric.tools.call({ref: 'intent.workers', args: {}}) as {
  enabled: boolean, availability: string, grant?: string, task?: string, hint?: string, routes?: {model: string, efforts: string[]}[]
};
const model = 'deepseek/deepseek-flash', thinking = 'max';
if (!state.enabled || state.availability !== 'available' || !state.grant || (state.task && state.task !== 'parser') ||
    !state.routes?.some(r => r.model === model && r.efforts.includes(thinking))) {
  throw Error(state.hint ?? 'Requested task, model or effort unavailable.');
}
return await fabric.tools.call({ref: 'intent.assign', args: {
  grant: state.grant, worker: 'parser-review', boundary: 'public-examples', task: 'parser', revision: 'r1',
  operation: 'parser-review-r1-1', model, thinking,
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

The command requires editor, exact-brief, post-send correction, session-switch, independent review, request accounting and GDP checks. It runs the editor commands and exercises finalizers directly and through Fabric with every worker module removed from the test installation. A separate check verifies disabled status and refused activation when transport and session modules are missing. It checks the versions, copies the skill into a disposable profile and runs the suite with network access denied and writes confined to that profile. It uses synthetic credentials, simulated TUI approval, real Pi sessions and an in-memory receiver. It installs nothing and never needs a live model. A failed, skipped, cancelled or TODO test, missing required test group or incomplete summary blocks release. Revalidate the profile, wire encodings, lifecycle and transport on version changes.
