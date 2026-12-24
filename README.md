<h1>
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/intent-coverage.svg#still">
    <img src="assets/intent-coverage.svg" width="100%" alt="Fabric Intent: a request for a revocation test leads to two existing passing cases, so no duplicate test is added.">
  </picture>
</h1>

Fabric Intent is a portable skill for coding agents. It keeps investigations read-only, writes handoffs other agents can use, and checks fixes against the outcome you requested.

[Get started](#get-started) · [Open the offline walkthrough](assets/console.html) · [Run the example](#replay-the-example)

## Does this need a new test?

> “Add a test for what happens when permission is revoked during inspection.”

1. **Check the goal.** The next operation must not start on stale permission. Follow the [public export](pi/decision.mjs) to the [guard](skills/fabric-intent/pi/decision.mjs): it checks current authority after inspection.
2. **Look for evidence.** The [existing test](test/decision.test.mjs) withdraws authority during inspection. It expects `HOLD` and checks the call history to make sure the next operation never started.
3. **Run it.** The local and shared cases both pass. The agent can show that coverage instead of adding a duplicate test.

```sh
node --test --test-name-pattern="revocation during inspection" test/decision.test.mjs
```

## From prompt to answer

The next three animations follow one March export. Watch how the agent’s next action changes when the user changes the request.

### 1. Find the missing order without changing the file

> `/skill:fabric-intent Which March order is missing from the CSV? No edits.`

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/intent-investigate.svg#still">
  <img src="assets/intent-investigate.svg" width="100%" alt="The report lists 42 orders. The CSV has 41. Lining up the IDs reveals an empty space under 31. Neither file changes.">
</picture>

Pi loads the [skill](skills/fabric-intent/SKILL.md). The agent keeps “No edits” in scope and uses `fabric_exec` to compare the two lists the host lets it read. In the [sample data](assets/trace.js), the report contains orders 01–42. The CSV skips **31**. That answers *which order*, but the lists alone can’t tell us *why* it disappeared.

The agent stops here. “Write a handoff for the export team” would produce a copyable prompt with the finding, constraints and checks. It still wouldn’t authorize a fix.

## What counts as verified?

### 2. Check the proposed fix against the original request

> “Fix the CSV on this branch. Keep the report and its time zone unchanged.”

This new request allows a local fix. Before editing, the agent defines success: every March order must appear exactly once, using the report’s time zone from the start of March up to, but not including, April 1. Checking the row count alone would miss this bug:

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/intent-verify.svg#still">
  <img src="assets/intent-verify.svg" width="100%" alt="Candidate r1 has 42 rows. Missing ID evidence gives HOLD. Finding order 12 twice and no 31 gives REVISE. On r2 every expected ID appears once, so the comparison gives ACCEPT.">
</picture>

- **HOLD** — `r1` has 42 rows, but the required ID check hasn’t come back.
- **REVISE** — the IDs arrive. Order 12 occurs twice and 31 is absent. The count was right; the export was wrong.
- **ACCEPT** — fresh checks on `r2` find 42 rows and each expected ID exactly once. This passes the comparison only.

A real engineering fix also needs a [local GDP-wired proof](skills/fabric-intent/references/verification.md) of the rule and independent checks of the actual CSV, report and time zone on that revision. A missing proof or required observation leaves the affected result on `HOLD`.

### 3. Check permission, then confirm what happened

> “The checks passed. Did the file change?”

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/intent-dispatch.svg#still">
  <img src="assets/intent-dispatch.svg" width="100%" alt="Three independent cases for the same passing candidate: revoked permission prevents a write, a thrown dispatch leaves the effect unknown, and a commit receipt confirms the write.">
</picture>

These are **three alternatives**, not retries. In each, the [local guard](skills/fabric-intent/pi/decision.mjs) rechecks the plan, evidence, current permission and prior attempts just before calling the host.

| What happens | What the agent can say |
| --- | --- |
| Permission is withdrawn during inspection | `HOLD / not_started` — the guard never calls the writer. |
| The writer throws after dispatch starts | `HOLD / unknown` — look up the operation by ID. Don’t retry unless the original is absent, nothing is pending and authority still holds. |
| The writer returns `committed: true` | `ACCEPT / committed` — the host confirms the write. |

## Replay the example

From a checkout, open [assets/console.html](assets/console.html) for the animations and **Still frames**, or run:

```sh
node examples/march-export.mjs
```

The [replay](examples/march-export.mjs) computes the order differences and calls the actual `evaluate` and `guarded` functions. The data and writer are in memory. It doesn’t edit files, call a model or prove an exporter correct. The [tests](test/decision.test.mjs) also cover a writer that returns without confirming the commit: even with `ACCEPT`, the effect is `unknown`.

## Get started

```sh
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

[Pi Fabric](skills/fabric-intent/references/fabric.md) is optional. It lets the agent combine tools in `fabric_exec`, coordinate workers, and track long jobs. Without it, the skill uses the tools your host provides.

The skill guides the agent. Only the host or service can enforce permissions. The portable [JavaScript module](pi/decision.mjs) provides `evaluate` to compare evidence and `guarded` to check a proposed operation before dispatch. An `ACCEPT` verdict is not permission to act.

<details>
<summary>Explore the Pi tool call and change the sample data</summary>

Open [assets/trace.html](assets/trace.html) locally. The 18-step player shows [one possible two-turn lookup](assets/prompt-loop.svg). Use the arrow keys or **Play tour**. Under **Would this CSV pass?**, switch between a missing row, a duplicate, an exact match, denied access and a stale revision. The player uses sample data, not a live model or your files.

This walkthrough uses [Pi 1.11.0](https://www.npmjs.com/package/@earendil-works/pi-coding-agent/v/1.11.0) with [Pi Fabric 0.154.2](https://www.npmjs.com/package/pi-fabric/v/0.154.2) in full code mode. For the Pi lifecycle see the package’s `docs/how-pi-works.md`, `docs/skills.md` and `docs/extensions.md`. For Fabric’s execution boundary see `docs/architecture.md` and `docs/kernels.md` in Pi Fabric. The portable [skill](skills/fabric-intent/SKILL.md), [tool guidance](skills/fabric-intent/references/fabric.md) and [verification contract](skills/fabric-intent/references/verification.md) describe what the agent should do.

This is one possible route through Pi. Fabric Intent doesn’t prescribe a number of model turns or require parallel workers.

</details>

<details>
<summary>Other install options and updates</summary>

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
