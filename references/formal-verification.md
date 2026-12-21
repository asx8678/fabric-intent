# Formal verification with gdp-wired

Start with the requirement, not a tool call. Use this guide for a material
claim about a rule, not for every line of code. A user need not say “prove”
or have gdp-wired in their project. Read the relevant sections only.

## Find the claim

For each independent requirement, ask what a single violation would look
like. Define the starting and loaded states, inputs, transition, observations
and domain. Derive the law from the contract, not from the implementation.
Group laws about one model; prioritize consequential and uncertain ones.

- **For every input:** a classification is exact, rounding stays within a
  bound, or a missing value differs from explicit zero. Include boundaries.
- **Always:** nobody exceeds a quota, loses a credit, or starts work on a
  revoked grant. Include refusals, retries, clocks, races and restarts.
- **On this event:** an eligible request succeeds, a debit changes the right
  balance, a refund follows a payment. Check both directions of an “iff”.
- **Eventually:** a queued job runs. Separate this from “never twice”. What
  must the scheduler or network do? Can the job wait forever?
- **Across runs:** tenant B cannot influence A, a refactor preserves results,
  or an upgrade carries old balances forward. Compare actual observables.

A proof can address a rule *inside* a broader task. Prove an eviction bound
if useful; still measure memory. Don't formalize subjective preferences,
purely visual quality, historical incidents or observed latency. If a claim
is already settled for this revision and scope, don't repeat work for show.

## Choose an authorized route

Try the strongest applicable route below. Use existing evidence and verified
local capabilities. **Actually attempt the check** when it fits and is
permitted. Before a change plan only use safe read-only checks, such as a
bounded in-memory model. No-tool means no probes. For handoffs transfer the
law, method, failure example, limits and fallback; don't do the recipient's job.

1. **Project-native.** Inspect the active rule, callers, existing proofs and
   commands before execution. Reuse trusted TypeScript/JS `rule`, `fun`,
   `chart`, `relationalRule`, XState or Effect bindings, or Rust `gdp_rule!`,
   `gdp_fun!`, `gdp_chart!` and `prove_rule` when supported. Verify that the
   right target, laws, configuration and inputs are actually selected. A
   build can execute hooks or fetch dependencies. Skip unsafe commands.
2. **Trusted source.** Prefer checking the real decision over duplicating it.
   For a supported reader and existing stated laws, an example is
   `gdp-wired check path/to/file --json` using a verified installed executable.
   Inspect its help, project configuration, toolchain and effects first.
   Readers cover subsets of TS/JS, Python, Go, Ruby, Elixir, Java, Kotlin,
   Swift, Rust, C/C++ and Solidity; check the resolved version's actual support.
   Source checks may execute code, including imports and differential replay.
   A configured workspace or temporary directory is not isolation. Require
   trusted inputs, execution rights and appropriate external containment.
   Match the expected entries and **nonempty stated laws** to per-law results.
   Proposals, skipped functions, unsupported syntax, a zero exit or a successful
   replay alone are not proof. Separate detected violations from unread laws.
3. **Data-only local consultation.** Use a trusted, already available
   `gdp-wired-agent-consult` tool or `createConsultation()` from
   `gdp-wired/agent-consult`. Inspect the actual tool schemas. Supply data,
   not arbitrary project code. No new server registration is required for
   the library. The adapter may start a local solver subprocess. Its optional
   workspace `check` is **not** data-only; apply the source rules above.
4. **Isolated model.** For richer rules, use a trusted local SDK in memory
   apart from project code. Model another language only if its semantics fit.
   Account for signedness, integer widths, overflow, decimal rounding, missing
   values, aliasing, storage and interleavings. Natural subtraction saturates
   at zero; never use it silently for signed credit. Use exact arithmetic or
   fixed-width semantics as required. State what the abstraction leaves out.
5. **Fallback.** If the tool is unavailable, incompatible, prohibited or a poor
   fit, try induction, exhaustive enumeration of a complete finite domain,
   another permitted verifier or independent counterexamples. Otherwise use
   tests and state what they don't settle. A required tool run is a separate
   condition from the behavior it was to establish.

Check capability, not just a version number. A missing command on `PATH`
doesn't rule out a configured adapter or library. Check permitted host tools
and local module resolution from the actual caller; verify the resolved path
and trust before loading a module. For example, a TS reader may
need `createSourceFile` and `ScriptTarget` even when a `typescript` package
resolves. Check a harmless known input in the reader's own context if safe.
An unavailable reader doesn't invalidate an independent model check. Don't
install, upgrade, run auto-fetching launchers, edit law comments, configure
roots, upload code or invoke an external model by implication. Keep the
[dependency policy](policies/gdp-wired.md) inactive unless explicitly selected.

## Make a bounded attempt

Set a wall-clock limit as well as solver work, search depth and call limits
within the task budget. Start with the smallest decisive query. Record what
ran and its revision. Stop on revocation or exhaustion; cancel and reconcile
pending work. For the local consultation library use an abort signal and
await `session.close()` in `finally`. Don't assume a transport cancellation
stopped computation. Don't retry without a new discriminating premise.

Example: “total spend cannot exceed a fixed cap” over nonnegative exact
integers. Here are `prove` arguments for the data-only adapter. Substitute
the actual contract; this example is not evidence about the user's code.

```json
{
  "subject": {
    "unit": "budget",
    "rule": {
      "name": "cumulative cap", "params": ["cap"], "inputs": ["cost"],
      "state": {"spent": {"op": "const", "value": 0}},
      "step": {"state": {"spent": {
        "op": "min", "a": {"op": "var", "name": "cap"},
        "b": {"op": "add", "a": {"op": "var", "name": "spent"}, "b": {"op": "var", "name": "cost"}}
      }}}
    }
  },
  "laws": [{"name": "total stays within cap", "holds": {
    "op": "<=", "a": {"op": "var", "name": "spent"}, "b": {"op": "var", "name": "cap"}
  }}],
  "budget": {"work": 500000, "apiCalls": 24, "depth": 3, "bound": 2, "candidates": 64}
}
```

Pass the object as `args` to the adapter's `prove` tool. Equivalently, in a
trusted local JS context with subprocess permission and a 15-second allowance:

```js
import {createConsultation} from 'gdp-wired/agent-consult'
const session = createConsultation() // no workspace roots
try {
  const receipt = await session.call('prove', args, {signal: AbortSignal.timeout(15000)})
  console.log(receipt) // inspect locally; redact before sharing
} finally {
  await session.close()
}
```

Inspect `result.verdicts` and any `stepLawVerdicts`, not just `ok`. Check
names, counts, subject revision and assumptions. `status` retrieves a prior
receipt in the same session by unit and revision; it isn't another proof.

A proof can be correct and still answer too little. A rule that always sets
`spent` to zero satisfies the cap. For a cap-only question that is enough;
don't silently add charging requirements. If the contract also requires the
cumulative update above, cap 5 and cost 2 from zero must give 2, not 0. Add
`spent' = min(cap, spent + cost)` as an independent transition obligation,
check the inert rule fails it and the intended rule passes both laws. Check
that a positive charge is actually allowed by the modeled assumptions.

Contrast a per-charge cap:
`spent + min(cap, cost)` reaches 2 after costs 1, 1 with cap 1. A one-step
trial from zero would miss it. Replay against the actual ledger separately.

## Match the method to the question

These are example SDK names, not required imports. Check installed signatures.
For JS, `search`, `minimizeRun` and `inferLaws` are available from the
`gdp-wired/machine`, `gdp-wired/minimize` and `gdp-wired/infer` subpaths
respectively. Use only capabilities supported by the resolved installation.

| Question | Method and decisive check |
|---|---|
| Is a calculation or decision correct? | Use `fun` with `proveDecision` on the independent input/output relation. Include legal negative values, rounding, missing inputs and both sides of thresholds. Compare the actual caller with these predictions. |
| Is a state safe? | `proveRule` for initial states and preservation, `proveSteps` for step laws. Check history or `stepsLaw` for ordering. A fixed horizon alone cannot prove unbounded progress. |
| Can stored state bypass initialization? | Validate storage against the laws. For every allowed state use `proveSteps(..., {from: 'any'})` with the laws and step laws; reject reliance on a narrower reachable-state assumption. |
| What is the actual limit? | `boundsOf` or `bounds`: check the proved inequality and direction. Claim tightness only with an attainable witness. Try the boundary and just beyond. |
| Can something wait forever? | `leadsTo` with `proveLeadsTo`, or `proveLeadsToForAll` per key. Specify helpful events, a decreasing rank and weak/strong fairness. Justify these assumptions in the real scheduler. Try starvation or continuous loss. |
| Does a change preserve behavior? | `check_change` separates `newlyBroken` from `lostProof`; directional refinement is not equality. `diffRules` checks newly allowed **and** newly denied decisions. For output/state agreement use `agreement` and `proveTwoRuns` over all relevant observables and refusals. |
| Can a migration lose data? | `proveMigration`: prove old laws, a valid mapping with an explicit `preserves` relation, and new laws on migrated states. Resetting every count to zero can satisfy both caps while losing history. |
| Can policies interact? | `checkConflicts` with explicit shared-state bindings, all writers and enabled checks. Require `provenConflictFree` and `checked`, not merely no reported conflict. Model non-atomic reads/writes separately. For owned state use `contract`, `proveContract`, `proveWithContracts`; discharge consumer assumptions against the matching provider. |
| Can users affect each other? | `noninterference` or `isolation` with `proveTwoRuns` from `gdp-wired/relational`. Hold public inputs fixed; vary the other user's data. Include visible outputs, refusals and side effects. |
| Are records consistent? | Use table keys, references and grouped counts/sums for inventory or ledger conservation. For quorum rules verify membership, threshold, intersection and permitted faults, not just vote count. |

## Challenge the result

- **Vacuity.** Run `auditRule` or `audit` for unsatisfiable premises, dead
  flags, shadowed branches and impossible triggers. Supply step laws explicitly.
  A clean audit may miss a condition hidden inside an implication. Show a legal
  trigger, an allowed success and a refusal where relevant. Verify an appropriate
  broken variant fails for the predicted reason in an authorized disposable copy,
  or use an independent negative example. Never inject a fault into live state.
- **Failure.** A failed induction step may start in an unreachable state.
  Use `why_not` or `search` from an allowed start. Minimize with `minimizeRun`
  where supported and replay each step, retaining the original violation.
  Report bounds on minimality. A counterexample to a model refutes a product
  guarantee only if the real system admits it. A bounded miss proves nothing
  beyond the checked domain.
- **Inconclusive.** Try `suggest` or `inferLaws` for a missing invariant.
  Prove the supporting set together, including the base case. Never assume
  away a real input. For a verified failure `synthesizeGuard` can propose a
  fix using only information available at the decision. Independently recheck
  both safety and intended successes, including whether it rejects everything.
  Synthesis doesn't authorize editing or deploying a guard.
- **Permission changes.** Compare the proposed guard to the old decision. An
  allowed request, a stale grant and a cancellation interleaved with a retry
  are distinct checks. `synthesize_guard` and `check_conflicts` can work on
  supported data models without introducing a new runtime gate.
- **Proof trust.** For SDK verdicts require `proven === true && checked === true`
  for every required law and inspect `assumes`, translation limits and supporting
  facts. Check certificates against the intended statements and revision, not
  just their own embedded goals. When warranted and authorized, independently
  replay compatible certificates with `gdp-wired-check`, or use `toLean` and
  `leanProject` from `gdp-wired/lean` with a trusted local Lean toolchain.
  Generating files isn't replay. Do not download tools or write without permission.

## Connect the proof to the result

Check the actual caller, data translation, concurrency boundary and durable
effects. With `conformTrace` from `gdp-wired/trace`, require the intended
steps **and independent observations** of relevant state, outputs and effects.
Even strict replay can succeed with zero steps or only inputs. Check a mismatched
observation is detected. Trace agreement is evidence about those executions,
not an all-runs proof. Never replay unsafe effects to obtain evidence.

Keep a short record per material ID: requirement, law, domain and assumptions,
revision, method and budget, checked outcome or legal trace, independent check
and remaining gap. Invalidate it on material drift. For example:

> R1 ACCEPT — model only: the checked cap holds from zero for every charge.
> R2 HOLD — production: replay supplied requests but no committed balances.
> Compare observed balances after each charge, including a retry.

Use [Intent's reporting rules](../SKILL.md#report-outcomes). A verified violation
means REVISE. Unknown, timeout, missing evidence or refusal is not success or
a disproof. Other decisive evidence can settle the claim. Keep the requested
format and never expose private data in examples, logs or external services.
