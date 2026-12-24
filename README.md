# Fabric Intent

A skill for turning a request into a useful answer, a handoff or a verified change.
It works on its own and uses [Pi Fabric](https://github.com/fabric-runtime/pi-fabric)
when available.

> /skill:fabric-intent Our March report looks right but the CSV is short by one
> order. Find out why. Keep the investigation read-only.

The agent can compare order identities, invent a small in-memory parser and
test both month boundaries. If the CSV drops the final day, the useful result
is the missing order, where it disappeared and a reproducer. A passing report
check says nothing about the export. The read-only request ends with findings.

> /skill:fabric-intent Fix the export in this branch. Preserve the report and
> the time zone.

Now the agent can make the scoped change, check the range law with GDP-wired
and replay both consumers. It can change its approach as evidence arrives.
Ask for a plan first when you want to review it before work begins.

## Install

Install globally as a standard Agent Skill (discovered automatically by Pi,
Codex, and other Agent Skills hosts):

```sh
bunx skills add asx8678/fabric-intent -g
```

(Or `npx skills add asx8678/fabric-intent -g`.)

In Pi, run `/reload` in an existing session and ask
`/skill:fabric-intent version`. This release reports `Fabric Intent v6.0.1`.
To update later, run `bunx skills update fabric-intent -g -y`.

For a manual installation, copy [SKILL.md](SKILL.md), the `references/`
directory, [pi/decision.mjs](pi/decision.mjs), `agents/`, `assets/` and
[LICENSE](LICENSE) with their relative paths preserved into a
`fabric-intent/` directory under your host's skills folder (such as
`~/.agents/skills/fabric-intent/`). Use `/skill:fabric-intent`,
`$fabric-intent`, `@fabric-intent` or “use Fabric Intent” where supported.

## What changed in 6.0.1

- **Skill-only distribution.** Removed the bundled Pi extension/package files
  (`pi/intent.ts`, `pi/intent.md`, `pi/verifier.mjs`) and the `pi` manifest
  block from `package.json`, making standard Agent Skills installation the
  primary path with clean `/reload` behavior and zero extension runtime
  dependencies.
- **Portable evaluator preserved.** Kept [pi/decision.mjs](pi/decision.mjs)
  with its v6 standardized `{action, status, reason, effect, reconcileRequired}`
  dispatch contract, fail-closed dispatch exception handling, sparse-array
  hardening and optional synchronous `current()` path.
- **Verification & Fabric guides.** [references/verification.md](references/verification.md)
  includes a verified local `gdp-wired` example and `telemetry.executions` /
  `runs: null` aggregation rules; [references/fabric.md](references/fabric.md)
  covers Pi Fabric workflows, `requirePromoted: true` and strict read-only
  reviews.

See [CHANGELOG.md](CHANGELOG.md) for full release notes. The
[6.0.0 tree](https://github.com/asx8678/fabric-intent/tree/28a8bf66e236050a95bd928ae3b1cb66e9b73465)
remains available for hosts that want the optional Pi extension and verifier.

Substantive engineering requires local
[GDP-wired](https://github.com/monotykamary/gdp-wired) and independent checks
of affected consumers. If provisioning is authorized, use npm or Bun in the
intended project or an isolated tooling area. The skill installs nothing
automatically. There is no build step and no bundled dependencies.

## Where enforcement happens

The skill instructs the model. It cannot intercept arbitrary actions on its
own. Any hard enforcement belongs to the host environment or a separately
trusted integration using the portable [decision module](pi/decision.mjs) and
service-side commit authorization and deduplication.

[MIT license](LICENSE)
