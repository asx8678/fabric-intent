# Require a GDP-wired check on local edits

For a project with an established proof contract, Pi Fabric can require its verifier on every local Schema commit. This is a separate, opt-in host profile. The ordinary skill never enables it. The hook runs for **all** Schema commits in that profile, even without the skill command.

## What to trust

Own the verifier, laws, known-bad controls and launch configuration outside the editable checkout. Use a trusted, absolute executable and fixed arguments. Do not run unreviewed candidate code with host privileges. Read data or use an isolated runner. The workspace root is the verifier's working directory. Keep it read-only and deterministic.

The command must return zero **only** after checking the actual candidate, the entire required law set, reachable cases, a failing alternative and independent observations at the affected consumer. Require both `proven` and `checked` for a GDP-wired proof. Report failures and timeouts as nonzero. Avoid reusing a result after any relevant input, assumption, law or code change.

[quota-example.mjs](quota-example.mjs) illustrates the contract with a data-only `quota.json` fixture. The `reject` setting leaves capacity intact after a refusal. The `clamp` setting consumes remaining capacity, even though it never exceeds the limit. The checker proves the bound and transition laws, requires a concrete counterexample on the faulty model, and replays behavior using a separate consumer. It covers only this fixture.

## Configure the dedicated host

1. Keep a trusted copy of the [policy hook](require-gdp.mjs) outside the editable project. Install the correct GDP-wired release alongside your trusted verifier, for example `npm install --save-exact gdp-wired@0.75.1` in its own directory. The skill has no installation step.
2. In the dedicated Pi profile's `fabric.json`, merge the settings below with existing approval rules. Replace both paths with absolute host paths. Keep stricter existing approvals. Check the effective profile, including trusted project overrides. Restart Pi after changing Schema mode.

```json
{
  "approvals": { "policyHooks": true },
  "schema": {
    "mode": "enforce",
    "trustedCommands": {
      "intent-gdp": {
        "command": "/absolute/path/to/node",
        "args": ["/absolute/path/to/trusted-project-verifier.mjs"],
        "shell": false,
        "timeoutMs": 30000
      }
    }
  }
}
```

3. With Pi Fabric already installed in that profile, start Pi from the target worktree root. Use the trusted hook and the 7.1 skill.

```sh
pi -e /absolute/path/to/integrations/require-gdp.mjs --skill /absolute/path/to/skills/fabric-intent
```

4. In a disposable copy, verify `schema.status()` reports `enforce` and lists `intent-gdp`. Run the controls below. Registration can succeed while policy hooks are disabled. The missing-check control is essential.

| Control | Expected outcome |
|---|---|
| Only a file check in postconditions | The policy denies the commit before any edit. |
| Configured checker rejects the changed file | Fabric rolls back. Inspect the actual file and outcome. |
| Required verifier missing | No successful commit. |
| Valid repair with all configured checks | The edit commits if other permissions and checks also pass. |

For each edit, use `schema.hypothesize`, `schema.verify` and `schema.commit` in the same `fabric_exec` call. Include `{ "kind": "trusted_command", "name": "intent-gdp" }` in **postconditions**, alongside any other required checks. Pre-edit evidence alone cannot verify a repair. If rollback is incomplete or the outcome is unknown, stop and reconcile before retrying.

## Boundaries

- The hook only denies missing checks. It grants no permissions. Fabric approves a commit for both write and execute. Count solver calls inside the verifier, never hook visits.
- Schema enforce restricts shell, agents, MCP and effort changes. Use this profile for controlled local edits. Keep normal Fabric sessions for broader work. Closing this process and returning to the previous profile removes the trial configuration.
- Fabric checks the command's exit status. It cannot decide whether a law is meaningful. The hook cannot protect out-of-session edits or enforce a chat answer, merge, deployment or service write. Keep a trusted required CI check or finalizer for those boundaries and independently rerun it on the exact revision.
- For implementation details see [Schema enforcement](https://github.com/fabric-runtime/pi-fabric/blob/da33bf1852f9adc29e4a7c9436a2f0303f08d223/docs/schema-enforcement.md) and [action policy hooks](https://github.com/fabric-runtime/pi-fabric/blob/da33bf1852f9adc29e4a7c9436a2f0303f08d223/docs/configuration.md#extension-action-policy-hooks). The full source checkout includes an executable fixture in `test/pi.mjs`.
