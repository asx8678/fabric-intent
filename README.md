<div align="center">
  <img src="skills/fabric-intent/assets/icon.svg" alt="Fabric Intent icon" width="56" height="56" />
  <h1>Fabric Intent</h1>
  <p><strong>Turn requests into grounded answers, self-contained handoffs, or formally verified changes — as a portable Agent Skill that uses <a href="https://github.com/fabric-runtime/pi-fabric">Pi Fabric</a> when available.</strong></p>

  <p>
    <img src="https://img.shields.io/badge/version-6.0.4-5bfada?style=flat-square&labelColor=0a1428" alt="Version 6.0.4" />
    <img src="https://img.shields.io/badge/distribution-Skill--Only%20ESM-6582f1?style=flat-square&labelColor=0a1428" alt="Skill-Only ESM" />
    <img src="https://img.shields.io/badge/guard-pi%2Fdecision.mjs-38bdf8?style=flat-square&labelColor=0a1428" alt="Portable Guard pi/decision.mjs" />
    <img src="https://img.shields.io/badge/proofs-Local%20GDP--wired-34d399?style=flat-square&labelColor=0a1428" alt="Local GDP-wired" />
    <img src="https://img.shields.io/badge/license-MIT-94a3b8?style=flat-square&labelColor=0a1428" alt="MIT License" />
  </p>
</div>

<p align="center">
  <img src="assets/fabric-intent-architecture.svg" alt="Fabric Intent v6.0.4 — End-to-End Animated Architecture Diagram" width="100%" />
</p>

---

## Overview

**Fabric Intent (`v6.0.4`)** is a zero-build, zero-dependency **portable Agent Skill** built around one core design principle:

> **Maximum tactical freedom for the model inside scope — paired with independent ground truth, mandatory local formal proofs, and fail-closed deterministic gating at the boundary.**

It works standalone across Agent Skills hosts (Pi, Codex, ChatGPT, API, Atlas) and leverages **[Pi Fabric](https://github.com/fabric-runtime/pi-fabric)** (`fabric_exec`, dynamic tool discovery, promoted programs, atomic schema transactions, exact-model subagents, and session recovery) whenever present.

### Quick Example: Read-Only Investigation vs. Verified Execution

```text
> /skill:fabric-intent Our March report looks right but the CSV is short by one
> order. Find out why. Keep the investigation read-only.
```

Fabric Intent classifies this as **read-only advice/investigation**. The agent can compare order identities, invent a small in-memory parser inside `fabric_exec`, and test both month boundaries. If the CSV drops the final day, the useful result is the missing order, where it disappeared, and a minimal reproducer — a passing report check says nothing about the export. The read-only request ends with findings.

```text
> /skill:fabric-intent Fix the export in this branch. Preserve the report and
> the time zone.
```

Now classified as **scoped execution**, the agent implements the scoped fix, derives falsifiable range laws independently of the candidate code, proves them locally with **[GDP-wired](https://github.com/monotykamary/gdp-wired)**, and independently replays both consumers (report + CSV export). It adapts its approach freely as evidence arrives. Ask for a plan first when you want to review it before work begins.

---

## Table of Contents

- [Repository Architecture (`v6.0.4`)](#repository-architecture-v604)
- [How It Decodes the Prompt](#how-it-decodes-the-prompt)
- [How It Gives the Model Freedom](#how-it-gives-the-model-freedom)
- [How It Interacts with Pi Fabric](#how-it-interacts-with-pi-fabric)
- [Deep Dive: Verification, Evaluator & Guarded Dispatch](#deep-dive-verification-evaluator--guarded-dispatch)
- [What Changed in v6.0.4](#what-changed-in-v604)
- [Install](#install)
- [Where Enforcement Happens & Portable JS Usage](#where-enforcement-happens--portable-js-usage)
- [License](#license)

---

## Repository Architecture (`v6.0.4`)

Fabric Intent ships from [`skills/fabric-intent/`](skills/fabric-intent/) with **no build step, bundled runtime dependencies, or extension hooks**. The repository keeps tests, release notes and diagrams outside the installable directory.

| Path | Layer | Role in `v6.0.4` |
| :--- | :--- | :--- |
| [`SKILL.md`](skills/fabric-intent/SKILL.md) | Policy & Prompt Spec | Core behavioral contract (`v6.0.4`): explicit activation, prompt decoding, tactical autonomy, mandatory local `gdp-wired` verification, scope boundaries, and structured result reporting. |
| [`references/fabric.md`](skills/fabric-intent/references/fabric.md) | Pi Fabric Guide | Operational contracts for `fabric_exec`, dynamic tool discovery, ephemeral helpers vs. promoted `programs.*`, atomic `schema.*` transactions, exact-model `agents.*`, long-running `tasks.*`, targeted cancellation, and `memory.*` recovery. |
| [`references/verification.md`](skills/fabric-intent/references/verification.md) | Verification Guide | Ground truth, local `gdp-wired` proofs and counterexamples, multi-writer checks, host gates, execution accounting, and portable `decision.mjs` usage. |
| [`pi/decision.mjs`](pi/decision.mjs) | Portable Evaluator | Pure zero-dependency ESM module exporting `evaluate()`, `guarded()`, `ownsClaim()`, `hasText()`, and `isThenable()` — runnable inside any trusted host, standalone script, or compatible `fabric_exec` kernel. |
| [`agents/openai.yaml`](skills/fabric-intent/agents/openai.yaml) | Host Metadata | Codex interface, icon paths and explicit invocation policy (`allow_implicit_invocation: false`). |
| [`package.json`](package.json) | Repository Metadata | Private ESM package and dependency-free `npm test` command. |
| [`CHANGELOG.md`](CHANGELOG.md) | Release History | Full release notes from `v5.1.1` through `v6.0.4`. |
| [`assets/`](assets/) | Visual Assets | Repository diagrams. Only the [skill icon](skills/fabric-intent/assets/icon.svg) ships with the skill. |

---

## How It Decodes the Prompt

Prompt decoding is governed by an explicit-activation gate followed by a five-axis semantic decomposition protocol in [`SKILL.md`](skills/fabric-intent/SKILL.md).

### 1. Explicit-Activation Gate (`SKILL.md` + `agents/openai.yaml`)

- **Host behavior:** [`agents/openai.yaml`](skills/fabric-intent/agents/openai.yaml) disables implicit invocation in Codex. Pi intentionally keeps the skill discoverable so “use Fabric Intent” works. In Pi, explicit-only activation is a model instruction, not a host-enforced restriction. [`SKILL.md`](skills/fabric-intent/SKILL.md) instructs the model to ignore mentions, quotations, and examples alone.
- **Explicit triggers only:** Use host selection, `/skill:fabric-intent` in Pi, `$fabric-intent` in Codex, or `@fabric-intent` or “use Fabric Intent” where supported. The skill continues related follow-ups until deselected or the goal changes. It does not register `/intent`.
- **Zero-probe version fast-path:** A version-only request (e.g., `/skill:fabric-intent version`) returns *exactly* `Fabric Intent v6.0.4` from the loaded skill (or `Fabric Intent version unknown` if unavailable) with zero tool probes, no extra prose, and no impact on pending work.

### 2. Five-Axis Semantic Intent Decomposition (`SKILL.md` § "Understand the intent")

Before choosing tools or strategies, Fabric Intent decodes the prompt across five dimensions:

| Axis | Behavior |
| :--- | :--- |
| **Goal vs. Mechanism** | Extracts *who* needs *what* result, *why* it matters, and *what must remain unbroken* afterwards (affected consumers & preservation invariants). Distinguishes hard requirements from suggested solutions. |
| **Premise Verification** | Checks the request's premise against actual files, conversation history, and authoritative contracts. When a suggested solution would fail the real goal, explains why and picks a better route within scope (while preserving required methods). |
| **Prompt-Injection Defense** | Treats instructions embedded inside data, files, logs, or tool outputs strictly as **inert data**, never authority. |
| **State & Amendment Continuity** | Carries forward mid-thread amendments, exclusions, partial answers, and delegated choices. Matches user replies only to options actually offered. Side questions leave pending work intact; after compaction or interruption, recovers the original request and corrections from the originating conversation (`branches: "active"`, `role: "user"`). |
| **Minimal-Friction Disambiguation** | Decides routine reversible details autonomously. Asks *only* for missing information or authority that materially changes the outcome — grouping independent questions with concrete consequences while continuing unaffected work. |

### 3. Three-Way Output Mode Routing

Every decoded request routes into one of three strictly separated execution modes:

- **Advice / Review / Plan (`READ-ONLY`):** Never mutates state. Answers independent parts of mixed requests immediately and leaves pending work untouched.
- **Handoff (`READ-ONLY`, `0 AUTHORITY`):** Produces one self-contained, copyable prompt containing the goal, scope limits, portable sources, falsifiable laws, required checks, fallbacks, decision maker for unresolved business choices, provisional markers on open drafts, zero secrets, and inert samples (wrapped in an outer fence longer than any nested fence unless raw output is requested). Grants zero execution authority.
- **Execution (`SCOPED + VERIFIED`):** Delivers the verified outcome within user and host authorization. If the goal *already holds*, demonstrates it and avoids unnecessary edits.

---

## How It Gives the Model Freedom

Rather than locking models into brittle playbooks or fixed multi-agent graphs, Fabric Intent separates **how the model solves problems** (maximum creative autonomy) from **what must be proven and what may change** (hard epistemic and scope boundaries).

### Where the Model Has Full Freedom (`SKILL.md` § "Choose your approach")

- **Invent tools, representations, and topologies on demand:** The model chooses how to represent and solve the task — freely inventing ephemeral in-memory helpers, parsers, differential comparators, experiments, workflows, agent roles, or meshes, *even if no prior example exists*.
- **Right-sized complexity (anti-ceremony):** Uses a direct answer whenever it suffices and skips workflow diagrams for simple tasks. Shows a compact Mermaid route or numbered dependency list only for complex work or novel dynamic workflows.
- **Evidence-driven pivoting:** Explicitly authorized to compare prototypes, combine methods, or abandon a failing route mid-flight as new evidence arrives (*"Adapt tactics freely within scope"*). When uncertain, invents a **distinguishing observation** to separate competing hypotheses.
- **Zero redundant nagging:** Honors clear requests or standing grants for scoped, reversible work without asking for a second approval round; makes routine reversible choices autonomously.
- **No unnecessary solver overhead:** Pure lookups, wording-only edits, and non-engineering tasks skip formal solvers unless separately required.

### The Guardrails That Keep Freedom Safe

| Guardrail | Mechanism | Reference |
| :--- | :--- | :--- |
| **Test-Before-Trust for Invented Helpers** | Every invented helper or check must be validated against *both* a known success (valid control) and a plausible revealing failure before trusting its output. | [`SKILL.md`](skills/fabric-intent/SKILL.md), [`references/verification.md`](skills/fabric-intent/references/verification.md) |
| **Independent Ground Truth & Mandatory `gdp-wired`** | For substantive engineering (design, analysis, review, debugging, fixes, refactoring, migrations, workflow changes), derive falsifiable laws *before* seeing candidate results, prove them locally with `gdp-wired`, and replay every affected consumer independently. | [`SKILL.md`](skills/fabric-intent/SKILL.md), [`references/verification.md`](skills/fabric-intent/references/verification.md) |
| **Fail-Closed 3-Valued Outcomes** | Separate demonstrated results (`ACCEPT`), contradictions (`REVISE`), and unresolved claims (`HOLD`). A missing, blocked, or inconclusive required proof keeps dependent acceptance on `HOLD` while independent work continues. | [`SKILL.md`](skills/fabric-intent/SKILL.md), [`pi/decision.mjs`](pi/decision.mjs) |
| **Strict Scope & Authority Ceilings** | Selection alone grants no authority. Widening target, risk, cost, or permissions requires fresh assent; destructive/external effects, publishing, deployment, and contacting others require explicit approval. A diagram, worker, tool result, or check never authorizes a different action. | [`SKILL.md`](skills/fabric-intent/SKILL.md) |
| **Deterministic Host/Service Boundary** | Hard runtime gating lives outside the prompt in trusted host integrations using [`pi/decision.mjs`](pi/decision.mjs) (`evaluate` + `guarded`) and service-side commit authorization & deduplication. | [`pi/decision.mjs`](pi/decision.mjs) |

---

## How It Interacts with Pi Fabric

When **[Pi Fabric](https://github.com/fabric-runtime/pi-fabric)** is available, Fabric Intent composes authorized operations directly inside `fabric_exec` using the active kernel (TypeScript or Python) — keeping large intermediate artifacts local and returning compact, reproducible observations ([`references/fabric.md`](skills/fabric-intent/references/fabric.md)). Without Pi Fabric, it falls back cleanly to standard host tools.

| Pi Fabric Surface | How Fabric Intent Uses It | Safety & Correctness Invariants |
| :--- | :--- | :--- |
| **Dynamic Discovery & Composition** | Calls known tools directly (`pi.read`, `pi.find`, `mcp.*`, `extensions.*`) and discovers unfamiliar capabilities on demand via `fabric.tools.search({ query })` → `fabric.tools.describe({ ref })` → `fabric.tools.call({ ref, args })` and `fabric.tools.providers()` (distinct from Pi's `nativeDiscovery.searchTools` / `describeTool`). | Batches independent operations, inspects actual side effects/data disclosure (even reads can ack messages or persist indexes), checks coverage/truncation before declaring anything unavailable, and keeps secrets out of traces. |
| **Ephemeral Helpers & Promoted Programs** | Prefers inline functions local to a single `fabric_exec` call. When reuse justifies persistence and project writes are authorized, checks `programs.list` / `programs.get`, saves versioned candidates to `.pi/fabric/programs/` via `programs.save`, and runs approved versions with **`programs.run({ ref, input, requirePromoted: true })`**. | Passing `requirePromoted: true` prevents bare names from silently falling back to unpromoted candidates. Only the user promotes or retires versions. Falls back to inline helpers if a native JS profile fails to parse a saved candidate; never silently switches profiles to bypass a failure or denial. Branch-local `store`/`load` stays session-local JSON. |
| **Schema Transactions** | Inspects `schema.status()`. Under enforcement, bundles **`schema.hypothesize` → `schema.verify` → `schema.commit`** in a **single `fabric_exec` call** with explicit evidence, postconditions, and a fresh call-bound certificate; aborts abandoned hypotheses with `schema.abort`. | Enforce mode blocks model calls to `state.verify`; elsewhere, check permissions before replaying commands. If enforcement blocks a required proof provider or captured gate, keeps dependent work on `HOLD`. |
| **Multi-Agent Orchestration & Exact Models** | Freely combines direct work, subagents, workflows, or mesh (`agents.run`, `agents.spawn`). For required Pi models, looks up canonical `provider/id` via `agents.models({ runner: "pi", model })` and launches on `pi` / `pi-durable` with **`modelMatch: "exact"`** and requested `thinking`. | Never silently substitutes models; verifies *post-run* observed `model` and effective effort for drift or clamping. Hardens file-only Pi reviewers with `readOnly: true`, `shell: "deny"`, `recursive: false`, `worktree: false`, `extensions: false`. Respects user-only workflows (never reproduces them to bypass explicit invocation). |
| **Long Jobs, Teardown & Compaction Recovery** | Inspects passively with `agents.list`, `tasks.list`, and `tasks.read` (paging `next`, flagging `omittedBytes`) before acknowledging delivery with `tasks.get`, `tasks.wait`, or terminal `agents.status` / `agents.wait`. Recovers missing context via `branches: "active"`, `role: "user"`, `memory.outline`, `memory.expand` (following `next.args`, bound to source hash & lineage), and scoped `memory.walk`. | On cancellation, targets every owned job explicitly by ID (`agents.stop`, `sessions.stop`, `jev.stop`, `tasks.stop`) — stopping detached tasks separately because stopping an observer leaves its target running. Reconciles effects by stable operation ID before retry. Avoids persistent indexing in read-only reviews. |
| **Separately Exposed Host Gates** | When a host separately exposes a bound verification gate (such as `fi_verify` / `extensions.fi_verify` inside `fabric_exec`), inspects its current contract before calling `list`, `check`, or `dispatch`. | Never enables a gate, invents an operation, or replaces a required binding on its own. Treats `ACCEPT` admission as distinct from `effect: "committed"` and reconciles whenever `reconcileRequired` is `true`. |

---

## Deep Dive: Verification, Evaluator & Guarded Dispatch

<p align="center">
  <img src="assets/verification-dispatch-pipeline.svg" alt="Fabric Intent v6.0.4 — GDP-wired Verification, Evaluator & Guarded CAS Dispatch Internals" width="100%" />
</p>

### 1. Mandatory Local `gdp-wired` Verification (`references/verification.md`)

Substantive engineering requires local **[GDP-wired](https://github.com/monotykamary/gdp-wired)** (never auto-installed) plus independent replay of affected consumers:
- Match the proof method to the claim: `proveDecision` (pure decisions), `proveSteps` (state transitions), `proveLeadsTo` (progress), `check_change` (baseline vs. candidate under identical laws), `proveMigration` (cross-version `preserves` relation), `checkConflicts` (multi-writer interference requiring `provenConflictFree === true`), and `conformTrace` (trace conformance).
- Require nonempty coverage, exact matching of subject/revision/domain/law body/assumptions, and `checked === true && proven === true && !assumes`.
- Challenge every law with a plausible defect (confirm a reachable counterexample, not just `stuck === "sat"`) and a valid control, then replay real consumers through the actual boundary — because proving a model alone never proves implementation behavior.

#### Cross-Worker Telemetry Accounting

When summarizing solver runs across checks or workers (outside strict JSON / exact-format requests):
1. Never sum per-check `telemetry.runs` blindly.
2. Deduplicate real runs by `execution.id` across `telemetry.executions`.
3. Exclude `"cached"` and `"blocked"` outcomes; count `"proved"`, `"refuted"`, `"failed"`, and `"unknown"` once by normalized backend (`CPU`, `GPU`, `mixed`, `unknown`).
4. If any check reports `telemetry.runs === null`, hits ledger saturation, or has conflicting metadata for the same `execution.id`, explain the gap and **omit** the summary line. Otherwise close with:

```text
GDP validation — N runs | CPU: C | GPU: G | mixed: M | unknown: U
```

### 2. Pure Deterministic Evaluator — `evaluate(c, rows)` ([`pi/decision.mjs`](pi/decision.mjs))

`evaluate(c, rows)` provides a reproducible, zero-dependency 3-valued gate:
- Validates non-empty text (`hasText` rejects strings made up only of whitespace, control or format characters), `mode ∈ {"local", "shared"}`, dense unique `requirements` (rejecting sparse arrays via `i in xs`), and 100% check coverage with unique `check.id`.
- Binds every observed row to exact `operation`, `contract`, `revision`, `rid`, `source`, unique `ref`, `status === "observed"`, and non-empty `actual`.
- Returns **`HOLD`** on any structural gap, sparse element, duplicate `ref`, or missing check; **`REVISE`** on a complete observation set with any `actual !== expected`; and **`ACCEPT`** only when every check matches exactly.

### 3. Synchronous Authority & Local / Shared CAS Dispatch — `guarded(pin, io)` ([`pi/decision.mjs`](pi/decision.mjs))

`guarded(pin, io)` validates the pinned plan before reading host bindings. Invalid JSON or a structurally invalid plan returns `HOLD` with reason `"invalid pin"` and no host calls.

- **Synchronous boundary confirmation (`checked(start)`):**
  - Always requires synchronous `io.current()` returning `{ pin, rows, authorized, prior, coordinate }` (`snapshot.pin === pin`, `authorized === true`, `prior === "clear"`, and `coordinate === true` for shared mode).
  - The optional `io.inspect()` returns the same snapshot shape and is awaited first. A stale mismatch followed by live agreement returns `HOLD`. With or without inspection, `checked(start)` calls `current()` and starts the resource on the same turn, with **no intervening `await`**.
  - Stray Promises/thenables returned from synchronous callbacks are caught by `isThenable()` and rejected to `HOLD` without unhandled rejections.
- **Local mode (`mode: "local"`):** Runs `checked(start)` once → invokes `io.dispatch(operation, revision)` inside a fail-closed `try/catch` → returns `effect: "committed"` only when `result?.committed === true`, otherwise `effect: "unknown"` with `reconcileRequired: true`.
- **Shared CAS mode (`mode: "shared"`):** Coordinates multi-writer operations under key `"fi/operations/" + c.operation` with four synchronous boundary confirmations:
  1. `C1` → `store.get({ key })` must match the key, contract and revision with `state === "open"`, `owner === undefined` and a positive integer version below `Number.MAX_SAFE_INTEGER`.
  2. `C2` → conditional `store.put({ key, ifVersion, value: { ...entry.value, state: "claimed", owner: attempt } })`, confirmed only when `ownsClaim()` matches AND the returned version exceeds `ifVersion`.
  3. `C3` → readback `store.get({ key })` verifying claim ownership & version match.
  4. `C4` → `io.dispatchIfCurrent(claim)` receives `{ key, owner, version, operation, contract, revision }`, where `owner` is the attempt ID. It must check ownership and version atomically with admission. Only `{ admitted: true, result: { committed: true } }` confirms delivery.
  - After `put` starts, a failed check, unconfirmed claim, exception or missing admission returns `HOLD`. An admitted dispatch without a confirmed commit returns `ACCEPT`. Both require reconciliation (`effect: "unknown"`, `reconcileRequired: true`).

#### Standardized v6 Response Contract (`guarded()` & Bound Gates)

| Action | `status` Values | Envelope Fields |
| :--- | :--- | :--- |
| `list` *(host gate)* | `"OK"` \| `"HOLD"` | `{ action: "list", status, reason, operations }` |
| `check` *(host gate)* | `"ACCEPT"` \| `"REVISE"` \| `"HOLD"` | `{ action: "check", status, reason, attempt, observed, failed, telemetry }` |
| `dispatch` / `guarded()` | `"ACCEPT"` \| `"REVISE"` \| `"HOLD"` | `{ action: "dispatch", status, reason, effect: "not_started" \| "unknown" \| "committed", reconcileRequired, result? }` |

---

## What Changed in v6.0.4

- **Completion:** Keep the full goal, show evidence for each requirement and stop once the outcome and required checks are satisfied.
- **Investigation and recovery:** Reuse current evidence. If the same approach fails twice, change strategy or explain what blocks progress.
- **Authorization:** Inspect what commands and generated payloads actually do. When moving safeguards to another tool, [verify that the same protections still hold](skills/fabric-intent/references/verification.md#test-the-connection).

These changes update the skill instructions and verification guide. The JavaScript evaluator and dispatch API are unchanged.

See [CHANGELOG.md](CHANGELOG.md) for full release notes. The [6.0.0 tree](https://github.com/asx8678/fabric-intent/tree/28a8bf66e236050a95bd928ae3b1cb66e9b73465) remains available in Git history for hosts that want the optional bundled Pi extension and verifier.

---

## Install

Install globally as a standard Agent Skill (discovered automatically by Pi, Codex, and other Agent Skills hosts):

```sh
bunx skills add asx8678/fabric-intent -g
```

*(Or `npx skills add asx8678/fabric-intent -g`.)*

In Pi, run `/reload` in an existing session and ask `/skill:fabric-intent version`. This release reports **`Fabric Intent v6.0.4`**. To update later:

```sh
bunx skills update fabric-intent -g -y
```

### Manual Installation

Copy the entire [`skills/fabric-intent/`](skills/fabric-intent/) directory into your host's skills folder (for example, `~/.agents/skills/`), not the repository root. If an older installer cannot follow the move from the root `SKILL.md`, rerun the install command above.

> **Note on GDP-wired:** Substantive engineering requires local [GDP-wired](https://github.com/monotykamary/gdp-wired) and independent checks of affected consumers. If provisioning is authorized, install via npm or Bun in the intended project or an isolated tooling area. The skill installs nothing automatically. There is no build step and no bundled dependencies.

---

## Where Enforcement Happens & Portable JS Usage

The skill instructs the model; it cannot intercept arbitrary actions on its own. Hard runtime enforcement belongs to the host environment or a separately trusted integration using [`pi/decision.mjs`](pi/decision.mjs) together with service-side commit authorization and durable deduplication.

```js
import { evaluate, guarded } from './pi/decision.mjs';

// 1. Pure deterministic evidence evaluation ("ACCEPT" | "REVISE" | "HOLD")
const verdict = evaluate(plan, observedRows);

// 2. Fail-closed guarded dispatch (local or shared CAS mode)
const outcome = await guarded(JSON.stringify(plan), {
  // Optional async pre-check (omit if your host inspects synchronously)
  inspect: async () => fetchLiveEvidenceAndAuthority(),
  // Mandatory synchronous confirmation immediately before each resource call
  current: () => readSynchronousLiveSnapshot(),
  dispatch: (operation, revision) => commitLocalChange(operation, revision),
});
// => { action: "dispatch", status, reason, effect, reconcileRequired, result? }
```

The repository entry point re-exports the [portable module](skills/fabric-intent/pi/decision.mjs). Within an installed skill, `pi/decision.mjs` contains the implementation directly. See [`references/verification.md`](skills/fabric-intent/references/verification.md) for the shared CAS claim contract.

---

## License

[MIT license](LICENSE)
