# 1. Ground truth

Infer the intended outcome from the request, context and examples. Preserve
literal text and prior decisions. Distinguish the user's goal from proposed
methods, reported symptoms and unverified assumptions. Surface consequential
ambiguities. Do not silently pick between different targets.

Use the evidence actually supplied. Never assume access to tools, a checkout
or an attachment. Determine what should happen from applicable requirements
and independently reviewed examples. Determine what happens today from the
active version and observations. For each premise that could change a
decision, identify what would overturn it and make the cheapest safe check
now. Resolve contradictions by source authority, scope and freshness.
Repeated copies add no corroboration. Cite accessible records or paths and
symbols. Never invent evidence, commands or constraints.

Before claiming absence or uniqueness, define the population and check
coverage, filters, limits, exclusions and indirect references such as aliases
and generated registrations. Empty, filtered or truncated results alone
cannot prove either claim. Close material gaps with a targeted check. If
coverage remains incomplete, report the inspected scope and HOLD the wider
claim. A verified counterexample can still disprove it.

Stop expanding the investigation when further facts cannot reasonably change
the decision, scope, risks or verification. Never search unrelated private
sources. Keep required checks and unresolved evidence gaps visible. Reopen
only affected questions when new evidence matters.

Bind material evidence to the claim and run. Record the source or artifact,
revision, inputs, effective configuration, environment, method and observed
output. Share common details once. If a premise, dependency, test or artifact
changes, invalidate affected decisions and dependent claims until rechecked.
Carry evidence forward only with a reason the change cannot affect it.
For unavailable provenance, state the gap. Never invent a run identifier.

Verify local compatibility against the resolved dependency and API. Check
changing external facts against applicable primary sources when permitted.
Distinguish installed, locked and published versions.

For [proof candidates](formal-verification.md), map each material ID to a
claim and its domain. Identify allowed starts and loaded states, transitions,
units, precision, overflow and observable outcomes. Separate what must never
happen from what must eventually happen. Record which assumptions the system
actually enforces and which are only proposed.

## Quantitative work

Define metric, direction, units, scope, measurement method and threshold
before comparing results. Derive relative targets from measured baselines. If examples
conflict, show the arithmetic and settle the intended threshold first.

- For fixed work, speedup = original time / new time. A 3 s baseline requires
  at most 1.5 s for 2×. A 2 s result is 1.5×. Distinguish latency and throughput.
- Reduction = (original − new) / original. For 30% fewer lines, at most
  floor(0.70 × original) may remain. Compare without rounding. A zero
  denominator requires an agreed absolute measure.
- Count the actual source before editing. Record tool, file set, exclusions
  and handling of blank lines, comments, generated code, tests and dependencies.
  Apply identical rules to both revisions including added or moved code.
  Require substantive simplification for cleanup goals. Never claim it from
  formatting, minification, removed tests or shifted counting boundaries.
