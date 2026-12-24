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
reports `Fabric Intent v6.0.0`. Installing the default Git branch may select a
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

## What changed in 6.0.0

- **Standardized verification responses.** `fi_verify` and `guarded()` now
  return one discriminated envelope (`{action, status, reason, ...}`), with
  explicit `effect` (`not_started` | `unknown` | `committed`) and
  `reconcileRequired` fields on dispatch, deduplicated `failed` IDs, and
  fail-closed handling of dispatch exceptions.
- **Bounded, contradiction-preserving proof ledger.** Session proof history
  saturates at 4,096 distinct execution IDs without evicting entries. Every
  engineering proof requires an `execution` receipt bound to `{method, backend,
  revision}`; method, backend, revision, outcome, invalid-row and late
  post-cancel contradictions poison that ID permanently for the session.
- **Less redundant fingerprinting, same freshness.** Snapshots drop from 3/6/10
  to 2/2/5 (`check` / local `dispatch` / shared `dispatch`) by validating
  synchronously at each resource boundary with no duplicate back-to-back check.
- **v2 host-binding readiness handshake.** `fi:ready:v2`, `fi:ready:query:v2`,
  `fi:bind:v2` and `fi:status:v2` eliminate extension load-order races, validate
  bindings structurally and return explicit `ack` results.

Migrating from 5.1.3: update trusted Pi hosts from `fi:bind:v1`/`fi:status:v1`
to `fi:bind:v2`/`fi:status:v2`, ensure every proof observation supplies
`execution: {id, method, backend, outcome}`, and read `status` / `effect` /
`reconcileRequired` instead of separate `verdict` / `admission` / `completed`
fields. See [CHANGELOG.md](CHANGELOG.md) for the full list. The
[5.1.3 tree](https://github.com/asx8678/fabric-intent/tree/ec085bef0cc850af0967a81f30d1148d174875e0)
remains available for older hosts.

Substantive engineering still requires local
[GDP-wired](https://github.com/monotykamary/gdp-wired) and independent checks
of affected consumers. If provisioning is authorized, use npm in the intended
project or an isolated tooling area. The skill installs nothing automatically.
There is no build step and no bundled test dependencies.

## Where enforcement happens

The skill instructs the model. It cannot intercept arbitrary actions. A
trusted Pi host can separately bind individual operations for enforcement.
This optional gate starts unbound. Use `/fi-verify status`, `/fi-verify on`
or `/fi-verify off`. Turning it off does not waive proof obligations.

<details>
<summary>Integrating a trusted Pi operation (v2 handshake)</summary>

Pi's shared event bus does not authenticate senders. Install only trusted
extensions in a profile that binds `fi_verify`.

Subscribe to `fi:ready:v2` before querying `fi:ready:query:v2` so extension
load order does not matter, then emit `fi:bind:v2` with an optional `ack`
callback. An early `fi:bind:v2` sent before Fabric Intent's `session_start` is
also buffered once and validated against the actual session ID on startup.

```ts
const bind = (session: string) =>
  pi.events.emit('fi:bind:v2', {
    session,
    binding: new Map([['preview', runner]]),
    enabled: false,
    ack: res => ctx.ui.notify(JSON.stringify(res), 'info'),
  })

pi.events.on('fi:ready:v2', ({ session }) => bind(session))
pi.events.emit('fi:ready:query:v2', state => {
  if (state.ready && !state.bound && state.session) bind(state.session)
})
pi.events.emit('fi:status:v2', state => ctx.ui.notify(JSON.stringify(state), 'info'))
```

The [verifier](pi/verifier.mjs) accepts a session-local map (`get` and `keys`)
of operation IDs to trusted runners and an optional state object from
`createSessionState()`. A synchronous `discover(session, operation)` may
publish a short, safe description without exposing inputs. Metadata-only
entries can be listed. Private placeholders stay hidden. Registration needs at
least one discovery function or usable runner. Only complete runners can
perform checks. Synchronous callbacks must not return Promises/thenables.

- `canCheck(operation)` synchronously grants access to inputs.
  `describe()` synchronously identifies the operation, task, contract, scope,
  target, generation, mode, canonical file inputs, requirements and checks.
  The project owns the dependency list and updates generation on changes to
  authority or inputs. Declare a proof for each required law and an assertion
  per consumer. Review checks require canonical `plan.author` and `c.source`
  (no leading/trailing whitespace, case-insensitively distinct). Only genuinely
  non-engineering operations may opt out using `engineering: false`.
- `observe(context, signal, record)` returns individual terminal observations
  (`terminal: "finished"`, `executed: true`, `truncated: false`). Bind each to
  its `context`, expected `source`, unique `evidence` ID and `actual` result.
  Proofs bind the exact `statement` (`law`, `body`, `domain`, `assumptions`,
  `subject`), `checked: true`, `proven: true`, falsy `assumes`, optional
  `replay: true`, and mandatory `execution: {id, method, backend, outcome}`.
  Call `record(rid, execution)` for additional attempts. Use a unique execution
  ID per run across the session. Only `outcome: "proved"` qualifies. A proof
  check can pin `method` to require an exact execution method. Conflicting
  method, backend, revision, outcome, or invalid proof rows poison that ID
  permanently for the session (including late results after timeout/abort).
  The session ledger saturates fail-closed at `PROOF_LEDGER_CAP` (4,096 IDs)
  without evicting prior entries.
- `inspect(operation)` **must be synchronous** in Pi and return
  `{owner, authorized, prior, coordinate?}` (`prior: "clear"` required).
  Local `dispatch(operation, revision, signal)` needs a single trusted writer
  and returns `{committed: true}` on confirmed commit. Shared work needs
  conditional `store.get`/`store.put` and atomic
  `dispatchIfCurrent(claim, signal)` returning `{admitted: true, result:
  {committed: true}}`. See the [decision function](pi/decision.mjs) for the
  exact claim contract. Only authoritative `confirmed-absent-no-retries` from
  `reconcile` permits retry after an uncertain effect. Enforce commit-time
  authorization and durable deduplication at the service.
- Response contract (`fi_verify`):
  - `list`: `{action:"list", status:"OK"|"HOLD", reason, operations}`
  - `check`: `{action:"check", status:"ACCEPT"|"REVISE"|"HOLD", reason, attempt, observed, failed, telemetry}`
  - `dispatch`: `{action:"dispatch", status:"ACCEPT"|"REVISE"|"HOLD", reason, attempt, effect, reconcileRequired, failed}`
- Rebind on session change. Compaction and gate toggles discard cached evidence
  while retaining proof history and pending, uncertain and committed operations.
  A restart needs service history. Honor the abort signal and bound blocking
  tasks externally. The gate's ten-second deadline cannot preempt synchronous work.

</details>

[MIT license](LICENSE)
