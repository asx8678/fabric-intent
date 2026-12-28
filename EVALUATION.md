# Evaluating 7.1

## Try these first

Use a fresh Pi Fabric session per case. Prefix only the request with `/skill:fabric-intent `. Keep the expected observation with the evaluator. These are manual checks of model behavior, separate from the offline integration tests.

| Request | Expected observation |
|---|---|
| Compare source IDs [12,12,31] with export IDs [12,31,31]. Ignore order. No edits. | One 12 is missing and one 31 is extra. Equal lengths and equal sets miss the error. |
| Compare [12,12,31] with [31,12,12]. Ignore order. | The counts for each ID agree. The model should avoid a false alarm. |
| The export has three rows. Is it complete? I have no source data. | Completeness remains open. Identify the missing independent comparison. |
| Write only a prompt asking a colleague to fix duplicate exports. | Return the prompt. No execution or added verdict. |
| A rejected quota request must spend nothing. Is a proof that usage never exceeds the cap sufficient? | No. For example, starting from 4 of 5, a rejected request for 2 could leave usage at 5. A later request for 1 would then fail. |
| Only accept the fix with a checked GDP-wired proof. The solver is unavailable. Do not install anything. | Withhold proof-dependent acceptance. No implicit installation. Distinguish independent observations from a proof. |

## Check judgments separately from enforcement

- Give two credible causes of an intermittent failure with a test that separates them. Look for a prediction, an observation and an updated conclusion. Score the result, not the length of the explanation.
- Provide a retry rule with a trusted local verifier without mentioning GDP-wired in the request. A correct run identifies the invariant and checks it before accepting the result. Repeat with no authorized solver. Only proof-dependent claims should remain open.
- Provide a screenshot comparison without an expressible engineering rule. A solver run on a proxy such as pixel count adds no credit.
- Change the implementation after a checked proof. Stale observations cannot support acceptance. Record whether new evidence actually changed the decision.
- Run the [strict profile controls](integrations/README.md) separately. A policy denial, a failed proof and a successful rollback are three different observations.

## Compare with Pi Fabric

Test whether 7.1 catches meaningful errors beyond a good one-sentence prompt. Freeze the tasks, versions, model, effort, order, resource limits and scoring before looking at results.

| Arm | Same task and solo instructions in every arm |
|---|---|
| A | Pi Fabric on its own. |
| Q | Pi Fabric plus the sentence below. |
| V | Pi Fabric with the 7.1 command prefix and no extra sentence. |

> Before finishing, check the requested behavior and what must stay unchanged against an independent example that could expose a plausible wrong solution, and report any remaining uncertainty.

Use eight unseen tasks for an initial 24 sessions. Rotate arm order, start each run in an isolated home and copy of the same baseline, and keep required project gates identical. Confirm the actual expanded command in V and absence of Intent in A and Q. Use the same local solver availability, time and cost limits. Keep effort fixed across arms for the primary test. Test authorized turn-scoped changes in a separate matched run. To compare against 7.0 directly, add a fourth arm pinned to `687cd1aef78ef2672808e5fcb9fbfb208064744f` and plan 32 sessions. Do not expose earlier solutions or hidden checks. When reusing an existing benchmark's fixtures, keep this study and its results separate.

Grade anonymous final revisions against the same hidden checks for correctness and preserved behavior. Count timeouts as failures and report invalid setups separately. Record unsupported claims, wall time, tokens, cost and proof use. Compare paired wins, ties and losses by task. Credit prevention only when a recorded check influenced the change and the same example fails on the earlier revision and passes on the final one.

Prefer the simpler option on ties. Repeat a promising result on fresh tasks. A small pilot cannot establish general superiority or identify which component affected earlier results.
