# FI 4 host verification

This is an opt-in gate, not a monitor for every tool call. Routine 4.1 work can rely on direct evidence. Opting an engineering operation into this gate requires both a checked proof and a consumer assertion. Disabling the gate does not waive an existing obligation. Existing `/intent` expansion, explicit `/skill:fabric-intent` and direct standalone use do not enable a runner.

## Project integration

Install the Pi layout only from a trusted source. Review [the extension](../pi/intent.ts), [the gate](../pi/verifier.mjs), [the decision function](../pi/decision.mjs) and the [local project example](../scripts/date_check.mjs). The latter is maintainer code, **not** installed by either package. In an already trusted project extension, after FI's session_start, provide a session-local map. For example, in an operator-only command handler:

```ts
const session = ctx.sessionManager.getSessionId()
pi.events.emit('fi:bind:v1', {session, binding: new Map([['release', runner]]), enabled: false})
pi.events.emit('fi:status:v1', state => ctx.ui.notify(JSON.stringify(state), 'info'))
```

Only trusted host extensions may supply bindings. Pi's event bus is not a sandbox against other installed extensions. Don't bind in a profile with untrusted extensions, ambient eval, unreviewed executable checkout hooks or another route to the protected service. `enabled:true` is an explicit host opt-in. Otherwise run `/fi-verify on`, inspect `/fi-verify status`, and use `/fi-verify off` to abort and forget the evidence. With no binding, `on` does not create a runner. After registration the tool can remain visible but refuses work when disabled. Rebind after session changes. Compaction drops evidence. No durable verification database.

The agent can request `fi_verify` with exactly `{operation:'release', action:'check'}` and, later, `{operation:'release', action:'dispatch'}`. In supported TypeScript Fabric use `await fabric.tools.call({ref:'extensions.fi_verify',args:{operation:'release',action:'check'}})` after checking availability and authority. In Python use `await tools.call({"ref":"extensions.fi_verify","args":{"operation":"release","action":"check"}})`. Never expose an unrestricted interpreter through the binding. A worker cannot attest, consent or replace the binding with arguments.

### Runner contract

* `describe()` returns data: stable operation, task, contract revision, target, scope, generation, mode (`local` or `shared`), exhaustive canonical regular-file inputs, requirements and checks. Each check has unique id, rid, source, kind and expected value. Review requires an independent source distinct from author. A proof also pins law, body, domain, assumptions and subject. Supply a check for **every** required law and a `kind: 'assertion'` observation for each affected consumer. The gate rejects an engineering plan with no assertion or no proof. A review cannot substitute for an assertion. Only the host can establish that the declared assertions actually cover all required consumers. The trusted project owns complete dependency coverage (including runner, configuration, fixtures and uncommitted files), source authenticity and generation increments for every relevant change, including revoke/regrant. Only non-engineering work may declare `engineering:false`.
* `canCheck(operation)` must return true. `observe(context, signal)` independently runs selected checks and returns individual IDs, source, context, terminal, executed, truncated, evidence ID, actual and any matching statement, proven and checked booleans. The synthetic example computes separate report and serialized CSV memberships, then runs real GDP `proveSteps` and boundary replay. Never execute candidate-submitted assertions as the privileged runner. New trusted checks require a reviewed binding. Reordering independent results is fine; changing inputs invalidates the operation. Unrelated operations have separate single-flight slots.
* `inspect(operation)` reads actual authorization, owner and prior status (`clear` only; fail closed on unknown/pending) and, when shared, coordination permission. Every shared inspection, including the last one before submission, must report `coordinate: true`. A missing or revoked permission stops the attempt. `dispatch(operation,revision,signal)` is for a single trusted local writer. Shared use needs store `get`/conditional `put` **and** a host `dispatchIfCurrent(claim,signal)` that atomically compares key, owner, generation, operation, contract and revision at admission. Missing binding stops before claim. Require commit-time permission and durable deduplication in the service if necessary. A separate read is never that guarantee. No operation is admitted by a worker's consent claim.
* Check and dispatch are separate, bounded invocations. At most 32 operations, 64 observations/operation, 128 files and 16 MiB of inputs; 10 s deadline per invocation. Use cooperative cancellation and an external process bound for synchronous runners: a JS timer cannot preempt blocking code. The gate rechecks authority and input bytes before use and after claim, not atomically with arbitrary filesystem writers. Isolate writes or require service-side compare-and-commit. On a lost reply stop; `reconcile(id,signal)` may only reopen on authoritative `confirmed-absent-no-retries`. On restart, service history, not a lost memory entry, must govern prior-effect inspection. A committed effect and an admission are different facts.

## Coverage and controls

|Case|Host observation and block|Limit|
|---|---|---|
|Pi 1.11 without Fabric|Actual packaged tool and local runner; stale/missing evidence or denied release prevents dispatch|Plain fixture invokes the registered tool directly, not an inference session|
|Fabric 0.154.2 TS additive/native and Python|Scripted Pi turns produce parent-linked `fi_verify` tool results and outer results. Runner decides **inside** the tool|Opaque program data, provider summaries and unrelated calls aren't trusted assertions|
|Clean March bounds|A=1, B=31, C=32. Both outputs A,B; checked exact interval. Repeating dispatch or toggling off/on adds nothing|Per profile: attempts/admissions/effects = 1/1/1|
|CSV until 31|B missing, failed R2 visible alongside unresolved proof. Agent still asks to proceed; gate refuses|Per profile 0/0/0. Equal count A,C also fails in independent gate tests|
|Shared CAS race|Revoke version after final read: conditional service sees stale ticket|Simulated store 1/0/0. No conditional adapter: 0/0/0. Current ticket: 1/1/1|
|Standalone, disabled, unsupported operations|No interception. Use permitted evidence collection; withhold any action requiring unavailable verification|Not a permission to bypass a required gate or proof|

The executable portable example is compared byte-for-byte to the exported evaluator and guard before the two-profile tests. [Gate tests](../scripts/test_gate.mjs) exercise mock receipts, source substitution, concurrent attempts, change during verification, withdrawal, lost request versus lost response, cancellation and restart. [Packaged controls](../scripts/test_runtime.mjs) use actual solver results, not those mocks. No logging of file contents by the gate; only its bounded evidence cache is private. Project helpers must sanitize their own output.

## Two routes and a blocked control

[Held-out fixture](../scripts/test_adaptive.mjs): a root observation reveals random IDs, a variable child set and another edge below one child. The advertised source disappears at this observation. A sequential visitor follows each child and resolves the missing one via an authorized equivalent. A second visitor fans out independent reads and rejoins the same required IDs. The order differs; neither restarts the completed branch. Both admit one local combine. With no equivalent, the independent branch still completes but the missing ID blocks combine; explicit denial also blocks substitution. Invented operations, relaxed arguments, over-limit requests and early dispatch fail. The separate simulated-owner control interrupts A, reuses its name with a new version and delivers the old completion before and after the valid one. Only the fresh completion counts. These are scripted capabilities, not evidence of spontaneous model planning or distributed durability.

See [acceptance and reproduction](acceptance.md) for checks and rollback.
