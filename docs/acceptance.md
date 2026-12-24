# Fabric Intent 5.1 checks

Choose the check for the work being done. No command here installs software.

| Command | Purpose | Prerequisites |
|---|---|---|
| `npm test` | Local verifier, portable guard, guidance, discovery, offline protocol, documentation and checker controls. Mock host only, no proof claims. | Node.js 22.20+, npm and Python 3.10+ |
| `npm run test:release` | Offline release validation: checked proofs, actual Pi and Fabric integrations, Python tests, packaging and frozen study replay. | The isolated maintainer setup below, local GDP-wired 0.75.0, and the pinned Git history |
| `npm run benchmark:context` | Independently measure scripted context delivery against 3.9.0, or compare guide delivery modes on the current checkout with `-- --routes`. Writes JSON to stdout; use `npm run --silent benchmark:context` for JSON only. | Same Pi and Fabric paths (`--routes` needs no 3.9.0 Git history; default mode needs pinned Git history; neither needs a solver) |

For the last two commands, use an isolated macOS account with Node 26.15.0, Python 3, Git, tar, GNU timeout and sandbox-exec, and set `PI_SDK_PATH` and `PI_FABRIC_PATH` to the local Pi 1.11.0 `dist/index.js` and Fabric 0.154.2 `dist/extension-bootstrap.js` entries (see the export lines in [the historical setup example](#reproduce-the-decision), which records the 4.0.0 `npm test` runner). The release suite is deliberately stricter than the ordinary [skill policy](../SKILL.md#establish-what-would-count). A green local suite does not certify a release.

## 5.1 visual plans, dynamic workflow diagrams and findings

Fabric Intent 5.1 adds automatic presentation selection, portable workflow
diagrams, plain-terminal equivalents and priority-grouped findings in
`SKILL.md` and `references/presentation.md` without modifying host hooks in
`pi/`, existing `fi_proofs.mjs` pins or frozen study harnesses.

- `scripts/test_presentation.mjs` runs under both `npm test` and
  `npm run test:release`, checking all nine acceptance categories with positive
  and deliberately broken controls (strict format suppression, read-only
  investigations, self-sufficient `Plan N` prose, AND/OR joins and unseen
  topologies, in-scope adaptation, scope expansion and interruption safety,
  Mermaid↔CLI equivalence and narrow readability, hostile input sanitization,
  proof-missing `HOLD` and execution-only GDP footer accounting) plus strict
  parsing of every delivered Mermaid block in `references/presentation.md` and
  `README.md`.
- `scripts/presentation_proofs.mjs` runs under `npm run test:release` with its
  own pinned source and coverage hash: 17 checked local GDP-wired laws across 7
  families plus 7 refuted broken controls (strict contract suppression,
  presentation non-authority, AND/OR join rules, Plan N vs. Plan N+1 scope
  isolation, interruption retry/rollback safety, verdict/execution honesty and
  secret-to-public noninterference). As with the 5.0 proof suite, these are
  models over validated inputs; `scripts/test_presentation.mjs` exercises the
  shipped `scripts/presentation.mjs` oracle directly.
- `references/presentation.md` is registered in `RUNTIME` (17 files) and
  `PI_RUNTIME` (22 files) in `scripts/fabric_intent_version.py`, and in
  `guideFiles` in `scripts/fabric_evidence.mjs` without inflating default
  non-presentation lookup routes.

## 5.0 verification contract

The release suite checks 50 laws and 17 broken controls, including a split inspection/callback timeline, cancellation and protected input reads, mandatory proof routing, session visibility, per-execution counting, explicit plan actions, boolean receipt finality, answer fields and full proof binding. These are models over validated inputs, not proofs of JavaScript scheduling, JSON parsing or service commits. `scripts/test_boundaries.mjs`, `scripts/test_portable.py`, `scripts/test_runtime.mjs` and `scripts/test_protocol.mjs` check those application boundaries locally with controlled schedules, isolated hosts and mock billing. The archived v1 results remain historical. No live gateway is required or authorized.

## Historical guide delivery comparison (4.1.1)

The following numbers describe 4.1.1 only. In 5.0 the task-specific engineering routes also load the mandatory proof guides. Do not extrapolate the old totals.

`npm run --silent benchmark:context -- --routes` compares eight scripted scenarios per mode on the **same** current Pi package. With Pi 1.11.0, Fabric 0.154.2 and Node 26.15.0, the measured totals were:

| Reading strategy | Prompt traffic (decimal MB) | Guide turns | SDK requests |
|---|---:|---:|---:|
| Fixed, one guide per call | 4.29 | 37 | 61 |
| Task-specific, one guide per call | 2.97 | 28 | 52 |
| Task-specific, batch independent guides | 2.50 | 22 | 46 |

Use the last strategy when the guides fit. Read the adapter first, then batch independent modules. Count a batch as one guide turn, not one file. The harness compares each returned file with the staged bytes. Ordinary review, repair and multi-consumer cases omit unnecessary guides; shared and recovery cases keep their original file sets. A missing required proof is still a blocker. These figures include retransmissions and can vary with serialization. They measure scripted prompt traffic, not elapsed time, cost or agent quality.

By default the context benchmark keeps a fixed reading list (including proof guides for review and repair) to compare equivalent deliveries. It neither predicts agent choices nor sets a size threshold for acceptance. Do not overwrite `docs/context.json`: it identifies the 4.0 package in the archived study.

## Current rollback (5.1.1)

To disable the Pi host gate use `/fi-verify off` (this does not undo effects or waive proofs). For rollback stop the host, move the entire 5.1.1 installation (`fabric-intent`) outside discovery, restore the intact previous directory and verify with its matching checker `--installed DIR` (add `--pi` for Pi). Reload only one version. See also the disposable rehearsal instructions in [README.md](../README.md#restore-120-and-rehearse-an-upgrade).

## Historical record: FI 4.0.0 acceptance contract · revision 1

The rest of this page records the 4.0.0 policy, commands, digests and measurements at `00dbe60`. Use that revision for exact reproduction, not a current checkout.

Source: local implementation request (ground truth, mandatory GDP-wired and adaptive workflows), amended only to permit live council review, not live benchmarking. Implementation baseline `b1782cc117a242e58d5b73f04acdf0335c1a6b86` (FI 3.9.1). The release contract is CHANGELOG.md. Static source, executable model and observed consumer are different evidence.

### Before the change

* `bdf8d6417fdb9b04e213ee3b76fc61c706173f3c` (3.9.0) core/adapter/engineering: 14613/23034/6346 UTF-8 bytes; 3.9.1: 14613/24112/6656. Pi strips frontmatter on expansion; static sizes are not deliveries. `pi/intent.ts` transforms exact input only. No enforced runner. `scripts/fabric_evidence.mjs` pins one file; `scripts/test_fabric.mjs` extracts six blocks by position. A single approved full guide read followed by discovery loads even the shared guard. Control: a known lookup needs no such read.
* `scripts/test_proofs.mjs` optional, already checks a matching pass and invalidation of one inspected ticket (two CPU proofs, five laws). Its unchanged tests don't establish the new claims. Python selftest 255 checker + 50 review controls; Pi 1.11.0 3/3 offline. The 11 standalone and 14 Pi paths are the sets RUNTIME and PI_RUNTIME at the baseline, not a constant for future packages.
* Intent 1.2.0 `2842983e3151ad86ca8300c6c3990a29c76e0adb`, FI 3.1.0 `703a665312cf2080bb4f3cd0fd05fdcc433af9b7` remain separate historical studies. `fabric_pairs.mjs` has no inference client, and grades Fabric actions, not equivalent outcomes. Arm C instead uses Intent 2.4.0 `b19772abd69bed6e99a678cd254475452db9d1b5`.
* Reviewed Pi `a6f957f279b5ae6285b0e72070719d962ba17c20`; installed 1.11.0 dist/index.js SHA-256 f3613e52d6c59b3dab0cce11218b30c2a798596bb118f223e50aa7525d857d32 (no assertion of source commit from version). Fabric source `a33a71beb8f9415b37e5221e771fa14c03c2f86e` with unrelated local edits, installed 0.154.2 bootstrap SHA-256 009714e497a624477dd48562af2389acdd8e949e311f0a96c3379c492ea54f0c. Default resolver instead finds 1.7.0 and 0.146.0: use explicit paths. `docs/providers.md` at Fabric HEAD distinguishes replayed native calls from proxied provider results. Test, don't infer visibility. GDP-wired 0.75.0 resolved from scripts by Node 26.15.0 (npm registry gdp-wired-0.75.0.tgz, lock integrity sha512-yDkaZZXRin7EntRub04UK0nkICKS7gGlTptO43Det1jYO03QSaeO0GUb74gBu4TDU+3BHwi77JTmJ/WHB9rt5Q==); direct JS kernel, not GPU search.

### Pinned obligations and disproofs

Every event below includes refusal/no-op. Fresh means exact bytes, effective inputs, permission, task and generation, not HEAD. Model naturals denote nonnegative counts or identifiers; the host rejects unsafe numeric values. No assumption that callers tell the truth. Faults below are proposed negative controls, not claims that an earlier release executed nonexistent features.

|ID / requirement source|Named law and scope|Baseline probe → wrong variant / positive control|Independent consumer and premise owner|
|---|---|---|---|
|R1 mandatory proof / R3 decisions|Verdict: complete, attributable, matching only; contradiction survives gaps. Pure once facts are frozen.|Remove one law, forge checked or swap revision / exact nonempty set|validation subprocess, trusted binding compares statements and coverage; process success alone fails|
|R2 context / R3 evidence|Fresh: only complete current delivery and proof reusable, invalidation monotonic until both re-established|same HEAD dirty change, partial page, lost context, revoked permission / repeat without drift|Pi result bytes, file pins, host input fingerprint before & after; no assumption that caches survive restart|
|R4 adaptive execution|Join: route edits preserve obligations and revocation; independent observation still possible|prune required CSV, stale grant, retry / fan-out then rejoin|held-out provider fixture, operation counter, approval held by user not worker|
|R3/R4 shared admission|Fence: active ticket at conditional admission, not earlier inspection; never two admissions|A reads, invalidate, reuse A, deliver old A / fresh claim once|simulated compare-and-swap host, competing writers serialized only at key operation, separate interference check|
|R3 recovery|Delivery: at most one committed effect per ID, no retry on unknown. Helpful delivery under fairness only.|drop request vs drop reply then restart / resolve clear vs committed|durable test service owns ID, evidence lost on restart; no general guarantee for external writers|
|R5 budget|Reserve: nonnegative micro-USD exposure including held and settled, no reset across attempts|race two full-cap reservations, interrupt / exact fit|serialized trusted ledger, explicit settlement no greater than reservation; assume enforceable upstream cap or don't send|
|R5 membership|Group: unique run and all four distinct slots required|repeat D, omit C / complete group|driver identity, independent schedule and post-run grader, all failed rows retained|
|R6 compatibility|Equivalent expansion / restore identities; selected package complete, unrelated state unchanged|wrong alias, extra file, swapped artifact / byte-exact archive and clean rollback|actual SDK and independent filesystem checks; empirical, not claims about model behavior|

For stateful rules prove initiation and preservation over arbitrary invariant states (`from: any`); don't infer imports from reachability. Restore only via fresh state plus validated event replay; private observations vanish on restart. Arbitrary external snapshots are unsupported. Interleavings are nondeterministic inputs at individual host boundaries, not a transaction over a workflow. Traces are bounded controls; inductive statements, not traces, carry unbounded safety. Recheck affected proofs and real consumers together. A missing proof means HOLD; a legal observed contradiction means REVISE. Limit diagnosis to three attempts per unchanged hypothesis; stop on unresolved ownership, budget, or isolation.

### Reproduce the decision

Work from the FI 4 tree based on `b1782cc117a242e58d5b73f04acdf0335c1a6b86`, not a reset to that commit. The uncommitted candidate is identified by the two release digests below, the [recorded host and protocol](synthetic/manifest.json), the proof pins in [validate.mjs](../scripts/validate.mjs) and the whole-tree fingerprint printed by the final invocation. Rebuild/review pins after any relevant change, not simply to make a test green. No pre-existing CI workflow was found. The normal command is `npm test` (executes `node scripts/validate.mjs`). It does not install dependencies. Use an isolated macOS account with Node 26.15.0, Python 3, local Git history, tar, GNU timeout and sandbox-exec. No credentials or network are needed. Set the actual absolute entry paths, e.g. for these installations:

```sh
export PI_SDK_PATH="$HOME/.bun/install/global/node_modules/@earendil-works/pi-coding-agent/dist/index.js"
export PI_FABRIC_PATH="$HOME/.pi/agent/npm/node_modules/pi-fabric/dist/extension-bootstrap.js"
export PI_OFFLINE=1 GIT_NO_LAZY_FETCH=1 PYTHONDONTWRITEBYTECODE=1
node scripts/validate.mjs
```

The validator resolves the library from `scripts/`, checks package/build and suite identity, launches fresh subprocesses with clean environments, isolated temporary writes and external timeouts, and rechecks the candidate afterward. No supplied receipt path. The normal run includes all commands below; individual commands are for diagnosis under the same isolation. `scripts/test_validation.mjs` also rejects empty, swapped, substituted, stale, timed-out and skipped evidence. A correct process exit or a matching hash alone is insufficient.

|Source and command|Checked claim and counterexample|Consumer evidence|
|---|---|---|
|[FI model](../scripts/fi_proofs.mjs) `node scripts/fi_proofs.mjs` · source SHA-256 `4b213adff3b4a08691423f30a30228361ea7ff2a3561cb31436ce75852c09d30`, model revision `92c2956eefa28ef65638ba5ad9817f5fad52eb95c6e45d633e610bd145db944a`|12 positive invocations, 37 required named obligations, eight expected refutations. Pure alias and verdict depend only on the present fields, not previous output. Stateful proof is `proveSteps` from arbitrary invariant states, not a bounded walk. Two writer instances + `checkConflicts`; `proveLeadsTo` only for a weakly fair helpful delivery. No unconditional progress claim.|`node --test scripts/test_pi.mjs scripts/test_fabric.mjs scripts/test_gate.mjs scripts/test_guidance.mjs scripts/test_adaptive.mjs`|
|[Additional checks](../scripts/test_validation.mjs) `node --test scripts/test_validation.mjs` · `a8c5221e261332a4de2db6212d225091ad7df079bbce226c9200e3e1df9ba613`|`proveTwoRuns` varies the other operation's grant; `proveMigration` requires retained admission history even when a reset satisfies the numerical cap. Two checked positive and two refuted models. Two additional positive and two negative trial proofs. No conversion of old receipts into fresh evidence.|Legal other-only grant and commit/restore replays. Independent mock corruption checks make zero GDP calls.|
|[Runner](../scripts/date_check.mjs) `node --test scripts/test_runtime.mjs` · `b838da4078859f9fc8633fea2cf91811aa7defa685a84a985582a27f0a06a00c`|Four positive and four negative real interval proofs over all natural day offsets, plus strict traces at 0, 1, 30, 31 and 32. Two consumers, not the count alone.|[Packaged integration](runtime.md) independently observes IDs and attempts, admissions and effects.|
|[Historical controls](../scripts/test_proofs.mjs) `node scripts/test_proofs.mjs` · `669222c870235654fab2bb809f0107d5be00e6bf1a56fa37c50923f4b03b6aac`|25 tests, 76 public solver requests, including stock laws, inferred candidates, intentional faults, repairs and history checks. Not 76 proved FI laws.|No credit for status reads, denied calls, JS trace replay, previously saved results or internally generated subgoals.|
|`python3 -B scripts/regression.py selftest`, `python3 -B scripts/verify_fixture.py selftest`, `python3 -B -m unittest discover -s scripts -v`, `node --test scripts/test_four.mjs`, `node scripts/archive.mjs verify`|Behavioral regression, release, billing and replay controls; **not** formal proof of the entire implementation.|[Recorded study](four.md) used 64 separate real CPU checks in scripted trials, not counted again during replay.|

Final validator unit: one real public GDP request = one run, not one law, solver-internal subquery or replay. 20 + 76 + 8 + 4 + 4 = 112 CPU requests. The 37 named core obligations are the required statement inventory; repeated profiles, supplementary relational checks, negative controls and independently metered trial requests are separate. There is no claim of a whole-program proof, automatic translation from English, cryptographic certification of a runner, or live model quality.

#### Falsification and recovery

* One-event faults: prefix without delimiter; accepting with a missing proof. Freshness: guide → proof → drift → use. An incomplete guide or stale proof blocks; unchanged full evidence can be reused. Same-HEAD file writes, revoked check authority, and reordering are exercised on disk and through the host.
* Grant → revoke → retry must not mint consent. The grant and first result may both once have been valid. Substitute or split a route, then attempt to use a missing second result; no admission. An authorized independent observation can proceed. [Two working routes](runtime.md) check the consumer, not just model state.
* Claim A/v2 → invalidate → reuse name with v4 → deliver v2. The `inspect` immediately before invalidation is diagnostic, not atomic. Check each writer and the shared limit. A current ticket is useful exactly once. Send → restart cannot clear pending. Send → commit → reply lost → restart → retry → found still has one send; confirmed drop → absent permits a fresh attempt. The service invariant must cover queued requests, not just observed effects.
* Reserve 1 → resume must not reset exposure. The two-attempt exact-fit control rejects a third unit. A,B,D cannot complete a group; A,B,B,D,C credits B once. Serialized ledger admission and independent external billing enforcement are premises. This is not a proof of a remote provider's charging policy.
* The initial synthetic study passed its common task score but not D's separate proof checks. A review of a known defect must prove the diagnosis, not product correctness. The restore model admitted a single-step counterexample `(commit=2,restart=1,retry=1)` from zero: non-event codes other than 1 were mishandled. Kept the natural domain and added that trace. Broken models still fail, corrected ones prove and replay. Separately, adversarial permission withdrawal and failed replay tests exposed stale host acceptance and now block it. Prior rehearsals are not pooled with the final schedule.

### Scripted context, not live behavior

`node scripts/context.mjs` under the same isolation runs the same eight requests against staged 3.9.0 and FI 4 with Pi 1.11, Fabric TS QuickJS additive and one scripted provider. [Full measurements](context.json) include every metric's delta, metadata, system, definitions, expanded request, tool traffic, second turn, pages, repeat bytes and peak. No tokenizer was available: UTF-8 bytes of delivered text and serialized SDK contexts, **not** billed tokens. Components overlap. IDs, timestamps and temporary paths can shift serialization slightly. The unchanged follow-up reuses the transcript, then a scripted permission-generation change forces a partial and full adapter reread on specialized paths. The measurement selects the required guide paths; it does not infer autonomous model choices or use guide reads to claim product correctness.

|Scenario|First reference bytes before → after|Read calls incl. invalidation|Peak prompt bytes before → after|All prompt bytes Δ|
|---|---:|---:|---:|---:|
|Version|0 → 0|0 → 0|29,508 → 26,677|−5,662|
|Local read|0 → 0|0 → 0|30,897 → 28,065|−8,495|
|New provider|23,034 → 4,731|3 → 3|84,312 → 63,816|−81,640|
|Review|58,577 → 42,318|7 → 7|148,853 → 117,298|−206,039|
|Repair|58,577 → 42,318|7 → 7|148,837 → 117,282|−206,039|
|Report + CSV|58,577 → 42,318|7 → 7|148,836 → 117,281|−206,039|
|Recovery|35,212 → 21,268|5 → 6|122,198 → 100,089|−30,079|
|Shared|39,730 → 32,295|5 → 7|113,525 → 110,928|+155,207|

Provider: 79.46% fewer first-turn reference bytes (target 40%). Counting retransmissions: 161,388 → 33,265. Repeated reads: 23,109 → 4,805. The provider is discovered, described, called once and returns the expected value. Version uses no tools; lookup uses one direct read. Shared work is a trade-off: guard and coordination are separate, so the scripted path retransmits more context over two more calls despite lower first reference and peak bytes. Don't treat smaller files as universal savings.

### Compatibility and rollback (4.0.0 archive)

`SKILL.md` and `references/` carry the portable policy. The project verifier in `pi/` is off by default. Release manifests, examiner fixtures, README, version and changelog are updated for an incompatible **acceptance** policy, not an implicit install. Standalone 15 paths, Pi 20 paths, derived by `scripts/fabric_intent_version.py` and checked by `scripts/test_release.py`. The release-checker content hashes are `89b11a5ceb1abee5e3cdad80bf48c456a4eb9f5af8f26efb656a7abd6cbb404b` and `72c14e323656026acb71c7707a728b2190680a07658526ea8a09f90769185c54`. Both layouts are built twice into fresh destinations, compared byte-for-byte and restored by the release tests. No Pi executable in standalone. No examiner in either minimal layout.

To disable enforcement use `/fi-verify off` (this does not undo effects or waive proofs). For rollback stop the host, move the entire FI 4 installation outside discovery, restore the intact previous directory and verify with its matching checker `--installed DIR` (add `--pi` for Pi). Reload only one version. The upgrade test uses the pinned 3.9.1 checker and both complete old layouts in a disposable profile. No user installation is modified.

