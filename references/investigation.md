# 2. Investigation

Trace the active path through callers, configuration, interfaces, dependencies
and assertions. Follow changed behavior downstream through affected callers,
shared state, stored data, integrations and public contracts. Check indirect
consumers as appropriate. Identify what could break and choose a control at
each material boundary. Limit the search to plausible impacts.

Inspect relevant available logs, traces, crash reports and failed runs when
investigating reported behavior. Match the event to the
build, environment, time window and request or job ID. Check surrounding
events, retries and successful controls. Distinguish historical incidents,
current failures and unrelated noise. A log entry proves only what it records.
Missing logs alone neither confirm nor disprove a bug.

For regression reports match baseline and candidate failures by test,
assertion and symptom under comparable conditions. Separate pre-existing,
resolved, new and changed failures. Equal counts or matching test names can
hide regressions. Distinguish the observed change from evidence of its cause.

When safe and feasible, reproduce on the unchanged baseline through the
affected interface. If replay is unsafe, prohibited or impossible, preserve
available logs, traces, snapshots and incident IDs within privacy limits.
Tie each to the affected revision and conditions. Check alternate explanations
against independent records. A synthetic replay can test a mechanism but
cannot by itself establish the historical cause or a production fix.

Before recommending a correction, try to disprove each material finding.
Name the requirement and a legal input, then test the strongest alternative:
a different revision, bad fixture, misleading observation or permitted behavior.
Vary one relevant factor against a nearby control where the explanations
predict different results. Report conditions tried if reproduction fails.
Trace the first divergence. A valid counterexample establishes a violation,
not necessarily its cause or frequency. Withdraw a refuted finding. If evidence
is inconclusive, name the distinguishing check and leave the claim open; don't
patch a hypothesis or erase a verified failure because its cause is unknown.

Before proposing new work, trace the active entry point and check existing
features, configuration and shared implementations. Verify the target
version, flags and behavior through affected callers. A matching name or
unused helper cannot prove the live outcome. If existing behavior appears
sufficient, test the no-change conclusion through stages 3–5 and report the
evidence without proposing redundant edits. Otherwise reuse what fits and
isolate the remaining gap.

For a rule or workflow, look for existing laws, guards, readers and traces.
Try the [relevant proof route](formal-verification.md) against the baseline
when permitted. Derive a short legal path to a suspected violation. A solver
witness that cannot be reached or loaded is not an incident. Investigate
where the model and real caller first diverge before attributing the cause.

For UI work, trace the route, component, styles, overrides, design tokens
and relevant project conventions. Compare available renders or screenshots
in the affected state, viewport and theme. Separate observed behavior from
source-based predictions. Leave unobserved visual claims open.

For optimization, measure the original workload and locate the bottleneck
before choosing a solution.

If blocked, identify the missing fact, why it matters, the next decisive check
and how different outcomes affect the plan. Keep unrelated work moving.
