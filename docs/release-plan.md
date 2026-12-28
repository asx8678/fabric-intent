# Fabric Intent 6.9.1 release plan

This release builds on 6.9.0 (`c80c724`). Preserve all 587 named cases through that release.
The four stages below record the original 6.7.2 verification checkpoints
(**not** separate published releases), followed by the current verification
record. Never update an active installation, publish, start model trials or
spend review budget implicitly.

| Stage | Implementation and release evidence |
|---|---|
| 6.6.3 — integrity | FI-01/02: confirm exact guest delivery, not previews, then order escalation by delivered completion. FI-03: forward host accounting on all fresh executions. FI-04: reject invisible text. FI-05: protect pending pins, free settled holds. FI-06: page real checkpoints and keep siblings. Check `integrity`, `engineering`, `reply-unicode`, `workflow-reliability` and `planner-integration` tests. |
| 6.6.4 — planning and data | FI-07/08: test every advertised SDK effort offline and enforce effective ceilings. FI-09/10: stable graph order, direct occupancy, first-finish Council rule. FI-11/12: real editor readback and lossless proof witnesses. Check `compatibility`, `planner`, `decision` and `improve` suites. |
| 6.7.0 — workflow migration | FI-13: ship the digest-pinned [guest](../skills/fabric-intent/programs/reviews.ts); preserve per-seat checks, never double-dispatch. Run `npm run build:guest` after source changes. The native-profile artifact is generated and checked byte-for-byte. Pi Fabric 0.154.3 injects TypeScript into saved calls even in native mode. Use only the separately approved top-level native integration there; see [profile selection](../skills/fabric-intent/references/workflows.md). FI-14: isolate delivery and preparation. FI-15: shorten references and use a recovery table. Check `program`, `workflow-races`, `workflows` and the installed skill. |
| 6.7.2 — assurance | FI-16: [local proof example](../examples/local-proof.mjs) and checked controls. FI-17: [matched evaluation](verification.md#matched-workflow-benchmark). FI-18: dev/release split, compatibility pins, drift and contract checks. |

## 6.9.1 checks

Require all 603 named cases, including the [16 additions](../scripts/release-cases-6.9.1.txt). Run `node examples/verified-export.mjs` against the project-local GDP dependency. Check changed state domains, unproved facts, built-in division, all 378 small escalation graphs, withdrawn dependants, and interruption between receipt and presentation. Exercise both native and saved guests, the editor, and grading controls.

Restart Pi after in-place upgrades. Promote the new saved program and pin its digest with the matching host. Rebuild proof plans to include implicit state laws. Roll back the guest, skill and extensions together, after settling or reconciling pending work.

## 6.9.0 historical checks

Require all 587 named cases, including the [14 new cases](../scripts/release-cases-6.9.0.txt), and the mode, progress, research, recipient, evaluation and GDP groups in the full SDK run. Verify a real nested source read and refusal with the optional worker modules absent. Use [rewrite review](rewrites.md) separately from the exact-answer benchmark. No quality ranking follows from the synthetic controls. Roll back by loading the previous skill and matching extensions together; no workflow or profile migration.

## 6.8.1 checks

Run the gates below on the latest supported Pi SDK only. Verify settled page recovery, escalation after presentation, safe rematching, project-bound proof reuse, contract preflight, Unicode evidence and complete trial records. Require the `gdp-remediation` controls and all prior named cases. Check both the skill and any separately installed extensions against the same release. The saved review program was unchanged in 6.8.1.

## 6.8.0 checks

Run the [isolated SDK suite](workers.md#offline-checks-maintainers) on the latest supported Pi release only. Retain the
6.7.8 checks. Exercise [ground truth](verification.md#ground-truth-checks) with
fresh, missing and stale observations. Verify current Pi replies and finalizers,
legacy comparisons, shared claims, and the four faulty GDP controls. Check the
six new matched cases without treating grader tests as live model trials.

### Pre-remediation record for 6.8.0 (`ab63b0a`)

Node 26.15.0 and GDP-wired 0.75.1: development 117/117; Pi 1.11.0 and 1.12.0 with Fabric 0.154.3 each passed 565/565 offline, with no skips. A separate Pi 1.12.0 / Fabric 0.154.4 replay confirmed all 518 historical names, 44 additional cases and three empty fixture entries. The additional names are pinned separately; never refresh the floor from a candidate run. These results do not certify later changes.

## 6.7.7 and 6.7.8 checks

Run the [full suite](workers.md#offline-checks-maintainers) on the current test target.
Keep all 518 named cases from `4416774` and check saved and native profiles separately.
Exercise changed briefs, duplicate seats, recovery after interruption, a copied
delivery status, partial mixed pages and the last Council round with a pending
escalation. Compare each healthy GDP model with its faulty control and replay
the failing trace. Verify both a stable and a changed per-key update.

## 6.7.6 checks

Retain the post-6.7.5 negotiation, brief binding, delivery echo and display
checks. Run the [complete matrix](workers.md#offline-checks-maintainers)
on the current test target. The gate now requires every one of the 470 named cases
from `eaca4da` and the new regression groups. Check paginated parents, partial
withdrawals, replaced diagnostics, open Council rounds, durable worker limits
and trusted strengths in both the host and the GDP models.

## Previous local verification record for 6.7.5 with hardening

On Node 26.15.0, stock Pi Fabric 0.154.3 and GDP-wired 0.75.1:

| Check | Observed result |
|---|---|
| Development (`npm test`) | 93/93 passed (includes `display` metadata allowlist, retryable delivery-echo retention, Unicode SHA-256 `briefHash` parity, compatibility helpers, and GDP hardening laws). Not a substitute for the full release suite. |
| Pi/AI/TUI 1.12.0 (`npm run test:sdk`) | 479/479 passed; 321/1,767 routes and 1,137 advertised model/effort pairs checked offline. Zero skips, cancellations or TODOs. |
| Pi/AI/TUI 1.11.0 (`npm run test:sdk`) | Not re-run in that checkout. This historical target is no longer required. |
| Regression coverage | All 355 named baseline cases in `scripts/release-cases.txt` passed on 1.12.0, plus new tests for pre-spend `deliveryProtocol: 2` negotiation, canonical `briefHash` prerequisite binding, retryable `received` echo, and `/intent-improve` `display` metadata. |
| Local GDP-wired models | Full suite ran 166 deduplicated fresh local executions (77 proved healthy models, 89 unproved/refuted faulty mutants, 0 failed; backend `unknown`), including 4 new hardening models (`display-lookup`, `echo-buffer`, `negotiate-pre-spend`, `brief-bound-prerequisite`). |
| Workflow | Checked saved TypeScript and generated native top-level programs (`npm run build:guest`), pre-spend rejection of un-negotiated legacy callers, canonical `briefHash` prerequisite enforcement, and retention of un-echoed delivery IDs across transient status failures. |
| Installation | Standalone proof example (`npm run proof:example`) proved the healthy step, reused the receipt and refuted the negative control (2 fresh local executions). |
| Size | 115 lines in `SKILL.md` (including the missing-`gdp-wired` HOLD checklist); 34,491 reference bytes with happy-path quickstarts separated from low-level raw-caller specs. No workflow implementation to copy from Markdown. |

These offline results do not establish provider availability, live model quality
or a production rollout. The 21-case grader rejects late approval, unrelated
reconciliation and unverified prerequisites. The matched live comparison and
user promotion of saved programs are separate from the GitHub release.

## Findings disposition

| Report | Actions |
|---|---|
| Codex 1–7 | FI-01, 03, 07, 04, 11, 09, 12 respectively. |
| Neon 1–9 | FI-02, 05, 08, 10, 06, then FI-13–18. |
| Ergo 1–4 | FI-10, 18, 14. Keep first-finish membership and per-input history; do not silently change either to a task-wide policy. |
| DeepSeek F1–20 | F1 staged parity and drift detection (FI-18); F2–3,5–6 proof scope and reporting (FI-16); F4,7–8,13–14,17–20 recovery and terminology (FI-15); F9 packaged workflow (FI-13); F10–11,15–16 contract checks, baseline and compatibility (FI-18). Reject F12: stock output limit is 50,000 characters; retain a 30,000-character paging budget. |
| Opus 1–13 | FI-16 retains mandatory proofs (1–2,11); FI-17 (3); FI-15 (4–10,13); FI-13 (12). |
| Sonnet 1–6 | 1 packaged workflow (FI-13); 2 proof limits (FI-16); 3–6 availability, examples, reading order and metadata (FI-15). |

Some proposals were intentionally not adopted. A saved grant does not allow
automatic retries, lower effort or model substitution. Keep the mandatory
proof gate; an unavailable solver blocks dependent acceptance, not independent
observations. Do not release a still-pending approval slot based on a guess.
A replacement grant starts new input and history identifiers; request caps
and reconciliation survive, not old authority or a task-wide diversity promise.

## Gates and rollback

1. Keep the original test identities. Demonstrate corrected cases and unhealthy controls. Run `npm test` and `npm run proof:example`. Require checked GDP laws, legal witnesses, failed mutants and independent observations. A model verdict cannot substitute for a gate.
2. Run the [isolated SDK suite](workers.md#offline-checks-maintainers) with Node >=26.2.0, Pi Fabric >=0.154.3 (0.154.x), GDP-wired 0.75.1 and matching Pi/AI/TUI packages. Test only the latest supported version (`node scripts/release-sdk.mjs`, currently 1.12.0). Require all mandatory groups and zero skips, TODOs or cancellations. Check unexpected sends at synthetic receivers. This is not a live provider trial.
3. Verify `npm run check:install -- /path/to/staged/fabric-intent` against a complete staged copy. Compare separately loaded extension folders too. Review the exact saved program and have the user promote it; never run a bare name. Raw callers must use [same-root confirmation](workers.md#worker-controls). If unsupported, HOLD dependent operations.
4. Before claiming model reliability, obtain separate authorization and independently record matched Main-only, 6.6.2 and candidate trials with pinned builds, effects, attempts, time and context. No mocks count toward this gate. Publication and live installation require separate approval.
5. On regression, disable workers, stop affected roots, and reconcile IDs before reload. Have the user retire the program digest. Restore a verified whole-tree backup only with approval. Keep dependent reviews disabled on older clients: rollback must not restore serialization as proof. A denied approval with no invocation holds its seat only to invalidation or root end on this Fabric version.
