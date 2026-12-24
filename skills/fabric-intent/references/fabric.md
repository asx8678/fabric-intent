# Working with Pi Fabric

## Discover and compose

Use `fabric_exec` with the active kernel and authorized tools. In TypeScript,
known calls include `pi.read`, `pi.find`, `mcp.*` and `extensions.*`. For an
unknown operation search by purpose with `fabric.tools.search({query})`.
Inspect the exact `ref` with `fabric.tools.describe({ref})`, then invoke
`fabric.tools.call({ref,args})` when appropriate. `fabric.tools.providers()`
gives a broader inventory. Check coverage and truncation before declaring
something unavailable. Native Pi discovery is separate. Use
`nativeDiscovery.searchTools` and `nativeDiscovery.describeTool` when exposed.

Inspect arguments, actual side effects, access, data disclosure and cost.
Even a read can acknowledge a message or persist an index. Native and Fabric
results differ. Check errors, exit status, truncation and terminal outcomes.
Batch independent operations when useful. Keep large intermediate results
local and return compact observations with enough provenance to reproduce them.

## Invent what is missing

A local function can be a complete tool. For a migration, try comparing
both versions on identical inputs, finding the first divergent event and
reducing it to a reproducer. Check which behavior the contract requires.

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
`programs.run({ref,input,requirePromoted:true})`. Use the versioned ref from
`programs.save` for repeatability. A bare name selects the latest promoted
version, or, if none exists and promotion isn't required, the latest candidate.
Recheck source, effects, kernel and caller authority. Only the user promotes
or retires versions. Managed hosts may omit this provider and Schema enforcement
can block save and run. Branch-local `store` and `load` persist
JSON in session history and do not share functions with workers.

Check save and execution separately. On some native JavaScript profiles a saved
candidate can fail to parse during execution; prefer an inline helper when that
occurs. Inspect existing effects before any retry.
Never silently switch profiles to get around a failure or a denial.

## Schema transactions

When transaction rules matter, inspect `schema.status()`. Under enforcement,
keep `schema.hypothesize`, `schema.verify` and `schema.commit` in one
`fabric_exec` call. Require explicit evidence, successful verification and a
fresh certificate bound to that call. Commit only with authority and explicit
postconditions. Check the outcome, rollback or quarantine and external effects.
Use `schema.abort` for an abandoned hypothesis. Enforce mode blocks
model-originated `state.verify` calls. Elsewhere, check permissions before
using it because it replays commands. If a required proof provider or gate
is blocked, keep dependent work on HOLD.

## Coordinate only when useful

Choose any permitted combination of direct work, agents, workflows or mesh.
A user-only workflow needs its own explicit invocation. You may suggest it.
Never load or reproduce it to bypass that boundary. Respect resource budgets.

For a required Pi model, check the canonical `provider/id` against the exact
`key` in `agents.models({runner:"pi", model})` before launch. On supported Pi
runners (`pi` or `pi-durable`), use that key with `modelMatch:"exact"` and the
requested `thinking` in `agents.run` or `agents.spawn`. If unsupported, report
the gap and skip that launch. Never silently substitute. At completion verify
the same run's observed `model` and effective effort. A launch label alone
cannot establish either. Report drift or clamping and enforce disclosure
limits separately.

Give each worker the goal, current scope, exclusions, inputs, stop conditions
and only the access it needs. For file-only Pi reviews, limit tools and use
`readOnly:true`, `shell:"deny"`, `recursive:false`, `worktree:false`,
`extensions:false`. Check whether
even the launch persists data. Let independent reviewers reach their own
conclusions. Resolve disagreement with a distinguishing observation.
Keep an owner for each effect. Delegate writes only when workers can receive
stops and recheck authority at the moment of action. Keep private data out of
shared state. A shared claim needs an authorized conditional store and service
admission. Never downgrade a shared operation to an uncoordinated local retry.

## Long jobs and recovery

Keep the owning session and handles for jobs, children and monitors. For
passive inspection use `agents.list`, or call `tasks.list` and `tasks.read`
through `fabric.tools.call`. Page by `next` and flag `omittedBytes`. Use
`tasks.get`, completed `tasks.wait` and terminal `agents.status` or `agents.wait`
only when ready to acknowledge delivery. A wait timeout leaves the job live.
Check the exit status and actual result, including after a task spills.

On cancellation, target each owned job by ID using the applicable
`agents.stop`, `sessions.stop`, `jev.stop` or `tasks.stop` action. Stop detached
tasks separately. Stopping an observer leaves its target running. Confirm stops,
reconcile effects by stable operation ID and exclude pending retries or in-flight
work before repeating any action. Preserve independent results still current.

For missing context, recover the original request and amendments from the
originating session with `branches:"active"` and `role:"user"`. Use
`memory.expand` for known entries, following `next.args` to completion, or
scoped `memory.walk` where available. To locate entries, check `memory.outline`
coverage and truncation and bind expansion to its source hash and lineage.
Verify attachments separately. Avoid persistent indexing in a read-only review.
