# Working with Pi Fabric

Use known capabilities in the active `fabric_exec` kernel. For unfamiliar
operations search by purpose, describe the exact ref and call it when authorized.
Use `fabric.tools.search({query})`, `.describe({ref})` and `.call({ref,args})`
in both TypeScript profiles. Bare `tools` can refer to native Pi tools.
In Python use `tools.search(query=q)`, `tools.describe(ref=r)` and
`tools.call(ref=r, args=data)`. Await each call.
Check errors, exit status, coverage, truncation
and terminal outcomes. Narrow noisy searches by source, symbol or time.
Return compact evidence with provenance.

## Compose safely

Batch independent operations. A local function can be a complete tool.
Test invented helpers against a healthy case and a revealing failure.
Use structured arguments for untrusted data. Never evaluate generated
source in privileged extensions. Interpreters can invoke real actions
and worktrees provide no sandbox. Even reads can acknowledge delivery or
persist an index. Check access, cost, writes, cleanup and logged payloads.

For authorized reuse check program history, versions, kernel and effects.
Save only with write authority. Run an approved version using its exact ref
and `requirePromoted:true`. Only the user promotes or retires it. Check save
and execution separately. Session storage persists in history. Never switch
profiles to evade policy or reproduce a user-only workflow.

## Transactions and delegation

Inspect `schema.status` where applicable. In enforce mode keep hypothesize,
verify and commit in one call with explicit evidence, a fresh certificate,
authority and postconditions. Abort abandoned hypotheses. Confirm effects,
rollback or quarantine. `state.verify` replays commands and enforce mode blocks
model-originated calls. HOLD when required checks cannot run.

Use only [scoped workers](workers.md) for model delegation. Availability and
exact model selection alone cannot enforce the outgoing route. Never substitute
agents, actors, nested models, delegated workflows or external CLIs.
Give each effect one owner. Shared claims require conditional coordination and
service admission. Never retry a shared operation locally.

## Long jobs and recovery

Keep owning sessions and handles. Inspect tasks passively with `tasks.list`
or `tasks.read` through Fabric. Follow pagination and omitted output. Getting
or waiting on a completed result may acknowledge delivery. A wait timeout
leaves work live. Stop owned jobs, children and detached tasks individually
by ID. Stopping observers leaves their targets running.

Recover original user messages from the active branch with scoped memory
expansion. Verify source identity, lineage, attachments and continuation
pages. Avoid persistent indexing during read-only work.
