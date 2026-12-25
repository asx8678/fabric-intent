<h1>
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/intent-loom.svg#still">
    <img src="assets/intent-loom.svg" alt="Fabric Intent" width="100%">
  </picture>
</h1>

Fabric Intent is a coding agent skill that requires [Pi Fabric](skills/fabric-intent/references/fabric.md). It keeps investigations read-only, writes handoffs other agents can use, and checks fixes against the outcome you requested.

To see all five examples together, open [assets/console.html](assets/console.html) locally. Select a panel to enlarge it or choose **Still frames** to study the diagrams without motion.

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

## What counts as verified?

The first fix fills the gap left by order **31** with a second copy of order **12**. Both files now have **42 rows**, but the CSV has only **41 distinct orders**. Follow the orange thread to see why a count alone misses the error.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/intent-in-motion.svg#still">
  <img src="assets/intent-in-motion.svg" alt="Both files have 42 rows, but order 12 appears twice in the CSV and order 31 is missing. Fixing the IDs passes the comparison. The host still needs permission to write, and a receipt confirms the commit." width="100%">
</picture>

<details>
<summary>Read the six steps · 36-second loop</summary>

1. **Scope.** Include orders from the start of March up to, but not including, the start of April. Preserve the report and its time zone.
2. **Count.** Both files have 42 rows. The ID check is still missing, so the verdict is `HOLD`.
3. **Identity.** The orange thread leads from order 12 to two CSV rows. Order 31 has no match: `REVISE`.
4. **Recheck.** Replace the extra 12 with 31. Fresh checks show that every order appears once and the report and time zone are unchanged: `ACCEPT`.
5. **Permission.** The comparison passed, but the host has no permission to write. The file stays untouched: `HOLD`.
6. **Receipt.** With permission granted and no prior write, the host writes the CSV. A receipt confirms the commit. If the reply is lost, check what happened before retrying.

</details>

Replay the [March example](examples/march-export.mjs) from the repository root with `node examples/march-export.mjs`. It compares the IDs in memory, then simulates three outcomes: permission revoked, a lost reply, and a confirmed write. It never writes a CSV.

For substantive engineering, Fabric Intent requires both a local GDP-wired proof of the rule and independent checks of the actual implementation. If a required proof or observation is missing, the affected result stays on `HOLD`. Independent work can continue.

## Two more requests

### “Why is search slow? No edits.”

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/search-trace.svg#still">
  <img src="assets/search-trace.svg" alt="One search for linen sends three identical requests in sequence. The running total is 240 ms, then 480 ms, then 720 ms. No files change." width="100%">
</picture>

> **Finding:** A single search for `linen` sends `GET /search?q=linen` three times in a row. The last two calls account for 480 of the 720 ms. The trace shows the repetition, but not what caused it. No files changed.

### “Write a handoff for the March export.”

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/time-zone-handoff.svg#still">
  <img src="assets/time-zone-handoff.svg" alt="The same order falls on March 31 at 23:30 in New York and April 1 at 03:30 UTC. The handoff stays provisional until the report owner chooses a time zone." width="100%">
</picture>

> **Provisional handoff:** Ask the report owner which time zone defines March. Test the order placed at `2025-04-01T03:30:00Z`. Include it if the report uses New York time (March 31, 23:30); exclude it if the report uses UTC (April 1, 03:30). Wait for the owner’s decision before implementing. This handoff does not authorize edits.

## Integration

**[Pi Fabric](skills/fabric-intent/references/fabric.md) is required.** The agent uses `fabric_exec` to combine authorized tools, coordinate workers and track long-running jobs. If `fabric_exec` is unavailable, the agent stops and asks you to install or enable Pi Fabric instead of falling back to native host tools.

The skill guides the agent. Only the host or service can enforce permissions. The portable [JavaScript module](pi/decision.mjs) provides `evaluate` to compare evidence and `guarded` to check a proposed operation before dispatch. An `ACCEPT` verdict is not permission to act.

### Optional session reviewers

To try this checkout without replacing an installed copy, start a trusted Pi TUI with only this skill for that run:

```sh
pi --no-skills --skill ./skills/fabric-intent -e ./skills/fabric-intent/pi/workers.ts
```

Select an explicit subset in `/scoped-models`, run `/intent-workers enable`, and confirm the list. For a narrower grant, use `/intent-workers enable parser deepseek/deepseek-flash max` instead: only task `parser` on that exact route is eligible. `/intent-workers status` shows eligible routes and outstanding work. `/intent-workers refresh` replaces the grant and conversations. `/intent-workers disable` revokes it. Loading the extension alone does not grant permission or activate the skill.

[Adaptive workers](skills/fabric-intent/references/workers.md) currently support **tool-free** DeepSeek Flash and Gemini Neon reviews on stock Pi 1.11.0 with Pi Fabric 0.154.3. They reuse in-memory conversations until the owning session ends. Main controls tasks, edits and verification. This guards Intent’s reviewer path, not arbitrary shell commands, other extensions or every model call in the host. Read the host requirements before enabling.

<details>
<summary>Try the three verdicts in Node.js</summary>

This example checks **only the row count**, so 42 rows earn `ACCEPT`. To catch the duplicate above, the plan must also require a comparison of order IDs.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/verification-dispatch-pipeline.svg#still">
  <img src="assets/verification-dispatch-pipeline.svg" alt="For a count-only check, 41 of 42 rows gives REVISE, 42 gives ACCEPT, and no observation gives HOLD. No IDs are checked or writes authorized." width="100%">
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

In Pi, run `/reload` and then `/skill:fabric-intent version`. This release reports `Fabric Intent v6.1.0`.

</details>

[Skill](skills/fabric-intent/SKILL.md) · [Verification](skills/fabric-intent/references/verification.md) · [Tests](test/decision.test.mjs) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)
