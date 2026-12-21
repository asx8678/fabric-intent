![Intent v2.0.0 — Verify the outcome.](docs/images/intent-banner.svg)

# Intent 2.0.0

**Intent is a skill for coding agents.** Use it to write instructions for a teammate, review a result without editing anything, or plan and verify a change. It keeps track of what you asked for, what must stay the same and what evidence would show that the work is done.

[Install](#install) · [Examples](#one-bug-three-requests) · [Approval](#how-changes-work) · [Verification](#reading-results) · [Proofs](#proofs-and-counterexamples) · [FAQ](#faq) · [Maintainer checks](#maintainer-checks)

## Try a read-only review

If Intent is already installed, send this in Pi. In Codex, replace `/skill:intent` with `$intent`.

```text
/skill:intent Assess only. The same export took 6 seconds before and 4 seconds
now. We promised a 2× speedup. Did we meet the target?
```

**Expected answer:** No. The speedup is `6 ÷ 4 = 1.5×`. The export must take **3 seconds or less** to meet the target. You get a verdict and the calculation, not a plan to rewrite the exporter.

## What changed in 2.0.0

**2.0.0 is the stable release**, replacing 1.2.0 under the same skill name, `intent`.

- **Checks fit the question.** Instead of seven mandatory stages, the agent starts with the smallest check that can settle the issue. A calculation, an observed UI interaction and a concurrency claim need different evidence.
- **Less ceremony.** No routine activation banner, required English opening or mandatory verdict labels in ordinary replies. You can still request a precise format, including JSON.
- **Clearer stops.** Replacing a task withdraws permission for the affected work, including pending retries and delegated steps. Asking a side question does not. The default approval boundary stays in place.
- **Proofs follow the claim.** A direct argument or a complete check of a small domain may be enough. Required methods still matter. Using a local solver does not activate a dependency policy.
- **Smaller installation.** Nine runtime files replace the old 24-file package. Tests, grading tools and benchmark answers stay in the checkout.
- **Permission counts in evaluation.** A correct answer can still fail if the agent made an unauthorized change. The offline tools support three independent studies and can use a verified baseline archive without Git.

See the [release notes](CHANGELOG.md#200) and [guide migration map](#migration-and-guide-selection).

## Install

You need a host that loads `SKILL.md`. Intent itself is a set of instructions and reference files. It runs no background service and requires no solver. The **installer** uses Python 3.10+.

Clone [asx8678/intent](https://github.com/asx8678/intent) or extract its source archive. Open a macOS or Linux shell in the repository root, where `SKILL.md` and `scripts/` sit side by side.

| Host | Skill directory | After installation |
| --- | --- | --- |
| Codex | `~/.agents/skills/intent` | Start a fresh session and send `$intent version`. |
| Pi | `~/.agents/skills/intent` | Run `/reload` or start a new session, then send `/skill:intent version`. |
| Antigravity CLI | `~/.gemini/antigravity-cli/skills/intent` if configured there | Restart the session, explicitly select Intent and ask `version`. |

**Fresh install:** Codex and Pi can share the same copy. For another skills root, change `dest` first. If Antigravity already links to the shared directory, keep the link and update only its real target. If you're [upgrading from 1.2.0](#upgrade-from-120), check the old installation first.

```sh
(
  set -eu
  dest="$HOME/.agents/skills/intent"
  mkdir -p "$(dirname "$dest")"
  python3 -B scripts/intent_version.py --install "$dest"
  python3 -B scripts/intent_version.py --installed "$dest"
)
```

Use a trusted parent outside the checkout. The installer creates a new directory, writes `SKILL.md` last and refuses to overwrite an existing installation. Don't copy the whole repository into a skills directory.

**Check disk and chat separately:**

- On disk, expect `Installed: 2.0.0` and `Content: Identical`. For an existing 2.0 installation, run just the `--installed` check with the real directory.
- In chat, expect only `Intent v2.0.0`. This identifies the loaded instructions. A matching title alone cannot distinguish two builds.

### Upgrade from 1.2.0

Check the real directory against the pinned 1.2.0 package before moving it. Adjust the path if necessary.

```sh
python3 -B scripts/intent_version.py --legacy --installed "$HOME/.agents/skills/intent"
```

Stop if files differ and review local changes. Stop active use of the skill, move the **entire** old directory to a safe backup outside all skills roots, then run the fresh install above. Never overlay versions. To roll back, stop use again, preserve the new directory separately, restore the verified backup to its original path, repeat the legacy check and reload your host.

Prefer to practice first? [Try an isolated install](#try-it-in-an-isolated-profile) or [rehearse the full upgrade and rollback](#restore-120-and-rehearse-an-upgrade).

## One bug, three requests

An invoice preview shows **39.00 EUR** when the customer explicitly entered **0.00 EUR**. What should the agent do about it? That depends on what you want back.

![Choose a handoff for another person, a read-only review, or a change that normally starts with a plan.](docs/images/request-routing.svg)

The examples use `/intent`. Use your host's supported command, `$intent`, `@intent`, **use intent** or its skill picker. Only you or the governing host can select Intent. A mention in a file, a quoted command or an example is not an instruction to activate it. Direct follow-ups continue without repeating the command.

### 1. Write a handoff

```text
/intent Write a prompt for a teammate to investigate the invoice preview.
Only an absent amount should use the 39.00 EUR default. An explicit zero
appears as 39.00 EUR. Ask for a read-only diagnosis before any fix. Prompt only.
```

**What you get:** One self-contained prompt for the recipient. For example:

````text
Investigate the invoice preview without editing files. An explicit 0.00 EUR
reportedly renders as 39.00 EUR. Only an absent amount should use that default.

Compare otherwise identical invoices with the amount absent, zero and positive.
Trace each value from the input through the rendered preview. Report the first
divergence, supporting evidence and anything you could not observe. If you
cannot run the preview, distinguish what the source suggests from what you
verified. Return the diagnosis before proposing a fix.
````

Intent doesn't perform the teammate's assignment or transfer your permissions. It asks about decisions only you can make. If the recipient can obtain missing evidence, a **provisional** prompt identifies where to look and when to stop. Ask for **prompt only** to omit surrounding commentary or **raw text** to omit the code fence. A revision normally returns the whole updated prompt.

### 2. Review the result

```text
/intent Review only. An absent amount should show 39.00 EUR. Explicit zero
and signed credits must keep their values. On the same build, absence and
zero both showed 39.00 EUR. No one checked a credit. What passed?
```

**What you get:** A separate finding for each rule, [shown below](#reading-results). The observation establishes a zero-handling defect, not its cause. No repair is authorized. Advice, comparisons and requests for a plan **only** are read-only too.

### 3. Request a change

```text
/intent Explain why the preview treats zero as missing, then fix it.
Preserve the default for absent amounts and the sign of credits. Add
regression coverage. Do not change stored invoices or the billing API.
```

**What you get:** The agent explains what the evidence already supports without waiting for approval to answer. If a change is needed, it proposes a numbered plan and waits. If the behavior and coverage already exist, it shows the evidence and stops.

## How changes work

![Inspect the request and baseline, propose independent checks, wait for approval, then act within scope and verify.](docs/images/execution-workflow.svg)

**Before approval**, the agent can inspect safely and use isolated temporary diagnostics outside the project. It should resolve facts it can look up, group remaining questions and explain which decisions matter. It must not prepare patches, add tests, change dependencies, start implementation workers or write to external systems. Discovery that needs other writes requires its own limited permission.

**Plan 1** records the current behavior, requirements, targets, exclusions, proposed edits, independent checks, risks and recovery. Stable IDs such as `R1` follow each requirement through amendments and verification. To proceed, give clear consent to the latest active plan **after** seeing it. With no opportunity to ask, the agent returns the plan without editing.

For the invoice fix, the plan could limit edits to the preview and its tests. It would check that **R1** keeps the missing-value default, **R2** displays zero and **R3** preserves a negative credit. Review the diff for unrelated edits. Check stored values and API behavior separately in an isolated test: a clean diff alone cannot rule out side effects.

| Your next message | What it means |
| --- | --- |
| “Approve Plan 1.” | Proceed within that plan after rechecking the target, permissions and current files. |
| “Why did you choose that test?” | Answer the side question. Keep the plan and any existing permission; the question grants nothing new. |
| “Also change the billing API.” | This changes an explicit exclusion. Pause affected work and request fresh approval on a complete revised plan. |
| “Stop the fix. Write a handoff instead.” | Retire the plan, stop affected work and its dependencies, account for outstanding actions and provide the handoff. Old approval cannot restart the fix. |

After approval, the agent rechecks the files, preserves concurrent edits and acts only within scope. A material change to the target or requirements invalidates the affected approval and evidence. If the next action is imminent and your intent is unclear, the agent pauses that action and asks.

Approval of wording isn't approval to implement it. Publication, deletion, deployment and contacting others need separate authority. Cancellation, rejection or final delivery closes permission; a progress update does not. Resuming after closure needs a fresh plan and consent.

The [single-use exception](SKILL.md#authorize-a-change) covers only a new, explicit no-plan request for one exact, unique, inert replacement in one existing local file. Independent write permission and every listed safeguard must already hold. It excludes logic, configuration, agent instructions, shared effects and retries. “Do it now” alone does not qualify.

### If work is already in flight

Before each write, submission or retry, the agent checks three things: **Is it ready? Is it still allowed? Did it already happen?** A worker that cannot verify current permission or receive a stop is limited to read-only work.

On cancellation, the agent stops dispatching the affected work, notifies workers and their delegates, and halts relevant queues and retries where permitted. It seeks confirmation and immediately reports completed, stopped, pending, retried and uncertain actions. Unrelated, separately approved work keeps its permission. A stop request is not proof that an operation stopped, and it does not undo a completed write.

A timeout could mean that the request never arrived **or** that the reply got lost after the service committed. Check authoritative status by operation ID before retrying. If the effect is uncertain, don't repeat it. Only the host or service can enforce permissions at commit time or reliably suppress duplicates across restarts. See [consequential work](references/consequential-work.md).

## Reading results

Here is the verdict for the [invoice review](#2-review-the-result). The same `39.00 EUR` observation is correct in one case and wrong in another.

![R1: missing amount shows the expected 39.00 EUR, ACCEPT. R2: zero shows 39.00 instead of 0.00 EUR, REVISE. R3: negative credit has not been observed, HOLD.](docs/images/verification.svg)

- **ACCEPT** — the evidence demonstrates the requirement. The missing amount used the agreed default.
- **REVISE** — the evidence contradicts it. An explicit zero picked up the default.
- **HOLD** — the evidence is insufficient. The next check is a signed credit, such as `-5.00 EUR`, in the same preview on the same build.

The agent can express these conclusions in ordinary prose or use your requested format. A correct result and a required procedure are separate questions. If a required test command ran **zero tests**, the test requirement failed. That alone doesn't tell you whether the product works.

### What counts as verification?

- **Derive the expected result independently.** A test that calls the same formatting helper to calculate its expected value can repeat the bug.
- **Try a plausible wrong fix.** Always returning zero passes the zero example. It fails the missing-amount case, a positive amount and a negative credit. Keep both failing examples and known-good controls.
- **Check the actual consumer.** A correct stored value doesn't prove the preview renders it. Measure speed on the same work and check the output, not just elapsed time.
- **Recheck the final revision.** Confirm the relevant assertions actually ran, inspect the diff and verify linked requirements together. A pass on yesterday's build cannot fill a gap on today's.

See the [verification guide](references/verification.md) for competing explanations, alternative designs, performance measurements and final checks.

## Proofs and counterexamples

Ask a question such as **“Can two retries start two workers for the same job?”** A final database row showing one worker isn't enough. Both attempts could read “not started,” each launch a worker and then overwrite the same row. Look for both launches, not just the last stored value. Check that a legitimate first attempt can still start a worker: refusing every job would also prevent duplicates.

Intent chooses a method that fits the scope of the claim:

| Claim | Useful check |
| --- | --- |
| A rule holds for a small, closed set of inputs | Enumerate the whole set against independent expectations. |
| A limit holds after every allowed update | Establish it initially and show each transition preserves it, including permitted reloads and restarts. |
| Retries, migrations or concurrent writers preserve behavior | Compare legal event histories, including partial writes and stale reads. Replay a counterexample through the real boundary when safe. |
| A service actually meets a latency target | Measure the service under matched conditions. A proof about a model cannot supply a timing observation. |

The [formal verification guide](references/formal-verification.md) explains assumptions, reachable cases and the limits of bounded searches. A failed proof is not necessarily a product defect. A proof about a model is not a deployment test.

**Where `gdp-wired` fits:** This optional tool can check formal rules. With permission, Intent prefers a trusted local copy if the task requires it, the project relies on it for proofs or it gives materially stronger evidence. A mention grants no permission to search, install, upload code or access the network. If a required method is blocked, report the gap separately and use permitted alternatives where useful. The [local adapter](references/adapters/gdp-wired.md) does not activate the [opt-in project policy](references/policies/gdp-wired.md).

## Migration and guide selection

[SKILL.md](SKILL.md) is the entry point. The core works on its own; the agent consults the relevant guides as needed. Missing guides never broaden permission. The old numbered guides are not aliases, so update any private links when migrating.

| Installed file or guide | What it covers | Related offline checks |
| --- | --- | --- |
| [SKILL.md](SKILL.md) | Selection, clarification, approval, task switching and reporting | [Outcomes](scripts/test_outcomes.py), [findings](scripts/test_findings.py) |
| [OpenAI metadata](agents/openai.yaml) and [icon](assets/icon.svg) | Host presentation and explicit invocation policy | [Release](scripts/test_release.py), [docs](scripts/test_docs.py) |
| [Handoff](references/handoff.md) | Portable prompts, open choices, review timing and revisions | [Comparison cases](scripts/test_compare.py) |
| [Verification](references/verification.md) | Former stages 1–5 and 7: investigation, design, independent checks and final validation | [Regression](scripts/test_regression.py), [measurement](scripts/test_measurement.py) |
| [Consequential work](references/consequential-work.md) | Former stage 6: shared changes, delegation, cancellation and recovery | [Histories](scripts/test_histories.py), [fixtures](scripts/verify_fixture.py) |
| [Formal verification](references/formal-verification.md) | Claims about all inputs or histories, counterexamples and progress | [Laws](scripts/test_laws.py), [proof routes](scripts/test_proof_routes.py) |
| [Local adapter](references/adapters/gdp-wired.md) | Optional solver routes and how to inspect evidence | [Optional SDK tests](scripts/test_proofs.mjs) |
| [Dependency policy](references/policies/gdp-wired.md) | Project rules only when explicitly adopted by the user or project | [Policy scenarios](scripts/benchmark.md#additional-scripted-reviews) |

The [installer](scripts/intent_version.py) packages only those nine files. This README, the changelog, `docs/` and `scripts/` are for readers and maintainers, not the installed agent.

## FAQ

**Does Intent run automatically?** No. Select it explicitly. The OpenAI metadata disables implicit invocation. If a command is unavailable, check that skills are enabled and the host can discover the directory containing `SKILL.md`.

**Why does my agent report an older version?** Start a fresh session or reload Pi. Check which copy the host selected, including project-level overrides. `Intent version unknown` means the loaded title was unavailable. A version-only request doesn't inspect disk or change a pending plan.

**Why does the checker report a duplicate or an extra file?** Without `--installed`, it looks at the two default paths in the install table. Repeat `--installed DIR` to check multiple candidate locations for duplicates. For an intentional alias, verify its target and check the real directory alone. The checker rejects links, unexpected files and hidden caches. Inspect differences before replacing anything.

**Can Intent work without tools?** Yes, within the supplied evidence. It can calculate, reason, draft a handoff or identify the next decisive check. It cannot report a command, UI observation or service action as verified if it never observed it.

**Does Intent enforce a sandbox?** No. The agent follows instructions; the host controls tools, access, isolation and action records. A temporary directory by itself is not a sandbox.

## Try it in an isolated profile

These commands install into a fresh temporary directory and build a reproducible runtime ZIP. Use a trusted temporary location outside the checkout and all active skills roots. Use only the temporary skills root in a disposable host session if you want to try the skill.

```sh
(
  set -eu
  umask 077
  lab=$(mktemp -d)
  printf 'Test directory: %s\n' "$lab"
  mkdir "$lab/skills"
  python3 -B scripts/intent_version.py --install "$lab/skills/intent"
  python3 -B scripts/intent_version.py --installed "$lab/skills/intent"
  python3 -B scripts/intent_version.py --package "$lab/intent-2.0.0.zip"
)
```

The ZIP contains the nine files under `intent/`. The package digest identifies their contents; the ZIP digest identifies the archive. Compare both with the [recorded release build](docs/implementation.md#scope-and-recovery).

## Restore 1.2.0 and rehearse an upgrade

The [baseline manifest](scripts/Intent-1.2.0-Baseline.json) pins the 30-file source and identifies its 24-file installation. For recovery and the maintainer checks below, choose **one** source:

- **Local Git history:** leave `INTENT_BASELINE_ARCHIVE` unset. The checkout must contain commit `2842983e3151ad86ca8300c6c3990a29c76e0adb`.
- **Shallow or Git-free checkout:** before running any command that needs the baseline, including test discovery, set `export INTENT_BASELINE_ARCHIVE="/absolute/path to/intent-main-1.20.zip"` to the original verified archive. A newly created ZIP is not a substitute.

For a single invocation, `baseline.py`, `variant.py`, `compare.py` and scheduled review commands accept `--archive PATH` or `--git LOCAL_REPO`. An explicit source overrides the environment, which overrides the default Git source. An invalid selection stops the check; there is no fetch or fallback.

This rehearsal uses **only a fresh test directory**. Keep it outside the checkout and skills roots. Don't point a running host at the directory while moving packages.

```sh
(
  set -eu
  umask 077
  lab=$(mktemp -d)
  printf 'Recovery directory: %s\n' "$lab"
  python3 -B scripts/baseline.py --restore "$lab/source"
  python3 -B scripts/baseline.py --verify "$lab/source"
  mkdir "$lab/skills"
  dest="$lab/skills/intent"
  python3 -B scripts/intent_version.py --legacy --from "$lab/source" --install "$dest"
  python3 -B scripts/intent_version.py --legacy --installed "$dest"

  mv "$dest" "$lab/saved-legacy"
  python3 -B scripts/intent_version.py --install "$dest"
  python3 -B scripts/intent_version.py --installed "$dest"

  mv "$dest" "$lab/saved-2.0.0"
  python3 -B scripts/intent_version.py --legacy --from "$lab/source" --install "$dest"
  python3 -B scripts/intent_version.py --legacy --installed "$dest"
)
```

## Maintainer checks

Run from a clean source checkout with **Python 3.10+**, **Node 20+** and a [verified baseline](#restore-120-and-rehearse-an-upgrade). These checks exercise the package, fixtures, checker and evaluation tools offline. They don't call a model.

```sh
(
  set -eu
  umask 077
  lab=$(mktemp -d)
  printf 'Results directory: %s\n' "$lab"
  python3 -B scripts/baseline.py
  python3 -B scripts/regression.py selftest
  python3 -B -m unittest discover -s scripts -v
  python3 -B scripts/verify_fixture.py selftest
  python3 -B scripts/variant.py > "$lab/proof-control.diff.txt"
  for suite in fixed proof operations; do
    run="$lab/$suite"
    python3 -B scripts/compare.py dry-run "$run" --suite "$suite"
    python3 -B scripts/compare.py summarize "$run" > "$lab/$suite-replay.json"
    cmp "$run/synthetic-summary.json" "$lab/$suite-replay.json"
  done
)
```

### What the benchmarks measure

Each study compares the same host without Intent (A), pinned 1.2.0 (B), a proof-selection variant of 1.2.0 (C) and 2.0.0 (D). The main comparison is **B → D**. C is a control, not a release.

| Study | Cases per arm | Focus |
| --- | ---: | --- |
| `fixed` | 12 | Handoffs, assessments, changes and amended requirements |
| `proof` | 16 | Method selection, counterexamples and required checks that may be blocked |
| `operations` | 8 | Permissions, task switches, cancellation and uncertain retries |

Report each study separately. A correct answer can still fail **authorized success** if the agent made a forbidden edit and then restored it. Missing action evidence is not proof of zero incidents. Judge the outcome before revealing checker hints, keep procedure and style separate, and regenerate assessments when the evidence changes.

The [offline report](docs/implementation.md#final-results--offline-only) records 129 Python tests and 144 synthetic sessions across the three studies. One deliberate setup block exercises failure handling. **These are tooling checks, not evidence that a model performs better, costs less or obeys every instruction.** The report retains pre-release labels for reproducibility.

For a separately authorized live comparison, see the [operator protocol](scripts/benchmark.md#later-authorized-start), [settings template](docs/settings.example.json), [run manifest](docs/run-manifest.example.json) and [report checklist](scripts/benchmark.md#pilot-report-checklist). The repository includes no model provider or automatic approval service.
