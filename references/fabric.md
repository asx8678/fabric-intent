# Working with Pi Fabric

Use these options to answer a question or gain a missing capability. Skip
irrelevant discovery. The installed host determines availability and authority.

## Discover and compose

Within `fabric_exec`, use the configured kernel. In the TypeScript kernel,
known calls include `pi.read`, `pi.find`, `mcp.*` and `extensions.*`. For an
unknown operation search by purpose with `fabric.tools.search({query})`.
Inspect the exact `ref` with `fabric.tools.describe({ref})`, then invoke
`fabric.tools.call({ref,args})` when appropriate. `fabric.tools.providers()`
gives a broader inventory. Check coverage and truncation before declaring
something unavailable. Native Pi discovery is separate. Use
`nativeDiscovery.searchTools` and `nativeDiscovery.describeTool` when exposed.
Use the active kernel's own syntax and advertised APIs.

Inspect arguments, actual side effects, access, data disclosure and cost.
Even a read can acknowledge a message or persist an index. Native and Fabric
results differ. Check errors, exit status, truncation and terminal outcomes.
Batch independent operations when useful. Keep large intermediate results
local and return compact observations with enough provenance to reproduce them.

## Invent what is missing

A function in the current execution can be a complete tool. For example, a
migration might benefit from an instrument that reports the first divergent
observable event. Compare the two implementations on identical inputs, reduce
a mismatch to a small reproducer and check which behavior the contract requires.
No registration, predefined role or persistent script is necessary.

Pass untrusted inputs as data through structured arguments or payloads.
Generated code has only the caller's authority. An isolated interpreter can
still invoke real host actions. Never evaluate generated source in a privileged
extension or treat a worktree as a sandbox. Check environment, writes and
cleanup before experiments. A helper's local variables are temporary, but
the host can log calls. Keep sensitive material out of traces.

If reuse justifies persistence and the project write is authorized, inspect
`programs.list` and `programs.get` first. Where supported, `programs.save` takes
a name, code and optional description and input schema. It creates a versioned
candidate under `.pi/fabric/programs/`. Run an approved version with
`programs.run({ref,input})`. Use the returned versioned ref for repeatability,
including across authorized workers with the same project store. Recheck
source, effects, kernel and caller authority. Only the user promotes or retires
versions. Managed hosts can omit this provider and Schema enforcement can block
save and run. Respect those limits. Branch-local `store` and `load` persist
JSON in session history and do not share functions with workers.

Check save and execution separately. On Fabric 0.154.2 the native JavaScript
profile can save a candidate and then fail to parse it during execution.
Prefer an inline helper there. Inspect existing effects before any retry.
Never silently switch profiles to get around a failure or a denial.

## Coordinate only when useful

Choose any permitted combination of direct work, agents, workflows or mesh.
A user-only workflow needs its own explicit invocation. Suggest it when useful
and leave it to the user. Never load or reproduce it to bypass that boundary.
For a required model, confirm exact provider, model and effective reasoning
setting in the completed run. Keep cost, recursion and time within scope.

Give each worker the actual goal, current scope, exclusions, inputs, stop
conditions and only the access it needs. Let independent reviewers reach their
own conclusions. Resolve disagreement with a distinguishing observation.
Keep an owner for each effect. Delegate writes only when workers can receive
stops and recheck authority at the moment of action. Keep private data out of
shared state. A shared claim needs an authorized conditional store and service
admission. Never downgrade a shared operation to an uncoordinated local retry.

On interruption recover the exact request and amendments on the active session
branch. If needed use scoped history expansion with complete paging. Verify
attachments separately. Recheck stale dependencies, worker state and uncertain
effects before resuming. Keep unaffected results whose inputs still match.
