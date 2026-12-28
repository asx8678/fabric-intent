<h1>
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/intent-loom.svg#still">
    <img src="assets/intent-loom.svg" alt="Fabric Intent" width="100%">
  </picture>
</h1>

**Fabric Intent 7.1.0** is an opt-in [Pi skill](skills/fabric-intent/SKILL.md) for the question **what could pass the tests and still be wrong?** Main decides how to work. [Pi Fabric](https://github.com/fabric-runtime/pi-fabric) provides the tools. Intent asks for an independent expectation and a check that can distinguish a good result from a plausible mistake.

For example, an export should contain order IDs `[12, 12, 31]`. It contains `[12, 31, 31]`. Both the row count and the set of IDs match. Comparing the frequency of each ID catches the error.

## Try it without changing your installation

Use [Pi](https://github.com/earendil-works/pi) with Pi Fabric enabled. If you rely on 6.x extensions, read [Moving from 6.x](#moving-from-6x) first. From this checkout or the extracted source package, start a fresh process.

```sh
pi --no-skills --skill "$PWD/skills/fabric-intent"
```

In Pi, enter the following command.

```text
/skill:fabric-intent version
```

Expect `Fabric Intent v7.1.0`. If Pi passes the command through literally, check the path and startup diagnostics. For evaluation, verify that the first user message contains the expanded 7.1.0 body. A model can guess a version.

```text
/skill:fabric-intent Review the CSV export against the source report. Row order may change. Preserve duplicates. No edits.
```

```text
/skill:fabric-intent Fix the retry bug. Keep the existing API. Show that a replay in a local fixture cannot create a second record.
```

For daily use, start a fresh Pi process with `pi --skill /absolute/path/to/skills/fabric-intent` when there is no other copy of that name. To persist the package, run `pi install /absolute/path/to/fabric-intent-checkout` using the directory containing package.json. Keep that directory in place. Use `pi remove` with the same absolute path to undo the persistent install.

The slash command activates the skill. Pi omits this skill from the automatic skill list. Previous turns can remain in session history. Start fresh for comparisons. The `--no-skills` option above isolates skill discovery for a trial and can hide other useful skills. It leaves extensions enabled.

## How it works

- **Decide what matters.** Identify the expected outcome and what must stay unchanged. If two explanations fit, find an observation that separates them.
- **Try to disprove the result.** Reuse decisive evidence. Where it falls short, exercise a realistic failure and a working control at the point of use.
- **Check the final state.** For authorized repairs, reproduce the failure when possible and verify the final revision. Say what remains unknown. Reviews stay read-only.

The skill adds no automatic workers, pipeline or required report template. In the active TypeScript or Python kernel, Main can batch independent observations inside `fabric_exec` and bring just the decisive evidence back to the conversation. Advanced Fabric skills remain user-invoked.

For a difficult unresolved choice, Main can inspect `thinking.status()` and raise effort for the current turn when authorized. Preserve explicit settings and existing overrides. Use a level inside the reported bounds, check the effective level and leave the session baseline alone. [Fabric](https://github.com/fabric-runtime/pi-fabric/blob/da33bf1852f9adc29e4a7c9436a2f0303f08d223/docs/thinking.md) restores a turn override at `agent_end`. Where effort controls are unavailable, keep investigating with the current model.

### When GDP-wired is required

Use local [GDP-wired](https://github.com/monotykamary/gdp-wired) for each material rule that can be faithfully expressed, and for every proof the user or project requires. Try to disprove the proposed design early. A law that usage never exceeds a quota still permits a rejection to consume the remaining capacity. Check that rejection preserves usage, then replay the case against the implementation.

| Situation | Expected behavior |
|---|---|
| An exact invariant or transition affects the decision | Use a trusted local project check or authorized local GDP-wired binding through Fabric. Check the proof and a failing alternative. Verify the final implementation independently. |
| A required law is unsupported, inconclusive or blocked | Keep the dependent conclusion on HOLD. State the missing evidence. Report demonstrated failures and continue independent work. |
| No material rule can be modeled faithfully | Give the direct observation and a short reason. For example, visual alignment needs a rendered comparison. |
| Prompt, handoff or version-only request | Return the requested text. No solver ceremony. |

Count actual solver executions and report CPU, GPU or unknown only as evidenced. A Fabric policy check or a cached receipt does not count as a new solver execution. The ordinary skill requires no runtime packages and cannot block edits.

**Optional enforcement.** In a dedicated [Schema profile](integrations/README.md), the supplied deny-only action policy requires the host's `intent-gdp` command on every Schema commit. Fabric can roll back failed postconditions. It checks the command's exit code. The project supplies the laws and verifier. This hook is never loaded by ordinary skill installation, and it does not enforce chat answers, merges or external writes.

## Moving from 6.x

**Use a separate checkout and profile for a trial.** Version 7 keeps the name and explicit version query. It changes the scope of the product.

| If you depend on… | Migration |
|---|---|
| The ordinary skill | Save ongoing work and reconcile pending actions. Back up the whole old folder outside discovery. Use one complete version at a time. Restart Pi. |
| `/intent-improve` or `/intent-workers` | These commands belong to separate 6.x extensions. Keep the old checkout for them. In an independent trial profile, remove optional old registrations and startup flags so they cannot run alongside 7.1. |
| Host proof gates, worker approvals, budgets, recovery, JavaScript imports or review programs | Keep [6.9.1](https://github.com/asx8678/fabric-intent/tree/8d58911b55c77f6e0a340da4be6fee4365fc5385) pinned until the required controls have been independently replaced and tested. Markdown cannot provide those guarantees. |
| The earlier Intent Verify prototype | Use `/skill:fabric-intent` for this version. Leave the prototype out of comparison sessions. |

Do not overlay files or run the old sync script against 7.1. Keep required controls active. To roll back a trial, close its session and reopen the saved 6.x profile and checkout. For a persistent install, remove its package registration first.

## Verification

From a full source checkout, run `npm test` for package checks. No dependency install is needed. For Pi integration tests, use a separate fixture containing Pi, Pi Fabric and GDP-wired 0.75.1 as configured in `.github/workflows/verify.yml`.

```sh
npm run test:sdk -- /absolute/path/to/fixture/node_modules
```

A scripted provider checks prompt expansion, real Fabric calls, effort bounds, the TypeScript and Python kernels and Schema transactions with a real GDP-wired fixture. Live reasoning quality and cost require a separate comparison. See [Evaluation](EVALUATION.md) for behavior checks and a matched comparison.

[Changelog](CHANGELOG.md) · [MIT license](LICENSE)
