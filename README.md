<h1>
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/intent-loom.svg#still">
    <img src="assets/intent-loom.svg" alt="Fabric Intent" width="100%">
  </picture>
</h1>

Fabric Intent is a coding agent skill that requires [Pi Fabric](skills/fabric-intent/references/fabric.md). It keeps investigations read-only, writes handoffs other agents can use, and checks fixes against the outcome you requested.

**[Follow a prompt through Pi](#from-prompt-to-answer)** or open the [18-step player](assets/trace.html) from a local checkout. The [five-screen console](assets/console.html) shows verification, search and handoff examples. Both viewers work offline and have a **Still frames** mode.

## Get started

Install Pi Fabric before adding the skill. If it’s already installed, make sure it’s enabled and skip the first command.

```sh
pi install npm:pi-fabric
npx skills add asx8678/fabric-intent -g
```

For engineering work, including code review and debugging, you’ll also need [GDP-wired](https://github.com/monotykamary/gdp-wired) installed locally. The skill doesn’t install it for you. Simple lookups and wording edits don’t need a solver.

In Pi, run `/reload`, then try a read-only investigation:

```text
/skill:fabric-intent Why are there
42 orders in the March report but
only 41 in the CSV? No edits.
```

The agent traces the missing order without editing the export. Two ways to follow up:

- **Handoff.** “Write a prompt for the export team.” You get a self-contained brief with reproduction steps, constraints, and checks. No files change.
- **Fix.** “Fix the CSV on this branch. Keep the report and time zone unchanged.” The agent can now edit the export and check both outputs.

You can also say **use Fabric Intent**, select the skill in your host, or use `$fabric-intent` or `@fabric-intent` where supported. Quoting a trigger doesn’t activate the skill.

## From prompt to answer

> `/skill:fabric-intent Which March order is missing from the CSV? No edits.`

This lookup takes **two model turns**. In the first, the model asks to compare the lists. In the second, it receives the comparison and answers. The skill supplies instructions. Pi manages the conversation. Pi Fabric runs the requested program only if the host allows it.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/prompt-loop.svg#still">
  <img src="assets/prompt-loop.svg" width="100%" alt="The model requests fabric_exec. The host permits two reads. The comparison returns to the next model turn, which answers that order 31 is missing. Neither file changes.">
</picture>

Open **[assets/trace.html](assets/trace.html)** locally. Use the arrow keys, drag the timeline or choose **Play tour**. Select the diagram to enlarge it. Expand the message trace to see how the call ID connects the two turns. Under **Would this CSV pass?**, replace the missing row with a duplicate and watch what happens to the ID check. All data is illustrative; the player doesn’t call a model or access your files.

| Steps | Standalone animation | What to follow |
| --- | --- | --- |
| 01–03 | [Prompt intake](assets/prompt-intake.svg) | Pi expands the explicit skill command. The question still says “No edits.” |
| 04–06 | [Request assembly](assets/context-assembly.svg) | Only the active branch contributes conversation history. System instructions, messages, tools and settings form the request. |
| 07–09 | [Inside a decoder](assets/model-pass.svg) | An illustration of tokenization, embeddings, causal attention and repeated next-token selection, not recorded model internals. |
| 10–12 | [Tool execution](assets/fabric-bridge.svg) | Pi checks the call. In this profile, Fabric checks TypeScript and runs it in QuickJS. The host controls access to both files. |
| 13–15 | [Evidence return](assets/evidence-return.svg) | A tool result joins the history. The model can now name order 31, but the lists don’t tell it why the order disappeared. |
| 16–18 | [A new request](assets/revision-check.svg) | **Separately**, the user requests a local fix. Follow the independent checks, permission and receipt. Publishing is outside scope. |

<details>
<summary>Which parts depend on the host?</summary>

This walkthrough uses [Pi 1.11.0](https://www.npmjs.com/package/@earendil-works/pi-coding-agent/v/1.11.0) with [Pi Fabric 0.154.2](https://www.npmjs.com/package/pi-fabric/v/0.154.2) in full code mode. For the Pi lifecycle see the package’s `docs/how-pi-works.md`, `docs/skills.md` and `docs/extensions.md`. For Fabric’s execution boundary see `docs/architecture.md` and `docs/kernels.md` in Pi Fabric. The portable [skill](skills/fabric-intent/SKILL.md), [tool guidance](skills/fabric-intent/references/fabric.md) and [verification contract](skills/fabric-intent/references/verification.md) describe what the agent should do.

The two turns illustrate one possible route. A text-only response can finish without a tool. A blocked call cannot supply a file observation. Engineering work may need many more turns; parallel workers are optional. The decoder panel shows a common mechanism, not the exact tokenizer, scores or architecture of any particular provider.

</details>

## What counts as verified?

The first fix brings the CSV back to **42 rows**. Does it contain the same **42 orders**? Follow the threads from the report to the CSV and look for order **31**.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/intent-in-motion.svg#still">
  <img src="assets/intent-in-motion.svg" alt="Both files have 42 rows, but order 12 appears twice in the CSV and order 31 is missing. Fixing the IDs passes the comparison. The host still needs permission to write, and a receipt confirms the commit." width="100%">
</picture>

<details>
<summary>Read the six steps · 36-second loop</summary>

1. **Scope.** Include orders from the start of March up to, but not including, the start of April. Preserve the report and its time zone.
2. **Hold.** Both counts reach 42. The required check of order IDs is still missing.
3. **Revise.** The orange thread traces a second copy of order 12 to the row where order 31 belongs.
4. **Accept.** On the corrected revision, every order appears exactly once. Fresh checks also confirm that the report and time zone are unchanged.
5. **Check permission.** The evidence passes, but the host has no permission to write. The file stays untouched.
6. **Confirm the write.** In this example the host now has permission, confirms no prior write, and returns a commit receipt. If that receipt were missing, the effect would be unknown. Check what happened before retrying.

</details>

For substantive engineering, Fabric Intent requires both a local GDP-wired proof of the rule and independent checks of the actual implementation. If a required proof or observation is missing, the affected result stays on `HOLD`. Independent work can continue.

## Two more requests

### “Why is search slow? No edits.”

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/search-trace.svg#still">
  <img src="assets/search-trace.svg" alt="One search triggers three identical requests in sequence. Each takes 240 ms, for 720 ms in total. The investigation changes no files." width="100%">
</picture>

The trace shows the same request running three times in a row. Fabric Intent reports the repetition and stops. Removing the extra calls would be a separate task.

### “Write a handoff for the March export.”

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/time-zone-handoff.svg#still">
  <img src="assets/time-zone-handoff.svg" alt="The same order falls on March 31 at 23:30 in New York and April 1 at 03:30 UTC. The handoff stays provisional until the report owner chooses a time zone." width="100%">
</picture>

This time the reporting time zone is missing. The handoff gives the next agent a test case: include that order if the report uses New York time, exclude it if it uses UTC. The report owner decides which rule applies. The handoff itself grants no permission to edit.

## Integration

**[Pi Fabric](skills/fabric-intent/references/fabric.md) is required.** The agent uses `fabric_exec` to combine authorized tools, coordinate workers and track long-running jobs. If `fabric_exec` is unavailable, the agent stops and asks you to install or enable Pi Fabric instead of falling back to native host tools.

The skill guides the agent. Only the host or service can enforce permissions. The portable [JavaScript module](pi/decision.mjs) provides `evaluate` to compare evidence and `guarded` to check a proposed operation before dispatch. An `ACCEPT` verdict is not permission to act.

<details>
<summary>Try the three verdicts in Node.js</summary>

This example checks **only the row count**, so 42 rows earn `ACCEPT`. To catch the duplicate above, the plan must also require a comparison of order IDs.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/verification-dispatch-pipeline.svg#still">
  <img src="assets/verification-dispatch-pipeline.svg" alt="The expected count is 42. Observing 41 rows gives REVISE, 42 gives ACCEPT, and no observation gives HOLD." width="100%">
</picture>

Save as `check.mjs` in the repository root and run `node check.mjs`:

```js
import { evaluate } from './pi/decision.mjs';

const plan = {
  operation: 'march-report',
  contract: 'orders-v2',
  revision: 'r1',
  mode: 'local',
  requirements: ['csv-total'],
  checks: [{
    rid: 'csv-total', id: 'csv',
    source: 'export', expected: '42',
  }],
};

const observed = [{
  operation: 'march-report',
  contract: 'orders-v2',
  revision: 'r1',
  rid: 'csv-total',
  id: 'csv',
  source: 'export',
  ref: 'run-1',
  status: 'observed',
  actual: '41',
}];

console.log(evaluate(plan, observed)); // REVISE
observed[0].actual = '42';
console.log(evaluate(plan, observed)); // ACCEPT
console.log(evaluate(plan, []));       // HOLD
```

These rows are illustrative. Your integration must verify their source, authorize the commit, and prevent duplicate effects. See the [verification guide](skills/fabric-intent/references/verification.md#portable-javascript) for the full contract.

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
