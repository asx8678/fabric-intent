<h1>
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/intent-loom.svg#still">
    <img src="assets/intent-loom.svg" alt="Fabric Intent" width="100%">
  </picture>
</h1>

Fabric Intent is a [Pi skill](skills/fabric-intent/SKILL.md) for improving prompts, investigating problems, writing handoffs and verifying fixes. Tell it **what you want, what must stay the same, and where to stop**. Your current Pi model (**Main**) does the work using [Pi Fabric](skills/fabric-intent/references/fabric.md). Main chooses how to investigate and verify the result within your constraints. Extra reviewers are optional.

[Get started](#get-started) · [Try it in Pi](#try-it-in-pi) · [Improve a prompt](#improve-a-prompt) · [Review and fix code](#review-and-fix-code) · [Understand the verdict](#what-counts-as-verified) · [Use workers](#adaptive-workers) · [Troubleshoot](#troubleshooting)

## Get started

You need [Pi](https://github.com/earendil-works/pi) with a configured model and **Pi Fabric** enabled. Start a request with `/skill:fabric-intent` in Pi. Related follow-ups keep the same goal until you change it or opt out. Quoting a command in a draft does not activate it.

| Capability | How to check it |
| --- | --- |
| Skill instructions | [Ask for the version](#try-it-in-pi) and run the sample comparison. Main follows the instructions, including mandatory local GDP-wired for substantive engineering. |
| Editor command | [Load the editor extension](#try-the-checkout). Type `/intent-` and compare the version in the `/intent-improve` description with the skill. |
| Engineering checks | [Bind a trusted project contract](docs/verification.md#pi-engineering-sessions). Confirm that missing proof blocks a disposable finalizer and flags the answer. |
| Service writes | Verify that the receiving service checks authority and [deduplicates the operation at commit](docs/verification.md#portable-javascript). |
| Optional workers | [Load the worker extension](#load-the-extension) and check `/intent-workers status`. Save your allowed models in `/model-roles`, then use automatic or manual review approval. |

### Install the skill globally

Run these commands in your terminal. Skip the first if you already have Fabric. For [optional workers](#adaptive-workers), use `pi install npm:pi-fabric@0.154.3` instead of the first command.

```sh
pi install npm:pi-fabric
npx skills add asx8678/fabric-intent --skill fabric-intent --agent pi -g
```

Start `pi` in the directory you want to work in. If Pi is already open, run `/reload` there. A reload discards live grants and histories, so [save any recovery IDs first](#change-or-stop-workers).

### Try the checkout

Try the skill and `/intent-improve` from one checkout without replacing your installed copy.

**In your terminal**, from the `fabric-intent/` repository root, run:

```sh
pi --no-skills --skill ./skills/fabric-intent \
  -e ./skills/fabric-intent/pi/improve.ts
```

`--no-skills` skips skill auto-discovery; `--skill` loads just this skill. Omit `-e` and its path to try the skill without the editor command. Neither setup enables workers. The skill, editor command and [engineering checks](docs/verification.md#pi-engineering-sessions) work without the `pi/worker*` modules.

**In Pi**, try this first:

```text
/intent-improve Check my CSV against the report. Ignore row order. No edits.
```

You should get an editable prompt, **not** a CSV analysis. Check that it still says to ignore row order and make no edits. Edit or discard it. Nothing is sent for execution unless you submit the draft.

<details>
<summary>Use this checkout while working in another project</summary>

Start in the `fabric-intent/` repository root. Replace `/path/to/your-project` with your project directory:

```sh
intent="$PWD/skills/fabric-intent"
cd "/path/to/your-project" && pi --no-skills --skill "$intent" \
  -e "$intent/pi/improve.ts"
```

Pi starts in your project, so relative paths in your request refer to that project, not the skill repository.

</details>

### Try it in Pi

**1. Check the skill.** Send this as a message in Pi, not in your shell:

```text
/skill:fabric-intent version
```

For this checkout the reply should be exactly `Fabric Intent v6.9.1`. This identifies the skill alone. From this checkout, `npm run check:install` compares the installed files byte for byte. Pass `-- /absolute/path/to/fabric-intent` to check another copy. If an extension shows another version or no version, reload every intended extension from the same folder.

**2. Check Fabric.** This example needs no project files, extra models or solver:

```text
/skill:fabric-intent Use fabric_exec to compare these sample IDs in memory. Report: [12, 31, 44]. CSV: [12, 12, 44]. Ignore order but count duplicates. Which IDs are missing or repeated? No edits or workers.
```

Look for a `fabric_exec` call in Pi’s activity. Both lists have three entries, but the CSV is **missing 31** and **repeats 12**. The right answer without a tool call doesn’t confirm Fabric is working.

**3. Follow up in the same conversation.** Send a new message:

```text
Same check, but the CSV is now [44, 31, 12]. Keep the same limits.
```

The IDs now match. Related follow-ups keep the earlier constraints until you change them. Use a plain follow-up for the same task. Each explicit `/skill:fabric-intent` inserts another copy of the core. Invoke it again for a new task. You can also say **use Fabric Intent**, select the skill in your host, or use `$fabric-intent` or `@fabric-intent` where supported. Quoting a trigger doesn’t activate it.

## Improve a prompt

A rewrite is a request for text only. In chat the skill instructs Main to stay read-only. For an editor rewrite, the loaded extension also restricts tool calls.

| Goal | In Pi | Optional extension |
| --- | --- | --- |
| Get a rewrite in chat | `/skill:fabric-intent Improve this prompt: …` | None |
| Generate an editable prompt | [`/intent-improve …`](#improve-a-prompt-in-the-editor) | `pi/improve.ts` |
| Rewrite the current request with its corrections | `/intent-improve` with no arguments | `pi/improve.ts` |
| Require a source read | `/intent-improve --mode=grounded …` | `pi/improve.ts` |
| Improve wording with tools disabled | `/intent-improve --mode=wording …` | `pi/improve.ts` |
| Treat a leading selector as draft text | `/intent-improve -- --mode=grounded` | `pi/improve.ts` |
| Stop a rewrite without copying it | Pi’s interrupt key (default: **Esc**) | None |

### Get a rewrite in chat

Send this in Pi:

```text
/skill:fabric-intent Improve this prompt: Make my application faster.
```

A possible reply:

> Find the slowest part of the application using a reproducible workload. Measure it before making changes, identify the bottleneck from a trace, then make the smallest fix that preserves behavior. Repeat the same workload and report the before-and-after timings and regression checks.

That’s a draft. Intent hasn’t run a benchmark or changed your code. If you only want an investigation, include **“No edits”** in the original request. Intent keeps that restriction in the rewrite.

Intent considers these questions without making you answer a questionnaire:

1. What would a specialist notice that changes the result?
2. Which original evidence would settle it?
3. Which method and available tools fit the job?
4. What independent check would expose a mistake?
5. What must stay unchanged?
6. Where must the work stop?

A sufficient prompt comes back unchanged. For a teammate without this conversation, ask for a [self-contained handoff](skills/fabric-intent/references/handoff.md) instead.

### Improve a prompt in the editor

If you used the [checkout command](#try-the-checkout), you’re ready. Otherwise, with the full v6.9.1 skill installed at the standard path, start interactive Pi in your project:

```sh
pi -e "$HOME/.agents/skills/fabric-intent/pi/improve.ts"
```

**Check the command first.** Type `/intent-` and verify that Pi offers `/intent-improve`. Without the extension, Pi may send an unrecognized command to the model as ordinary chat. Put a literal space between the command and its text, including before a newline. In the interactive terminal the extension stops a newline or tab immediately after the command and warns you. It leaves literal RPC and extension messages alone.

**1. Choose the input.** Wait until Pi is idle and the message queue is empty. For a new request, put the text after the command:

```text
/intent-improve Investigate why the March export has duplicate rows. No edits.
```

For a request you’ve already discussed, run this instead:

```text
/intent-improve
```

For example, if you asked about March, then corrected it to April, the draft should say **April** and keep **No edits**. This uses the conversation on the current branch, not unsent text in the editor. In a new session, supply the prompt explicitly.

**Choose how much research to do.** Type a space after `/intent-improve` to see argument suggestions. Use one leading selector followed by a literal space and the draft, or omit the draft to use the current request. A `-- ` separator protects the remaining text from option parsing. The flags are for the editor extension, not chat.

```text
/intent-improve --mode=grounded Review our export test. No edits.
/intent-improve --mode=wording Please checks the March report.
/intent-improve --mode=adaptive Make search faster.
```

- **Adaptive** (default): use existing context when sufficient. Allow up to four authorized lookups where original evidence matters. If Fabric lookups are unavailable, use wording only.
- **Wording**: no tools, even with Fabric available. Use this for a mechanical restriction; a natural-language instruction alone is guidance to Main.
- **Grounded**: allow up to eight lookups. If Fabric lookups are unavailable, no turn starts. The editor requires at least one nonblank text `read` with a matching successful nested call and parent. Listings and searches alone do not qualify. A source read is not proof of relevance or accuracy. If the read cannot be confirmed, no draft is copied. Use wording mode explicitly if that is what you want.

A 60-second research window starts at the first admitted lookup. Failed attempts still count. The timeout is the shortest of the requested timeout, 30 seconds and the remaining window. This limits research, not model response time. A single lookup stays in the footer. A temporary row shows counts from the second lookup onward. Unconfirmed results lack a complete outcome; a partial research warning means you should check the original sources. The counters do not display paths or file contents. Pi still retains ordinary session and tool history.

**2. Watch or cancel.** The footer shows the current stage and elapsed time. Use Pi’s interrupt key (**Esc** by default) to stop without inserting the rewrite. You can type notes while you wait. **Sending** a new message prevents the old result from being inserted. Once Pi is idle, run `/intent-improve` again to include your correction.

**3. Review before sending.** The completed rewrite appears above anything you typed while waiting. Check dates, exclusions, corrections and the stopping point yourself. The extension checks which reply is current but cannot guarantee its meaning. Edit it or discard it. Press Enter only if you want to send the **entire editor contents**.

Pi normally expands tabs and normalizes carriage returns. Intent refuses that transfer **before writing**, including for TSV, Make recipes, CRLF or a draft containing those characters. Copy the original from the conversation instead. A successful transfer is read back and verified.

The rewrite uses your current model and stays in session history. You can cancel the running rewrite even after a correction makes its result stale. Fabric’s hidden startup reminder won’t discard a valid draft.

With a recognized TypeScript or Python kernel in Fabric’s `full-code` or `enforce` mode, the rewrite allows only read-only lookups (`read`, `grep`, `find`, `ls`) with a 30-second limit per lookup. If the kernel is unknown or Fabric is absent, adaptive mode announces a wording-only fallback and blocks all tools. Grounded mode refuses to start. The skill itself still requires Fabric. It can’t run shell commands, write files, start background jobs or delegate. This restriction doesn’t sandbox other extensions or prevent access to sensitive files. Keep secrets out of prompts.

### Evaluate rewrite quality offline

`npm run eval:rewrites -- --cases` prints the synthetic project and 24 evaluation scenarios. See [matched rewrite evaluation](docs/rewrites.md) for blind review and scoring. The scorer never starts a helper, submits a prompt or calls a model.

## Review and fix code

Intent [grounds consequential claims](skills/fabric-intent/references/ground-truth.md) in the request and applicable sources before judging the result. If the policy says New York time, matching a report that uses UTC is not enough. A trusted host can [require source-derived checks](docs/verification.md#ground-truth-checks) with `requireGroundTruth: true`. Existing contracts without grounding still check only what they declare.

For engineering work, including reviews and debugging, you need [GDP-wired](https://github.com/monotykamary/gdp-wired) locally. Intent won’t install it. Simple lookups and wording changes don’t need a solver. A handoff passes the checks to the recipient.

Run `node examples/verified-export.mjs` in a checkout with the pinned local dependency. This [self-contained example](examples/verified-export.mjs) tests a March export across the New York clock change. It checks exact IDs, stale policy and missing proof before a mock dispatch.

**For automatic enforcement**, load a [trusted Pi project contract](docs/verification.md#pi-engineering-sessions). Pi requires a valid local proof and fresh consumer evidence even when Main skips verification. Named finalization tools always run fresh proofs. For unchanged work the host can [reuse a local proof](docs/verification.md#reuse-a-local-proof) on the reply. A skill-only installation gives Main the mandatory instructions but cannot install host hooks.

<details>
<summary>Check the local GDP-wired setup</summary>

Inspect the approved dependency at the target project's `node_modules/gdp-wired` first. Node resolution alone can find an ancestor's package, which the adapter refuses. From that project, use the installed skill's [offline check](skills/fabric-intent/examples/local-proof.mjs) (adjust the skill path for a checkout):

```sh
skill="$HOME/.agents/skills/fabric-intent"
node --permission --allow-fs-read="$PWD" --allow-fs-read="$skill" "$skill/examples/local-proof.mjs"
```

Expect `healthy: 'PROVEN'` and `negative: 'refuted'`. This exercises the real binding and a sample law, not your project's requirements. If unavailable, use the project's [approved setup](skills/fabric-intent/references/gdp-wired.md). The adapter accepts 0.75.x from 0.75.1; this checkout pins 0.75.1.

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

For substantive engineering, Intent requires both a local GDP-wired proof of the rule and independent checks of the actual implementation. For the export, check the report **and** the CSV, including duplicate IDs and the month boundary. A missing check leaves that claim on `HOLD`. Independent work can continue.

A proof must match the claim. For example, a counter can progress from 2 to 3 while violating a rule to add exactly 2. Check the precise transition, exercise a reachable fault and compare the real result with an independent expectation. See [mandatory GDP-wired checks](skills/fabric-intent/references/gdp-wired.md).

Hosts using the [JavaScript gate](docs/verification.md#engineering-receipts) mark engineering work before verification. Acceptance and dispatch then require a live proof receipt for that exact plan and revision. A pasted verdict or a row labelled `gdp-wired` cannot satisfy the check. Main chooses how to investigate, test and divide the work.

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

Simple work stays on Main. For multiple reviewers, [propose a plan](skills/fabric-intent/references/planning.md) before sending. Intent matches eligible models to jobs, checks budgets and dependencies, and reports the next bounded wave. A proposal never authorizes a send. Use `/intent-workers explain` to see why a model was excluded.

Main can ask approved models for tool-free reviews without switching models or giving them project access. **Automatic reviews are the default when you save a role profile.** Loading the worker extension alone never grants access or sends a request.

### Load the extension

Workers require **Pi 1.11.0 or 1.12.0** with stock **Pi Fabric 0.154.x** (minimum and tested baseline **0.154.3**). Run them in the main interactive Pi session in a trusted project. Reviewers come only from the active **`/model-roles` profile**. Intent intersects its assignments with Pi’s live scope, available built-in models and supported protocols. No default model list, aliases or fallback routes. Check `routes` in `/intent-workers status` for exact IDs, roles and efforts.

Run `/intent-workers status` in Pi. If you get a status report, [check the grant and available routes](#enable-workers) below. **Only if the command is missing**, choose one of these terminal commands. Don’t load a second copy.

| Goal | Terminal command |
| --- | --- |
| Try a globally installed skill for one session | `pi -e "$HOME/.agents/skills/fabric-intent/pi/workers.ts"` |
| Load the extension on future starts | `pi install "$HOME/.agents/skills/fabric-intent/pi/workers.ts"` then start Pi or run `/reload` |
| Try this checkout from the repository root without loading other skills | `pi --no-skills --skill ./skills/fabric-intent -e ./skills/fabric-intent/pi/workers.ts` |

The local `pi install` command registers the file in place. To undo it, run `pi remove "$HOME/.agents/skills/fabric-intent/pi/workers.ts"` and reload Pi.

### Choose model roles

[pi-model-roles](https://github.com/asx8678/pi-model-roles) is a standalone Pi extension. Install it with `pi install git:github.com/asx8678/pi-model-roles` or add `-e ../pi-model-roles` for a local checkout. Open `/model-roles`, mark your chat model **Main**, and select **Worker**, **Opinion** or **Council** per model. Save with **s**. For instance, give a paid OpenRouter model only Council and keep a cheaper model available for the first review.

The normal Save confirmation authorizes scoped reviews now and in future trusted Pi sessions. **Existing users:** update both extensions and save your active profile once. No separate `/intent-workers enable` is needed. Press **A** before saving to choose manual approval instead. A legacy profile stays manual until you confirm Save. Without a valid profile, neither automatic nor manual grants can start.

By default (and as hard upper ceilings), automatic reviews allow up to **4 concurrent assignments, 15 provider requests and 2 council rounds per task**. A new, unqueued interactive prompt starts a task; changing a task ID does not. Per-model limits still apply. Intent never infers Worker from Main, Implementer or Council. See [role controls and supported routes](docs/workers.md#model-roles).

### Enable workers

1. In Pi, run `/scoped-models`. Select the reviewer you want and leave at least one available model out. Selecting all models or none won’t work, even if you limit the grant later. Main can be a different model.
2. For automatic reviews, save the profile above and skip to step 3. For a **manual** example, run `/intent-workers enable march --max-requests 2`. This limits the grant to task `march`, assigned routes in your selection, and two model requests in total. Alternatively, `/intent-workers enable` offers all supported routes in your selection. Read the list and confirm only what you intend to allow in Pi’s interactive prompt.
3. Run `/intent-workers status` again. **`enabled: true` means a grant exists, not that a reviewer can run.** Check `availability`:

| Status | Next step |
| --- | --- |
| `available` | At least one candidate role has no known blocker. Match the task, model, role and effort. Skip any role listed in that route’s `blocked` field. |
| `unavailable` | No candidate can start now. Check `routes[].blocked` for a missing prior review, a full parallel limit or a spent Council round. If no routes are listed, check model availability and provider setup. |
| `reapproval_required` | No approved selection remains. Check `/scoped-models`, then confirm `/intent-workers refresh` if appropriate. Reselecting alone doesn’t restore approval. Refresh discards worker histories. |
| `exhausted` | The approved request count is spent. Check receipts before considering a new grant. Refresh preserves the count. |
| `disabled` | No grant exists. Main sees only `enabled: false` and `availability: disabled`. Human recovery records remain available through `/intent-workers status` in the same session. |

The optional `--max-requests N` cap counts every worker model request across reviewers, including failed sends and automatic summaries. One review can use several requests. Manual grants without this flag have no grant-wide limit; a profile can still cap each model. A saved automatic profile skips the separate session confirmation. Main must still check each brief and any summaries against disclosure limits; the host does not classify their contents. Approving a route doesn’t activate the skill, authorize sharing private data or set a spending budget. Provider charges can apply. Workers can’t open paths in your repo: give permission to share only the material needed, or keep the work on Main.

### Try a review, then reuse it

With task `march` allowed and a Worker route available, send this in Pi. It asks for a real provider call using synthetic data:

```text
/skill:fabric-intent For task ID march, ask an eligible Worker from my active profile to compare these synthetic order IDs: report [12, 31, 44], CSV [12, 12, 44]. Ignore order but count duplicates. Share only this example. Verify the answer yourself. No edits.
```

The CSV repeats `12` and omits `31`. Check the remaining request count first. If a request remains, follow up **in the same session**. Restate the essential facts in case the history has been summarized:

```text
For task ID march, ask the same worker to compare the same report [12, 31, 44] with the corrected CSV [44, 31, 12]. Ignore order but count duplicates. Share only this example. Verify its answer. No edits.
```

The corrected IDs should match. Compare `/intent-workers status` after each request: the worker name should stay the same and the run ID should change. Fabric’s `Intent review · 12ab34cd` label shows the last eight characters of that run ID. Use the full ID for control.

You can also steer delegation in plain language:

- **Let Main decide:** “Check these examples. Use a reviewer if it would help.”
- **Get independent opinions** (if both are approved): “Ask two different approved opinion models to review the same synthetic examples in parallel, using fresh conversations. Check where they disagree.”
- **Skip delegation:** “Do this yourself. Don’t send anything to workers.”

### How it works

Worker grants leave Main’s system prompt unchanged. Main checks the live grant and eligible routes through Fabric when a review is useful. The worker’s `usage` covers the primary request. When summaries run, `requestUsage` follows the order of `requests` and `summaryUsage` totals summaries. Missing usage is unknown. Track preparation, all primary calls, summaries, failed attempts and follow-ups separately for cost comparisons. Check actual provider charges. See the [worker controls](docs/workers.md#worker-controls).

**Size a review before sending it.** When enabled, `/intent-workers status` and `intent.workers` show three different limits. The prompt can contain 32,000 UTF-16 units. The provider request allows at most 4,096 generation tokens, which may include thinking. The returned body after the status prefix is limited separately to 4,000 UTF-16 units. Prefer one question with a small fixture and a short answer, such as “Give one counterexample and the expected result.” See [brief sizing](skills/fabric-intent/references/workers.md#check-the-assembled-brief).

A provider `output_limit` needs **reconciliation**, even if some text was generated. It is not the same as a completed response clipped locally (`replyIssue: truncated`). Don't resend or change effort to work around it.

**Upgrading to 6.9.1** — Save any recovery IDs, stop Pi, update the skill and matching extensions together, then restart Pi. A reload can retain earlier JavaScript modules. Existing worker profiles still work. Review and promote the [updated review program](skills/fabric-intent/programs/reviews.ts) again and pin its new digest. Update native callers to the matching generated body. Keep the returned report intact so a dependent review can use it. If the report was interrupted, recover it without resending.

Rebuild GDP plans and discard previous receipts. Local GDP-wired is mandatory for substantive engineering. The host rejects unresolved helper facts and binds proofs to implicit state invariants. Enable `requireGroundTruth` for checks against a separate authority. [Raw callers](docs/workers.md) still confirm ready deliveries in the same root and check diagnostic replies against focused status. Use `-- ` before literal mode selectors in a draft.

The standard model picker still works without extra configuration. To require a verified strength such as `review` on a planning job, see [trusted model strengths](docs/workers.md#trusted-model-strengths).

When upgrading from 6.7.2 or earlier, keep prerequisites on `collect.after` or on the corresponding planning job. Each seat accepts only `worker`, `operation`, `question` and `prompt`.

**6.7.2 migration:** [Structured reviews](skills/fabric-intent/references/workflows.md) use a shipped program, not copied Markdown. In the default additive profile, setup is opt-in and promotion is user-only. Native JavaScript needs an approved host to supply the generated top-level body; Pi Fabric 0.154.3 cannot run it as a saved program. Raw `intent.assign` and `intent.recover` callers must confirm an unchanged ready body via `intent.confirm` in the same root before relying on delivery. Older clients fail closed. A worker is not a fallback for an unavailable route.

- **Main assigns work.** Main chooses how many workers to use and which tasks depend on earlier results. For [required parallel opinions](skills/fabric-intent/references/workflows.md) on one automatic route, Main checks all briefs and reserves names and attempts together. The host holds only the slots still free for each batch. Main passes the original parent stage for dependent groups. The host rechecks all inherited prerequisites and earlier batches just before each send. After an interruption or a large response, Main can read replies, including questions and blocks, in pages without sending again. A failed or retired prerequisite, loss of scope, correction or Main compaction blocks the join. Each conversation handles one assignment at a time. Workers see only the material Main supplies and their own history. They can suggest a patch, but can’t read files, run commands, or edit the project.
- **The final brief is checked before dispatch.** Main checks the meaning against your latest instructions. The extension pins the exact assignment before Fabric approval and checks it again on the way to the provider. A new message invalidates unsent work from earlier calls. A changed brief requires a fresh check, not a silent rewrite. [See the worker protocol](skills/fabric-intent/references/workers.md#check-the-assembled-brief).
- **Workers return to Main.** A `QUESTION` or `BLOCKED` result pauses that assignment. For a malformed or clipped reply, `replyIssue` distinguishes `invalid_format` or `truncated` from a worker’s own dependency. Main may request a correction if authorized. `READY_FOR_REVIEW` still requires Main to verify the evidence. A result marked `deliveryPending` cannot justify another request. After a temporary outage, Main can recover a reserved answer without resending it.
- **Pi keeps the conversation in memory.** Main can reuse it with the same model, effort, and data-sharing limits. Pi compacts long histories automatically. Reuse may help provider caching, but there’s no keep-alive traffic or guarantee of cache hits.
- **The extension checks each request** against the approved selection and the current Pi scope. It also checks model identities when providers report them, including on summaries. Once observed, removing a model blocks further sends and hides provider IDs, HTTP status and token readings from Main. A delayed assignment can still show local run IDs and attempt phases. Adding one requires renewed approval. If a required reviewer is unavailable, Main reports `HOLD`.

### Change or stop workers

| In Pi | Effect |
| --- | --- |
| `/intent-workers status` | Show approval, eligible models, active and latest runs, and recovery records for this session. |
| `/intent-workers refresh` | Confirm a new selection while enabled. **Discards worker histories** and keeps the existing task, model and effort limits unless you specify new ones. |
| `/intent-workers disable` | Revoke approval, request cancellation, and discard the conversations. |

Use `/intent-workers disable` for immediate revocation in this session. To keep reviews off on future starts, select **manual** with **A** in `/model-roles` and save. Switching to a model without Main stops reviews. Returning to an allowed Main can restore automatic reviews with a fresh grant ID, empty histories and the same remaining limits. Manual grants do not resume. Tree navigation, forking, switching sessions, reloading or restarting drops the live grant. A new trusted session rechecks any saved automatic policy before issuing a fresh grant. While a review runs, the extension checks scope on each send and reply and polls for changes every 100 ms. A change reversed between observations can go unseen. Observed removal or an effort change requires fresh approval.

**If you correct a request mid-review**, tell Main what changed and what to keep. For example: “Use April instead of March. Keep the same sharing limits. Check whether the first request went out before sending anything else.” A correction blocks an unsent brief, even while approval is pending. It can’t recall a request already sent. If a verified reply arrives afterward, `/intent-workers status` shows `BLOCKED` with `replyIssue: "superseded"` and `stale: true`. The receipt is kept, but Main gets a notice instead of the old answer. Main must check the corrected text and current permission before a new assignment.

**When Main compacts its history**, Pi can queue corrections out of sight. Intent interrupts outstanding reviews even if you made no edits. Main must recheck the request after compaction and start a fresh Fabric call for any new assignment. The worker grant stays in place.

**If a review fails**, run `/intent-workers status` before reloading or leaving the session. This human command retains recovery records even for a model removed from scope.

- **`RECONCILE`:** Save the full `operation`, `run` and any provider `requestId` values from `reconciliation`. These records survive disabling workers in the same session, not a restart. Check the provider’s request history. Don’t resend unless you’ve confirmed the original had no effect and nothing remains queued or in flight.
- **Nothing sent:** `Conversation preserved` means you can continue after fixing the cause. `Conversation reset` means start fresh. Neither message grants permission to retry. See [recovery](skills/fabric-intent/references/recovery.md).

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Pi doesn’t recognize the skill or reports an older version | Use `/skill:fabric-intent version`, not `/intent` (which can refer to a different skill). Check Pi’s startup diagnostics for duplicate copies, then restart Pi or [try the checkout](#try-the-checkout). |
| The version works but `fabric_exec` is missing | Install or enable Pi Fabric, reload and repeat the [sample comparison](#try-it-in-pi). Intent requires Fabric and won’t fall back to other host tools. |
| A review or fix is on `HOLD` | Ask “Which check is missing, and what would settle it?” If a proof is missing, check the local GDP-wired binding in the target project. A passing test alone doesn’t replace the proof. |
| `/intent-improve` is missing | The skill alone doesn’t register the editor command. [Start interactive Pi with `-e` pointing to `pi/improve.ts`](#try-the-checkout). |
| `/intent-improve` won’t start | Select a model and wait for Pi to finish the current turn and queued messages. Enable Fabric for source lookups. If there’s no current request, use `/intent-improve` followed by the prompt. |
| A reply appears but the editor stays unchanged | Cancellation, a new message or navigating away prevents automatic insertion. `/intent-improve` rejects empty, incomplete or tool-call replies, text starting with `!` or `/`, and unsafe terminal controls. Review the text in chat before copying it manually. |
| `/intent-workers` is missing | The skill and extension load separately. [Load the extension](#load-the-extension) only if you want reviewers. |
| Worker approval fails | Check the [host requirements](docs/workers.md#host-requirements-and-limits), credentials and supported efforts. A parent `node_modules` can supply an older Pi SDK even when `pi --version` is correct. Don’t weaken approval policies. Continue on Main if the review is optional. |

## Integration

Pi Fabric provides `fabric_exec` for composing authorized tool calls, coordinating workers and tracking long-running jobs. The worker extension guards the Intent worker path, not other extensions or arbitrary shell commands.

The skill guides the agent. Only the host or service can enforce permissions. The portable [JavaScript module](pi/decision.mjs) provides `evaluate` to compare evidence and `guarded` to check a proposed operation before dispatch. An `ACCEPT` verdict is not permission to act.

For a standalone host, vendor the [skill's `pi` directory](skills/fabric-intent/pi/) from one reviewed revision and import `decision.mjs` there. The checkout's `pi/decision.mjs` is a forwarding module, not a standalone npm package. Record the revision and update the files together.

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

These rows are illustrative. Your integration must verify their source, authorize the commit, and prevent duplicate effects. See the [verification guide](docs/verification.md#portable-javascript) for the full contract.

</details>

## Updating and manual installation

For a global install managed by the `skills` CLI, run this in your terminal:

```sh
npx skills update fabric-intent -g
```

You can use `bunx` instead of `npx` for the `skills` commands. For a manual install, copy the **entire** [fabric-intent folder](skills/fabric-intent/) to `~/.agents/skills/fabric-intent/`, not just `SKILL.md`. Back up any local changes first.

For an **existing manual copy**, run `npm run check:install` from the trusted checkout. Review the differences and save recovery IDs. Stop Pi sessions using that copy before running `npm run sync:install -- --apply`. It stages the complete folder, verifies bytes and keeps the previous installation under `~/.agents/.fabric-intent-update-*/previous`, outside skill discovery.

The installer checks package names in linked SDK manifests under `pi/node_modules/@earendil-works`. It preserves valid absolute and relative links to `pi-ai`, `pi-coding-agent` and `pi-tui` without copying the linked packages. Other extra files and links block repair. To roll back with Pi stopped, move the new folder aside and put the printed `previous` directory back at `~/.agents/skills/fabric-intent`. These commands don't register extensions or modify model roles.

Updating the skill won’t replace extensions installed from a separate copy. Remove old `pi/draft.ts` startup flags and disable any old draft extension in `pi config`. To keep only `/intent-workers`, load `pi/workers.ts` from the same release and leave `pi/improve.ts` disabled.

Save any [recovery IDs](#change-or-stop-workers), restart Pi and repeat the [skill and Fabric checks](#try-it-in-pi). Confirm worker access again only if needed.

Run `npm test` (alias `npm run test:core`) for the **development** suite with local GDP-wired and Node 26.2+ (26.x). This includes baseline and install fixtures. No Pi SDK or workers are required. `npm run proof:example` demonstrates a fresh proof, bad control and measured reuse. Neither is release acceptance. See the [staged release plan](docs/release-plan.md) for the latest supported Pi SDK test target, migration and rollback.

For [behavioral evaluation](docs/verification.md#behavioral-evaluation), run `npm run test:behavior` with the release prerequisites. Use `npm run --silent eval:main -- --prompts` to prepare a separate, human-run assessment of Main's decisions. Neither command calls a live model. To compare recorded Main-only, baseline and candidate trials, use the [matched benchmark](docs/verification.md#matched-workflow-benchmark).

For release verification, use [`npm run test:release`](docs/workers.md#offline-checks-maintainers) on the latest supported Pi version (`node scripts/release-sdk.mjs`) with matching local SDK packages and `FABRIC_BOOTSTRAP`. Unlike `node --test`, it rejects skipped or missing checks.

[Skill](skills/fabric-intent/SKILL.md) · [Verification](skills/fabric-intent/references/verification.md) · [Worker guide](docs/workers.md) · [Tests](test/) · [Evaluation guide](docs/verification.md#comparing-real-outcomes) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)
