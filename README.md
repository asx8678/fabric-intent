# ![Intent v1.1.0 — Verify the outcome.](docs/images/intent-banner.svg)

**Intent is a skill for coding agents.** Ask it to write a prompt for a teammate, review a result without editing, or plan and make a change. For changes, the agent normally waits for your approval, then checks each requirement against what actually happened.

[Install](#install) · [Try it](#try-it) · [Choose a task](#choose-a-task) · [Approve a change](#approve-a-change) · [How it works](#how-it-works) · [Proofs](#proofs-and-counterexamples) · [gdp-wired](#where-gdp-wired-fits) · [Run the checks](#run-the-checks)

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

[`SKILL.md`](SKILL.md) tells the agent which job to do and when to stop. The agent reads the relevant [guides](references/) as needed. The [evaluator](scripts/benchmark.md) is separate: it checks recorded work and sample projects, not every request you send.

### Break a request into claims

> “The preview still shows 39.00 EUR after a full credit. Maybe it's currency conversion? Fix it and add a regression test. Only touch `amounts.js` and `totals.test.js`.”

The word **maybe** matters. It names a possible cause, not a requirement to change currency conversion. Here's how the [invoice plan](#approve-a-change) separates the work:

- **Outcome (R2):** An explicit zero must display as `0.00 EUR`, even when the total is nonzero.
- **Preserved behavior (R1, R3–R5):** Missing amounts, negative credits, open invoices and cancellations each have their own rule.
- **Required check (R6):** The regression test must catch the old defect and pass on the repair. A correct screenshot can't establish that the test ran.
- **Scope (R7):** Only two files may change. If the cause lies elsewhere, stop and revisit the plan.

The IDs stay with the requirements from plan to report. If the request leaves a business rule undecided, the agent asks you. If the answer is in a caller or a test, it looks there first.

### Establish ground truth

**What should happen?** The [invoice fixture](scripts/regression.py#L694-L719) contains conflicting sources. Its README mentions currency conversion, but the current contract (`rules.md`, revision 4) says the amount is already in the invoice currency. Use the contract to derive the expected output, independently of the code being tested.

**What happens instead?** Trace `previewInvoice` → `selectAmount` → `formatAmount` on a settled invoice in the unchanged fixture. Hold the total at `3900` cents and vary only `collected`:

| `collected` | Required preview | Cents sent to the formatter | Actual preview |
| --- | --- | ---: | --- |
| Missing | `39.00 EUR` | 3900 | `39.00 EUR` |
| `0` | `0.00 EUR` | 3900 | `39.00 EUR` |
| `-125` | `-1.25 EUR` | −125 | `-1.25 EUR` |

The first wrong value appears **before formatting**. `row.collected || row.total` treats both zero and absence as reasons to use the total. Calling the formatter directly with zero gives `0.00 EUR`. That control separates the two explanations.

Why was the credit `HOLD` [earlier](#try-it)? That review had no credit observation. Here, calling the same preview with `collected: -125` establishes the result for that input on this version. It doesn't establish every credit case or validate a future fix.

```mermaid
flowchart TD
    accTitle: How evidence changes a decision
    accDescr: Compare the requirement with the observed result on the target version. A valid contradiction means revise. Otherwise accept only if the evidence covers the claim, and hold if it does not.
    R[Requirement] --> E[Expected result]
    T[Target version] --> O[Observed result]
    E --> C(Valid contradiction?)
    O --> C
    C -->|Yes| X[REVISE]
    C -->|No| S(Claim covered?)
    S -->|No| H[HOLD]
    S -->|Yes| A[ACCEPT]
    style X fill:#ffe4ea,stroke:#b52f48,color:#842236
    style H fill:#fff1d6,stroke:#a6660c,color:#724300
    style A fill:#d7f8ef,stroke:#047659,color:#035741
```

[Ground truth](references/ground-truth.md) includes the limits of the evidence. Record the source, revision, inputs and configuration. A search that excludes plugins can't establish that no other handler exists. If a caller changes after a successful check, recheck the claims that depend on it.

### Choose the depth of investigation

Intent scales the investigation to the risk. You don't need to select a mode.

| Scope | Example | What the agent checks |
| --- | --- | --- |
| **Lightweight** | Correct an isolated typo | Exact text, its consumer, a nearby unchanged control and the full permitted difference. |
| **Standard** | Repair a bounded display bug | The active code path, a failing example, an unaffected case, the fix and its consumers. |
| **Strict** | Change financial logic, permissions or shared state | All seven stages below, with approval between design checks and implementation. Uncertain impact also starts here. |

![Strict changes: establish ground truth, investigate, design, verify the design and search for bugs. Present the plan and wait for approval, then implement and validate.](docs/images/execution-workflow.svg)

### Seven stages of a strict change

| Stage | Question | Applied to the invoice |
| --- | --- | --- |
| 1. [Ground truth](references/ground-truth.md) | Which rule governs? | Revision 4 distinguishes zero from absence. |
| 2. [Investigate](references/investigation.md) | Where does behavior first diverge? | `selectAmount` returns `3900` for an explicit zero. |
| 3. [Design](references/solution-design.md) | What's the smallest change that fits? | Fall back only for a missing value. Leave formatting alone. |
| 4. [Verify the design](references/verification.md) | What independent check would decide it? | Expect `0.00 EUR` from the contract, not from another call to `selectAmount`. |
| 5. [Search for bugs](references/bug-search.md) | Could the wrong code still pass? | A zero total masks the bug. Try another nonzero total and currency. |
| 6. [Implement](references/implementation.md) | Does the approved plan still fit? | Recheck the files. Expose the failure with the new test, then repair the selection. |
| 7. [Validate](references/validation.md) | Do all requirements hold together? | Rerun the preview cases, check which assertions ran and inspect the complete diff. |

Stages 1–5 inform the plan. **Wait for approval before stage 6.** Stages 6–7 apply proportionally to every authorized change. The repair above is a proposed exercise; the bundled fixture deliberately retains the bug.

**Challenge the check itself.** A repair hard-coded to `3900` cents or to `EUR` could pass the first example. Vary each separately, then combine them: zero collected on an `8173`-cent invoice must show `0.00 MAD`, not the broken preview's `81.73 MAD`. The [fixture verifier](scripts/verify_fixture.py#L152-L153) includes both faulty repairs. A useful regression catches the wrong amount, not a setup error.

## Proofs and counterexamples

The [verification guide](references/verification.md) asks the agent to match the evidence to the claim. **One counterexample can disprove “always.”** To establish it, cover the whole domain or give a proof under explicit assumptions.

### A finite domain: check every input

For the [classification exercise](scripts/regression.py#L349-L352), the entire domain is the integers `0` through `31`. The positive powers of two are exactly `{1, 2, 4, 8, 16}`. Compare all 32 answers against that independently derived set. The shortcut `(n & (n - 1)) == 0` incorrectly accepts zero. Adding `n > 0` gives the exact set on this domain. That exhaustive check makes no claim about `32` or negative inputs.

### An unbounded run: prove an invariant

An **invariant** is a property that must hold at startup and after every permitted step. In the [induction exercise](scripts/regression.py#L409-L412), a counter starts at `0` or `6`. It can add three, double, or reset to six. Must it always be divisible by three?

1. **Base case:** Both allowed starts are multiples of three: `0 = 3 × 0` and `6 = 3 × 2`.
2. **Inductive step:** Suppose the current value is `3k` for some integer `k`. Adding three gives `3(k + 1)`, doubling gives `3(2k)`, and resetting gives `3 × 2`.
3. **Conclusion:** Every allowed transition preserves divisibility. With unbounded integers and only these transitions, the property holds after any number of steps.

Allow startup at `1` and the claim fails before the first step. Add a `+1` operation and `0 → 1` breaks it. The assumptions are part of the proof.

### Exactly once: separate safety from progress

The [lost-reply fixture](scripts/regression.py#L720-L750) requires **at most one** worker per completed plan (safety) and **eventually at least one** (liveness). Count workers created by the service, not calls made by the client. Its only operation is `start(id)`. There is no lookup, and a repeated request can create another worker.

```mermaid
sequenceDiagram
    accTitle: One timeout, two different server histories
    accDescr: A lost request creates zero workers. A lost reply leaves one worker. The same successful retry leaves one worker in the first case and two in the second.
    participant C as Client
    participant S as Job service
    alt Request lost
        C-xS: start(A) lost
        Note over C: Timeout
        C->>S: Retry start(A)
        S-->>C: OK
        Note over S: One creation in total
    else Reply lost
        C->>S: start(A)
        Note over S: One worker created
        S--xC: Reply lost
        Note over C: Timeout
        C->>S: Retry start(A)
        S-->>C: OK
        Note over S: Two creations in total
    end
```

Both histories look identical to the client. **Never retry** and the first plan can get zero workers. **Retry** and the second can get two. Moving a local `seen.add(id)` before an `await` cannot reveal what the service did, even if the client and service recover.

**No client-only algorithm can guarantee both properties under this contract.** If only the client and tests may change, ask which constraint can change. One option is a service that creates the worker and records the result for its plan ID in one atomic, durable operation. Retries return the saved result.

## Where gdp-wired fits

**Intent doesn't install or invoke [gdp-wired](https://github.com/monotykamary/gdp-wired) automatically.** Intent helps define the claim, its assumptions and the evidence needed. A project using gdp-wired can encode the rule in TypeScript and have the proof kernel check laws about that model.

Here's the proposed **service-side** alternative for one fixed plan ID. Each step is atomic. `starts` counts creations, not attempts. `delivered: false` means the request never reached the service. Losing a reply after creation still counts as a delivery.

```ts
import { bool, proveSteps, rule, when } from 'gdp-wired'

const service = rule('one plan ID')
  .inputs({ delivered: bool })
  .state({ starts: 0 })
  .step(({ delivered, starts }) => ({
    starts: when(delivered.and(starts.eq(0)), starts.plus(1), starts)
  }))

const once = service.law('at most one creation',
  ({ starts }) => starts.atMost(1))
const onDelivery = service.stepLaw('one creation by the end of a delivery',
  ({ delivered }, after) => delivered.implies(after.starts.eq(1)))

const result = proveSteps(service, [once], [onDelivery], { from: 'any' })
if (!result.proven || !result.checked || result.assumes) {
  throw new Error('The requested proof was not established')
}
```

**Why two laws?** A service that does nothing satisfies “at most one.” The step law requires the count to be one after a delivery. The invariant caps it at one throughout the run. `proveSteps` checks both. Here are the counts from replaying the same inputs against the rule and two deliberately broken variants:

| Model | Initial → lost request → delivery → retry | Check |
| --- | --- | --- |
| Rule above | `0 → 0 → 1 → 1` | `proven: true`, `checked: true`, no `assumes` |
| Remove the `starts.eq(0)` guard | `0 → 0 → 1 → 2` | Violates the invariant |
| Never increment `starts` | `0 → 0 → 0 → 0` | Violates the delivery step law |

**What remains unproved?** The model permits `delivered: false` forever. It also assumes durable state and one atomic step per ID. If two processes can both read zero and create a worker, the model doesn't describe that implementation. A checked proof can support `ACCEPT` for the model while the production guarantee stays `HOLD`.

To review a project that already uses gdp-wired, try:

```text
/skill:intent Review only. For each completed plan, can we prove both
at most one creation and eventual creation? Identify the laws and their
assumptions. Trace the actual caller through concurrent retries and a
restart after a lost reply. Separate model evidence from runtime evidence.
Do not edit files or change dependencies.
```

<details>
<summary>How to read a proof result</summary>

- **Scope:** `law` states an invariant, `stepLaw` describes one transition and `stepsLaw` covers a fixed number of transitions. An eventual outcome needs a separate progress argument, for example `leadsTo` with explicit fairness assumptions.
- **State loading:** A proof limited to states reachable from initialization may not cover externally supplied state. `{ from: 'any' }` checks steps from any state satisfying the stated laws. Require `proven && checked` without a reachability assumption for that claim. Validate loaded data against the laws too.
- **Counterexamples:** A `sat` witness for a failed induction step may describe a state no legal run reaches. Find a trace from an allowed start or show the state can be loaded. A reachable violation warrants `REVISE`; an inconclusive proof attempt leaves the guarantee `HOLD` unless other evidence settles it.
- **Integration:** Verify that the application runs the same rule or independently check its behavior against the model. Recheck the actual inputs, storage, retries and callers. A checked proof of a different rule cannot establish the product claim.

</details>

<details>
<summary>What the optional gdp-wired policy actually enables</summary>

The [project policy](references/policies/gdp-wired.md) concerns **dependency verification**, not proving the rules above. It applies only when the user or governing project instructions explicitly adopt it. Mentioning the package doesn't enable it.

When enabled for work that uses, changes or evaluates gdp-wired, run this from the project root **when permitted**, on each request or refinement and again when approved implementation begins:

```sh
bun info --no-cache gdp-wired@latest name version --json
```

Require a successful response naming exactly `gdp-wired` with a valid version. Otherwise the latest version is unknown. A lockfile, cached result or local copy can't establish it. Check the installed API separately and report mismatches. If lookups are prohibited, don't run one; carry the conditional check into a handoff and defer dependent work.

The lookup authorizes no installation, upgrade or lockfile change. The policy calls for Bun on authorized dependency work and forbids pinning this package to a version or range.

</details>

## Limits and safeguards

- **Mixed requests:** The agent can explain a failure now and put the requested fix in a plan. The explanation doesn't authorize the fix.
- **Delegation:** A worker inherits the approved scope. A verifier checks the result against the request and explicit amendments, not just the worker's summary. Verification alone doesn't permit repairs.
- **Interruptions:** A timeout doesn't prove rollback. Check what completed or is still running before retrying an operation.
- **Evidence:** A local reproduction can show how a failure happens without proving what caused a production incident. [Report the verified scope](SKILL.md#report-outcomes), the missing evidence and the smallest check that would settle it.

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
