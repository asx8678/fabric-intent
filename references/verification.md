# Ground truth, laws and evidence

Start with the behavior the user can observe. Derive expectations from
requirements, authoritative examples and the actual contract. If they conflict,
surface the conflict. A legacy defect is evidence about the baseline, not
automatically a requirement. Keep an independent expectation even when the
model writes the experiment, the implementation and the tests.

## Express the claim

Choose the smallest useful representation. Identify the affected consumers,
revision, legal inputs, starting and restored states, units, boundaries and
assumptions. Check that triggers are reachable and that the premises do not
assume the desired outcome. Distinguish invariants, transitions, bounded
histories and eventual progress. Include refusal, unchanged fields, retries,
interleavings and failure recovery where relevant.

For example, a monthly export must include the first instant of the month
and exclude the first instant of the next one. A count can stay correct when
one row replaces another. Check identities through the report and the actual
export in the agreed time zone. Challenge the law with the inclusive end and
a valid half-open interval. A migration may need both parity on valid behavior
and a separate law for a known defect.

## Use local GDP-wired

Prefer a trusted project binding, configured local tool or installed SDK.
For npm, resolve from the calling project and inspect the package identity,
version, exports and actual capability before loading. Check the reader used
by a source checker. A missing CLI does not establish a missing SDK.
Use npm for explicitly authorized provisioning. Do not search unrelated
installation paths, fetch implicitly, change dependencies or upload code.

Choose the supported method that matches the claim. Existing rules or a
small in-memory model often suffice. For example, inspect `proveDecision`
for pure decisions, `proveSteps` for state changes and `proveLeadsTo` for
progress. With data-only access, use an authorized structured consultation.
Running imported code or checking a workspace needs its own authority.
Document abstractions such as saturating subtraction, rounding or excluded
restored states. Check supporting invariants and assumptions independently.

Match each required statement to the actual subject, revision, method,
domain, law body and assumptions. Require nonempty coverage and both
`checked === true` and `proven === true` for each required proof. Inspect
translation coverage and replay where applicable. Reject stale, duplicate,
conflicting, omitted, sampled-only or unchecked evidence for a universal claim.
An exit code, cached label, generated certificate or unrelated law cannot
establish it. A bounded search without a witness does not prove impossibility.

## Test the connection

For a reported defect reproduce it on the baseline whenever possible and
preserve the input. Replay a legal counterexample through the real boundary
and check a healthy case. Compare the final implementation against independent
expectations, including separate consumers and preserved behavior. Confirm
selection and actual effects. For qualitative work assess the result directly
and state exactly which formalizable parts the solver covered.

Report model evidence, implementation evidence and gaps separately. A
counterexample can establish a defect even when product acceptance is on HOLD.
If a required tool is unavailable, prohibited or inconclusive, name the
missing prerequisite and next decisive check. Continue all independent work.
Do not substitute a different proof obligation or weaken a claim to obtain a pass.

## Bound operations

When Pi exposes `fi_verify` (in Fabric, typically `extensions.fi_verify`),
inspect its current contract. Use `{action:"list"}` for visible operations.
A check with `{action:"check",operation}` requires input access. A later
`{action:"dispatch",operation}` needs separate live authority for that effect.
Never enable a gate, invent an operation or replace a required binding on
your own. An ACCEPT admission is distinct from a confirmed commit. Reconcile
uncertain results before retries. Without a binding use permitted checks
directly and keep any required bound operation on HOLD.
