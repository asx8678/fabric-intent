![Fabric Intent 5.1 — From request to verified result](docs/images/fabric-intent-cover.svg)

# Fabric Intent 5.1.1

Fabric Intent is a skill for coding agents that keeps track of what you asked to change and what must stay the same. Tell the agent whether you want a handoff prompt for another agent, a read-only review, or a code change you approve before edits begin.

Suppose your March report drops orders from March 31. A fix can bring those orders back and still let April 1 slip in—and a test that only looks for the missing order will pass. Fabric Intent asks the agent to check both sides of that boundary, plus what must stay unchanged, before calling the fix complete.

Reach for Fabric Intent when an early edit, a shallow test, or a missed constraint would waste your time; skip it for quick questions or small edits you want applied immediately. [Install Fabric Intent](#install).

## One bug, three requests

In Pi, start a request with **`/intent`**. Direct follow-ups stay active. Mentions and quoted examples don’t activate the skill.

In Pi with Fabric, the skill directs the agent to **call the tools that can answer your question** and check the results. Simple lookups use known tools directly. For specialized work, the [Fabric adapter](references/adapters/pi-fabric.md) explains how to find and use live providers, including ones installed after the skill. For example, to check a job, inspect its terminal result rather than reporting success when it enters the queue.

Fabric enforces tool permissions. Intent still waits for plan approval before ordinary changes and suggests user-only workflows rather than starting them for you. Without Fabric, the same skill works with the host's available tools.

Three ways to ask about the same March 31 bug:

| What you ask | Illustrative sample reply |
| --- | --- |
| `/intent Write a prompt for another agent to fix the date filter skipping March 31 orders.` | Copyable prompt: “Fix the date filter to include March 31 23:59, exclude April 1 00:00, and preserve March 1 00:00.” *(No local edits.)* |
| `/intent Review why the March report skips March 31 orders without editing anything.` | Observed: the end-date check excludes March 31; time-zone handling is unverified. No files were edited. |
| `/intent Fix the March report filter to include March 31 without changing the March 1 start date.` | Plan 1: update the end-date check, preserve the March 1 start date, and verify all three boundaries. Approve Plan 1? |

The difference between **"write a prompt to fix this"** and **"fix this"** is deliberate. Asking for a prompt prepares a handoff for another agent or session: your current agent writes self-contained instructions without editing local files or passing along approval. Asking to fix it starts a read-only investigation, proposes a numbered plan, and waits for your consent.

![Three routes for missing March 31 orders: write a handoff prompt, review without edits, or propose a fix plan and wait for approval.](docs/images/fabric-intent-routes.svg)

## Approval before edits

For code changes, Fabric Intent normally follows a gated loop: investigate read-only, propose **Plan 1**, wait for your approval, and only then edit and verify within that scope.

![Approval loop: investigate and propose a plan, wait for approval, then edit and verify within scope; a material scope change pauses affected work until a revised plan is approved.](docs/images/approval-loop.svg)

- **Questions don’t grant or revoke consent.** A read-only detour doesn’t cancel approved work. On return, check that scope, target and authority still match. An unattended agent returns the plan without asking or acting.
- **A verdict isn’t a grant.** “R1 final; R2 HOLD, interim under Plan 1” closes only R1. “R2 HOLD, final” closes R2 too. Resuming closed work requires a new plan and consent. If the status was lost, clarify it first.
- **Material scope changes need fresh approval.** The agent pauses affected work and its dependents, presents a complete `Plan 2` for that scope, and waits for new consent. Independent grants continue separately. Rejecting `Plan 2` or delivering one part does not close unrelated work.
- **Switching from advice or a prompt starts fresh.** Approving a handoff prompt’s wording or agreeing with a read-only plan does not authorize edits; asking the agent to implement instead opens a new numbered plan. Replacing an active change task with a handoff stops affected work and cancels the old approval.
- **A handoff preserves the recipient’s scope.** If you authorize your engineer to run a staging dry run with synthetic data, the prompt says so. It doesn't transfer the agent's own approval or invent a review checkpoint.
- **Discovery has limits.** Already-permitted, isolated temporary diagnostic output outside the project needs no extra approval. Other discovery writes, including persistent caches, require a separate grant. Publishing, deleting, deploying, or contacting others also require separate permission.
- **One narrow exception.** Only the opening request of an independent task with no pending plan can qualify for the [single-use exception](SKILL.md#authorize-a-change). Explicitly request one exact, inert text replacement immediately without a plan. The agent must already have independent write permission and no mandatory gate. One attempt spends it, even on failure. If permission is unknown, the agent asks for it alongside `Plan 1` and waits for both permission and approval. Repeating the waiver, switching from advice or a handoff, or resuming the task never resets it.

## How a repair adapts to the task

Fabric Intent asks the agent to work backward from the behavior you need. Start with the [engineering guide](references/engineering.md) for repairs. Add verification guidance for linked checks, and load both proof guides for substantive engineering. Within an approved scope the agent may invent or change its route; no workflow template is required.

- **Report only:** check the missing order and both neighboring boundaries through the report. If a new test is needed, include it in the plan. After approval, show the original failure, repair the filter and rerun the same checks.
- **Report and CSV:** if the export has its own filter, check the same orders in the exported file. A passing report cannot verify the CSV.
- **Interrupted repair:** a passing test on an earlier working copy may no longer apply, even at the same Git commit. Match the tested contents, checks and configuration or rerun affected checks when permitted.

If a fix fails, the agent should identify what another attempt would distinguish before retrying. It stops when the budget runs out or no useful authorized step remains. Without a test runner it describes the missing check rather than claiming it passed. These are instructions for the agent, not automatic test capture or tamper protection.

## Visual plans, dynamic routes and structured findings

Fabric Intent chooses its presentation automatically without new commands or
settings. Strict contracts (such as `/intent version`, exact strings, raw
handoffs or strict JSON) return exact output with no diagram, preamble or
footer. Straightforward lookups stay concise. For substantive changes,
investigations or any created or revised dynamic workflow, Fabric Intent loads
the [presentation guide](references/presentation.md) when useful and shows the
actual in-memory route as safe, local Mermaid (or a narrow-friendly terminal
list when Mermaid rendering is unavailable). Explaining a route or drawing a
diagram never grants consent or starts work.

### Before edits: Plan 1

Observed: `auth/verify.js` rejects valid 40-byte `kid` headers (R1). Session
cookie parsing in `auth/cookies.js` is outside edit scope and must stay
unchanged (R2). Risk: accepting malformed headers; recovery restores only the
approved edit after checking concurrent changes and live authority.

```mermaid
flowchart TD
    N1["S0 · verified · 40-byte kid rejected"] --> N2{"G1 · waiting for approval · Plan 1 approved?"}
    N2 -->|Waiting| N3["Pause before edits"]
    N2 -->|Yes| N4["S1 · planned · Allow 64-byte kid in verify.js"]
    N4 --> N5["S2 · planned · Check valid and malformed kid"]
    N4 --> N6["S3 · planned · Check staging SSO smoke test"]
    N5 --> N7{"S4 · planned AND · All checks pass?"}
    N6 --> N7
    N7 -->|Yes| N8["Report verified result"]
    N7 -->|No or unknown| N9["Report failure or gap"]
```

Approve Plan 1 for `auth/verify.js` and both checks?

### Workflow update · Plan 1 remains active

`S1` is complete and `S2` verified both the 40-byte `kid` and the malformed
control. The optional staging SSO runner (`S3`) is unavailable, so Fabric Intent
switches to a permitted local cookie replay (`S3a`) on the same revision without
re-asking approval or re-running `S2`.

```mermaid
flowchart TD
    N1["S1 · verified · verify.js updated"] --> N2["S2 · verified · kid checks pass"]
    N1 --> N3["S3 · blocked · Staging SSO unavailable"]
    N3 -->|Permitted alternative| N4["S3a · running · Local cookie replay"]
    N2 --> N5{"S4 · planned AND · Waiting for S2 and S3a"}
    N4 --> N5
```

### Terminal equivalent of the update

Use this numbered list instead of Mermaid in a plain or narrow terminal:

1. `S1` · verified (start): Updated `kid` length limit in `auth/verify.js`.
2. `S2` · verified (after `S1`): 40-byte `kid` accepted; malformed `kid` rejected.
3. `S3` · blocked (after `S1`): Optional staging SSO runner unavailable.
4. `S3a` · running (after `S3`): Permitted local cookie replay replaces `S3`.
5. `S4` · planned [AND] (after `S2`, `S3a`): Wait for both checks before completion.

### Resulting structured findings

**Decision:** `R1` is fixed and verified; `R2` remains incomplete because the
local cookie replay found a separate session-header regression outside Plan 1's
edit scope.

| Priority | Finding | User impact | Evidence | Recommended action |
| --- | --- | --- | --- | --- |
| P1 | Confirmed defect: `auth/cookies.js:48` drops uppercase `Kid` header | Mixed-case proxy headers log users out (`R2 REVISE`) | Local replay on `auth/cookies.js:48` rejected `Kid` | Propose separate `Plan 2` for `auth/cookies.js` |
| P2 | Verified fix: `auth/verify.js:19` accepts 40-byte `kid` and rejects malformed control | Rotating 40-byte keys succeed (`R1 ACCEPT`) | Unit replay passed on final diff | Preserve `R1` evidence while inputs stay unchanged |

## What changes for existing users

Checked local GDP-wired proofs are mandatory for substantive engineering, including reviews and repairs, with or without Pi. For the March bug, reproduce the missing order, prove the interval rule, challenge it with the old boundary and a valid control, then verify report and export membership independently. Keep investigating if blocked; do not accept a claim without its required proof. Pure lookups, version replies and wording-only edits proceed without a solver.

[Pi host verification](docs/runtime.md) is separate and off by default. A trusted project binding can gate a specific operation; `/fi-verify status`, `/fi-verify on` and `/fi-verify off` inspect or change that session. Other tools are not intercepted. Turning the gate off does not waive a required proof. The archived [context measurements](docs/context.json) and [four-arm rehearsal](docs/four.md) describe 4.0, not live model results or a 5.0 comparison.

## Why passing tests are not enough

Returning to the March 31 bug: suppose a fix brings March 31 orders back by matching timestamps up to and including April 1 at `00:00`. A test that only checks for the missing March 31 order passes—even though midnight on April 1 now leaks into March. Checking the start boundary (March 1 at `00:00`) still matters too: a range or time-zone tweak can silently drop the opening minute of the month.

Before calling a fix complete, Fabric Intent asks the agent to check both sides of the changed boundary and the unchanged start date—illustrated below at three local times:

![Date-filter boundary checks in local time: include order A at March 1 00:00, include order B at March 31 23:59, and exclude order C at April 1 00:00.](docs/images/filter-checks.svg)

In a separate illustrated run where each boundary is checked individually, Fabric Intent reports what actually happened:

| Order (local time) | Expected | Illustrated observation | Meaning |
| --- | --- | --- | --- |
| March 1, 00:00 (A) | Included | Returned | `ACCEPT` |
| March 31, 23:59 (B) | Included | Missing | `REVISE` |
| April 1, 00:00 (C) | Excluded | Check never ran | `HOLD` |

![Sample verification results: order A returned (ACCEPT), order B missing (REVISE), and order C check did not run (HOLD).](docs/images/evidence-results.svg)

Here the fix is incomplete for two different reasons: March 31 at 23:59 is still missing, and the April 1 midnight check never ran. A missing check leaves a question open—it does not prove a bug, and it does not count as a pass. The next steps are to fix the March 31 inclusion bug, run the April 1 exclusion check, and re-verify all three boundaries together on the final code.

The `ACCEPT`, `REVISE`, and `HOLD` labels summarize what the evidence shows (demonstrated, contradicted, or unresolved). They are shorthand when helpful or requested and need not appear in every reply.

## Install

For this revision, run `pi install .` from a trusted checkout that contains the [Fabric adapter](references/adapters/pi-fabric.md). To install the published Git branch instead, use:

```sh
pi install git:github.com/asx8678/fi
```

The Git branch can differ from a local build. In an open Pi session, run `/reload`, then `/intent version`. This revision reports `Fabric Intent v5.1.1`. A version string does not verify file contents.

The package includes the [skill](SKILL.md), a [command menu entry](pi/intent.md), and a [small Pi extension](pi/intent.ts). Interactive and RPC prompts and the SDK’s `steer` and `followUp` queues expand `/intent` as `/skill:fabric-intent` before template parsing. Quotes, embedded newlines and images follow Pi’s skill path.

For an explicit invocation from another extension use `pi.sendUserMessage('/intent version', { expandPromptTemplates: true })`. Without that option Pi sends unexpanded text (the alias may be normalized). Don’t opt in for untrusted content. Invocation is not approval.

After compaction, complete text recovery doesn’t recover the images. Verify required attachments separately or ask for the missing material before acting on it.

To stage an exact 22-file Pi package outside the checkout instead, use Python 3.10+ and a fresh directory under a private parent. These commands do **not** activate or replace a profile:

```sh
python3 -B scripts/fabric_intent_version.py --pi --install "$dest"
python3 -B scripts/fabric_intent_version.py --pi --installed "$dest"
```

Use `--pi --package NEW_ZIP` for a reproducible archive of the same files. `--pi` requires an explicit target. It checks the extension, prompt and manifest as well as the skill, and rejects extra files. Use `--installed` without `--pi` for the standalone layouts below.

<details>
<summary>Standalone skill installation and verification (without the Pi shortcut)</summary>

The standalone installation supports `/skill:fabric-intent` in Pi, `$fabric-intent` in Codex, `@fabric-intent` on compatible hosts, or `Use Fabric Intent.`. It does not register `/intent`. With Node.js 22.20+ and Git installed, run [Vercel’s Skills CLI](https://github.com/vercel-labs/skills) from your project directory:

```sh
npx skills add asx8678/fi
```

Choose **Project** when prompted. To install Fabric Intent across all your projects instead:

```sh
npx skills add asx8678/fi -g
```

The Skills CLI can copy the **full source tree**, including maintainer scripts and benchmark answers. Never expose that tree to a study subject. For a **17-file runtime only**, use Python 3.10+ from a trusted checkout. Set `dest` to a new `fabric-intent` directory under an existing private skills directory outside this checkout:

```sh
python3 -B scripts/fabric_intent_version.py --install "$dest"
python3 -B scripts/fabric_intent_version.py --installed "$dest"
```

To verify a Skills CLI installation, run the checker from an independent checkout of the same revision:

```sh
# Project installation: supply the actual path in the consuming project.
python3 -B scripts/fabric_intent_version.py --installed "$project/.agents/skills/fabric-intent"
# Global discovery: Agents and both Gemini locations.
python3 -B scripts/fabric_intent_version.py
```

The checker accepts only an exact runtime or, in a recognized Skills CLI layout, the complete release inventory. It recognizes `.gemini/config/skills/fabric-intent` and `.gemini/antigravity-cli/skills/fabric-intent` aliases pointing directly to the same `.agents/skills/fabric-intent` under that project or home. Separate copies, unrecognized links, missing files, extra files and changed bytes fail verification. Use `--installed` to select one independent copy. A disk match doesn't establish what a host loaded.

</details>

You can install and use the core skill without [gdp-wired](https://gdpwired.dev). For solver checks, provide a trusted local installation or a configured tool. Fabric Intent does not install it automatically. Using the solver does not opt your project into the [dependency policy](references/policies/gdp-wired.md).

## Formal verification with gdp-wired

Fabric Intent uses [gdp-wired](references/adapters/gdp-wired.md) for substantive engineering. It uses the first trusted, capable route your permissions allow. For npm, resolution starts in the calling project. No GPU is required. An unavailable or inconclusive required proof holds only dependent acceptance.

For solver work or a required proof, the report includes the number of actual runs and the CPU/GPU split when the format allows. Blocked attempts don't count. Pure lookups have no solver footer. Missing telemetry is not zero.

Without tools, Fabric Intent skips discovery and uses the evidence available. A direct argument can settle a mathematical question, but it cannot fulfill a required solver run. Fabric Intent reports that gap separately.

Take the [spending-cap example](scripts/test_proofs.mjs): starting from `$0`, the recorded total `spent` must never exceed `$100` across any sequence of nonnegative charges.

**1. Counterexample (disproving a broken rule).** Suppose a rule caps each charge instead of the running total: `spent += min(cost, 100)`. Pairs like `$20 + $30` (`$50`), `$40 + $50` (`$90`), and `$80 + $20` (`$100`) all stay within the limit—yet passing samples cannot prove the rule. Replaying two `$60` charges from `$0` yields `$0 → $60 → $120`, a counterexample `$20` over the cap.

![Illustrative GPU search (not a live run): four charge pairs tested against spent += min(cost, 100); two $60 charges replay from $0 to $60 to $120, breaking the $100 cap.](docs/images/gdp-search.svg)

**2. Proof about a model vs. evidence about running code.** The fix caps the **running total**: `spent = min(spent + cost, 100)`. Two `$60` charges now record `+$60` and `+$40`, stopping at `$100`. A proof checks two properties of the model for every nonnegative charge: the start state satisfies the cap (`0 <= 100`), and every update preserves it (`min(spent + cost, 100) <= 100`), verified by a small independent checker (the proof kernel). If neither a checked proof nor a confirmed violation is produced, the question remains unresolved.

![Illustrative model proof (not a live run): capping the running total keeps two $60 charges at $100, and an independent proof kernel checks both the start value and every step; without proof or a confirmed violation, the claim stays unresolved.](docs/images/gdp-proof.svg)

Both diagrams are illustrative, not live runs. A comparison with no new regressions can still leave the original bug intact. Replay the two `$60` charges and a valid pair such as `$40 + $50` on both revisions. A verified proof covers only the **model**; check the running code's actual results separately.

## Requirements and limits

- **To use Fabric Intent:** a coding agent that loads skills, such as Codex, Pi, or Antigravity CLI. Fabric Intent itself is skill instructions with no background service.
- **To install:** Pi and Git for the Pi package, or Node.js 22.20+ with `npx` and Git for the standalone Skills CLI route.
- **Host and evidence limits:** Fabric Intent is a set of instructions, not a sandbox or permission system—it cannot guarantee compliance, correctness, or performance. Your host controls file permissions, tool access, sandboxing, skill loading, and stopping in-flight actions. Reported outcomes only cover the independent evidence actually observed.

## Migration and guide selection

If you used the original Intent, the new Pi command `/intent` loads **Fabric Intent**. It doesn’t replace the old `intent` skill. Avoid installing multiple copies of `fabric-intent` in the same Pi profile.

The [core skill](SKILL.md) works on its own. Fabric Intent loads specialized guides only when needed:

- [What changed in 5.1.1](CHANGELOG.md#511) — Gate deadline and session-state hardening, four-arm harness fixes, 5.1 oracle and tooling updates
- [Testing and release checks](docs/acceptance.md)
- [Visual plans and findings](references/presentation.md) — automatic presentation selection, sanitized Mermaid/CLI routes and prioritized findings — `npm test` for routine work, `npm run test:release` for the full offline suite
- [Engineering](references/engineering.md) — choose checks, reproduce a bug, verify a repair and handle interruptions
- [Pi Fabric adapter](references/adapters/pi-fabric.md) — dynamic discovery, execution, and recovery in Fabric
- [Handoff and revision](references/handoff.md) — complex copyable prompts and revisions
- [Verification](references/verification.md) — deeper investigation, independent expectations, measurements, and final checks
- [Consequential work](references/consequential-work.md) — shared state, delegation, interruption, and reconciliation
- [Formal verification](references/formal-verification.md) — invariants, histories, migrations, isolation, and progress
- [`gdp-wired` adapter](references/adapters/gdp-wired.md) and [opt-in dependency policy](references/policies/gdp-wired.md) — local solver routes and an opt-in project dependency policy
- [Evaluation protocol](scripts/benchmark.md) — maintainer offline controls and study protocol (Python 3.10+ and Node.js 20+; not live accuracy claims)

For historical results and retired illustrations, see the [2.0.0 study and artwork archive](docs/implementation.md).

### Restore 1.2.0 and rehearse an upgrade

<details>
<summary>Rehearsal and rollback steps in a disposable profile</summary>

Use a disposable skills root and a [verified Intent 1.2.0 source export](scripts/benchmark.md). Set `dest` to a new `intent` directory for this legacy install. Never merge versions or overwrite a live profile:

```sh
python3 -B scripts/fabric_intent_version.py --legacy --from "$export_dir" --install "$dest"
```

Set both paths to your test locations. To rehearse an upgrade in that disposable profile, stop active sessions, move the entire existing `intent` directory outside all skills roots as a backup, and install 5.1.1 into a fresh `fabric-intent` directory. To roll back, stop the host, move the new `fabric-intent` directory aside, and restore the entire backup.

</details>

## License

Licensed under the [MIT License](LICENSE).
