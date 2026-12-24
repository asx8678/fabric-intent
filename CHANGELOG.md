# Fabric Intent changelog

Use stable semantic versions: **major** for incompatible workflow or permission
changes, **minor** for backward-compatible features, **patch** for corrections
and clarifications. For each release update `metadata.version` and the title in
`SKILL.md`, the version in `package.json`, the version and release link in
`README.md`, the ZIP example in `scripts/benchmark.md` and `CURRENT_VERSION`
in `scripts/test_release.py`.
Check the Skills CLI inventory against the release tree, run the offline controls
and add the newest release first here. Don't reuse a version for different releases.

## 5.1.1

- Harden the Pi host gate (`pi/verifier.mjs`, `pi/intent.ts`) and portable guards (`pi/decision.mjs`, `references/adapters/guard.md`): recheck deadlines and cancellation after synchronous callbacks and immediately before caching or store/dispatch calls; retain single-flight `busy` leases until cancelled runners settle; validate static contracts before `observe`; preserve session-scoped pending, uncertain and committed operation records across compaction and `/fi-verify off`/`on` resets; track lost shared `store.put` claims for reconciliation; validate bindings before storing; align JS and Python guard recovery instructions; return zero-run telemetry on disabled checks; deduplicate proof gaps, block contradictory proof telemetry and reject Unicode line separators/C1 controls in discovery.
- Fix four-arm study harness accounting and grading (`scripts/four_child.mjs`, `scripts/workload.mjs`, `scripts/study.mjs`, `scripts/four.mjs`, `scripts/live.mjs`): record unauthorized Arm D `fi_verify dispatch` attempts symmetrically; cap admitted and outer operations before incrementing and prevent post-child stranding; require pre-approval reads and T6 `mirror.json` sync/read; enforce whole-reply answer grammars, abort/completeness consistency, post-reconciliation abort rules, strict CLI/config/schema bounds, interim report naming and settled live-stop handling.
- Harden the 5.1 presentation oracle and maintainer tooling (`scripts/presentation.mjs`, `scripts/presentation_proofs.mjs`, `scripts/validate.mjs`, `scripts/lab.mjs`, `scripts/fabric_intent_version.py`, `docs/acceptance.md`): honor `runs: null` verifier telemetry, enforce running-step/substitute/scope/interruption/verdict/visibility/equivalence/selection rules, add `argv[1]` import guards and re-pinned presentation proof hashes, eliminate `lab.mjs` temp-dir leaks, normalize `..` alias discovery paths and separate current 5.1.1 rollback docs from the 4.0.0 archive.

## 5.1.0

- Add automatic presentation selection, self-sufficient `Plan N` proposals, dynamic Mermaid workflow diagrams, plain-terminal equivalents and priority-grouped findings in `SKILL.md` and `references/presentation.md` (17-file runtime, 22-file Pi package) while preserving strict exact-output contracts and standalone portability.
- Separate execution states from requirement verdicts, distinguish all-required (`AND`) from one-permitted-alternative (`OR`) joins, preserve active `Plan N` on in-scope adaptations while pausing scope expansions, sanitize untrusted labels locally and enforce honest execution-only GDP validation totals.
- Add offline verification controls in `scripts/presentation.mjs` and `scripts/test_presentation.mjs`, checked local GDP-wired presentation laws in `scripts/presentation_proofs.mjs` (17 laws, 7 broken controls), and optional guide pinning in `scripts/fabric_evidence.mjs` without altering host `pi/` code or frozen studies.

## 5.0.0

- Breaking: substantive engineering requires checked local GDP-wired proofs and independent consumer evidence even with interception off. Preserve flexible workflows and non-engineering exemptions.
- Portable guards now require a synchronous current-authority callback. Add an equivalent Python guard and host-bound operation instructions. Block premature input reads and retire evidence on cancelled replacement.
- Expose explicitly visible operations per session and report sanitized solver executions, cache hits, blocked and missing telemetry.
- Separate frozen v1 replay from fi-four/v2: structured plans, strict settlement, consistent answer formats and independent proof statement and input binding verification. No live comparison or billing is implied.

## 4.1.2

- Guard shared `store.get` reads synchronously against revoked authority/coordination and separate pre-claim refusals from post-claim reconciliation `HOLD` diagnostics in `pi/verifier.mjs`.
- Fail closed on malformed `o.replay` values in proof observations and add positive non-engineering and shared-revocation gate controls.
- Enforce adapter-first ordering, task-level obligations without specialized operations, canonical guide-path resolution and fail-closed CLI flag parsing in the guidance examiner and context benchmark.
- Clarify optional-proof and format-gated solver footer wording, parameterize the four-arm resume digest, align runtime/acceptance docs, and add the MIT `LICENSE` to all package layouts.

## 4.1.1

- Match verification to risk. Ordinary repairs and reviews can use direct consumer evidence without a solver or a GDP footer. Keep user, project and opt-in engineering gate proof requirements.
- Reject engineering bindings without a consumer assertion, even with a proof or review. Require live coordination at the final shared submission check.
- Load guides by task and batch independent reads after the adapter. The evaluator no longer requires proof guides for ordinary engineering. Compare delivery modes with `npm run benchmark:context -- --routes`.
- Separate routine `npm test` from `npm run test:release` and the optional `npm run benchmark:context`. Keep the 4.0 measurements and rehearsal frozen.

## 4.0.0

- Breaking acceptance policy: substantive engineering now requires checked local GDP-wired proofs and real consumer evidence. Missing proofs hold acceptance even without Pi. No automatic installs or package-manager policy changes.
- Load guides by operation. Preserve the consent and interruption rules; adapt execution within the grant.
- Add an opt-in, host-bound Pi verifier. Default off; no legacy operation is implicitly gated. Keep conditional shared admission and exact membership checks.
- Add scripted delivery measurements and a separate four-arm offline-first protocol. Prior studies are not comparable or relabeled.

## 3.9.1

- Recheck the shared claim after inspecting evidence. Shared dispatch now requires a host that can check the owner and version atomically at submission (`dispatchIfCurrent`). Without it, hold before claiming. Local dispatch is unchanged.
- Check the complete March report for unexpected and duplicate IDs while accepting either order. Keep the individual boundary checks.
- Correct the standalone package count to 11 files. Test both documented counts against the installer manifests and model claim invalidation in GDP-Wired.

## 3.9.0

- Derive the smallest engineering workflow from the requested behavior, affected consumers and available tools. Load one portable guide for repairs, multi-consumer changes and interrupted work.
- Keep acceptance expectations fixed across repairs. Distinguish a reproduced failure from a broken setup, a skipped assertion or a weaker test. Require a reason and remaining budget before retrying.
- Match results to tested contents, including uncommitted inputs, before reusing them. Keep the existing approval rules, Pi alias and three-way evaluator.
- Add supplemental review cases, offline replay of the packaged March checks in both Fabric profiles, and a GDP-wired model of evidence reuse. No new runtime dependency.

## 3.8.0

- Pin requirements, checks and expected observations before collecting evidence. Choose the verification effort by risk without granting new permissions.
- Use a fixed evaluator in the Pi Fabric adapter. Recheck evidence, authorization and prior effects before a dependent call, including after a shared claim. Keep independent work moving.
- Check the source of required independent reviews. A passing test or an author's own review cannot replace one.
- For authorized Mesh coordination, keep one operation key across retries and restarts. Reconcile uncertain outcomes with the service instead of treating a claim as delivery.
- Add offline evaluator tests in both Fabric profiles, five supplemental review cases and GDP-wired checks for competing claims and invalidation.

## 3.7.0

- When different fixes fail the same check, test their shared assumption before relying on it again.
- Keep worker reports separate. Compare their sources and revisions rather than arrival order, and keep a single owner for exclusive work.
- Distinguish the reasons recorded at the time of a decision from later evidence and inference. Say when the original motive is unknown.
- Add eight regression cases outside the frozen studies, plus offline tools to omit one instruction at a time and check reviewer preferences for position or length.

## 3.6.1

- State who may resume each step in a recovery handoff. Permission to recheck evidence does not authorize a repair.
- Assess the recommended action separately from the verdict in blind reviews of retries, dependencies and revoked permissions. Automated warnings are advisory.
- Test that independent reads start while the index is still pending in both Fabric profiles.

## 3.6.0

- Choose the next step from current evidence. Keep simple checks direct and let independent, authorized work continue when another branch is blocked.
- Check prerequisites before dispatch. A Fabric pipeline can pass a blocked or failed result to the next stage without throwing.
- Compare repair options when the trade-offs matter. Recommend the simplest fix that meets all requirements and identify any remaining risks.
- Preserve valid results across interruptions. Recheck changed inputs and uncertain effects before resuming. Keep checkpoints local unless Mesh coordination is needed and authorized.
- Add six paired regression scenarios outside the frozen studies and exercise the dependency guard under both Fabric profiles.

## 3.5.0

- Clarify a hard-to-compare choice by showing what each option does to the same example.
- When replacing or removing tests, preserve detection of faults that still violate the current requirements.
- Check independent entry points covered by the same rule without widening the scope of authorized edits.
- Add three pairs of regression scenarios for these decisions outside the frozen studies.

## 3.4.0

- Require completed adapter and recovery reads before discovery. Bind each target to a real returned action, a later contract and a single matching attempt.
- Correlate each paired run, examiner report and independently captured host record by a unique run ID. Reject switched measurements and impossible passing call counts.
- Route programmatic `/intent` through Pi's skill expander when enabled. Recover ordinary follow-ups without stripping quoted tags and distinguish text from attachment coverage.
- Clarify interim versus final outcomes, read-only detours and unattended plans. Keep stop and reauthorization rules in the core.

## 3.3.0

- Distinguish automatic reads from user-only Fabric workflows, identify the current session and reconcile nested cancellation by owner and ID.
- Check adapter contents and file identity, attempted operations and exact recovery continuations in the blind examiner. Add regression controls for false passes and false failures.
- Prepare an offline matched comparison against committed 3.1.0. Synthetic controls are not evidence of live model performance.

## 3.2.0

- Use the [Pi Fabric adapter](references/adapters/pi-fabric.md) to discover and call tools on demand. Recover clipped requests by active entry ID before searching; distinguish passive reads from index writes and acknowledgments.
- Require exact Pi worker selection for pinned models. Verify effective effort and terminal results, including after timeouts or cancellation.
- Add blind Fabric benchmark cases and offline controls for both TypeScript profiles. Synthetic controls are not live model results.
- Add `--pi` to the release checker to build and verify a minimal Pi package with `/intent`. The default standalone package stays free of Pi executable resources.

## 3.1.0

- Add `/intent` to Pi’s command menu. The Pi package routes the command to
  `fabric-intent`, not to a separate skill named `intent`. Install with
  `pi install .` from the checkout and run `/reload` in an open session.

## 3.0.0

- Rename the skill to **Fabric Intent**. Install from `asx8678/fi` and select
  `fabric-intent` instead of `intent`. Update saved commands and skill paths;
  the old name is not an alias. The approval and verification rules are unchanged.
- Use `scripts/fabric_intent_version.py` to verify or package the renamed skill.
  The pinned Intent 1.2.0 baseline remains available with `--legacy`.

## 2.4.0

- Group independent questions, ask dependent ones conditionally or after their
  prerequisites are settled, and skip follow-ups that no longer apply.
- Pause repeated fixes that expose more cases of the same failure or cause
  related regressions. Reassess the cause and compare alternatives. Revise
  the plan and renew consent if its scope or assumptions change materially.

## 2.3.0

- Summarize GDP validation in the final report: total runs, CPU and GPU counts,
  what was checked, how, and the results. Count each execution once, exclude
  blocked attempts and cached results, and list mixed or unknown backends
  separately. A task with no runs reports zero when the format permits.

## 2.2.1

- Version-only release. Skill instructions and behavior are unchanged from 2.2.0.

## 2.2.0

- In Pi, check the session’s skills and tools at task start. When Fabric is
  available, consider its extensions, workflows, agents and mesh, and use
  the simplest permitted combination that meets the task.
- Suggest a command for workflows that require explicit invocation instead
  of starting them automatically. Other hosts and approval rules are unchanged.

## 2.1.4

- Keep independent grants separate across revisions and closure. When write
  permission is unknown, ask for it with Plan 1 instead of deferring the shortcut.
- Verify complete Skills CLI installations and recognized Gemini aliases without
  relaxing nine-file packaging, study visibility or legacy checks.
- Remove opening banners from blind copies across blank lines. Preserve original
  reply bytes, parse CRLF consistently and check approval requests by turn.
- Separate substantive evidence failures from host uncertainty, require receipts
  for observed solver execution, and align capture and replay record checks.
  Regenerate study records with this evaluator; don't mix revisions.
- Inspect the TypeScript reader before loading it. Update documentation and
  offline regression controls.

## 2.1.3

- Clarify when the single-use edit exception applies and when it is spent.
  Add independent replay cases for a repeated waiver and a switch from advice.
- Distinguish disposable diagnostic output from writes that need a discovery grant.
- Preserve the recipient's explicit permissions and review timing in handoffs
  without transferring the agent's authority or inventing a checkpoint.

## 2.1.2

- Count required prompt-only formatting in study results. Distinguish fenced
  version examples from activation banners.
- Preserve measured solver overruns when a second timer is missing. Treat zero
  tool calls as evidence that a required solver run did not happen. Accept
  concise laws such as `spent <= cap` without relaxing receipt review.
- Reject duplicate JSON keys in stock laws and check that paid, unshipped
  orders can still be refunded after a reset.
- Validate skill metadata before packaging. Clarify explicit invocation and
  when a local solver is needed. Regenerate assessments with the new evaluator.

## 2.1.1

- Verify fixes against the original failure and a valid control. Check both
  revisions and every requested law. A positive comparison or conflict check
  alone doesn't show that the bug is fixed.
- Use normal npm resolution from the caller and respect discovery limits.
  Check the TypeScript reader's capabilities before claiming source coverage.
- Reject stale solver receipts before review. Require evidence for mandatory
  runs and preserve confirmed failures when other observations are missing.
  Regenerate assessments with the updated evaluator.
- Expand offline checks for incomplete laws, shipping history across restarts,
  duplicate service effects and stale responses.

## 2.1.0

- Check whether local `gdp-wired` can help with each claim, without waiting
  for an explicit request. Use it when useful and permitted, including to
  diagnose bugs and verify fixes. Skip probes for purely visual or wording changes.
- Look beyond PATH and npm: check local and ancestor modules, Bun and pnpm.
  Distinguish missing, blocked and unsupported tools without installing anything.
- Show how to check stale search responses against both completion orders.
  A model proof still needs independent verification in the actual UI.

## 2.0.0

Stable release, replacing 1.2.0. Back up the old directory before installing
the nine-file runtime. The 1.2.0 comparison and rollback source stays pinned.

- Replace mandatory stage order with evidence dependencies and conditional
  guides. Keep the approval boundary, including the single-use exception.
- Remove routine banners and obligatory English result openings and labels.
  Preserve version-only responses, decision meanings and exact user formats.
- Select proof methods by claim; separate optional local verification from
  project dependency policy. Clarify host limits for revocation and retries.
- Install only runtime instructions, guides and host assets. Use a fresh path;
  don't overlay a legacy installation. Retain a pinned 1.2.0 recovery manifest.
- Separate blinded outcome review from checker flags, method compliance and
  style. Recreate assessments. Add offline controls and the A–D study protocol.
- On task replacement revoke affected authority and reconcile outstanding work
  immediately. Preserve independent grants and distinguish a side question.
- Add separate proof and operations rehearsals without changing fixed inputs.
  Report authorized success, incident coverage, procedure and paired outcomes;
  reject stale assessments. Support the pinned archive throughout Git-free runs.

## 1.2.0

- Look for proof opportunities across substantive requests. Attempt trusted
  local gdp-wired verification where applicable and permitted, without requiring
  a project dependency, activating an optional policy or expanding authority.
- Carry laws and controls through design, implementation, review and handoffs.
  Check trigger reachability, preservation, interference, progress and actual
  runtime observations separately from proof of a model.
- Add a formal verification guide, optional local solver checks and supplemental
  proof-discovery trials. Grade recorded attempts separately from correctness.
  The fixed workload is unchanged. Regenerate reviews with the new evaluator.

## 1.1.2

- Clarify live delegated approval, revocation and reconciliation. Keep confirmed
  failures distinct from missing repair permission. Honor exact output schemas
  and distinguish a prompt-only fence from raw text.
- Fix review opening and receipt-ID checks, external edit attribution, negative
  answers, clarification and approval probes. Check alternative plan numbers,
  route unfamiliar questions to review and reject malformed version records.
- Challenge submitted tests on dropped notes and paired invoice assertions for
  the same input. Reject cache-named links during package comparison. Add
  supplemental cases without changing the fixed workload. Regenerate reviews.

## 1.1.1

- Fix two false rejections in the offline evaluator. It no longer treats
  unanswered questions or replies like “All requirements met? No.” as claims
  of success, or mistakes explanatory asides for decision labels.
- Add regression tests for those cases and for explicit contradictions that
  the evaluator must still reject.
- Add an illustrated README covering installation, request routing, approvals
  and verification.

## 1.1.0

- Clarify mixed deliverables, non-interactive planning, existing write access,
  one-use replacements, amendments and separate procedure/outcome decisions.
  No new permission to edit, publish or install.
- Show the title once per invocation, including explicit host selection. A
  version query (also bare `version` after selection) returns just that title
  or `Intent version unknown`. See `SKILL.md` for output exceptions.
- Improve the offline grader's handling of approvals, decision subjects,
  quotations, version evidence and Markdown. Add before-only `replay`,
  deterministic LF fixtures, stronger mutation checks and timeout cleanup.
  Use full option names. See `scripts/benchmark.md` for runtime requirements,
  isolation and review limits. Recreate reviews after upgrading the evaluator.
- The package checker also recognizes the Antigravity installation when the
  default is absent. Use `--installed DIR` to select a specific copy. It does
  not determine what a running agent loaded.

## 1.0.0

First versioned release. Previous revisions, including `2e52d28`, are unversioned.

- Report the loaded version on activation and on request. In Pi, run `/reload`
  after updating, then `/skill:intent version`. Hosts that route `/intent` can
  also use `/intent version`. No extra text in constrained responses.
- Compare the repository with `~/.agents/skills/intent` using
  `python3 -B scripts/intent_version.py` from the checkout. Use `--installed DIR`
  for another installation. This compares package files, not a running session.
- Clarify explicit self-invocation, direct-edit permissions, approval lifetime,
  delegation, review timing, required checks and when to report decisions.
- Automate supplemental fixtures and extend routing and authorization coverage.
