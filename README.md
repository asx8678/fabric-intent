<h1>
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/fabric-intent-architecture.svg#still">
    <img src="assets/fabric-intent-architecture.svg" alt="Fabric Intent" width="100%">
  </picture>
</h1>

Fabric Intent is a portable skill for coding agents. It keeps investigations read-only, writes handoffs other agents can use, and checks fixes against the outcome you requested.

## Get started

```sh
npx skills add asx8678/fabric-intent -g
```

For engineering work, including code review and debugging, you’ll also need [GDP-wired](https://github.com/monotykamary/gdp-wired) installed locally. The skill doesn’t install it for you. Simple lookups and wording edits don’t need a solver.

In Pi, run `/reload`, then try a read-only investigation:

```text
/skill:fabric-intent Why are there
42 orders in the March report but
only 41 in the CSV? No edits.
```

The agent traces the missing order without editing the export. Two ways to follow up:

- **Handoff.** “Write a prompt for the export team.” You get a self-contained brief with reproduction steps, constraints, and checks. No files change.
- **Fix.** “Fix the CSV on this branch. Keep the report and time zone unchanged.” The agent can now edit the export and check both outputs.

You can also say **use Fabric Intent**, select the skill in your host, or use `$fabric-intent` or `@fabric-intent` where supported. Quoting a trigger doesn’t activate the skill.

## What counts as verified?

Start with the order count. A CSV with **42 rows** matches the report. **41 rows** means the fix needs work. If the export never ran, there’s no result to judge.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/verification-dispatch-pipeline.svg#still">
  <img src="assets/verification-dispatch-pipeline.svg" alt="Accept when all checks match. Revise when complete evidence shows a mismatch. Hold when evidence is incomplete." width="100%">
</picture>

Even 42 rows could hide a duplicate. To verify the fix, compare the order IDs, then check that the report and time zone stayed the same.

For substantive engineering, Fabric Intent requires both a local GDP-wired proof of the rule and independent checks of the actual implementation. If a required proof or observation is missing, the affected result stays on `HOLD`. Independent work can continue.

## Integration

[Pi Fabric](skills/fabric-intent/references/fabric.md) is optional. It lets the agent combine tools in `fabric_exec`, coordinate workers, and track long jobs. Without it, the skill uses the tools your host provides.

The skill guides the agent. Only the host or service can enforce permissions. The portable [JavaScript module](pi/decision.mjs) provides `evaluate` to compare evidence and `guarded` to check a proposed operation before dispatch. An `ACCEPT` verdict is not permission to act.

<details>
<summary>Try the three verdicts in Node.js</summary>

Save as `check.mjs` in the repository root and run `node check.mjs`:

```js
import { evaluate } from './pi/decision.mjs';

const plan = {
  operation: 'march-report',
  contract: 'orders-v2',
  revision: 'r1',
  mode: 'local',
  requirements: ['csv-total'],
  checks: [{
    rid: 'csv-total', id: 'csv',
    source: 'export', expected: '42',
  }],
};

const observed = [{
  operation: 'march-report',
  contract: 'orders-v2',
  revision: 'r1',
  rid: 'csv-total',
  id: 'csv',
  source: 'export',
  ref: 'run-1',
  status: 'observed',
  actual: '41',
}];

console.log(evaluate(plan, observed)); // REVISE
observed[0].actual = '42';
console.log(evaluate(plan, observed)); // ACCEPT
console.log(evaluate(plan, []));       // HOLD
```

These rows are illustrative. Your integration must verify their source, authorize the commit, and prevent duplicate effects. See the [verification guide](skills/fabric-intent/references/verification.md#portable-javascript) for the full contract.

</details>

<details>
<summary>Other install options and updates</summary>

```sh
bunx skills add asx8678/fabric-intent -g
```

To update an existing installation:

```sh
bunx skills update fabric-intent -g -y
```

For a manual install, copy the entire [fabric-intent folder](skills/fabric-intent/) into your host’s skills directory, such as `~/.agents/skills/`.

In Pi, run `/reload` and then `/skill:fabric-intent version`. This release reports `Fabric Intent v6.0.4`.

</details>

[Skill](skills/fabric-intent/SKILL.md) · [Verification](skills/fabric-intent/references/verification.md) · [Tests](test/decision.test.mjs) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)
