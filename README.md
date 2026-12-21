![Intent 2.0 — From request to verified result](docs/images/intent-cover.svg)

# Intent 2.0.0

Intent is a skill for coding agents that keeps track of what you asked to change and what must stay the same. Tell the agent whether you want a prompt for a teammate, a read-only review, or a code change you approve before edits begin.

Suppose your March report drops orders from March 31. A fix can bring those orders back and still let April 1 slip in—and a test that only looks for the missing order will pass. Intent asks the agent to check both sides of that boundary, plus what must stay unchanged, before calling the fix complete.

Reach for Intent when an early edit, a shallow test, or a missed constraint would waste your time; skip it for quick questions or small edits you want applied immediately. Ready to try it? [Jump to Install](#install).

## One bug, three requests

Intent activates only when you or your host select it—with `Use intent.`, `/intent`, `/skill:intent`, `$intent`, or `@intent`—and continues direct follow-ups. Mentions and quoted examples do not activate it.

Here are three requests about the same missing March 31 orders, and what each one returns:

| What you ask | Illustrative sample reply |
| --- | --- |
| `Use intent. Write a prompt for a teammate to fix the date filter skipping March 31 orders.` | Prompt for your teammate: “Fix the date filter to include March 31 23:59, exclude April 1 00:00, and preserve March 1 00:00.” *(Copyable prompt; no local edits.)* |
| `Use intent. Review why the March report skips March 31 orders without editing anything.` | Observed: the end-date check excludes March 31; time-zone handling is unverified. No files were edited. |
| `Use intent. Fix the March report filter to include March 31 without changing the March 1 start date.` | Plan 1: update the end-date check, preserve the March 1 start date, and verify all three boundaries. Approve Plan 1? |

The difference between **"write a prompt to fix this"** and **"fix this"** is deliberate. Asking for a prompt hands the work to someone else: the agent drafts self-contained instructions without editing your checkout or exporting your approval. Asking to fix it starts a read-only investigation, proposes a numbered plan, and waits for your consent.

![Action: send one of three requests about missing March 31 orders. Outcome: the request routes to a copyable prompt for a teammate, a read-only review without edits, or a change plan waiting for approval.](docs/images/intent-routes.svg)

## Approval before edits

For code changes, Intent normally follows a gated loop: investigate read-only, propose **Plan 1**, wait for your approval, and only then edit and verify within that scope.

![Action: approve the numbered plan to unlock editing and verification. Outcome: edits stay within the approved plan, while a material scope change pauses affected work until you approve a revised plan.](docs/images/approval-loop.svg)

- **Questions keep the plan pending.** Asking *"Why check March 1 too?"* gets an answer without approving or cancelling `Plan 1`.
- **Material scope changes need fresh approval.** Expanding the request—or finding conflicting changes in the codebase—pauses affected work. The agent presents a complete revised `Plan 2` highlighting what changed and waits for new consent; approving an older `Plan 1` does not carry over.
- **Switching from advice or a prompt starts fresh.** Approving a handoff prompt’s wording or agreeing with a read-only plan does not authorize edits; asking the agent to implement instead opens a new numbered plan. Replacing an active change task with a handoff retires the plan and revokes affected authority.
- **Separate permission and one narrow exception.** Publishing, deleting, deploying, or contacting others require separate permission. Intent skips planning only under a [narrow single-use exception](SKILL.md#authorize-a-change) for an immediate, exact, unique nonfunctional text replacement in one local file under affirmative write permission with no mandatory gate—never logic, configuration, agent instructions, or policies.

## Why passing tests are not enough

Returning to the March 31 bug: suppose a fix brings March 31 orders back by matching timestamps up to and including April 1 at `00:00`. A test that only checks for the missing March 31 order passes—even though midnight on April 1 now leaks into March. Checking the start boundary (March 1 at `00:00`) still matters too: a range or time-zone tweak can silently drop the opening minute of the month.

Before calling a fix complete, Intent asks the agent to check both sides of the changed boundary and the unchanged start date—illustrated below at three local times:

![Action: check the date filter at three local times. Outcome: include order A at March 1 00:00, include order B at March 31 23:59, and exclude order C at April 1 00:00.](docs/images/filter-checks.svg)

Separate from that over-inclusive fix, the illustrated sample below shows what happens when all three checks are tracked individually against what actually ran:

| Order (local time) | Expected | Illustrated observation | Meaning |
| --- | --- | --- | --- |
| March 1, 00:00 (A) | Included | Returned | `ACCEPT` |
| March 31, 23:59 (B) | Included | Missing | `REVISE` |
| April 1, 00:00 (C) | Excluded | Check never ran | `HOLD` |

![Action: compare each boundary observation against its expectation. Outcome: order A is ACCEPT (returned), order B is REVISE (missing), and order C is HOLD (test did not run).](docs/images/evidence-results.svg)

In plain English, the fix is incomplete for two different reasons: March 31 at 23:59 is still missing, and the April 1 midnight check never ran. A missing check leaves a question open—it does not establish a bug, and it does not count as a pass. The next steps are to fix the March 31 inclusion bug, run the April 1 exclusion check, and re-verify all three boundaries together on the final code.

The `ACCEPT`, `REVISE`, and `HOLD` labels communicate what the evidence shows (demonstrated, contradicted, or unresolved). They are shorthand when helpful or requested and need not appear in every reply.

## Install

With Node.js 22.20+ and Git installed, run [Vercel’s Skills CLI](https://github.com/vercel-labs/skills) from your project directory:

```sh
npx skills add asx8678/intent
```

Choose **Project** when prompted. To install Intent across all your projects instead:

```sh
npx skills add asx8678/intent -g
```

Start a fresh session (or run `/reload` in Pi), then check the loaded version:

```text
Use intent. Version only.
```

Look for `Intent v2.0.0` with no extra text. In 2.0.0, Intent does not print an activation banner on ordinary replies.

The Skills CLI copies the repository’s docs and scripts alongside the skill. For only the nine runtime files, [install from source](#install-from-source) with Python instead.

### Try it without a sample project

Paste this read-only review request to see how Intent separates passing tests from actual evidence:

```text
Use intent. Review this export without editing anything. It must preserve
record IDs, tag order and timestamps. The row-count tests pass. I checked
the IDs and they match, but [b, a] became [a, b]. Nobody checked timestamps.
Is it ready?
```

**Illustrative expected reply** *(example output, not a live run or independent file inspection)*:

> Not ready. Based on the observations you supplied, record IDs match, tag order failed (`[b, a]` became `[a, b]`), and timestamps remain unverified—fix tag order with an unsorted-tag regression and check timestamps directly before calling it complete.

## Optional formal verification with gdp-wired

Everyday tasks do not need a prover. To use automated formal verification in Intent—when a subtle stateful rule requires `gdp-wired`, relies on project proofs, or benefits from solver-backed checks—`gdp-wired` must be installed locally from [gdpwired.dev](https://gdpwired.dev) (see the [local adapter guide](references/adapters/gdp-wired.md)). Intent never installs `gdp-wired` automatically, and no GPU is required.

Take the [spending-cap example](scripts/test_proofs.mjs): starting from `$0`, the recorded total `spent` must never exceed `$100` across any sequence of nonnegative charges.

**1. Counterexample (disproving a broken rule).** Suppose a rule caps each charge instead of the running total: `spent += min(cost, 100)`. Pairs like `$20 + $30` (`$50`), `$40 + $50` (`$90`), and `$80 + $20` (`$100`) all stay within the limit—yet passing samples cannot prove the rule. Replaying two `$60` charges from `$0` yields `$0 → $60 → $120`, a counterexample `$20` over the cap.

![Illustrative diagram (not a live run). Action: try four parallel charge pairs against spent += min(cost, 100). Outcome: two $60 charges are flagged and replayed from $0 to $60 to $120, breaking the $100 cap.](docs/images/gdp-search.svg)

**2. Proof about a model vs. evidence about running code.** The fix caps the **running total**: `spent = min(spent + cost, 100)`. Two `$60` charges now record `+$60` and `+$40`, stopping at `$100`. A proof checks two properties of the model for every nonnegative charge: the start state satisfies the cap (`0 <= 100`), and every update preserves it (`min(spent + cost, 100) <= 100`), verified by a small independent checker (the proof kernel). If neither a checked proof nor a confirmed violation is produced, the question remains unresolved.

![Illustrative diagram (not a live run). Action: compare per-charge and total caps on two $60 charges, then verify start and step obligations in an independent proof kernel. Outcome: total cap holds at $100 and the model proof is verified, while missing proof or violation stays unresolved.](docs/images/gdp-proof.svg)

Both diagrams are illustrative, not live runs. A verified proof covers only the **model**; running code still needs independent tests and observations to confirm it enforces the rule.

## Requirements and limits

- **To use Intent:** a coding agent that loads skills, such as Codex, Pi, or Antigravity CLI. Intent needs no background service, Node.js, or Python at runtime.
- **To install:** Node.js 22.20+ with `npx` and Git for the Skills CLI, or Python 3.10+ for the source installer.
- **For maintainer checks:** Python 3.10+ and Node.js 20+. The offline suites in [scripts/benchmark.md](scripts/benchmark.md) check tooling and synthetic controls, not live agent performance.
- **For automated formal verification:** `gdp-wired` is optional for core Intent workflows, but must be installed locally from [gdpwired.dev](https://gdpwired.dev) when you want Intent to run automated formal verification (see the [local adapter guide](references/adapters/gdp-wired.md)); Intent never installs it automatically, and no GPU is required.
- **Host and evidence limits:** Intent instructs how an agent plans, checks, and reports—it cannot guarantee compliance, correctness, or performance. Your host controls file permissions, tool access, sandboxing, skill loading, live revocation, commit-time authorization, and durable deduplication. Reported outcomes are limited to the independent evidence actually observed.

## Install from source

To install only the **nine runtime files** (`SKILL.md`, `agents/openai.yaml`, `assets/icon.svg`, and the six guides in `references/`), run from the repository root:

```sh
dest="$HOME/.agents/skills/intent"
mkdir -p "$(dirname "$dest")" &&
  python3 -B scripts/intent_version.py --install "$dest" &&
  python3 -B scripts/intent_version.py --installed "$dest"
```

- **Host paths:** `$HOME/.agents/skills/intent` is the shared Codex and Pi skills directory. For Antigravity CLI, set `dest` under its configured skills root instead.
- **File checker scope:** `scripts/intent_version.py --installed` checks package files on disk (not what a running session loaded) and expects **only** those nine runtime files. Pointing it at a Skills CLI copy reports extra files such as `docs/` and `scripts/`.
- **Upgrading:** stop active sessions and move the entire existing `intent` directory outside all skills roots as a backup before installing. The installer requires a new destination and never merges versions.

Then start a fresh session (or run `/reload` in Pi) and run the `Use intent. Version only.` check above (`Intent v2.0.0`).

## Migration and guide selection

The [core skill](SKILL.md) works on its own. Intent loads specialized guides only when needed:

- [What changed in 2.0.0](CHANGELOG.md#200) — evidence-driven workflow, removed routine banners, and task-switch revocation
- [Handoff and revision](references/handoff.md) — complex copyable prompts and revisions
- [Verification](references/verification.md) — deeper investigation, independent expectations, measurements, and final checks
- [Consequential work](references/consequential-work.md) — shared state, delegation, interruption, and reconciliation
- [Formal verification](references/formal-verification.md) — invariants, histories, migrations, isolation, and progress
- [Optional `gdp-wired` adapter](references/adapters/gdp-wired.md) and [opt-in dependency policy](references/policies/gdp-wired.md) — local solver routes and an inactive-by-default policy for projects that explicitly adopt it
- [Evaluation protocol](scripts/benchmark.md) — maintainer offline controls and study protocol (not live accuracy claims)

### Restore 1.2.0 and rehearse an upgrade

<details>
<summary>Rehearsal and rollback steps in a disposable profile</summary>

Use a disposable skills root and a [verified 1.2.0 source export](scripts/benchmark.md) (never merge versions or overwrite a live profile):

```sh
python3 -B scripts/intent_version.py --legacy --from "$export_dir" --install "$dest"
```

Set both paths to your test locations, then follow the [Install from source](#install-from-source) upgrade steps in that disposable profile. To roll back, stop the host, move the new `intent` directory aside, and restore the entire backup.

</details>
