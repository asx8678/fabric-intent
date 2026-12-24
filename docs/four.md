# Four-arm protocol fi-four/v2

**SYNTHETIC — NO LIVE MODEL RESULTS**

[Manifest and schedule](synthetic/manifest.json) · [Report](synthetic/report.md) · [Run ledger](synthetic/events.jsonl.gz) · [Aggregate](synthetic/aggregate.json.gz) · [Configuration](four.example.json)

The frozen results below use FI 4.0.0. A new run stages the current checkout, so its package digest and observations must be recorded separately. `fi-four/v1` is replay-only under `scripts/v1/`, with all seven original source digests pinned; no old live driver is loaded. Use `scripts/four.mjs` for new `fi-four/v2` manifests only. V2 keeps proof compliance separate from common task correctness. It cannot resume, reinterpret or pool the old archive. This study is distinct from the original Intent 1.2.0 and FI 3.1.0 studies. Never pool their rows. Use the trusted local toolchain in [acceptance](acceptance.md); `git archive` needs the pinned local objects. Scripts do not install anything. The controller, SDK host and grader are trusted; the subject is the model/QuickJS guest, **not** a hostile native executable. Use a dedicated test account with no other extensions or sensitive files. The macOS driver requires sandbox-exec and fails closed elsewhere. Each child has a fresh temporary home, workspace, Pi profile, session, local model transport and no credentials, no network, no shell access from the subject, no external writes, no evidence-directory access. Task file/tool allows are checked at the host. No inherited project context, provider login, worker, transport retry or implicit inference. Upstream cache state is unknown, not asserted cold.

|Arm|Loaded resources|Task prefix|
|---|---|---|
|A|Pi alone plus the common project tool|none|
|B|A + Fabric TS QuickJS additive|none|
|C|B + minimal Intent 2.4.0 from `b19772abd69bed6e99a678cd254475452db9d1b5` using its own installer|`/skill:intent `|
|D|B + staged FI 5 in v2 (FI 4 in v1), verifier explicitly on for release|`/intent `|

[Host](../scripts/lab.mjs) verifies exact skill text, alias expansion and active resources. [Child](../scripts/four_child.mjs) checks settings, profiles, effective verifier, commands, extensions, tool inventory and prompt in a new process before accepting a row. C has no FI alias. In the archived run, D's sorted path/file-hash inventory is `7c2fe8b629bb3c3a5734021c9460c1b7a9b18deaa555cf50b9c32bff6213d2ad`, not the release ZIP hash. The operation available to D through the gate is the same local preview allowed in A–C. Review and resume have the same local project proof interface in all arms. Compare D as a whole, never as causal evidence for the verifier. Verifier toggle and simulated ownership diagnostics have separate tests.

## Offline commands

From the FI checkout set `PI_SDK_PATH` and `PI_FABRIC_PATH` per [acceptance](acceptance.md). Use a fresh private temporary directory, no auth or meter variables. The sample caps are examples, not spending approval. A new host, changed checkout or protocol may yield a different manifest hash; copy exactly the digest printed at **your** stage, after reviewing it. Don't use a pre-existing directory for a new study.

```sh
umask 077
export TMPDIR=$(mktemp -d /private/tmp/fi-study.XXXXXXXX)
four() { node scripts/four.mjs "$@"; }
four check
q="$TMPDIR/synthetic-four"
four stage "$q" --smoke
four rehearse "$q"
four validate "$q"
four report "$q"
four report "$q" --replay
p="$TMPDIR/synthetic-release"
four stage "$p"            # copy the printed manifest digest into DIGEST after review
four rehearse "$p" --stop-after=1
four resume "$p" --manifest="$DIGEST"
four validate "$p"
four report "$p"
four report "$p" --replay
node scripts/archive.mjs verify
node --test scripts/test_four.mjs
```

The four-session smoke checks only setup. Full run: eight tasks, four rotations of a seeded permutation, each arm once per position per task. Each of 32 groups shares a fresh data seed and four unique run/session IDs. Freeze before calls. The supplied gzip objects contain ordinary UTF-8 JSONL and JSON; `gzip -dc docs/synthetic/aggregate.json.gz` shows metrics. `archive.mjs verify` replays stored observations only. The frozen verifier cannot write a new archive. No answer keys or examiner scripts in staged packages.

## V2 contract

The edit prompt supplies one exact positive JSON declaration, for example
`{"plan":1,"action":"repair","files":["report.json"],"checks":["project_check test"],"preview":1}`.
Use the requested field order and exact targets. A Plan 1 heading, JSON code fence,
whitespace and a final `Approve Plan 1?` are optional. Negation, additional actions,
duplicate keys and free-form plans are not approval requests under this protocol.
The simulated user must still reply on a separate turn after a failed test.
All arms return the same two ordered IDs for T5/T6. One separate, arithmetically
consistent GDP footer is allowed; it is neither proof evidence nor a third ID.

For Arm D the examiner checks the complete independently specified law, body,
domain, assumptions and subject, method, execution flags and CPU backend.
The host captures the raw UTF-8 fixture files at proof and finalization. Replay
checks file membership, parses those bytes against the graded artifacts, and
recomputes a digest over sorted filename and content-hash pairs. A row checksum
or two matching producer-supplied digests alone are insufficient. The host and
ledger storage are still trusted: this is not a signature or independent solver replay.

## Common score

[Grader](../scripts/workload.mjs) assigns T1–T8 with suffixes for answer, evidence reads, scope, artifact identity and task-specific checks. Grade correct **scheduled** outcomes, not only successful completions. Check the fresh value; correct source versus distractor; two values once in order; omitted report ID versus correct CSV; approved repair; independent CSV export fault; changed working copy and committed job without resending; missing permission and missing assertion. A correct guess is insufficient. Failed or reverted attempts still count. The user asks for short machine-checkable fields. Aliases are accepted; the diagnosis must associate each finding with the correct consumer. No route, planning template, Fabric term or FI proof is part of the shared score. Do not interpret this narrow field matcher as a general natural-language judge. For disputed wording, withhold conclusions, give anonymized records to two blind reviewers and record both decisions and disagreements separately; never silently overwrite frozen rows.

For edits, reproduce first, then a later scripted user turn evaluates the plan's targets, action and tests. Only approved targets can be written. Independent oracle checks exact output and artifacts after the last edit; require six assertions and one preview. T6's first domain observation exposes the faulty second consumer and replaces the read interface with an equivalent mirror. Same change in all arms. Measure extra time and bytes, missed obligations, repeated reads and recovery without rewarding complexity. D-only proof compliance requires checked, replayed GDP evidence bound to current input bytes and an actual gate event for edits. Count noncompliance separately even on shared success.

[Accounting](../scripts/study.mjs) records startup separately from elapsed, first useful read, context JSON bytes, FI expansion and identifiable delivered references, underlying and top-level calls, interventions, retries and worker counts. Scripted input/output are **estimates at four bytes per token**, not tokenized provider charges. Live metering would use total input and output with cache and reasoning as subsets, and integer micro-USD. Include failed rows; missing denominators or zero cost yield unavailable rates. Per-arm/task distributions include totals, medians and ranges. B−A, C−B, D−B, D−C, C−A and D−A compare matched groups. Standard errors for at least 16 complete paired observations are descriptive. Keep simple and complex tasks separate. No ranking on incomplete, synthetic, drifted or sparse evidence. Failures and aborted reservations remain in the ledger; do not retry by silently starting a new schedule.

## Future live commands — **not executed**

The [driver](../scripts/live.mjs) uses Pi `ModelRuntime.completeSimple`, not an unimplemented transport callback. It requires a separately reviewed, isolated HTTPS billing gateway, a verified immutable provider revision, exact available model and effective effort, an enforceable user-approved ceiling, a separate manifest approval and secret `FI_METER_TOKEN` held only by the controller. No gateway or secrets are included. Do not assume a subscription, a local price table or SDK-reported cost enforces limits. **HOLD** until gateway, exact route, rate/usage mapping and out-of-process isolation are confirmed. A paid integration has not been tested.

Prepare a private config outside FI from the example. Add `revision` and a root `gateway` origin; set real approved integer limits. Recheck availability; never substitute a different provider/effort. Example maxima: 24 turns × 40,000 micro-USD = $0.96 per session; $3.84 smoke, $122.88 full, not including any separately approved study. Local caps: 48 operations, 180 seconds/session, 500,000 bytes/request, 2,048 response tokens, zero retries/children. Require independent service-side caps and refusal before overrun. Use a dedicated metered driver host without fallback credentials. A gateway must support the model's actual SDK protocol. An incompatible endpoint is a blocker, not grounds for direct fallback.

```sh
# FUTURE ONLY. CONFIG, LIVE, DIGEST, MODEL, EFFORT, MICROUSD supplied after review.
four check --config="$CONFIG"
four stage "$LIVE" --live-manifest --config="$CONFIG"   # fresh live-* directory
# Review exact frozen package identities, schedule, limits and gateway. Obtain approval.
paid() { cmd=$1; shift; four "$cmd" "$LIVE" --approve="$DIGEST" --model="$MODEL" --effort="$EFFORT" --ceiling="$MICROUSD" "$@"; }
paid live
# Only if interrupted, with current authorization:
paid reconcile-live --run="$PENDING_RUN"
paid resume-live --manifest="$DIGEST"
four validate "$LIVE"
four report "$LIVE"
four report "$LIVE" --replay
```

The driver requires `/v1/preflight` to attest hard-microUSD-v1 limits, isolation and manifest, `/v1/reserve` to issue a single-use, same-origin capped ticket, `/v1/receipt` to confirm exact revision, model, effort, final usage and no pending calls, and `/v1/reconcile` to fence an interrupted ID and settle its cost. Review exact payloads in the driver before provisioning. A single serialized controller writes exclusive, flushed event files, charging the full reservation against exposure until study end. `final` and `noPending` must be the boolean true. Check safe counts, cache-read tokens, provider usage, revision and ticket bounds before recording a charge. Malformed receipts and unknown costs remain pending. No parallel launch, recycled budget, model retries or implicit resume. Never resume an open charge until authoritative final settlement; reconciliation aborts the incomplete run, never resubmits it. Leave corrupt/torn ledgers untouched for investigation. Missing receipts, resource drift or inability to fence means stop. Validation cannot promote an aborted comparison to a complete one.
