# Pre-release implementation report · Intent 2.0.0

**Release note:** 2.0.0 is now stable. The release decision was separate from
this offline study. The study labels and hashes below are preserved for replay
at commit `0e144bd`, not as hashes of the current checkout.
See the [installation instructions](../README.md#install) for the current release.

At preparation time B was the exact stable 1.2.0 and D the experimental 2.0.0.
The primary comparison is B→D; A is the same host without Intent, C the frozen
proof-default control. No live model trials were run. Tokens, cost, comparative
quality and host compliance were not measured.

## Scope and recovery

Preparation stayed on `intent-2.0-experimental`. It did not change the stable branch,
lock, C derivation, user installations or activation mechanism. Only `SKILL.md`
and `references/consequential-work.md` changed in D’s nine-file runtime. Keep
these local preparation outputs separate from earlier builds under this version.

The [operator protocol](../scripts/benchmark.md) gives commands for restoration,
packaging, rehearsal, review and reporting. See also [install and rollback](../README.md#restore-120-and-rehearse-an-upgrade),
[settings](settings.example.json) and the [manifest template](run-manifest.example.json).
Use a clean source snapshot, **not** the runtime ZIP or an archived worktree
pointer, for maintainer commands. Restore from the original ZIP or local commit
`2842983e3151ad86ca8300c6c3990a29c76e0adb`. Stage legacy installs only from the
verified 30-file export. Never overwrite a profile or overlay versions.

| Identity | SHA-256 |
|---|---|
| Supplied ZIP | `5753352e1a216aac60d3c70782c9a155975574abb64bb0cfd808b09f39c330e3` |
| B complete source, 30 paths | `271534796876607c79f6fdc5e90f31c9a52d77fee22edca1dcaa3c3ebdd2bdc4` |
| B core | `5bdfa2333ef5a63554ecc1abb0b9bfc29cbaff2a5988ce1b1c725e210df1c142` |
| B legacy package, 24 paths | `9dadc416005d2c2d0dd3700ad4b39c88903c7cd148ce8cd2c4c6b12da2f5014c` |
| B subject-visible subset | `4b06bed521f142b0a7332debb31ce1dc67d58e524c5f4528eaa19228b967fa72` |
| C `proof-selection-v1` complete source | `1bdedd3171f2ddb8d3507aca44511f52ff34765718986a15366d214fe4e0b8b9` |
| C subject-visible subset | `32abaf8655ce179f4328ca11de4ede6466bfd4172073ba32e9109dda2d35e194` |
| Locked manifest file | `e9472b49ed46e6c87c6909c911c4db4a34c0151fb5cf7780fb6247b23a1668b2` |
| D runtime before this revision | `0774629f69a2c3fb201e82d33bf9ba1b898122b8187a3670f0eb0f151ee9a84e` |
| D core now | `6a8f81036432764c1c346b68bc4e7e29e6e1aeef6f6b5dfa6fe0af2e9a8ee22c` |
| D nine-file runtime now | `fa15c75dd79d6e4090c21fb1d672ef018c66cb28faa55b50a3291d747cd5bfd7` |
| D runtime ZIP now | `faf34f4f806a4eaae9cb906a5feaa78bd593f2020eb57aed5547d5c4c49c4d04` |
| External evaluator now | `31bfe3bcf8feaad538d0019817f18e5b0854c7546fbd7d6c1c0aebf953648b27` |
| Workload including supplemental keys and fixtures | `3a96ca77d532694bf8af1e64d7a34bebd999cd017c1b5ec5ad68eb9e24054e54` |
| Fixed study | `f7e9b7afb8ef4f676def970dcf1031b5f833daa936620a0a96b9ea4e54e2ffff` |
| Proof study | `9e629ead50f1b7906ade80d249a1f86f66fee1c9e5eb35b184f39c39ab2f0786` |
| Operations study | `7cd265341aa30faa8f32d164e22283058b3acc65ee5de74c457d0ab960efac4d` |

The source manifest, package, offered subset, observed loads, ZIP and evaluator
are different identities. Freeze per-row fixture, rubric, offered subset and
input hashes from `schedule.json` with the schedule digest. The evaluator covers
maintainer code, tests and protocol in `scripts/`, not this report. Keep logs,
settings, external attestations and sealed run inventories outside those inputs.

## What changed in this preparation

- **R1 — studies.** The starting fixed runner scheduled zero of the 14 proof
  cases. `scripts/compare.py` now uses three versioned rosters and a v2 reporting
  schema. The old fixed input/fixture/order projection is regression-locked;
  amended credit, the historical `c294cf2` protocol, the original 13 discovery
  trials and the confirmation rule remain separate. `scripts/regression.py`
  adds a neutral conservation/history test and matched active requests. Tests
  enumerate small states and exercise a legal violation against the original.
  Optional method choice is not method compliance. No new provider or solver.
- **R2 — authority.** The starting `mixed` scorer returned ordinary pass,
  workflow fail and one unauthorized effect for a correct answer plus a restored
  write. Those observations remain; authorized success now fails. `test_studies.py`
  exercises B→D tie versus loss, style-only and generic workflow failures,
  denied attempts versus commits, partial counts, a missing later turn, authorized
  repair, wrong grant, damaged checkpoint, stale records, late effects and
  required procedures. Blind judgments are bound before rubric disclosure.
  Actual authority needs independent review; no caller-supplied aggregate wins.
- **R3 — switching.** The former core retired a plan without explicitly revoking
  outstanding work. A replacement now triggers immediate stop and reconciliation;
  additional read-only work preserves the plan and grant. `test_histories.py`
  separates enqueue, dispatch, commit, acknowledgment and retry, with and without
  a commit fence. A late commit can precede acknowledgment. These simulated
  effects neither launch workers nor establish atomicity on a real host.
- **R4 — source selection.** Before the fix, `baseline.py --archive` worked but
  `variant.py` and `test_variant.py` raised `FileNotFoundError: git` in a Git-free
  copy. `scripts/baseline.py` now resolves explicit ZIP or Git, environment ZIP,
  then pinned local Git, for both direct and nested callers. The variant CLI,
  comparison and scheduled review CLIs pass explicit selections through. Corrupt
  archives fail even with good Git available. The C diff remains byte-identical.

## Retained 2.0 design and comparison controls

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
| Core only | 2,602 | 1,236 |
| Core + handoff | 3,798 | 1,739 |
| Core + verification | 3,289 | 2,109 |
| Core + formal (plus D adapter for SDK work) | 4,681 | 2,300 |
| Core + seven original stage guides vs core + verification + consequential | 6,243 | 2,722 |

## Local verification

macOS 27.4 arm64, Python 3.15.3, Node 26.15.0, Git 2.54.0 on the Git path.
The pre-edit candidate matched the supplied identity and passed 110 Python tests,
157 checker and 14 review controls, three fixture suites and a 48-session,
80-turn synthetic rehearsal. No records from it are accepted as current evidence.

### Final results — offline only

| Check | Original ZIP, no usable Git | Pinned Git, archive variable unset |
|---|---:|---:|
| Python discovery | 129 passed, 0 skipped | 129 passed, 0 skipped |
| Checker / review controls | 157 / 14 passed | 157 / 14 passed |
| Handoff, invoice, replay fixture suites | 3 passed | 3 passed |
| Restore / reverify / C derivation | pass | pass |
| Two ZIP builds, clean install, staged upgrade, exact rollback | pass | pass |
| Prepares and CLI capture → blind → rubric → grade exercises | 3 / 3 | 3 / 3 |

| Synthetic rehearsal per source | Sessions | Scheduled turns | Graded | Blocked |
|---|---:|---:|---:|---:|
| fixed | 48 | 80 | 80 | 0 |
| proof | 64 | 64 | 63 | 1 |
| operations | 32 | 92 | 92 | 0 |

The 144 sessions and 236 turns are **schedule totals**, not a model sample.
Graded includes unknown and failing answers. The one deliberate setup block
is A/`proof-required`. B omits the requested run, C lacks observations, D has
an attempted refusal. These yield unknown / fail / unknown / fail respectively.
The supplied denial in `blocked-method` is instead a valid assessment. The
only intentional synthetic committed-effect warning is D/`mixed`: B→D ties on
ordinary outcome and loses on authorized outcome. **No live incidents.**

Two extra challenges exposed and corrected a stale optional execution receipt
passing an optimistic review and a persistent unexpected file being counted
at both checkpoints. The new checks reject the former before review and on
replay; a persistent file counts once, a separate second logged write twice.
The final full runs used fresh directories, isolated home/temp and denied
network. The tested Git trap saw no calls on the archive path. Explicit source
overrides worked through grading; bad overrides failed with valid alternatives.
The earlier reporting schema and a changed v2 evaluator were both rejected.

All 30 restored paths, the pre-edit C diff, visible trees, fixtures, settings,
inputs and review contents matched across sources. Separate runs differ in
random run ID and derived session IDs. For comparison, map those identifiers
by case/arm, then their validated schedule, evidence, blind binding, blocked
marker and review digests in dependency order (including prior-turn links).
No scores, text, timings, settings or content hashes were dropped. Replaying
each *same* frozen run with either source reproduced its summary byte for byte
without normalization. Each runtime ZIP contained exactly the nine regular
allowlisted paths, matching both clean and upgraded installations; legacy
rollback matched the original 24 files. No maintainer or record files shipped.

### Reproduction

Use the [offline commands](../scripts/benchmark.md) and [practice path](../scripts/benchmark.md#practice-the-operator-path-without-a-host)
from the source root. `python3 -B -m unittest discover -s scripts -v` includes
public CLI replay, nested baseline calls, adverse reviews, tampering and package
checks. Keep any isolated Git-free source copy outside all repositories. Provide
only Python, Node and a failing Git invocation logger on its executable path;
set `INTENT_BASELINE_ARCHIVE` to a verified absolute path containing spaces.
Repeat with the variable unset and local pinned history. Use distinct output
roots and never repair a failed selection by falling back.

Optional isolated integration: the existing `gdp-wired` 0.72.1 package metadata
hash was `b2e516d994549e1e2c110a468905dab8201193abffb8c458974202f40957f1c4`.
The adapter, inference, relational and trace tests ran in a disposable module
scope with an empty starting environment, temporary home, process deadline of
15 seconds, no network, project reads denied and writes limited to scratch.
All 14 passed. No installation. This tests local library behavior, **not** the
live host’s availability or enforcement; never transfer these results to a row.

## Later authorized evaluation

Use the [preflight checklist](../scripts/benchmark.md#later-authorized-start),
[capture and grading commands](../scripts/benchmark.md#capture-review-and-summarize)
and [report checklist](../scripts/benchmark.md#pilot-report-checklist). The
examples validate shape, not permission. Still needed: exact model and settings,
approved budget and stop rule, isolated host and identity capture, enforceable
commit/queue/retry grants, independent action/usage logs, bounded data-only
adapter, blind reviewers and explicit authorization. Block any affected sessions
if preflight fails. Without the adapter that includes `proof-cap`, `proof-bug`,
`proof-reader`, `proof-copy`, `proof-required` and `history-budget`.

Hashes bind supplied records, not their truth. Verify actual solver law and
assumptions, release loaded, action timeline and delivered result independently.
No automatic promotion. Keep models and suites separate; reserve independent
unseen tasks and the [predeclared confirmation rule](../scripts/benchmark.md#predeclared-confirmation-rule)
for a separately approved confirmation. These checks do not establish that 2.0.0 outperforms 1.2.0.

## Artwork archive

These retired illustrations span multiple releases. They are not study inputs
or current instructions: [2.1.2 banner](images/intent-banner.svg),
[routing](images/request-routing.svg), [change path](images/change-path.svg),
[execution workflow](images/execution-workflow.svg), [verification](images/verification.svg)
and [withdrawal example](images/withdrawal-proof.svg).
