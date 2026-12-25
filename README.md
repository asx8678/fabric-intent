<h1>
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/intent-loom.svg#still">
    <img src="assets/intent-loom.svg" alt="Fabric Intent" width="100%">
  </picture>
</h1>

Fabric Intent is a [Pi skill](skills/fabric-intent/SKILL.md) for improving prompts, investigating problems, writing handoffs and verifying fixes. Tell it **what you want, what must stay the same, and where to stop**. Your current Pi model (**Main**) does the work using [Pi Fabric](skills/fabric-intent/references/fabric.md). Extra reviewers are optional.

[Get started](#get-started) · [Try it in Pi](#try-it-in-pi) · [Improve a prompt](#improve-a-prompt) · [Review and fix code](#review-and-fix-code) · [Understand the verdict](#what-counts-as-verified) · [Use workers](#adaptive-workers) · [Troubleshoot](#troubleshooting)

## Get started

Already installed? [Check the loaded version](#try-it-in-pi) or [try the prompt editor from this checkout](#edit-the-reply-in-pi).

You need [Pi](https://github.com/earendil-works/pi) with a configured model and **Pi Fabric** enabled. In your terminal, skip the first command if you already have Fabric. For [optional workers](#adaptive-workers), use `pi install npm:pi-fabric@0.154.3` instead of the first command.

```sh
pi install npm:pi-fabric
npx skills add asx8678/fabric-intent --skill fabric-intent --agent pi -g
```

Start `pi` in the directory you want to work in. If Pi is already open, run `/reload` there. A reload ends worker approval, so [save any recovery IDs first](#change-or-stop-workers).

<details>
<summary>Try the checkout without installing the skill globally</summary>

With Pi Fabric enabled, run this from the repository root:

```sh
pi --no-skills --skill ./skills/fabric-intent
```

This loads the checkout instead of auto-discovered skills for this session. It doesn’t install or approve reviewers.

</details>

### Try it in Pi

**1. Check the skill.** Send this as a message in Pi, not in your shell:

```text
/skill:fabric-intent version
```

For this checkout the reply should be exactly `Fabric Intent v6.2.1`. This checks which skill loaded, not Fabric, GDP-wired or either optional extension.

**2. Check Fabric.** This example needs no project files, extra models or solver:

```text
/skill:fabric-intent Use fabric_exec to compare these sample IDs in memory. Report: [12, 31, 44]. CSV: [12, 12, 44]. Ignore order but count duplicates. Which IDs are missing or repeated? No edits or workers.
```

Look for a `fabric_exec` call in Pi’s activity. Both lists have three entries, but the CSV is **missing 31** and **repeats 12**. The right answer without a tool call doesn’t confirm Fabric is working.

**3. Follow up in the same conversation.** Send a new message:

```text
Same check, but the CSV is now [44, 31, 12]. Keep the same limits.
```

The IDs now match. Related follow-ups keep the earlier constraints until you change them. For a new task, use `/skill:fabric-intent` again. You can also say **use Fabric Intent**, select the skill in your host, or use `$fabric-intent` or `@fabric-intent` where supported. Quoting a trigger doesn’t activate it.

## Improve a prompt

**Ask for a rewrite when you want a better request, not the work itself.** The skill returns the prompt alone by default. No editor extension or worker approval is needed.

Send this in Pi:

```text
/skill:fabric-intent Improve this prompt: Make my application faster.
```

A possible reply:

> Find the slowest part of the application using a reproducible workload. Measure it before making changes, identify the bottleneck from a trace, then make the smallest fix that preserves behavior. Repeat the same workload and report the before-and-after timings and regression checks.

That’s a draft. Intent hasn’t run a benchmark or changed your code. If you only want an investigation, include **“No edits”** in the original request. Intent keeps that restriction in the rewrite.

Intent considers four questions without making you answer a questionnaire:

1. What would a specialist notice that changes the result?
2. Which original evidence would settle it?
3. Which method and available tools fit the job?
4. What independent check would expose a mistake?

A sufficient prompt comes back unchanged. For a teammate without this conversation, ask for a [self-contained handoff](skills/fabric-intent/references/prompts.md#handoff-to-another-person-or-agent) instead.

### Edit the reply in Pi

The optional `/intent-draft` command **copies a reply; it doesn’t generate or send one**. To try the full workflow:

**1. In your terminal**, start Pi with the editor extension. With Pi Fabric enabled, choose **one** command.

From the `fabric-intent/` repository root, use the checkout without updating your global installation:

```sh
pi --no-skills --skill ./skills/fabric-intent -e ./skills/fabric-intent/pi/draft.ts
```

Or, if you have **6.2.1 installed** at the standard path, run this from the project you want to work on:

```sh
pi -e "$HOME/.agents/skills/fabric-intent/pi/draft.ts"
```

**2. In Pi**, send the [prompt-improvement request](#improve-a-prompt) above. Wait for the reply to finish, then enter this as a separate command, without arguments:

```text
/intent-draft
```

**3. Review the editor.** The reply appears above any existing draft. Edit or discard it, or press Enter to send the full editor contents. The command makes no model call, doesn’t fork or rewind the conversation, and leaves worker approval unchanged.

Omit `-e` on the next start to stop loading the command. To use reviewers too, load the [worker extension](#load-the-extension) with a second `-e` and approve workers separately.

## Review and fix code

For engineering work, including reviews and debugging, you need [GDP-wired](https://github.com/monotykamary/gdp-wired) locally. Intent won’t install it. Simple lookups and wording changes don’t need a solver. A handoff passes the checks to the recipient.

<details>
<summary>Check the local GDP-wired setup</summary>

If you use the Node.js SDK, run this from the project you want reviewed:

```sh
node --input-type=module -e "console.log(import.meta.resolve('gdp-wired'))"
```

A file URL tells you which package Node would load, not whether a proof passed. If it’s missing, use your project’s approved setup or a [trusted local binding](skills/fabric-intent/references/verification.md#use-local-gdp-wired). This repo’s release checks use `gdp-wired@0.75.0`.

</details>

Here’s a review you can run in a Git checkout with local changes:

```text
/skill:fabric-intent Review my staged and unstaged changes for regressions. For each finding, show the file and line, a failing case and the expected behavior. Separate confirmed bugs from risks. No edits or workers.
```

**Choose the next step.** These are alternative follow-ups, not a script to run in sequence.

| I want… | Send this in the same conversation |
| --- | --- |
| A plan only | “Plan a fix for the first confirmed bug. Include a regression test and a case that should still pass. Stop before editing.” |
| A handoff | “Write one copyable prompt for a teammate. Include the repro, paths relative to the repo root, constraints, checks and unresolved decisions. Prompt only; no edits.” |
| A local fix | “Fix only the first confirmed bug and add a regression test. Preserve the public API and unrelated changes. Run the relevant checks and show the results. No commit, push or deployment.” |
| A narrower scope | “Leave the API code alone. Update only the tests and tell me what still fails.” |

A review, plan or handoff stays read-only. When you ask for a change, Intent checks the request against the project, tests the fix and reports what it could and couldn’t verify. If a decision changes the right answer, such as which time zone defines March, it should ask you first.

## What counts as verified?

| Verdict | Meaning | What to do next |
| --- | --- | --- |
| `HOLD` | A required observation, proof or permission is missing. | Check what’s missing. If a request might already have run, reconcile it before retrying. |
| `REVISE` | Evidence contradicts the requirement. | Use the failing case to correct the result, then recheck it. |
| `ACCEPT` | The checked result meets the stated requirements. | Check what was covered. Passing a comparison doesn’t authorize a write or prove one happened. |

For example, suppose a March report has **42 orders**, but its CSV has **41**.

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

**Run the example locally.** From the repository root, with Node.js:

```sh
node examples/march-export.mjs
```

The [demo](examples/march-export.mjs) prints `HOLD` for the count alone, `REVISE` for the wrong IDs, then `ACCEPT` for the corrected IDs. It simulates revoked permission, a lost reply and a confirmed write. It never writes a CSV or calls a model. The demo illustrates the comparison, not a GDP proof.

For substantive engineering, Intent requires both a local GDP-wired proof of the rule and independent checks of the actual implementation. For the export, check the report **and** the CSV, including duplicate IDs and the month boundary. A missing check leaves that claim on `HOLD`; independent work can continue.

Open [assets/console.html](assets/console.html) locally to explore all five examples. Select a panel to enlarge it or choose **Still frames** to study the diagrams without motion.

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

Workers are optional and off by default. Main can ask other models for a second opinion without switching models or giving them project access. **Installing the skill, loading the extension and approving workers are separate steps.**

### Load the extension

Workers require a trusted, interactive **Pi 1.11.0** session with stock **Pi Fabric 0.154.3**. Configure at least one of these providers in Pi:

| Reviewer | Exact model ID | Supported thinking levels |
| --- | --- | --- |
| DeepSeek Flash | `deepseek/deepseek-flash` | `off`, `low`, `high`, `max` |
| Gemini Neon | `google-ai-ultra/gemini-4-neon` | `low`, `medium`, `high`, `xhigh` |

Run `/intent-workers status` in Pi. If you get a status report, [check the grant and available routes](#enable-workers) below. **Only if the command is missing**, choose one of these terminal commands. Don’t load a second copy.

| Goal | Terminal command |
| --- | --- |
| Try a globally installed skill for one session | `pi -e "$HOME/.agents/skills/fabric-intent/pi/workers.ts"` |
| Load the extension on future starts | `pi install "$HOME/.agents/skills/fabric-intent/pi/workers.ts"` then start Pi or run `/reload` |
| Try this checkout from the repository root without loading other skills | `pi --no-skills --skill ./skills/fabric-intent -e ./skills/fabric-intent/pi/workers.ts` |

The local `pi install` command registers the file in place. To undo it, run `pi remove "$HOME/.agents/skills/fabric-intent/pi/workers.ts"` and reload Pi.

### Enable workers

1. In Pi, run `/scoped-models`. Select the reviewer you want and leave at least one available model out. Selecting all models or none won’t work, even if you limit the grant later. Main can be a different model.
2. For the example below, run `/intent-workers enable march deepseek/deepseek-flash max`. This limits the grant to task `march`, that model and that effort. Alternatively, `/intent-workers enable` offers all supported routes in your selection. Read the list and confirm only what you intend to allow in Pi’s interactive prompt.
3. Run `/intent-workers status` again. **`enabled: true` means a grant exists, not that a reviewer can run.** Check `availability`:

| Status | Next step |
| --- | --- |
| `available` | Check the top-level `task` limit, if present. Match the model and effort in `routes`. An empty `workers` list is normal before the first assignment. |
| `unavailable` | An approved selection remains, but no route is usable right now. Check model availability and provider setup in Pi. |
| `reapproval_required` | No approved selection remains. Check `/scoped-models`, then confirm `/intent-workers refresh` if appropriate. Reselecting alone doesn’t restore approval. Refresh discards worker histories. |
| `disabled` | No grant exists. Stay on Main or use `/intent-workers enable` if you want reviewers. |

Approving a route doesn’t activate the skill, authorize sharing private data or set a spending budget. Provider charges can apply. Workers can’t open paths in your repo: give permission to share only the material needed, or keep the work on Main.

### Try a review, then reuse it

With task `march` allowed and DeepSeek Flash at `max` available, send this in Pi. It asks for a real provider call using synthetic data:

```text
/skill:fabric-intent For task ID march, ask DeepSeek Flash at max to compare these synthetic order IDs: report [12, 31, 44], CSV [12, 12, 44]. Ignore order but count duplicates. Share only this example. Verify the answer yourself. No edits.
```

The CSV repeats `12` and omits `31`. To reuse the conversation, follow up **in the same session**. Restate the essential facts in case the history has been summarized:

```text
For task ID march, ask the same worker to compare the same report [12, 31, 44] with the corrected CSV [44, 31, 12]. Ignore order but count duplicates. Share only this example. Verify its answer. No edits.
```

The corrected IDs should match. Compare `/intent-workers status` after each request: the worker name should stay the same and the run ID should change. Fabric’s `Intent review · 12ab34cd` label shows the last eight characters of that run ID. Use the full ID for control.

You can also steer delegation in plain language:

- **Let Main decide:** “Check these examples. Use a reviewer if it would help.”
- **Get independent opinions** (if both are approved): “Ask DeepSeek Flash and Gemini Neon to review the same synthetic examples in parallel, using fresh conversations. Check where they disagree.”
- **Skip delegation:** “Do this yourself. Don’t send anything to workers.”

### How it works

**Size a review before sending it.** When enabled, `/intent-workers status` and `intent.workers` show three different limits. The prompt can contain 32,000 UTF-16 units. The provider request allows at most 4,096 generation tokens, which may include thinking. The returned body after the status prefix is limited separately to 4,000 UTF-16 units. Prefer one question with a small fixture and a short answer, such as “Give one counterexample and the expected result.” See [brief sizing](skills/fabric-intent/references/workers.md#size-the-assignment-before-sending).

A provider `output_limit` needs **reconciliation**, even if some text was generated. It is not the same as a completed response clipped locally (`replyIssue: truncated`). Don't resend or change effort to work around it.

- **Main assigns work.** Main chooses how many workers to use and which tasks depend on earlier results. Pi Fabric can run independent reviews in parallel in the background. Each conversation handles one assignment at a time. Workers see only the material Main supplies and their own history. They can suggest a patch, but can’t read files, run commands, or edit the project.
- **Workers return to Main.** A `QUESTION` or `BLOCKED` result pauses that assignment. For a malformed or clipped reply, `replyIssue` distinguishes `invalid_format` or `truncated` from a worker’s own dependency. Main may request a correction if authorized. `READY_FOR_REVIEW` still requires Main to verify the evidence and decide whether the task is complete.
- **Pi keeps the conversation in memory.** Main can reuse it with the same model, effort, and data-sharing limits. Pi compacts long histories automatically. Reuse may help provider caching, but there’s no keep-alive traffic or guarantee of cache hits.
- **The extension checks each request**, including compaction, against the approved selection and the current Pi scope. Removing a model blocks further sends. Adding one requires renewed approval. If a required reviewer is unavailable, Main reports `HOLD` rather than substituting another model.

### Change or stop workers

| In Pi | Effect |
| --- | --- |
| `/intent-workers status` | Show approval, eligible models, active and latest runs, and recovery records for this session. |
| `/intent-workers refresh` | Confirm a new selection while enabled. **Discards worker histories** and keeps the existing task, model and effort limits unless you specify new ones. |
| `/intent-workers disable` | Revoke approval, request cancellation, and discard the conversations. |

Use `/intent-workers disable` for immediate revocation. Reloading Pi, navigating the session tree (including a rewind), forking, switching sessions or restarting also ends approval. While a review runs, the extension checks scope on each send and reply and polls for changes every 100 ms. If Pi removes a reviewer or changes its effort pin, confirm a new selection before using it again.

**If a review fails**, run `/intent-workers status` before reloading or leaving the session.

- **`RECONCILE`:** Save the full `operation`, `run` and any provider `requestId` values from `reconciliation`. These records survive disabling workers in the same session, not a restart. Check the provider’s request history. Don’t resend unless you’ve confirmed the original had no effect and nothing remains queued or in flight.
- **Nothing sent:** `Conversation preserved` means you can continue after fixing the cause. `Conversation reset` means start fresh. Neither message grants permission to retry. See [recovery](skills/fabric-intent/references/workers.md#recovering-a-failed-review).

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Pi doesn’t recognize the skill or reports an older version | Use `/skill:fabric-intent version`, not `/intent` (which can refer to a different skill). Check Pi’s startup diagnostics for duplicate copies, then `/reload` or [try the checkout](#get-started). |
| The version works but `fabric_exec` is missing | Install or enable Pi Fabric, reload and repeat the [sample comparison](#try-it-in-pi). Intent requires Fabric and won’t fall back to other host tools. |
| A review or fix is on `HOLD` | Ask “Which check is missing, and what would settle it?” If a proof is missing, check the local GDP-wired binding in the target project. A passing test alone doesn’t replace the proof. |
| `/intent-draft` is missing | Loading the skill alone doesn’t register the command. [Start Pi with `pi/draft.ts`](#edit-the-reply-in-pi) in an interactive terminal. |
| `/intent-draft` won’t copy a reply | Wait until Pi is idle and the queue is empty. Only the current completed assistant reply is eligible. Empty, partial and tool-call replies, leading `!` or `/`, and unsafe control characters are refused. If the conversation has moved on, copy the earlier text manually. |
| `/intent-workers` is missing | The skill and extension load separately. [Load the extension](#load-the-extension) only if you want reviewers. |
| Worker approval fails | Check the [host requirements](skills/fabric-intent/references/workers.md#host-requirements-and-limits), credentials and supported efforts. A parent `node_modules` can supply an older Pi SDK even when `pi --version` is correct. Don’t weaken approval policies. Continue on Main if the review is optional. |

## Integration

Pi Fabric provides `fabric_exec` for composing authorized tool calls, coordinating workers and tracking long-running jobs. The worker extension guards the Intent worker path, not other extensions or arbitrary shell commands.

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

## Updating and manual installation

For a global install managed by the `skills` CLI, run this in your terminal:

```sh
npx skills update fabric-intent -g
```

You can use `bunx` instead of `npx` for the `skills` commands. For a manual install, copy the **entire** [fabric-intent folder](skills/fabric-intent/) to `~/.agents/skills/fabric-intent/`, not just `SKILL.md`. Back up any local changes first.

If you use the optional extensions, check that `pi/draft.ts` and/or `pi/workers.ts` come from the same release. Updating the skill won’t replace an extension installed from a separate copy. Save any [recovery IDs](#change-or-stop-workers), run `/reload` in Pi and repeat the [skill and Fabric checks](#try-it-in-pi). Confirm worker access again only if needed.

For release verification, use [`npm run test:release`](skills/fabric-intent/references/workers.md#offline-checks-maintainers) with the pinned local packages and `FABRIC_BOOTSTRAP`. Unlike `node --test`, it rejects skipped or missing checks.

[Skill](skills/fabric-intent/SKILL.md) · [Verification](skills/fabric-intent/references/verification.md) · [Worker guide](skills/fabric-intent/references/workers.md) · [Tests](test/) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)
