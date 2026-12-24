# Shared operations

- **Shared work.** Use actors for repeated messages, mesh for authorized
  shared facts or claims. Keep progress local unless shared or durable
  coordination is needed and authorized. Keep private context out. Key each
  evidence checkpoint by run, R-ID, revision, worker and attempt. Share only
  needed references. Use `mesh.put` with `ifVersion: 0` for new, immutable
  records. Keep [claims](#optional-mesh-coordination) separate. A checkpoint
  proves neither permission nor completion. [Recheck before resuming](../consequential-work.md#resume-or-hand-off).
  Route human questions through `decisions`
  when appropriate; a tool approval isn't consent to a plan. Use `prewalk.plan`
  only when the host explicitly requests an armed executor handoff.
## Optional Mesh coordination

Default to `local` with one owner. Only for explicitly authorized sharing or
recovery use a trusted authority-aware store adapter (never raw `store: mesh`)
and a unique `attempt` token in `io`. Revalidate inside each callback; `coordinate`
must cover the exact reads and conditional write. Never downgrade a shared
operation to local on failure. If Schema or permissions block it, hold that step.

Use create-only records under `fi/runs/<run>/…` for contract revisions and
individual receipts. Check them against their sources; other writers may still
change them. For a **confirmed new** effect only, the coordinator may create
`fi/operations/<operation>` with `ifVersion: 0` and `{contract, revision,
state: "open"}`. Use opaque nonsecret IDs. All changes, including invalidation,
compare and swap that same key. Preserve outstanding claims. On conflict or
uncertainty re-read when permitted and follow [shared recovery](../consequential-work.md#shared-claims-and-recovery).
Mesh protects one key, not other evidence, user consent or the service. A wrong
pin, fabricated inputs or a bypassing caller cannot be made safe by this block.
