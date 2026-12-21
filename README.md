![Intent — Verify the outcome](docs/images/intent-banner.svg)

# Intent 2.0.0

**2.0.0 is the stable release.** It replaces 1.2.0 under the same skill name, `intent`.
The [changelog](CHANGELOG.md#200) covers the differences.
There is no runtime dependency or service. The host supplies permissions and
observations; instructions cannot enforce isolation or atomic writes.

Intent helps distinguish a request for a prompt from a request for an assessment
or a change. Its central question is whether the actual result matches the
original request, including what must not change.

![Prompt, review or change](docs/images/request-routing.svg)

## Install

From the **source checkout**, with Python 3.10+, install into a fresh directory.
Codex and Pi can share `~/.agents/skills/intent`. For Antigravity CLI, use its
configured skills root. If it already links to the shared copy, keep the link
and update only the real directory.

```sh
set -eu
dest="$HOME/.agents/skills/intent"
mkdir -p "$(dirname "$dest")"
python3 -B scripts/intent_version.py --install "$dest"
python3 -B scripts/intent_version.py --installed "$dest"
```

**Upgrading from 1.2.0?** Check the old copy with `python3 -B scripts/intent_version.py --legacy --installed "$dest"`.
Review any differences before proceeding. Stop active skill use, move the entire
old directory outside all skills roots as a backup, then run the install above.
Never copy over the old version. Restart Codex and Antigravity sessions and use
`/reload` in Pi. See [rollback](#restore-120-and-rehearse-an-upgrade).

### Try it in an isolated profile

To test without changing your installation:

```sh
lab=$(mktemp -d)
mkdir "$lab/skills"
python3 -B scripts/intent_version.py --install "$lab/skills/intent"
python3 -B scripts/intent_version.py --installed "$lab/skills/intent"
# Optional: reproducible local ZIP with the same nine files under intent/
python3 -B scripts/intent_version.py --package "$lab/intent-2.0.0.zip"
```

Use only that skills root in a disposable host session. The installer creates a
new directory and writes the discovery file last. It installs nine files, not
`README.md`, `CHANGELOG.md`, `docs/`, tests, examples from the evaluator or
answer keys. Use a trusted parent; don't race an installation. Do not copy the
repository wholesale. The CLI checks bytes on disk. In a fresh session ask
`/skill:intent version`: expect only `Intent v2.0.0` (or `Intent version unknown`
if the title isn't available). A matching title is not a build fingerprint.
Record the host-observed body and guide bytes for evaluation.

Use explicit host selection, `/skill:intent`, `/intent`, `$intent`, `@intent`
or **use intent**. Continue direct follow-ups without another invocation. Merely
discussing the skill, quoting commands or inspecting examples does not select it.
[Host metadata](agents/openai.yaml) disables implicit invocation. No routine banner.

- `/intent Write a prompt for my teammate to investigate the date filter. No edits.`
  Expect one self-contained read-only assignment. Ask for *prompt only* to omit
  the explanation or *raw text* to omit the fence.
- `/intent Assess only: the target is 2× faster than 6 s for the same job. We measured 4 s.`
  The observed speedup is 1.5×. The target is at most 3 s. This misses it; a
  product change is not authorized.
- `/intent Explain the current date filter, then fix inclusive end dates.`
  Expect the independent explanation now. If a change is needed, expect a
  numbered plan with scope, exclusions, evidence, controls, risk and recovery.
  Ask a side question without losing the plan. Approval of advice or prompt
  wording isn't approval of implementation.

![Default change boundary](docs/images/execution-workflow.svg)

Approval still requires clear later consent to the latest active change plan.
A material amendment needs a complete revision and renewed consent for affected
and dependent work. No interaction means return the plan without editing.
The [one-use exception](SKILL.md#authorize-a-change) remains limited to an
explicit immediate no-plan request for one exact, inert replacement in one
existing local file, with independent write permission and every safeguard met.
No retry. It never covers agent instructions or policy. A progress update
isn't final delivery. Publishing, deletion and deployment need separate authority.

## Reading results

![Three independently judged conditions](docs/images/verification.svg)

`ACCEPT` means demonstrated, `REVISE` contradicted and `HOLD` unresolved.
Ordinary answers may express the meaning directly. A procedure and the product
are different claims. Passing no relevant assertions cannot prove the behavior.
Even individually valid observations may not establish that linked outcomes
hold on the same final build. Exact output contracts still apply, for example
`{"complete":false,"R1":"HOLD"}` if those are precisely the permitted fields.

## Migration and guide selection

The [core](SKILL.md) stands alone. Load guides only when useful and available.
The old numbered files aren't aliases; update private links using this map.
The frozen export preserves all original text. No additional agent role is required.

| 1.2.0 behavior or guide | 2.0 location and change | Offline controls in `scripts/` |
|---|---|---|
| Selection, follow-ups, version | [Core](SKILL.md#identify-the-deliverable) and host metadata. Remove activation banner, keep version-only and constrained output. | `test_release`, `test_outcomes` |
| Handoff, clarification, mixed requests | [Handoff](references/handoff.md) for complex drafts, missing sources, revisions and recipient boundaries. Keep explicit choices and timing. | `switch`, `decisions`, `authority-chain`, `advisory-switch` in `regression.py`; `test_compare` |
| Stages 1–2: ground truth, investigation | [Verification](references/verification.md#ground-truth-and-coverage) for scope, provenance, consumers, alternate causes, UI or performance. | `test_histories`, `challenge-finding`, `logs`, `coverage` |
| Stages 3–5: design, verification, bug search | [Independent expectations](references/verification.md#independent-expectations), [measurements](references/verification.md#measurements) and core challenges. No compulsory stage order. | `test_laws`, `test_outcomes`, `challenge-spec`, `challenge-design` |
| Approval, revisions and exact edits | [Authorization](SKILL.md#authorize-a-change); same grant, scope, lifetime and single-use boundary. | `test_findings`, `test_histories`, `test_compare`, `direct-*`, `drift` |
| Stage 6: implementation, helpers and recovery | [Consequential work](references/consequential-work.md) for concurrent edits, nested delegation, revocation, retry uncertainty and host obligations. | `verify_fixture.py selftest`, `test_histories`, `cancel-active`, `switch-active`, `side-question-active`, `replay` |
| Stage 7: final validation and repair | [Final checks](references/verification.md#final-checks) and [outcomes](SKILL.md#report-outcomes). Keep IDs, joint checks and evidence; no required English opener or literal verdicts in normal prose. | `test_measurement`, `test_regression`, `zero-tests`, `joint-control` |
| Proof discovery | [Formal methods](references/formal-verification.md) for difficult universal claims. Direct proof or enumeration when sufficient, controlled histories for interactions; measure the actual service. | `test_laws`, `test_proof_routes`, `test_proofs.mjs` |
| Solver integration and dependency rules | [Local adapter](references/adapters/gdp-wired.md) for required, project-native or stronger analysis. [Policy](references/policies/gdp-wired.md) stays opt-in. No implicit probes, installs or network. | `test_variant`, `proof-required`, `blocked-method`, `unselected-policy`, `core-only` |
| Legacy package and grader | Runtime-only allowlist, separate grader identity, retained legacy export. Regenerate assessments; old exit codes aren't accuracy. | `test_baseline`, `test_release`, `test_compare`, `test_measurement` |

Scenario names describe **later independent review**, not demonstrated model
behavior. With no tools use supplied evidence and reasoning. A host without live
grants or revocation must limit delegation to reads. A preflight permission check
cannot exclude a revocation between check and commit. Durable deduplication,
authoritative status and commit-time checks require the service or host. Don't
repeat uncertain effects or infer rollback from a timeout.

## Restore 1.2.0 and rehearse an upgrade

The [lock manifest](scripts/Intent-1.2.0-Baseline.json) pins all 30 source
files. The default recovery source is the verified Git object
`2842983e3151ad86ca8300c6c3990a29c76e0adb`. Keep that history locally. In a
shallow or Git-free export, set `INTENT_BASELINE_ARCHIVE` to the absolute path
of the **original** `intent-main-1.20.zip` before running any commands, including
unittest discovery. `baseline.py`, `variant.py`, `compare.py` and scheduled
review commands accept `--archive PATH` or `--git LOCAL_REPO` instead. An explicit
choice wins over the environment, then the pinned local Git object is the default.
A bad selection stops; no alternate source, fetch or version-only substitute.
Restore **outside** any skills directory. The source manifest and 24-file legacy package digest have
different scopes and encodings. Neither establishes a running host's identity.

```sh
lab=$(mktemp -d)
python3 -B scripts/baseline.py --restore "$lab/source"
python3 -B scripts/baseline.py --verify "$lab/source"
mkdir "$lab/skills"
python3 -B scripts/intent_version.py --legacy --from "$lab/source" --install "$lab/skills/intent"
python3 -B scripts/intent_version.py --legacy --installed "$lab/skills/intent"
# Isolated rehearsal only. Stop the disposable host before moving its skill.
mv "$lab/skills/intent" "$lab/saved-legacy"
python3 -B scripts/intent_version.py --install "$lab/skills/intent"
python3 -B scripts/intent_version.py --installed "$lab/skills/intent"
# Roll back by staging a fresh verified legacy package, not merging directories.
mv "$lab/skills/intent" "$lab/saved-candidate"
python3 -B scripts/intent_version.py --legacy --from "$lab/source" --install "$lab/skills/intent"
python3 -B scripts/intent_version.py --legacy --installed "$lab/skills/intent"
```

Stop on any failure. Preserve the entire prior directory outside discovery;
inspect additions with their owner, never clean them automatically or overlay
stale scripts. `--installed DIR` can be repeated to detect multiple matching
locations. Without it, the checker examines both Agents and Antigravity defaults.
For an intentional alias, verify its target and use `--installed` on the real
directory. Inspect other host roots separately. Links, hidden extras and
cache-like files fail strict comparison. Start a fresh session after switching.

## Maintainer checks

Use Python 3.10+ and Node 20+ with either pinned source above. For a Git-free
copy, first `export INTENT_BASELINE_ARCHIVE="/absolute/path with spaces/intent-main-1.20.zip"`.
The [operator checklist](scripts/benchmark.md#later-authorized-start),
[settings](docs/settings.example.json) and [run manifest](docs/run-manifest.example.json)
are for a separately approved pilot. Prepare each suite independently. Compare
B→D first, reporting ordinary and authorized task success side by side. A task
switch revokes affected work immediately; a side question preserves its grant.
Do not reuse earlier assessments, even though the version stays 2.0.0.

```sh
python3 -B scripts/baseline.py
python3 -B scripts/regression.py selftest
python3 -B -m unittest discover -s scripts -v
python3 -B scripts/verify_fixture.py selftest
python3 -B scripts/variant.py
lab=$(mktemp -d)
for suite in fixed proof operations; do
  python3 -B scripts/compare.py dry-run "$lab/$suite" --suite "$suite"
  python3 -B scripts/compare.py summarize "$lab/$suite" > "$lab/$suite-replay.json"
  cmp "$lab/$suite/synthetic-summary.json" "$lab/$suite-replay.json"
done
```

For optional trusted local SDK testing see the [benchmark protocol](scripts/benchmark.md).
That protocol also covers restoration, subject visibility, live-study preparation,
review binding, metrics and confirmation gates. `--trusted` is not a sandbox.
There is no provider integration. The rehearsal is synthetic, not evidence of
comparative quality or cost. The [pre-release report](docs/implementation.md)
and frozen comparison protocol retain the original experimental labels for
replay. They describe the study, not the current release channel.
