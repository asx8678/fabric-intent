<h1>
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/intent-loom.svg#still">
    <img src="assets/intent-loom.svg" alt="Fabric Intent" width="100%">
  </picture>
</h1>

Fabric Intent is a coding agent skill that requires [Pi Fabric](skills/fabric-intent/references/fabric.md). It keeps investigations read-only, writes handoffs other agents can use, and checks fixes against the outcome you requested.

To see all five examples together, open [assets/console.html](assets/console.html) locally. Select a panel to enlarge it or choose **Still frames** to study the diagrams without motion.

## Get started

Install Pi Fabric before adding the skill. If it’s already installed and enabled, skip the first command. For [adaptive workers](#adaptive-workers), use `pi install npm:pi-fabric@0.154.3` instead of the unversioned install below.

```sh
pi install npm:pi-fabric
npx skills add asx8678/fabric-intent -g
```

For engineering work, including code review and debugging, you’ll also need [GDP-wired](https://github.com/monotykamary/gdp-wired) installed locally. The skill doesn’t install it for you. Simple lookups and wording edits don’t need a solver.

In Pi, run `/reload`, then `/skill:fabric-intent version` to check which copy loaded. Try a read-only investigation:

```text
/skill:fabric-intent Why are there 42 orders in the March report but only 41 in the CSV? No edits.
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

## Adaptive workers

Your current Pi model (**Main**) can ask other models for a second opinion without switching models or giving them access to your project. Workers are optional and off by default. **Installing the skill, loading the extension, and approving workers are separate steps.**

### Load the extension

Workers require a trusted, interactive **Pi 1.11.0** session with stock **Pi Fabric 0.154.3**. Configure at least one of these providers in Pi:

| Reviewer | Exact model ID | Supported thinking levels |
| --- | --- | --- |
| DeepSeek Flash | `deepseek/deepseek-flash` | `off`, `low`, `high`, `max` |
| Gemini Neon | `google-ai-ultra/gemini-4-neon` | `low`, `medium`, `high`, `xhigh` |

Run `/intent-workers status` in Pi. If `enabled` is `false`, [enable workers](#enable-workers). If it’s `true`, check `availability` and `routes` before you [try a review](#try-a-review-then-reuse-it). **Only if the command is missing**, choose one of these terminal commands:

| Goal | Terminal command |
| --- | --- |
| Try a globally installed skill for one session | `pi -e "$HOME/.agents/skills/fabric-intent/pi/workers.ts"` |
| Load the extension on future starts | `pi install "$HOME/.agents/skills/fabric-intent/pi/workers.ts"` then start Pi or run `/reload` |
| Try this checkout from the repository root without loading other skills | `pi --no-skills --skill ./skills/fabric-intent -e ./skills/fabric-intent/pi/workers.ts` |

The local `pi install` command registers the file in place. To undo it, run `pi remove "$HOME/.agents/skills/fabric-intent/pi/workers.ts"` and reload Pi.

### Enable workers

1. Run `/scoped-models` and select a subset that includes the reviewer you want. Select at least one available model and leave at least one out. This applies to startup patterns too, even if you pin a single reviewer at approval. Your Main model can be different.
2. Run `/intent-workers enable` and check the listed models and thinking levels before confirming. To restrict approval to the example below, run `/intent-workers enable march deepseek/deepseek-flash max` **instead**.
3. Run `/intent-workers status`. `enabled: true` means a grant exists. Look for `availability: "available"` **and** your model and effort under `routes`. An empty `workers` list is normal until Main assigns work.

If `routes` is empty, `unavailable` means check model availability and provider setup. `reapproval_required` means no approved selection remains: check `/scoped-models` and confirm `/intent-workers refresh` if appropriate. Refresh discards existing worker histories. A disabled grant requires `/intent-workers enable`.

Approval lets Main use those reviewers for authorized tasks. It doesn’t activate the skill, authorize disclosure of private data, or set a spending budget. Provider charges can apply.

### Try a review, then reuse it

Send this in Pi with DeepSeek Flash at `max` approved:

```text
/skill:fabric-intent For task ID march, ask DeepSeek Flash at max to compare these synthetic order IDs: report [12, 31, 44], CSV [12, 12, 44]. Share only this example. Verify the answer yourself. No edits.
```

Both lists have three rows, but the CSV repeats `12` and omits `31`. With the original report still in context, follow up **in the same session** without resending it. If a summary may have dropped the IDs, include them again:

```text
For task ID march, ask the same worker to recheck the corrected CSV [44, 31, 12]. Order doesn’t matter. Verify its answer. No edits.
```

The corrected IDs should match. Compare `/intent-workers status` after each request: the worker name should stay the same and the run ID should change. Fabric’s `Intent review · 12ab34cd` label shows the last eight characters of that run ID. Use the full ID for control.

You can also steer delegation in plain language:

- **Let Main decide:** “Check these examples. Use a reviewer if it would help.”
- **Get independent opinions** (if both are approved): “Ask DeepSeek Flash and Gemini Neon to review the same synthetic examples in parallel, using fresh conversations. Check where they disagree.”
- **Skip delegation:** “Do this yourself. Don’t send anything to workers.”

### How it works

- **Main assigns work.** Main chooses how many workers to use and which tasks depend on earlier results. Pi Fabric can run independent reviews in parallel in the background. Each conversation handles one assignment at a time. Workers see only the material Main supplies and their own history. They can suggest a patch, but can’t read files, run commands, or edit the project.
- **Workers return to Main.** A `QUESTION` or `BLOCKED` result pauses that assignment. For a malformed or clipped reply, `replyIssue` distinguishes `invalid_format` or `truncated` from a worker’s own dependency. Main may request a correction if authorized. `READY_FOR_REVIEW` still requires Main to verify the evidence and decide whether the task is complete.
- **Pi keeps the conversation in memory.** Main can reuse it with the same model, effort, and data-sharing limits. Pi compacts long histories automatically. Reuse may help provider caching, but there’s no keep-alive traffic or guarantee of cache hits.
- **The extension checks each request**, including compaction, against the approved selection and the current Pi scope. Removing a model blocks further sends. Adding one requires renewed approval. If a required reviewer is unavailable, Main reports `HOLD` rather than substituting another model.

### Change or stop workers

| In Pi | Effect |
| --- | --- |
| `/intent-workers status` | Show approval, eligible models, active and latest runs, and recovery records for this session. |
| `/intent-workers refresh` | Confirm a new selection while enabled. **Discards worker histories** and keeps existing task limits unless you specify new ones. |
| `/intent-workers disable` | Revoke approval, request cancellation, and discard the conversations. |

While reviews are active, the extension checks Pi’s scope every 100 ms and requests cancellation when a route loses approval. Use `/intent-workers disable` for immediate revocation. Reloading Pi, forking, switching sessions or restarting also ends approval. An unchanged `/scoped-models` refresh keeps verified selections. If Pi removes a model or changes its effort pin, confirm a new selection before using it again.

**If a review fails**, run `/intent-workers status`. `reconciliation` lists uncertain operations, their failure codes and any available provider request IDs, even after disabling workers in the same session. A stop doesn’t retract a sent request. Don’t resend until you know the original had no effect and nothing remains in flight. If a follow-up failed **before** sending, the error tells you whether to continue the original conversation or start fresh. See [recovery](skills/fabric-intent/references/workers.md#recovering-a-failed-review).

If enabling fails, check provider credentials, thinking levels, and the [host requirements](skills/fabric-intent/references/workers.md#host-requirements-and-limits). An older Pi SDK in a parent `node_modules` can cause a version mismatch even when `pi --version` is correct. Don’t weaken approval policies to make the check pass. The extension guards the Intent worker path, not other extensions or arbitrary shell commands.

## Integration

**[Pi Fabric](skills/fabric-intent/references/fabric.md) is required.** The agent uses `fabric_exec` to combine authorized tools, coordinate workers and track long-running jobs. If `fabric_exec` is unavailable, the agent stops and asks you to install or enable Pi Fabric instead of falling back to native host tools.

The skill guides the agent. Only the host or service can enforce permissions. The portable [JavaScript module](pi/decision.mjs) provides `evaluate` to compare evidence and `guarded` to check a proposed operation before dispatch. An `ACCEPT` verdict is not permission to act.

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

In Pi, run `/reload` and then `/skill:fabric-intent version`. This version reports `Fabric Intent v6.1.4`.

</details>

For release verification, use [`npm run test:release`](skills/fabric-intent/references/workers.md#offline-checks-maintainers) with the pinned local packages and `FABRIC_BOOTSTRAP`. Unlike `node --test`, it rejects skipped or missing checks.

[Skill](skills/fabric-intent/SKILL.md) · [Verification](skills/fabric-intent/references/verification.md) · [Worker guide](skills/fabric-intent/references/workers.md) · [Tests](test/) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)
