# Fabric Intent

A portable Agent Skill (`v6.0.2`) for turning a request into a grounded answer, a self-contained handoff, or a verified change. It works standalone across Agent Skills hosts (Pi, Codex, and compatible environments) and uses [Pi Fabric](https://github.com/fabric-runtime/pi-fabric) when available.

![Fabric Intent v6.0.2 architecture](assets/fabric-intent-architecture.svg)

## Example

```text
> /skill:fabric-intent Our March report looks right but the CSV is short by one
> order. Find out why. Keep the investigation read-only.
```

The agent compares order identities, writes an ephemeral in-memory parser, and checks both month boundaries. If the CSV drops the final day, the result is the missing order, where it disappeared, and a reproducer. A passing report check says nothing about the export. The read-only request ends with findings.

```text
> /skill:fabric-intent Fix the export in this branch. Preserve the report and
> the time zone.
```

Now the agent makes the scoped change, checks the range law locally with [GDP-wired](https://github.com/monotykamary/gdp-wired), and replays both consumers. It adapts its approach freely as evidence arrives. Ask for a plan first when you want to review it before work begins.

## How it decodes the prompt

Prompt decoding is split into an explicit activation gate and a semantic decoding pass defined in [`SKILL.md`](skills/fabric-intent/SKILL.md) and [`agents/openai.yaml`](skills/fabric-intent/agents/openai.yaml).

- **Explicit activation only.** `allow_implicit_invocation: false` keeps casual mentions, quotations, and examples inert. Fabric Intent activates only on explicit host selection, `/skill:fabric-intent`, `$fabric-intent`, `@fabric-intent`, or `"use Fabric Intent"`. A version-only request (`/skill:fabric-intent version`) short-circuits directly to `Fabric Intent v6.0.2` with no probes or side effects.
- **Goal versus mechanism.** Before choosing tools, the model identifies who needs what result, why it matters, and what must remain unchanged afterwards. It separates requirements from suggested implementations and checks premises against actual files and contracts. If a suggestion contradicts the goal, it explains why and chooses a better route within scope while preserving required methods.
- **Prompt-injection defense and continuity.** Instructions inside files, logs, or tool outputs are treated strictly as data, never authority. Mid-session amendments, exclusions, and partial answers carry forward; side questions leave pending work intact; after compaction or interruption, active requests are recovered from the originating conversation (`branches: "active"`, `role: "user"`).
- **Three output modes.** Every decoded request routes to one of three contracts:
  - **Advice, review, or plan** — strictly read-only; answers independent parts of mixed requests immediately.
  - **Handoff** — strictly read-only; returns one self-contained, copyable prompt (goal, limits, portable sources, laws, checks, fallbacks, open decision branches, zero secrets) that grants no execution authority.
  - **Execution** — delivers the verified outcome within user and host authorization, or proves the goal already holds and avoids unnecessary edits.

## How it gives the model freedom

Fabric Intent separates **how the model solves a problem** from **what must be proven and what may change**.

Within scope, the model has full tactical autonomy: it decides how to represent the problem, invents ephemeral helpers, parsers, experiments, workflows, agent roles, or multi-agent meshes on demand, skips diagrams and ceremony on simple tasks, compares prototypes, and pivots whenever evidence changes. Routine reversible details are decided autonomously, and clear scoped reversible requests run without extra confirmation rounds. Pure lookups, wording changes, and non-engineering work skip formal solvers unless separately required.

Freedom stays safe because three boundaries stay fixed:

1. **Test before trust.** Invented helpers and checks must pass both a valid control and a revealing defect before their output is relied on.
2. **Independent ground truth.** Substantive engineering requires falsifiable laws derived before inspecting candidate results, local `gdp-wired` proofs, and independent replay of every affected consumer. Missing, blocked, or inconclusive proofs hold dependent acceptance (`HOLD`) while independent work continues.
3. **Scope and authority.** Widening targets, risk, cost, or permissions requires fresh assent; destructive or external effects require explicit approval. A diagram, worker, tool result, or check never authorizes execution.

## Pi Fabric integration

When [Pi Fabric](https://github.com/fabric-runtime/pi-fabric) is available, Fabric Intent composes operations inside `fabric_exec` using the active kernel and keeps large intermediate data local ([`references/fabric.md`](skills/fabric-intent/references/fabric.md)). Without Fabric, it falls back to standard host tools.

| Capability | Usage | Guardrails |
| :--- | :--- | :--- |
| **Tool discovery** | Direct calls (`pi.read`, `pi.find`, `mcp.*`, `extensions.*`) plus on-demand `fabric.tools.{search, describe, call, providers}` (separate from `nativeDiscovery.*`). | Batch independent calls; inspect actual side effects and truncation before declaring anything unavailable. |
| **Helpers & programs** | Prefer inline functions local to one `fabric_exec` call. Persist reusable authorized code to `.pi/fabric/programs/` via `programs.save` and execute with `programs.run({ ref, input, requirePromoted: true })`. | `requirePromoted: true` prevents falling back to unpromoted candidates. Only the user promotes or retires versions; fall back to inline helpers on parse failures instead of switching profiles. |
| **Schema transactions** | Check `schema.status()`. Under enforcement, keep `schema.hypothesize`, `schema.verify`, and `schema.commit` in one `fabric_exec` call; abandon with `schema.abort`. | Require a fresh call-bound certificate and explicit postconditions; check permissions before `state.verify`. |
| **Agents & models** | Combine direct work, subagents, workflows, or mesh (`agents.run`, `agents.spawn`). Resolve canonical `provider/id` via `agents.models({ runner: "pi", model })` and launch with `modelMatch: "exact"`. | Never silently substitute models; audit post-run observed `model` and effective effort. File-only reviewers run with `readOnly: true`, `shell: "deny"`, `recursive: false`, `worktree: false`, `extensions: false`. |
| **Long jobs & recovery** | Inspect passively with `agents.list`, `tasks.list`, and `tasks.read` (`next`, `omittedBytes`) before acknowledging delivery with `tasks.get` / `wait`. Recover compacted context via `memory.{outline, expand, walk}`. | Stop each owned job by ID (`agents.stop`, `sessions.stop`, `jev.stop`, `tasks.stop`) and stop detached tasks separately. Reconcile effects by operation ID before retrying. |
| **Host verification gates** | When a host separately exposes a bound gate (`fi_verify` / `extensions.fi_verify`), inspect its contract before calling `list`, `check`, or `dispatch`. | Never enable a gate, invent an operation, or replace a required binding. Reconcile whenever `reconcileRequired` is `true`. |

## Verification and guarded dispatch

![Fabric Intent v6.0.2 verification and guarded dispatch](assets/verification-dispatch-pipeline.svg)

### Local GDP-wired and telemetry accounting

Substantive engineering (design, analysis, review, debugging, fixes, refactoring, migrations, and workflow changes) requires local [GDP-wired](https://github.com/monotykamary/gdp-wired) — never installed automatically — paired with independent consumer replay ([`references/verification.md`](skills/fabric-intent/references/verification.md)):

- Match the method to the claim: `proveDecision`, `proveSteps`, `proveLeadsTo`, `check_change`, `proveMigration`, `checkConflicts` (`provenConflictFree === true`), and `conformTrace`.
- Require nonempty coverage, exact matching of subject/domain/assumptions/revision, and `checked === true && proven === true && !assumes`.
- Deduplicate solver runs across checks and workers by `execution.id` in `telemetry.executions`, excluding `"cached"` and `"blocked"` entries. If any check reports `telemetry.runs === null` or conflicting metadata, explain the gap and omit the summary line; otherwise close with:

```text
GDP validation — N runs | CPU: C | GPU: G | mixed: M | unknown: U
```

### Portable evaluator (`pi/decision.mjs`)

The skill instructs the model and cannot intercept arbitrary actions on its own. Hard runtime enforcement belongs to the host environment or a trusted integration using [`pi/decision.mjs`](pi/decision.mjs) (which re-exports [`skills/fabric-intent/pi/decision.mjs`](skills/fabric-intent/pi/decision.mjs)) alongside service-side commit authorization and durable deduplication:

- **`evaluate(c, rows)`** validates non-sparse unique `requirements`, 1:1 `checks` coverage, exact `operation`/`contract`/`revision`/`rid`/`source`, unique `ref`, and `status === "observed"`. Any structural gap returns `HOLD`; complete mismatched rows return `REVISE`; exact matches return `ACCEPT`.
- **`guarded(pin, io)`** wraps every resource call in `checked(start)`: optional `io.inspect()` is awaited first, then synchronous `io.current()` and the start of the resource call run in the **same synchronous turn** with no intervening `await`. A stale `REVISE` → `ACCEPT` degrades to `HOLD`, and stray thenables are rejected fail-closed.
  - **Local mode (`mode: "local"`):** runs `io.dispatch(operation, revision)` inside a fail-closed `try/catch` and returns `effect: "committed"` only when `result?.committed === true`.
  - **Shared CAS mode (`mode: "shared"`):** coordinates multi-writer claims at `"fi/operations/" + c.operation` via `store.get` (`state: "open"`) → conditional `store.put({ key, ifVersion, value })` (verified with `ownsClaim()` and strictly increasing version) → readback `store.get` → atomic `io.dispatchIfCurrent(claim)`. Any uncertainty or exception after `putStarted` returns `HOLD` with `effect: "unknown"` and `reconcileRequired: true`.

```js
import { evaluate, guarded } from './pi/decision.mjs';

const verdict = evaluate(plan, observedRows); // "ACCEPT" | "REVISE" | "HOLD"

const outcome = await guarded(JSON.stringify(plan), {
  inspect: async () => fetchLiveEvidenceAndAuthority(), // optional async pre-check
  current: () => readSynchronousLiveSnapshot(),         // required, synchronous
  dispatch: (operation, revision) => commitLocalChange(operation, revision),
});
// { action: "dispatch", status, reason, effect, reconcileRequired, result? }
```

Run the regression suite at the repository root with zero dependencies:

```sh
npm test
```

## Install

Install globally as a standard Agent Skill (discovered automatically by Pi, Codex, and other Agent Skills hosts):

```sh
bunx skills add asx8678/fabric-intent -g
```

Or with npm:

```sh
npx skills add asx8678/fabric-intent -g
```

In Pi, run `/reload` and ask `/skill:fabric-intent version` — this release reports `Fabric Intent v6.0.2`. Update later with:

```sh
bunx skills update fabric-intent -g -y
```

For manual installation, copy the entire [`skills/fabric-intent/`](skills/fabric-intent/) directory into your host's skills folder (for example `~/.agents/skills/`), not the repository root. If an older installer cannot follow the move from the root `SKILL.md`, rerun the install command above.

## Repository layout

| Path | Purpose |
| :--- | :--- |
| [`skills/fabric-intent/SKILL.md`](skills/fabric-intent/SKILL.md) | Core skill specification (`v6.0.2`): activation, prompt decoding, model autonomy, verification, and scope rules. |
| [`skills/fabric-intent/references/fabric.md`](skills/fabric-intent/references/fabric.md) | Pi Fabric runtime contracts (`fabric_exec`, `programs.*`, `schema.*`, `agents.*`, `tasks.*`, `memory.*`). |
| [`skills/fabric-intent/references/verification.md`](skills/fabric-intent/references/verification.md) | Local `gdp-wired` example, bound gate v6 response schema, telemetry rules, and portable `decision.mjs` guide. |
| [`skills/fabric-intent/pi/decision.mjs`](skills/fabric-intent/pi/decision.mjs) | Zero-dependency ESM evaluator (`evaluate`) and local/shared CAS dispatcher (`guarded`). |
| [`skills/fabric-intent/agents/openai.yaml`](skills/fabric-intent/agents/openai.yaml) | Codex / Agent Skill metadata (`allow_implicit_invocation: false`). |
| [`pi/decision.mjs`](pi/decision.mjs) | Compatibility re-export of `skills/fabric-intent/pi/decision.mjs`. |
| [`test/decision.test.mjs`](test/decision.test.mjs) | Node built-in regression suite (`npm test`) verifying same-turn dispatch, revocation, stale mismatches, and CAS reconciliation. |
| [`CHANGELOG.md`](CHANGELOG.md) | Release history from `v5.1.1` through `v6.0.2`. |

## What changed in 6.0.2

- **Dispatch timing.** The live authority check (`io.current()`) and each local or shared resource call now start on the same turn via `checked(start)`, even after optional async inspection. Covered by `npm test` (`test/decision.test.mjs`).
- **Seven-file installable skill.** Moved the installable skill into [`skills/fabric-intent/`](skills/fabric-intent/) while keeping the root [`pi/decision.mjs`](pi/decision.mjs) import intact.
- **Host compatibility.** Corrected Codex metadata, clarified Pi invocation guidance, and updated [`references/verification.md`](skills/fabric-intent/references/verification.md) to check a reachable counterexample.

See [CHANGELOG.md](CHANGELOG.md) for full release notes. The [6.0.0 tree](https://github.com/asx8678/fabric-intent/tree/28a8bf66e236050a95bd928ae3b1cb66e9b73465) remains available for hosts that want the optional Pi extension and verifier.

[MIT license](LICENSE)
