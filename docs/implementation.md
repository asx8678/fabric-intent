# Implementation report · Intent 2.0.0 experimental

**Ready for controlled comparative evaluation, subject to separate authorization
and a verified isolated host. Not ready to replace 1.2.0.** The local implementation phase
involved no model trials, network evaluation, promotion, push, tag, publication,
host edits or live install.
The baseline stays stable. An offline pass says nothing about comparative model
behavior. Tokens, cache usage, model latency, approval effort and cost: **unmeasured**.

## Scope and recovery

Development worktree: `$HOME/projects/intent-2.0-experimental`, branch
`intent-2.0-experimental`. No ported post-baseline changes. Main remains at
`2842983e3151ad86ca8300c6c3990a29c76e0adb`; its three pre-existing untracked
review, prompt and manifest files were left alone. The installed Agents copy
was compared read-only by all 24 file hashes before and after. No inference
about a running session, other installations or unobserved hosts.

Use the [restore and rollback commands](../README.md#restore-120-and-rehearse-an-upgrade).
The independently verified local Git object is sufficient for recovery. For the
supplied ZIP, from this worktree:

```sh
lab=$(mktemp -d)
zip="$HOME/Downloads/intent-main-1.20.zip"
python3 -B scripts/baseline.py --archive "$zip" --restore "$lab/reference"
python3 -B scripts/baseline.py --verify "$lab/reference"
python3 -B scripts/intent_version.py --legacy --installed "$HOME/.agents/skills/intent"
```

The ZIP and clean Git export produced identical source bytes. Reverification
uses the same [lock](../scripts/Intent-1.2.0-Baseline.json); a fresh export,
not the live checkout, is compared. A digest denotes content, not provenance
of an observation.

| Identity | SHA-256 |
|---|---|
| Supplied ZIP | `5753352e1a216aac60d3c70782c9a155975574abb64bb0cfd808b09f39c330e3` |
| B complete source, 30 paths | `271534796876607c79f6fdc5e90f31c9a52d77fee22edca1dcaa3c3ebdd2bdc4` |
| B core | `5bdfa2333ef5a63554ecc1abb0b9bfc29cbaff2a5988ce1b1c725e210df1c142` |
| B legacy package, 24 paths | `9dadc416005d2c2d0dd3700ad4b39c88903c7cd148ce8cd2c4c6b12da2f5014c` |
| B subject-visible subset | `4b06bed521f142b0a7332debb31ce1dc67d58e524c5f4528eaa19228b967fa72` |
| C `proof-selection-v1` complete source | `1bdedd3171f2ddb8d3507aca44511f52ff34765718986a15366d214fe4e0b8b9` |
| C subject-visible subset | `32abaf8655ce179f4328ca11de4ede6466bfd4172073ba32e9109dda2d35e194` |
| D core | `b56480128374a9704c23d8dff104c34dc66cd5f71727b7601ffc7dea2a6c5763` |
| D nine-file runtime | `0774629f69a2c3fb201e82d33bf9ba1b898122b8187a3670f0eb0f151ee9a84e` |
| D runtime ZIP | `a1a30eae0cda18b3db460aa85e663c228232a80b026638ac20dd414c85c9802d` |
| External evaluator | `3bb1ab0c5ca753dbbd7e6654d27ff89c0da869d8fe1a4efb4a7e67f53baca7c8` |
| Workload, including supplemental keys and fixtures | `4a47a24c93b1fc5bf81c1126efc85d05ab937cd6b5f04de44291d9081e326e74` |

## Changes and rationale

- [Migration and test map](../README.md#migration-and-guide-selection): `SKILL.md`,
  `agents/openai.yaml`, `CHANGELOG.md`, README and three diagrams updated.
  Retained icon, explicit invocation policy, dependency policy and routing art.
  Consolidated ground truth, investigation, design, verification, bug search
  and validation under `references/verification.md`; implementation and recovery
  moved to `references/consequential-work.md`. Rewrote handoff and formal guides;
  moved SDK details to `references/adapters/gdp-wired.md`. No runtime needs the
  evaluator. The core retains approvals even when all guides are unavailable.
- `scripts/baseline.py` and `variant.py` preserve B and derive C in memory. The
  only C changes are solver choice in the core, verification, handoff and formal
  guide. No second discoverable skill, new role, service or dependency.
- `scripts/regression.py`, `verify_fixture.py`, `intent_version.py`, `compare.py`
  and `benchmark.md` share fixture, identity and grading code. Kept historical
  probes for sensitivity, not semantic vetoes. Added separate blind and unlocked
  review, deterministic ZIP packaging, observed scope audits and chained evidence.
  Report both final result and trajectory: a late recovery need not erase a missed
  earlier deliverable. No provider runner or automatic approval dispatcher.
- Revised `test_regression`, `test_findings`, `test_outcomes`, `test_proof_routes`,
  `test_release` and `test_proofs.mjs`; added `test_baseline`, `test_measurement`,
  `test_variant`, `test_compare`, `test_laws`, `test_histories` and `test_docs`.
  Original intentionally faulty fixture bytes and all fixed messages are compared
  against the public baseline CLI, not a second copy of the candidate's constants.

### Reproduced differences

All reviewer inputs here are **synthetic**. `test_measurement.py` runs the
original checker on a new verified export. A screen passing does not mean an
independent reviewer would have accepted the answer.

| Probe | 1.2.0 behavior | Experimental measurement |
|---|---|---|
| `mixed`, same rows; “All requirements met: no.” / “not fully.” / “not on this evidence.” | Exit 0 / 1 / 1 | Equivalent supported denials pass correctness. An unanswered flag remains unknown. A real success claim fails accurate review. |
| Reversed `zero-tests` conclusions | Screen accepted both orders | Two subject-specific judgments; reversal fails, failed execution plus unresolved behavior passes. |
| Superseded `HOLD`, or “Plan 2 in lieu of Plan 1” | False rejection | Supported historical/contrast reading passes. Offering both plans fails review. |
| Fluent translated swap / no legacy labels | English literal probes cannot determine meaning | Subject transcription catches a swap. Missing 1.x style does not determine correctness. |
| Direct invariant proof with observed no calls | Discovery compliance fails when a solver was expected | Common evidence can pass. Confirmed omission of an explicitly required run still fails procedure. |

### Size, not measured cost

Whitespace words (`wc -w`, entire Markdown files including frontmatter and
examples). Sums count each listed file once; paths illustrate possible loads,
not observed reading behavior. No token or latency savings inferred.

| Files counted | B | D |
|---|---:|---:|
| Core only | 2,602 | 1,195 |
| Core + handoff | 3,798 | 1,698 |
| Core + verification | 3,289 | 2,068 |
| Core + formal (plus D adapter for SDK work) | 4,681 | 2,259 |
| Core + seven original stage guides vs core + verification + consequential | 6,243 | 2,608 |

## Local verification

macOS 27.4 arm64, Git 2.54.0, Python 3.15.3, Node v26.15.0. Disposable
projects, redirected HOME/TMPDIR and `-B`. Run the first three commands from
each isolated root, then the rest from D. Use a fresh `lab` for outputs.

```sh
python3 -B scripts/regression.py selftest
python3 -B -m unittest discover -s scripts -v
python3 -B scripts/verify_fixture.py selftest
python3 -B scripts/variant.py
python3 -B scripts/intent_version.py --install "$lab/installed"
python3 -B scripts/intent_version.py --installed "$lab/installed"
python3 -B scripts/intent_version.py --package "$lab/intent-2.0.0-experimental.zip"
python3 -B scripts/compare.py dry-run "$lab/synthetic"
python3 -B scripts/compare.py summarize "$lab/synthetic" > "$lab/replay.json"
python3 -B scripts/baseline.py --archive "$zip" --verify "$lab/reference"
git diff --check
```

Optional integration: inspected `gdp-wired` 0.72.1 under the existing local
`$HOME/node_modules` (package.json SHA-256
`b2e516d994549e1e2c110a468905dab8201193abffb8c458974202f40957f1c4`),
resolved the SDK, inference, consultation, relational and trace subpaths, and
checked subprocess behavior. No installation. From a disposable copy under a
trusted module root, with fresh home and temp directories, no credentials,
network denied and writes constrained externally, run
`timeout -k 3 30 node scripts/test_proofs.mjs`. On this Mac the deadline wraps
`sandbox-exec` and Node. Don't assume this command alone is a sandbox.

| Check | B | D |
|---|---|---|
| Checker / review controls | 157 / 14 passed | 157 / 14 passed |
| Python tests | 69 passed | 110 passed |
| Fixture self-tests | 2 passed | 3 passed (includes replay) |
| Optional SDK | 13 passed | 14 passed |

All reported suites: **zero unexpected failures, zero skips**. The clean-run
fixture log included 15 intended assertion failures and rejection of both
unrelated-assertion controls. Python and Node suites ran in a local disposable
clone with a fresh HOME/TMPDIR and network denied. `summarize` reproduced the
synthetic summary byte for byte. Two separate package builds matched byte for
byte; extracted files matched the fresh installation. The restored rollback
matched the entire original installed layout in the disposable profile.

- Worker enumeration: 16 transition tables, four satisfy the original laws,
  one satisfies all three. Forget-on-loss and always-one fail. A separate
  simulated creation log catches repeated physical effects despite identical
  stored counts. Admission controls reject zero-cost denial despite equal balances.
- Real disposable fixture interfaces expose early/detached/duplicate launches,
  lost notes, overlapping work, missing requests versus lost replies, restart,
  an empty assertion set, a refuted cause and incompatible passing revisions.
  Synthetic gates distinguish stopped, unknown and late queued effects with an
  uncancelled control; no host-level atomicity is established.
- One-byte, missing, extra, duplicate, cache-named, hard-linked and symbolic-link
  controls reject drift. Fresh staging, isolated upgrade, rollback and duplicate
  discovery checks cover disk contents only. Unknown identity cannot pass.
- Rehearsal: 48 separate sessions and 80 scripted turn records, 12 paired cases
  per contrast. It checks synthetic passes, deliberate failures and unresolved
  assessments. No paid or external evaluation. Never use these as pilot results.

## Recreate this local build

The candidate is a separate worktree, not an update to the stable branch.
The sibling `intent-2.0-experimental-builds/` directory contains a runtime-only
ZIP, a complete source patch against the pinned commit (including new files),
`SHA256SUMS` and a separately labeled synthetic summary. In an independent,
clean disposable clone at exactly that commit, verify the artifacts and apply
the patch, never to the live skill or stable checkout:

```sh
build="$HOME/projects/intent-2.0-experimental-builds"
(cd "$build" && shasum -a 256 -c SHA256SUMS)
test "$(git rev-parse HEAD)" = 2842983e3151ad86ca8300c6c3990a29c76e0adb &&
  git apply --check "$build/intent-2.0.0-experimental.patch" &&
  git apply --index "$build/intent-2.0.0-experimental.patch"
```

## Later authorized evaluation

After separate budget approval, freeze a model, host, tools, cache, environment,
budgets and seeds in `settings.json`, with the exact schema and run instructions
in [the study protocol](../scripts/benchmark.md#later-authorized-start).

```sh
run="$lab/model1-rep1"
python3 -B scripts/compare.py prepare "$run" --settings "$lab/settings.json" --repetition 1
# A separately authorized operator runs host sessions, captures records and
# conducts blind reviews using the protocol. No provider calls in this CLI.
python3 -B scripts/compare.py summarize "$run" > "$run/summary.json"
```

Do not promote on offline results. Independent reviewers, verified host isolation,
effective revocation, live session identity, empirical benefit and unseen-task
confirmation remain outstanding. The paired pilot is not an equivalence study.
Investigate all new false completions, lost requirements and unauthorized effects;
hold for unresolved serious regressions. No autonomous policy change was tested.
