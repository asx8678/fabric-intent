<h1>
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/pi-fabric-intent/06-end-to-end-lifecycle.svg#still">
    <img src="assets/pi-fabric-intent/06-end-to-end-lifecycle.svg" width="100%" alt="Pi Fabric Intent end-to-end lifecycle: explicit trigger and mandatory fabric_exec gate route through isolated execution, local GDP-wired proofs, strict evaluate() verdicts, and guarded() synchronous dispatch, with a REVISE loopback and separate Evidence HOLD and Effect Unknown stops.">
  </picture>
</h1>

Fabric Intent is a coding agent skill that requires [Pi Fabric](skills/fabric-intent/references/fabric.md). It keeps investigations read-only, writes handoffs other agents can use, and checks fixes against the outcome you requested.

[Get started](#get-started) · [How Pi Fabric Intent works](#how-pi-fabric-intent-works) · [Open the SVG walkthrough](assets/pi-fabric-intent/index.html) · [Worked examples](assets/console.html) · [Run the example](#replay-the-example)

## How Pi Fabric Intent works

### 01 · Activation, Pi Fabric gate & mode routing

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/pi-fabric-intent/01-activation-and-routing.svg#still">
  <img src="assets/pi-fabric-intent/01-activation-and-routing.svg" width="100%" alt="Explicit triggers activate Fabric Intent while mentions and quotes stay dormant. A mandatory fabric_exec gate stops without native fallback if Pi Fabric is absent, checks the baseline first, and routes cleanly into read-only advice, copyable handoffs, or user- and host-authorized execution.">
</picture>

The [skill](skills/fabric-intent/SKILL.md) activates only on an explicit trigger (such as `/skill:fabric-intent`, `$fabric-intent`, `@fabric-intent`, or “use Fabric Intent”) and stops if `fabric_exec` is unavailable instead of falling back to native host tools. Before changing anything, the agent checks the baseline—for example, running the [two existing revocation tests](test/decision.test.mjs) to confirm a goal already holds with zero edits:

```sh
node --test --test-name-pattern="revocation during inspection" test/decision.test.mjs
```

### 02 · `fabric_exec` kernel, host bridge & optional workers

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/pi-fabric-intent/02-fabric-exec-and-workers.svg#still">
  <img src="assets/pi-fabric-intent/02-fabric-exec-and-workers.svg" width="100%" alt="Example isolated TypeScript and QuickJS profile behind Pi validation, crossing a controlled JSON host bridge for core tools, fabric.tools discovery, Schema transactions, and non-polling waits, with optional least-privilege workers pinned via exact model admission and audited after completion.">
</picture>

The agent composes authorized tools inside `fabric_exec` under caller authority ([Fabric capabilities](skills/fabric-intent/references/fabric.md)). When parallel workers help, each requested Pi model is checked against `agents.models({ runner: "pi", model })`, launched with `modelMatch: "exact"` and least-privilege flags, and audited on the same run for observed model and effective thinking effort.

### 03 · Independent ground truth & local GDP-wired proofs

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/pi-fabric-intent/03-gdp-wired-evidence.svg#still">
  <img src="assets/pi-fabric-intent/03-gdp-wired-evidence.svg" width="100%" alt="Independent contract-first laws pinned before edits, checked with local gdp-wired proveSteps valid control and plausible defect counterexample, verified against the real implementation and affected consumers, holding on missing or stale proofs, and summarized with deduplicated execution accounting.">
</picture>

For substantive engineering, the agent derives falsifiable laws from requirements before editing, verifies them with [local GDP-wired](skills/fabric-intent/references/verification.md) (`checked === true && proven === true && !ok.assumes`, plus `checked && provenConflictFree` for `checkConflicts`), challenges checks with a plausible defect and valid control, and tests the real implementation and affected consumers. Missing, blocked, inconclusive, or stale proofs leave dependent claims on **HOLD**, and real executions are deduplicated by `execution.id`.

### 04 · Portable `evaluate(plan, rows)` verdict engine

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/pi-fabric-intent/04-evaluate-verdict-engine.svg#still">
  <img src="assets/pi-fabric-intent/04-evaluate-verdict-engine.svg" width="100%" alt="Portable evaluate(plan, rows) validates plan structure with indexChecks and every observation row against six strict HOLD gates before any value mismatch becomes a decisive REVISE. Matching complete evidence returns ACCEPT for the comparison alone, never permission to act.">
</picture>

In [`pi/decision.mjs`](pi/decision.mjs), `evaluate(plan, rows)` validates the pinned plan (`indexChecks`) and requires complete, bound, distinct `observed` rows (`compareRows`). Any gap, pending row, stale revision, or duplicate `ref` returns **HOLD**—even if another row already mismatches. Only complete evidence produces **REVISE** on mismatch or **ACCEPT** on match, and **ACCEPT** never grants permission to act.

### 05 · `guarded(pin, io)`: synchronous authority barrier & shared CAS

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/pi-fabric-intent/05-guarded-local-and-shared-cas.svg#still">
  <img src="assets/pi-fabric-intent/05-guarded-local-and-shared-cas.svg" width="100%" alt="guarded(pin, io) validates the pin fail-closed, runs optional async inspect() before synchronous current() in the same turn as each resource call, and separates Local dispatch from 4-step Shared CAS across four status and effect outcomes including HOLD/not_started, HOLD/unknown, ACCEPT/unknown, and ACCEPT/committed.">
</picture>

**Passing checks doesn’t grant permission.** Before every resource call, [`guarded(pin, io)`](pi/decision.mjs) verifies live synchronous authority (`io.current()`, rejecting promises via `isThenable()`) and starts the call in the same synchronous turn—across one boundary in `local` mode or four guarded boundaries in `shared` CAS mode (`store.get` open `< Number.MAX_SAFE_INTEGER` → `store.put` conditional claim → `store.get` readback → `dispatchIfCurrent`). Pre-write blocks yield `effect: "not_started"`; post-claim uncertainty, lost replies, or admitted returns without `committed: true` yield `effect: "unknown"` (`HOLD` or `ACCEPT`) with `reconcileRequired: true`.

## Replay the example

Open [assets/pi-fabric-intent/index.html](assets/pi-fabric-intent/index.html) for all six architecture animations or [assets/console.html](assets/console.html) for the worked March examples (both support **Still frames**). To replay the March example locally:

```sh
node examples/march-export.mjs
```

The [replay](examples/march-export.mjs) calls the real `evaluate` and `guarded` functions with in-memory data and a mock writer. It doesn’t edit a file. If the writer returns without confirming the commit, `guarded` can still report `ACCEPT` with an `unknown` effect. See the [tests](test/decision.test.mjs).

## Get started

Install Pi Fabric before adding the skill. If it’s already installed, make sure it’s enabled and skip the first command.

```sh
pi install npm:pi-fabric
npx skills add asx8678/fabric-intent -g
```

For engineering work, including code review and debugging, you’ll also need [GDP-wired](https://github.com/monotykamary/gdp-wired) installed locally. The skill doesn’t install it for you. Simple lookups and wording edits don’t need a solver.

In Pi, run `/reload`. From this checkout you can ask a question the agent can answer from the source:

```text
/skill:fabric-intent Compare the missing and duplicate samples in assets/trace.js.
Which order is absent from both? No edits.
```

You can also say **use Fabric Intent**, select the skill in your host, or use `$fabric-intent` or `@fabric-intent` where supported. Quoting a trigger doesn’t activate the skill.

## Integration

**[Pi Fabric](skills/fabric-intent/references/fabric.md) is required.** The agent uses `fabric_exec` to combine authorized tools, coordinate workers and track long-running jobs. If `fabric_exec` is unavailable, the agent stops and asks you to install or enable Pi Fabric instead of falling back to native host tools.

The skill guides the agent. Only the host or service can enforce permissions. The portable [JavaScript module](pi/decision.mjs) provides `evaluate` to compare evidence and `guarded` to check a proposed operation before dispatch. An `ACCEPT` verdict is not permission to act.

<details>
<summary>Explore the Pi tool call and change the sample data</summary>

Open [assets/trace.html](assets/trace.html) locally. The 18-step player shows [one possible two-turn lookup](assets/prompt-loop.svg). Use the arrow keys or **Play tour**. Under **Would this CSV pass?**, switch between a missing row, a duplicate, an exact match, denied access and a stale revision. The player uses sample data, not a live model or your files.

This walkthrough uses [Pi 1.11.0](https://www.npmjs.com/package/@earendil-works/pi-coding-agent/v/1.11.0) with [Pi Fabric 0.154.2](https://www.npmjs.com/package/pi-fabric/v/0.154.2) in full code mode. For the Pi lifecycle see the package’s `docs/how-pi-works.md`, `docs/skills.md` and `docs/extensions.md`. For Fabric’s execution boundary see `docs/architecture.md` and `docs/kernels.md` in Pi Fabric. The [skill](skills/fabric-intent/SKILL.md), [tool guidance](skills/fabric-intent/references/fabric.md) and [verification contract](skills/fabric-intent/references/verification.md) describe what the agent should do.

This is one possible route through Pi. Fabric Intent doesn’t prescribe a number of model turns or require parallel workers.

</details>

<details>
<summary>Other ways to install and update the skill</summary>

These options still require Pi Fabric.

```sh
bunx skills add asx8678/fabric-intent -g
```

To update an existing installation:

```sh
bunx skills update fabric-intent -g -y
```

For a manual install, copy the entire [fabric-intent folder](skills/fabric-intent/) into your host’s skills directory, such as `~/.agents/skills/`.

In Pi, run `/reload` and then `/skill:fabric-intent version`. This release reports `Fabric Intent v6.0.4`.

</details>

[Skill](skills/fabric-intent/SKILL.md) · [Verification](skills/fabric-intent/references/verification.md) · [Tests](test/decision.test.mjs) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)
