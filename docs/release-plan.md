# Fabric Intent 6.7.2 release plan

Base: `1c00530` (6.6.2). One release, four ordered stages. These are
verification checkpoints, **not** published releases. Never update an active
installation, publish, start model trials or spend review budget implicitly.

| Stage | Implementation and release evidence |
|---|---|
| 6.6.3 — integrity | FI-01/02: confirm exact guest delivery, not previews, then order escalation by delivered completion. FI-03: forward host accounting on all fresh executions. FI-04: reject invisible text. FI-05: protect pending pins, free settled holds. FI-06: page real checkpoints and keep siblings. Check `integrity`, `engineering`, `reply-unicode`, `workflow-reliability` and `planner-integration` tests. |
| 6.6.4 — planning and data | FI-07/08: test every advertised SDK effort offline and enforce effective ceilings. FI-09/10: stable graph order, direct occupancy, first-finish Council rule. FI-11/12: real editor readback and lossless proof witnesses. Check `compatibility`, `planner`, `decision` and `improve` suites. |
| 6.7.0 — workflow migration | FI-13: ship the digest-pinned [guest](../skills/fabric-intent/programs/reviews.ts); preserve per-seat checks, never double-dispatch. Run `npm run build:guest` after source changes. The native-profile artifact is generated and checked byte-for-byte. Pi Fabric 0.154.3 injects TypeScript into saved calls even in native mode. Use only the separately approved top-level native integration there; see [profile selection](../skills/fabric-intent/references/workflows.md). FI-14: isolate delivery and preparation. FI-15: shorten references and use a recovery table. Check `program`, `workflow-races`, `workflows` and the installed skill. |
| 6.7.2 — assurance | FI-16: [local proof example](../examples/local-proof.mjs) and checked controls. FI-17: [matched evaluation](verification.md#matched-workflow-benchmark). FI-18: dev/release split, compatibility pins, drift and contract checks. |

## Local verification record

On Node 26.15.0, stock Pi Fabric 0.154.3 and GDP-wired 0.75.1:

| Check | Observed result |
|---|---|
| Development (`npm test`) | 77/77 passed. This is not the full release suite. |
| Pi/AI/TUI 1.11.0 | 344/344 passed; 1,145 advertised model/effort pairs checked offline. |
| Pi/AI/TUI 1.12.0 | 344/344 passed; 1,137 advertised model/effort pairs checked offline. |
| Regression coverage | Same 344 test names on both hosts, including all 314 original names. No skips, cancellations or TODOs. Ten initial failure cases reproduced before the repairs. |
| Release integrity models | Each full run proved 13 healthy models and refuted 13 faulty variants. Legal traces and real consumer tests check different parts of the claim. These are not totals for the broader suites. |
| Workflow | Checked a saved additive program, refusal of unpromoted execution when required, and the native top-level body. A legacy caller that merely serializes a reply cannot authorize a dependent call. |
| Installation | A complete staged skill matched the checkout byte-for-byte. Its standalone proof example proved the healthy step, reused the receipt and refuted the negative control. |
| Size | 109 lines in `SKILL.md`; 29,722 reference bytes, down from 56,602. No workflow implementation to copy from Markdown. |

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
2. Run the [isolated matrix](workers.md#offline-checks-maintainers) with Node 26.x, Pi Fabric 0.154.3, GDP-wired 0.75.1 and matching Pi/AI/TUI 1.11.0 **and** 1.12.0. Require all mandatory groups and zero skips, TODOs or cancellations. Check unexpected sends at synthetic receivers. This is not a live provider trial.
3. Verify `npm run check:install -- /path/to/staged/fabric-intent` against a complete staged copy. Compare separately loaded extension folders too. Review the exact saved program and have the user promote it; never run a bare name. Raw callers must use [same-root confirmation](workers.md#recovering-a-failed-review). If unsupported, HOLD dependent operations.
4. Before claiming model reliability, obtain separate authorization and independently record matched Main-only, 6.6.2 and candidate trials with pinned builds, effects, attempts, time and context. No mocks count toward this gate. Publication and live installation require separate approval.
5. On regression, disable workers, stop affected roots, and reconcile IDs before reload. Have the user retire the program digest. Restore a verified whole-tree backup only with approval. Keep dependent reviews disabled on older clients: rollback must not restore serialization as proof. A denied approval with no invocation holds its seat only to invalidation or root end on this Fabric version.
