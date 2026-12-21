![Intent 2.0 — From request to verified result](docs/images/intent-cover.svg)

# Intent 2.0.0

Intent is a skill for coding agents. It helps the agent tell whether you want a prompt, a review, or a code change. For changes, it asks for approval and checks the result against your original request, including what must stay the same.

## Install

With Node.js 22.20+ and Git installed, run [Vercel’s Skills CLI](https://github.com/vercel-labs/skills) from your project directory:

```sh
npx skills add asx8678/intent
```

Choose **Project** when prompted. To use Intent across all your projects, run this instead:

```sh
npx skills add asx8678/intent -g
```

Start a fresh session or run `/reload` in Pi. Ask `Use intent. Version only.` and look for `Intent v2.0.0`.

The CLI also copies the repository’s docs and scripts. For just the nine runtime files, [install from source](#install-from-source) with Python instead.

## Try it

Start your request with **use intent**. Here are three ways to ask about the same bug:

| Ask | What to expect |
| --- | --- |
| `Use intent. Write a prompt for a teammate to investigate missing orders.` | A copyable assignment. The agent leaves the investigation to your teammate. |
| `Use intent. Review why the date filter skips orders on the last day.` | A read-only assessment that separates evidence from guesses. |
| `Use intent. Fix the filter to include the full end date without changing the start date.` | A numbered plan for your approval before edits, then checks of both boundaries. |

![One bug can lead to a handoff, a read-only review, or a plan for a fix.](docs/images/intent-routes.svg)

## How changes work

![Investigate, wait for approval, then edit and verify. A material scope change requires a revised plan and new approval.](docs/images/approval-loop.svg)

You can ask questions without approving a plan. If the scope changes materially, the agent needs approval for the revised plan. Publishing, deleting, or deploying requires separate permission.

For the date filter, a useful check includes an order at 11:59 PM on the last day, excludes one at midnight the next day, and confirms the start date still works. Intent distinguishes what passed (**ACCEPT**), what failed (**REVISE**), and what remains unverified (**HOLD**).

<details>
<summary>Walk through the date-filter checks and sample results</summary>

![Test the first order, the last minute of March, and midnight on April 1.](docs/images/filter-checks.svg)

![Sample results: the start passes, the missing last-minute order fails, and midnight remains untested.](docs/images/evidence-results.svg)

</details>

## How gdp-wired checks a rule

Intent can use gdp-wired to check whether a rule holds for every allowed input. Take the [spending-cap example](scripts/test_proofs.mjs): the recorded total must never exceed $100. What if we cap each charge instead?

![Four parallel trials flag two $60 charges. Replaying them from zero confirms a $120 total, breaking the $100 cap.](docs/images/gdp-search.svg)

The diagrams illustrate the idea, not a live run. A GPU can try several sequences in parallel. Replaying two $60 charges from zero confirms the bug: the total reaches $120. Even if every sample passed, that wouldn’t prove the rule.

![Capping the running total keeps it at $100. The proof checks the starting value and every possible update.](docs/images/gdp-proof.svg)

The fix caps the **running total**. It starts at zero, and every update takes the smaller of `spent + cost` and $100. A small independent checker (the *kernel*) verifies the proof. That covers the model; the running code still needs testing.

## Requirements

- **To use Intent:** a coding agent that loads skills, such as Codex, Pi, or Antigravity CLI. Intent needs no background service. Your host controls permissions.
- **To install:** Node.js 22.20+ with `npx` and Git for the Skills CLI, or Python 3.10+ for the source installer. Intent itself needs neither Node.js nor Python.
- **For maintainer checks:** Node.js 20+.
- **For formal verification:** [gdp-wired](references/adapters/gdp-wired.md) is optional unless your task or project requires it. Intent does not install it automatically. A GPU is not required.

## Install from source

Run from the repository root. The commands use the shared Codex and Pi skills directory. For Antigravity CLI, set `dest` under its configured skills root instead.

The `--installed` check expects only the runtime files. It reports extra files if you point it at a Skills CLI installation.

**Upgrading?** Stop active sessions and move the entire existing `intent` directory outside all skills roots as a backup. The installer requires a new destination.

```sh
dest="$HOME/.agents/skills/intent"
mkdir -p "$(dirname "$dest")" &&
  python3 -B scripts/intent_version.py --install "$dest" &&
  python3 -B scripts/intent_version.py --installed "$dest"
```

Start a fresh session or run `/reload` in Pi. Ask `Use intent. Version only.` and look for `Intent v2.0.0`.

## Migration and guide selection

The [core skill](SKILL.md) works on its own. See [what changed in 2.0](CHANGELOG.md#200), [writing handoffs](references/handoff.md), [checking results](references/verification.md), or [formal verification](references/formal-verification.md).

### Restore 1.2.0 and rehearse an upgrade

To rehearse, use a disposable skills root and a [verified 1.2.0 source export](scripts/benchmark.md). Run `python3 -B scripts/intent_version.py --legacy --from "$export_dir" --install "$dest"` with both paths set to your test locations, then follow the upgrade steps above in that profile. To roll back, stop the host, move the new directory aside, and restore the entire backup. Never merge versions.
