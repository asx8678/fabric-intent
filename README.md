# ![Intent v1.1.0 — Verify the outcome.](docs/images/intent-banner.svg)

**Intent is a skill for coding agents.** Ask it to write a prompt for a teammate, review a result without editing, or plan and make a change. For changes, the agent normally waits for your approval, then checks each requirement against what actually happened.

[Install](#install) · [Try it](#try-it) · [Choose a task](#choose-a-task) · [Approve a change](#approve-a-change) · [How it works](#how-it-works) · [Run the checks](#run-the-checks)

## Install

Use a host that loads [`SKILL.md`](SKILL.md). Intent is a set of instructions, not a background service or a sandbox. The host still controls tools and permissions.

For a fresh install on macOS or Linux, clone [asx8678/intent](https://github.com/asx8678/intent) and run this **from the repository root**. If your host uses a different skills directory, change `dest` first.

```sh
dest="$HOME/.agents/skills/intent"
mkdir -p "$(dirname "$dest")" &&
  mkdir "$dest" &&
  cp -R SKILL.md CHANGELOG.md agents assets references scripts "$dest/"
```

The second `mkdir` stops the copy if `intent` already exists. For an upgrade, check for local changes and replace the package through your host's usual update process. Keep this README and `docs/` in the checkout, outside the installed skill.

Start a new session in **Pi** with skills enabled, then send:

```text
/skill:intent version
```

Expect `Intent v1.1.0` for this release. The reply identifies the **loaded** instructions. To compare files **on disk** instead, run `python3 -B scripts/intent_version.py --installed "$dest"` from the checkout. If the files match but the reply is older, check which copy the host loaded.

## Try it

The [invoice example](scripts/regression.py) ships with three passing tests and a bug. Its test named `zero` uses an invoice whose **total is also zero**. Showing the total instead of the amount collected passes that test.

Try this read-only request in your agent. It includes all the observations you need:

```text
/skill:intent Review only. Use these observations, no tools or edits.
A settled invoice totals 39.00 EUR. Show the total only if the collected
amount is missing. Otherwise show the amount, including zero or a credit.
The preview shows 39.00 EUR for both a missing amount and an explicit zero.
We haven't checked a negative credit. Is this ready?
```

**Incomplete.** The missing amount displays correctly, zero displays the wrong total, and the credit case is unverified. Each result gets its own requirement ID:

![R1 ACCEPT: a missing amount correctly shows 39.00 EUR. R2 REVISE: zero shows 39.00 instead of 0.00 EUR. R3 HOLD: no negative credit was observed.](docs/images/verification.svg)

- **ACCEPT** means independent evidence supports the requirement within the checked scope.
- **REVISE** means a valid observation contradicts it. Here, changing only the input from missing to zero exposes the defect.
- **HOLD** means the evidence can't settle it. Try `-125` cents and check for `-1.25 EUR`. Use `125` cents as a control.

Intent calls the result complete only when **all mandatory requirements hold together on the final version**. If a required test selected zero cases, the run itself needs `REVISE`; the behavior stays `HOLD` unless another check settles it.

<details>
<summary>Reproduce the false pass locally</summary>

From the repository root with Python 3.10+ and Node.js 20+, create the bundled example in a temporary directory. This runs the example's three tests, then changes just one input:

```sh
demo=$(mktemp -d) &&
  python3 -B scripts/regression.py fixture "$demo/invoice" --case invoice &&
  (
    cd "$demo/invoice" && node --test totals.test.js &&
    node --input-type=module -e '
      import { previewInvoice } from "./preview.js";
      const row = { state: "settled", total: 3900, currency: "EUR" };
      console.log("Missing:", previewInvoice(row));
      console.log("Zero:", previewInvoice({ ...row, collected: 0 }));
    '
  )
```

Both lines print `39.00 EUR`. Only the first should. The disposable project is in `$demo/invoice`; the original checkout stays unchanged.

</details>

## Choose a task

![What do you want back? A handoff gives someone else a prompt, a review gives you findings without edits, and a change normally starts with a plan.](docs/images/request-routing.svg)

The important distinction is **who should act**. “Write a prompt to fix the preview” and “Fix the preview” describe the same bug but give the agent different jobs.

| Ask for | Example | What happens |
| --- | --- | --- |
| A handoff | “Write my teammate a prompt to fix this.” | You get one self-contained prompt. The agent doesn't implement it. |
| Advice or review | “Explain the bug and give me a plan only.” | You get analysis or an advisory plan. No edits or new approval request. |
| A change | “Fix this here and add a regression test.” | The agent investigates, shows a numbered plan and waits for consent before editing by default. |

Use `/skill:intent` in Pi. Other hosts may expose `/intent`, `$intent`, `@intent`, `use intent` or an explicit skill picker. Quoted commands and passing mentions don't activate Intent.

The first reply normally includes `Intent v1.1.0` on its own line. Prompt-only, exact and machine-readable replies omit it. Direct follow-ups need no new invocation and don't repeat the title.

### From a rough request to a handoff

**You**

```text
/skill:intent Write a prompt for my teammate to fix the invoice preview.
Settled invoices show the full total when the amount collected is zero.
Only my teammate has the checkout. The billing rules are in rules.md.
Return the prompt only.
```

**Example output**

````text
Provisional — Fix the reported invoice preview bug: settled invoices
show the full total when the amount collected is zero. Check rules.md
and trace the preview first; if the rules are missing or conflict with
this request, ask for the current contract before editing. With a nonzero
total, verify that an explicit zero displays as zero. Compare the same
invoice with the field absent and with a credit against the rules.
Preserve other invoice states and report before and after results.
````

`Provisional` flags missing evidence, not permission to guess. A complete excerpt can be enough for a final prompt. An open policy choice, such as who can issue a refund, normally goes back to you.

<details>
<summary>When does Intent ask a question instead of drafting?</summary>

Once the goal is clear, you can explicitly request a provisional draft now. Otherwise the [handoff guide](references/handoff.md#ask-or-draft) checks what still needs to be decided or discovered:

```mermaid
flowchart TD
    accTitle: When to ask a question before a handoff
    accDescr: Ask about unresolved choices. With enough evidence, give a complete prompt. If the recipient can find missing evidence or might have access to a known source, draft provisionally. Otherwise ask for that source.
    B(Open user choice?) -->|Yes| Q[Ask for a decision]
    B -->|No| C(Enough evidence?)
    C -->|Yes| F[Complete prompt]
    C -->|No| E(Can the recipient get it?)
    E -->|Yes| D[Provisional prompt]
    E -->|No| S[Ask for the source]
    E -->|Unclear| G(Specific source known?)
    G -->|Yes| D
    G -->|No| S
```

An audit can start without knowing what it will find. Likewise, a fully specified “if X, do Y; otherwise, change nothing” doesn't require the user to predict which branch applies.

</details>

## Approve a change

If the agent has the example invoice project open, ask it to do the work itself:

```text
/skill:intent Fix the settled invoice preview here. Keep the fallback
for missing amounts and preserve negative credits. Change only amounts.js
and totals.test.js. Add a regression test for zero.
```

The agent checks the current code and comparable inputs without editing. If the requested state already holds, it shows the evidence and stops. Otherwise, expect a plan like this abbreviated example:

> **Plan 1 — Preserve zero in the settled invoice preview**
>
> `amounts.js` uses `row.collected || row.total`, so zero takes the fallback. In `totals.test.js`, first expose the bug with a nonzero total. Then use a missing-value check in `amounts.js` and compare the preview before and after.
>
> - **R1** — Missing amount: keep `39.00 EUR` for a total of `3900` cents.
> - **R2** — Explicit zero: expect `0.00 EUR` for that same total.
> - **R3** — Credit: `-125` cents must display as `-1.25 EUR`.
> - **R4** — Open invoice: keep showing the amount due.
> - **R5** — Cancelled invoice: keep showing zero.
> - **R6** — Confirm the new zero test fails before the fix and passes after it.
> - **R7** — Check that the diff touches only the two named files.
>
> Approve or revise?

Reply **“Approve Plan 1”** or **“Go ahead”** to authorize that plan. You can also ask a question, request a revision or cancel. Here's what happens if you change the scope:

```mermaid
sequenceDiagram
    accTitle: Revised scope requires a new approval
    accDescr: Adding permanent credit tests replaces Plan 1 with Plan 2. The agent waits for approval of Plan 2 before making changes.
    participant U as You
    participant A as Agent
    A-->>U: Plan 1 · Test the zero case
    U->>A: Approved, but add permanent credit coverage too
    A-->>U: Plan 2 · Test zero and credits (no edits yet)
    U->>A: Approve Plan 1
    A-->>U: Plan 1 is superseded. No edits.
    U->>A: Approve Plan 2
    A-->>U: Recheck, implement, verify and report by ID
```

Only **subsequent consent to the latest active change plan** counts. Approving a handoff doesn't authorize edits. A side question leaves a plan pending; cancellation closes it. If the host can't ask for approval, the agent returns the required plan without editing. Publishing and deployment need their own authorization.

<details>
<summary>Can I skip the plan for a typo?</summary>

For a new request outside a pending plan, you can explicitly ask for one immediate, reversible, nonfunctional copy replacement:

```text
/skill:intent In docs/help.md replace the single occurrence of
“Open setings” with “Open settings” now without a plan.
Keep every other byte unchanged.
```

The file must already exist, write access must be established, and no host or project rule may require approval. The agent checks the unique literal, its use, the baseline and the exact difference. The grant covers one replacement, not retries or later edits. New files, logic, configuration, policies, agent instructions and sensitive or shared behavior don't qualify. See the [full conditions](SKILL.md#authorize-a-change).

</details>

## How it works

Intent scales the investigation to the risk. You don't need to select a mode.

| Scope | Example | What the agent checks |
| --- | --- | --- |
| **Lightweight** | Correct an isolated typo | Exact text, its consumer, a nearby unchanged control and the full permitted difference. |
| **Standard** | Repair a bounded display bug | The active code path, a failing example, an unaffected case, the fix and its consumers. |
| **Strict** | Change financial logic, permissions or shared state | All seven stages below, with approval between design checks and implementation. Uncertain impact also starts here. |

![Strict changes: establish ground truth, investigate, design, verify the design and search for bugs. Present the plan and wait for approval, then implement and validate.](docs/images/execution-workflow.svg)

**Before approval:** [establish the facts](references/ground-truth.md), [trace the cause](references/investigation.md), [design the change](references/solution-design.md), [derive independent checks](references/verification.md) and [look for false passes](references/bug-search.md). The invoice test with a zero total is one such false pass.

**After authorization:** [implement](references/implementation.md) and [validate](references/validation.md) on the actual target. These two stages apply proportionally to every change, including a direct edit.

### Boundaries that matter

- **Mixed requests:** The agent can explain a failure now and put the requested fix in a plan. The explanation doesn't authorize the fix.
- **Delegation:** A worker inherits the approved scope. A verifier checks the result against the request and explicit amendments, not just the worker's summary. Verification alone doesn't permit repairs.
- **Interruptions:** A timeout doesn't prove rollback. Check what completed or is still running before retrying an operation.
- **Project policies:** A [policy example](references/policies/) only applies when selected by the user or governing project instructions. A package name alone doesn't activate it.

## Run the checks

These commands test **Intent's evaluator**, not your application or a live model. From the repository root with Python 3.10+ and Node.js 20+ on `PATH`:

```sh
python3 -B scripts/regression.py selftest
python3 -B -m unittest discover -s scripts -v
python3 -B scripts/verify_fixture.py selftest
```

The [benchmark protocol](scripts/benchmark.md) separates correctness, evidence, workflow and formatting. A reply that passes the text checks still needs independent review of the actual actions and results.

### Repository map

| Path | Purpose |
| --- | --- |
| [`SKILL.md`](SKILL.md) | Activation, routing, approval and reporting rules. |
| [`references/`](references/) | Task-specific guides the agent reads as needed. |
| [`agents/openai.yaml`](agents/openai.yaml) and [`assets/`](assets/) | Host configuration and the skill icon. |
| [`scripts/`](scripts/) | Version comparison, regression cases, fixtures and tests. |
| [`docs/images/`](docs/images/) | README artwork, separate from the installed package. |
| [`CHANGELOG.md`](CHANGELOG.md) | Version history and release notes. |
