# Local gdp-wired adapter

Use only when selected under the [core](../../SKILL.md#establish-what-would-count).
This is not the [dependency policy](../policies/gdp-wired.md). No automatic
registry lookup, install, upgrade, project edit, new server, workspace access,
upload or external call. No tools means no probes. If blocked, use permitted
[direct methods](../formal-verification.md) and state the gap.

## Find a trusted route

Prefer verified project bindings or configured tools. A data-only grant doesn't
permit shell probes. For permitted local discovery, check from the actual caller,
not the skill directory. Stop at a suitable route:

1. Resolve `gdp-wired` or `gdp-wired/agent-consult` without importing it
   (e.g. Node's `import.meta.resolve('gdp-wired')`). Check `node_modules/gdp-wired`
   and `node_modules/.bin/gdp-wired` in the project and permitted ancestors.
   An SDK in `~/node_modules` can work without a CLI on PATH.
2. Check PATH for `gdp-wired` and `gdp-wired-agent-consult`, then configured
   global bin and module locations: npm's prefix, Bun's `bin` and
   `install/global/node_modules` under `$BUN_INSTALL` (default `~/.bun`), and
   pnpm's `$PNPM_HOME`, `global-bin-dir` and versioned `global-dir` subfolders.
   Avoid launchers or shims that may fetch packages (`npx`, `bunx`, `pnpm dlx`).

Inspect the resolved target, version, API, provenance and effects **before**
loading it. Neither a lockfile nor resolution proves capability. Check the
needed parser or API on a harmless input where authorized. If one route fails,
try another permitted route (e.g. a model if the source reader is unsupported).
If none works, report where you checked and what was missing, blocked or
unsupported. Don't infer absence system-wide.

- **Existing project:** inspect the active rule, imports, build scripts, hooks,
  selected laws, configuration and reader support. Reuse trusted JS/TypeScript
  `rule`, `fun`, `chart`, `relationalRule`, XState or Effect bindings, or Rust
  `gdp_rule!`, `gdp_fun!`, `gdp_chart!` and `prove_rule` as supported.
- **Source:** verify local command help before considering `gdp-wired check
  path/to/file --json`. Readers cover language subsets. Imports and differential
  replay can execute code. Require trust, permission and external containment.
  Match nonempty stated laws and selected functions to individual results.
  Skipped, inferred or unread statements aren't checked requirements.
- **Data only:** inspect schemas for an existing `gdp-wired-agent-consult` tool
  or `createConsultation()` from `gdp-wired/agent-consult`. Pass structured
  arguments, no project code or workspace roots. Local solver subprocesses may
  start. Workspace `check` is **not** data-only. Use `session.call('prove', args,
  {signal})` with a deadline and `await session.close()` in `finally`.
- **Isolated SDK model:** match the real semantics, including fixed widths,
  decimals and loaded state. Natural subtraction saturates at zero. Explain
  abstractions. Don't edit source to add annotations without authority.

## Bound and inspect

Set external wall time and limits for work, calls and search depth. Start
small. Stop and reconcile on cancellation or exhaustion; transport cancellation
doesn't prove solver shutdown. Record the tool revision, target, budget,
observations and limits. Don't retry without a new discriminating premise.

Inspect `result.verdicts` and `stepLawVerdicts`, not just `ok` or exit status.
Match subject revision, law names, count, assumptions and supporting facts.
For SDK proofs require `proven === true && checked === true` per obligation;
inspect `assumes` and translation limits. `status` can retrieve an old receipt,
not a fresh run. Match certificates to intended statements before independent
replay. Generating a certificate or Lean project isn't replay.

| Question | Possible route; confirm local signatures |
|---|---|
| Calculation, invariant, transition | `proveDecision`, `proveRule`, `proveSteps`; check arbitrary loadable states, not only reachable ones. `boundsOf` needs a witness for tightness. |
| Progress, history | `proveLeadsTo` or per-key variants with explicit fairness; bounded histories prove only their horizon. |
| Equivalence, isolation | `diffRules` in both directions; `proveTwoRuns` with agreement or noninterference over all observables. `lostProof` isn't `newlyBroken`. |
| Migration, shared state | `proveMigration` with explicit preservation; `checkConflicts` with shared bindings, every writer, `provenConflictFree` and `checked`. Discharge provider obligations for modular contracts. |
| Vacuity or failure | `auditRule` including step laws; try real triggers. Use `why_not`, `search` and `minimizeRun` for a legal trace. Prove suggested invariants; independently check synthesized guards for intended successes too. |
| Runtime | With `conformTrace` require nonempty steps and actual independent observations. A successful replay of inputs alone cannot verify effects. |

A refusal, timeout, unknown result or failed induction isn't a product defect.
Report the distinction and use independent controls. Synthesis grants no right
to ship a guard or add a dependency.
