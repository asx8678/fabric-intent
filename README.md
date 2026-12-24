# Fabric Intent

A skill for turning a request into a useful answer, a handoff or a verified change.
It works on its own and uses [Pi Fabric](https://github.com/fabric-runtime/pi-fabric)
when available.

> /intent Our March report looks right but the CSV is short by one order.
> Find out why. Keep the investigation read-only.

The agent can compare order identities, invent a small in-memory parser and
test both month boundaries. If the CSV drops the final day, the useful result
is the missing order, where it disappeared and a reproducer. A passing report
check says nothing about the export. The read-only request ends with findings.

> /intent Fix the export in this branch. Preserve the report and the time zone.

Now the agent can make the scoped change, check the range law with GDP-wired
and replay both consumers. It can change its approach as evidence arrives.
Ask for a plan first when you want to review it before work begins.

## Install

For Pi, review the checkout and run the following from its root.

```sh
pi install .
```

Run `/reload` in an existing session and ask `/intent version`. This checkout
reports `Fabric Intent v5.1.3`. Installing the default Git branch may select a
different revision.

For a standalone installation put [SKILL.md](SKILL.md), the `references/`
directory, [pi/decision.mjs](pi/decision.mjs), `agents/`, `assets/` and
[LICENSE](LICENSE) together with their relative paths preserved in a
`fabric-intent/` directory under the host's skills folder. No extension is
needed. Use `/skill:fabric-intent` in Pi or `$fabric-intent`, `@fabric-intent`
or “use Fabric Intent” where supported. The short `/intent` alias requires
the Pi package. The Pi extension preserves arguments and attachments.
Programmatic messages opt in with `expandPromptTemplates: true` for trusted
requests. A separate `/skill:intent` can coexist.

## What changed in 5.1.3

- **More room to choose the approach.** The model can solve a task directly,
  invent a temporary tool or assemble a workflow from available capabilities.
  Complex routes get a diagram or short dependency list. The
  [Fabric guide](references/fabric.md) covers exact model selection, transactions,
  job ownership, cancellation and recovery.
- **Stronger proof checks.** The Pi verifier remembers contradictory execution
  IDs across checks. It validates explicit outcomes, proof text and requested
  methods. A fresh valid execution can still pass. Discovery works separately
  from permission to read inputs or act.
- **One portable evaluator.** Standalone and Pi installations share the same
  JavaScript for comparing observations and guarding dependent operations.
  The [verification guide](references/verification.md) covers its inputs,
  troubleshooting, migration checks and independent evidence.

Substantive engineering still requires local
[GDP-wired](https://github.com/monotykamary/gdp-wired) and independent checks
of affected consumers. If provisioning is authorized, use npm in the intended
project or an isolated tooling area. The skill installs nothing automatically.
There is no build step. The [5.1.1 tree](https://github.com/asx8678/fabric-intent/tree/8ca53646d421e352fabdb8b958559df2fcb5cc42)
remains available for older tooling.

## Where enforcement happens

The skill instructs the model. It cannot intercept arbitrary actions. A
trusted Pi host can separately bind individual operations for enforcement.
This optional gate starts unbound. Use `/fi-verify status`, `/fi-verify on`
or `/fi-verify off`. Turning it off does not waive proof obligations.

<details>
<summary>Integrating a trusted Pi operation</summary>

After session start, a trusted extension can emit the binding and inspect the
operator status. Install only trusted extensions in that profile.

```ts
const session = ctx.sessionManager.getSessionId()
pi.events.emit('fi:bind:v1', {session, binding: new Map([['preview', runner]]), enabled: false})
pi.events.emit('fi:status:v1', state => ctx.ui.notify(JSON.stringify(state), 'info'))
```

The [verifier](pi/verifier.mjs) accepts a session-local map of operation IDs
to trusted runners. A synchronous `discover(session, operation)` may publish
a short, safe description without exposing inputs. Metadata-only entries can
be listed. Private placeholders stay hidden. Registration needs at least one
discovery function or usable runner. Only complete runners can perform checks.

- `canCheck(operation)` synchronously grants access to inputs.
  `describe()` identifies the operation, task, contract, scope, target,
  generation, mode, canonical file inputs, requirements and checks.
  The project owns the dependency list and updates generation on changes to
  authority or inputs. Declare a proof for each required law and an assertion
  per consumer. Only genuinely non-engineering operations may opt out using
  `engineering: false`.
- `observe(context, signal, record)` returns individual terminal observations.
  Bind each to its context, expected source, unique evidence ID and actual
  result. Proofs bind the exact statement, checked and proven flags, assumptions
  and replay where relevant. Supply `execution: {id,method,backend,outcome}` per
  proof and call `record(rid,execution)` for additional attempts. Use a unique
  execution ID per run across the session. Only `outcome: "proved"` qualifies.
  A proof check can pin `method` to require an exact execution method. A
  conflicting ID invalidates dependent receipts, even on other operations.
  Legacy unpinned proofs with no execution data still need the complete checked
  statement. Their run count is unknown and ID tracking is unavailable.
- `inspect(operation)` checks live authorization, ownership, prior effect and
  shared coordination permission. Local `dispatch(operation,revision,signal)`
  needs a single trusted writer. Shared work needs conditional store
  `get`/`put` and atomic `dispatchIfCurrent(claim,signal)`. See the
  [decision function](pi/decision.mjs) for the exact claim contract.
  Only authoritative `confirmed-absent-no-retries` from `reconcile` permits
  retry after an uncertain effect. Enforce commit-time authorization and durable
  deduplication at the service.
- Rebind on session change. Compaction and gate toggles discard cached evidence
  while retaining proof history and pending, uncertain and committed operations.
  A restart needs service history. Honor the abort signal and bound blocking
  tasks externally. The gate's ten-second deadline cannot preempt synchronous work.

</details>

[MIT license](LICENSE)
