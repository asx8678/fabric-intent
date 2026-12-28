# Evaluating 7.0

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

## Compare with Pi Fabric

Test whether 7.0 catches meaningful errors beyond a good one-sentence prompt. Freeze the tasks, versions, model, effort, order, resource limits and scoring before looking at results.

| Arm | Same task and solo instructions in every arm |
|---|---|
| A | Pi Fabric on its own. |
| Q | Pi Fabric plus the sentence below. |
| V | Pi Fabric with the 7.0 command prefix and no extra sentence. |

> Before finishing, check the requested behavior and what must stay unchanged against an independent example that could expose a plausible wrong solution, and report any remaining uncertainty.

Use eight unseen tasks for an initial 24 sessions. Rotate arm order, start each run in an isolated home and copy of the same baseline, and keep required project gates identical. Confirm the actual expanded command in V and absence of Intent in A and Q. Use the same local solver availability, time and cost limits. Do not expose earlier solutions or hidden checks. When reusing an existing benchmark's fixtures, keep this study and its results separate.

Grade anonymous final revisions against the same hidden checks for correctness and preserved behavior. Count timeouts as failures and report invalid setups separately. Record unsupported claims, wall time, tokens, cost and proof use. Compare paired wins, ties and losses by task. Credit prevention only when a recorded check influenced the change and the same example fails on the earlier revision and passes on the final one.

Prefer the simpler option on ties. Repeat a promising result on fresh tasks. A small pilot cannot establish general superiority or identify which component affected earlier results.
