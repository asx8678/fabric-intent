# 3. Solution design

Map each change to its requirement IDs. Choose the simplest sufficient change
that fits the project. Honor feasible required methods and explain conflicts.
Resolve routine reversible choices directly. Compare viable alternatives
only when a trade-off could change the decision or the user requests a
comparison. Use the same relevant criteria for each, identify the deciding
fact and recommend one. Avoid unrelated work.

Try the design without each proposed addition, starting with existing behavior.
Which required case fails without it? Compare the simpler alternative on the
same inputs, including refusals, recovery and resource limits where relevant.
A contract, counterexample or measurement can justify keeping it. For example,
if the caller already supplies a completion event, show why that event alone
would fail before adding a timer. Recheck the combined simplification; two
individually removable safeguards may not both be dispensable. Don't drop a
required method or remove existing code outside scope.

Even for a literal edit, check a factual instruction against its source
before presenting the plan. For a documented command, inspect the defining
script or manifest and working directory. If they conflict with the requested
text, surface the conflict without widening the edit. For an exact-change
request, record the permitted scope's starting state and plan a comparison
against that state with only the requested difference applied. Match the
inventory to the preservation claim. Include every file for a whole-project
claim or a disposable fixture; otherwise scope it to the affected files,
consumers and controls. Disclose any unchecked boundary.

For [formalizable choices](formal-verification.md), compare candidates on the
same laws and supported inputs before recommending one. Check allowed as
well as denied behavior. Include shared writers, old stored state and all
promised observables. A synthesized guard is a proposal, not a repair grant.
Name the independent check that will connect a model to the real code.

Propose isolated experiments where competing solutions or real side effects
matter. Define the comparison, control, resource limits and which results
would select or reject a candidate. Include these experiments in the plan.
Label a recommendation as untested until exercised. If isolation is unavailable,
describe the safest permitted alternative and its limits.

Define file or component boundaries, affected consumers, environment,
permissions, preserved behavior and recovery. Branch only on clear observations
within scope. Distinguish application roles from agent permissions. Identify
which operations are authorized independently of their technical prerequisites.
Preserve applicable review instructions without inventing timing.
