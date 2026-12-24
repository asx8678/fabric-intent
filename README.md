<h1>
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/intent-coverage.svg#still">
    <img src="assets/intent-coverage.svg" width="100%" alt="Fabric Intent: a request for a revocation test leads to two existing passing cases, so no duplicate test is added.">
  </picture>
</h1>

Fabric Intent is a portable skill for coding agents. It keeps investigations read-only, writes handoffs other agents can use, and checks fixes against the outcome you requested.

[Get started](#get-started) · [Open the offline walkthrough](assets/console.html) · [Run the example](#replay-the-example)

## Does this need a new test?

The agent runs [two existing tests](test/decision.test.mjs). Both confirm that the [guard](skills/fabric-intent/pi/decision.mjs) blocks the next call if access is revoked during inspection. The agent can show you the result instead of adding a duplicate.

```sh
node --test --test-name-pattern="revocation during inspection" test/decision.test.mjs
```

## From prompt to answer

> `/skill:fabric-intent Which March order is missing from the CSV? No edits.`

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/intent-investigate.svg#still">
  <img src="assets/intent-investigate.svg" width="100%" alt="The report has 42 orders. The CSV has 41. Comparing every ID highlights the gap at order 31 without changing either file.">
</picture>

The [skill](skills/fabric-intent/SKILL.md) tells the agent to respect “No edits.” The agent uses `fabric_exec` to compare the [two lists](assets/trace.js). It can tell you **which** order is missing, not **why**. A request for a handoff would produce a prompt for the export team, not a fix.

## What counts as verified?

> “Now fix the CSV on this branch. Keep the report and its time zone unchanged.”

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/intent-verify.svg#still">
  <img src="assets/intent-verify.svg" width="100%" alt="42 rows alone means HOLD. Order 12 appears twice in place of 31, so REVISE. A fresh comparison of the corrected candidate finds each ID exactly once: ACCEPT.">
</picture>

The first fix (`r1`) has 42 rows. The agent waits for the IDs (**HOLD**), finds that 12 replaces 31 (**REVISE**), then checks the corrected CSV (`r2`) from scratch. Now each order appears once (**ACCEPT**).

That passes the comparison, not the whole engineering task. A real fix also needs a [local GDP-wired proof](skills/fabric-intent/references/verification.md) and independent checks of the CSV, report and March boundaries in the report’s time zone.

### Did the write go through?

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/intent-dispatch.svg#still">
  <img src="assets/intent-dispatch.svg" width="100%" alt="Three alternatives, not retries. Revoked access blocks the write. A lost reply leaves the outcome unknown. Only a commit receipt confirms the save.">
</picture>

**Passing checks doesn’t grant permission.** The [guard](pi/decision.mjs) checks current access just before the write. These are three separate outcomes. If the reply is lost, check the operation ID. Retry only with current permission and confirmation that nothing ran or is still pending.

## Replay the example

Open [assets/console.html](assets/console.html) for all four animations or choose **Still frames**. To replay the March example locally:

```sh
node examples/march-export.mjs
```

The [replay](examples/march-export.mjs) calls the real `evaluate` and `guarded` functions with in-memory data and a mock writer. It doesn’t edit a file. If the writer returns without confirming the commit, `guarded` can still report `ACCEPT` with an `unknown` effect. See the [tests](test/decision.test.mjs).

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
