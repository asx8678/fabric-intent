# Workers, long jobs and runtime selection

## Match the work

Check current host metadata. Choose the cheapest sufficient route; examples
aren't an allowlist. **Auto** stays within existing authority. **Suggest** only
a confirmed workflow, then continue permitted work. Skip suggestions for
version or prompt-only replies.

| Trigger | Auto | Suggest only if it adds value |
| --- | --- | --- |
| Known fact / unfamiliar source | Direct Pi, MCP or extension read / targeted discovery | `/skill:fabric-guide` for a genuinely unclear workflow |
| Independent reads / dependent steps | Batch reads; wait for inputs before synthesis | `/skill:fabric-workflow` for verified stages; `/skill:fabric-graph` for resumable dependencies or approval nodes |
| Disputed claim / alternative designs | Reproduce the claim, preserve unresolved dissent | `/skill:fabric-council` for independent verdicts; `/skill:fabric-fusion` for comparing alternatives |
| Context pressure / clipped request | `compact.pressure`, scoped `memory.expand` or `outline` | `/skill:fabric-rlm` for recursive analysis; `/skill:fabric-memory` for historical investigation |
| Shared work / pending decision | Check owners and real consent; no automatic delegation, actors, mesh writes or decisions on someone's behalf | `/skill:fabric-swarm` for durable partitions |
| Guarded change | Respect active Schema mode; check state evidence and actual consumer | `/skill:fabric-schema` to opt into evidence gates |
| Existing task / repeated procedure | Inspect owned tasks passively; use `sessions` for interactive input only when authorized | `/skill:fabric-jev` for bounded supervision or typed judgments; separate inference budget required |
| Long-running oversight | Verify actual outcomes, not progress labels | `/skill:fabric-advisor` for advice, `/skill:fabric-supervisor` for a goal, `/skill:fabric-spec` for spec compliance, `/skill:fabric-foreman` for turn oversight, `/skill:fabric-ambient` to choose |
| Runtime or model issue | Check components, cache, thinking or native model availability | Skip automatic reloads, leases, model changes, prewalk and paid calls |

Direct checks need no orchestration. A callable helper isn't opt-in; never
simulate a user-only workflow to bypass invocation. In any workflow diagram or
plan summary, label suggested user-only workflows as suggestions and never
imply a worker or workflow started merely because a box appears.

- **Independent judgment.** Use `agents.run` with `seed: "task"` for a
  bounded check, `agents.spawn` for detached work. Give verifiers original
  requirements, amendments, exclusions and the candidate revision, not the
  author's verdict. For file inspection allow only the needed read tools and
  set `readOnly: true`, `shell: "deny"`, `recursive: false`, `worktree: false`.
  This isn't a sandbox; even launch records data. Skip delegation when that
  conflicts with privacy or scope.
  Use a requested council for genuine disagreement, recursive queries for
  decomposable context. Preserve completed reports. Resolve conflicts with a
  distinguishing check on the same revision, not a vote. Mark missing or stale
  reports as gaps; retry only a missing perspective that matters. A synthesis
  isn't another independent review. Neither reports nor votes grant approval.
- **Required model.** Before an authorized Pi launch, confirm the canonical
  `provider/id` as an exact `key` in `agents.models({runner: "pi", model})`.
  Pass `runner: "pi", model, modelMatch: "exact"` and the required `thinking`
  to `agents.run` or `agents.spawn`. Without exact matching a near miss can
  select a different model. If unavailable or unsupported, stop that seat;
  don't silently substitute. For the same run ID, compare the handle and
  terminal `model` and effective `thinking` against the requirements, not
  `requestedThinking` or a council's requested pins. Don't count drift or
  clamping as meeting the pin; missing attribution is unverified. A pin
  isn't a privacy boundary. For classifier or image work use the host's
  `models.getAvailableOfType` and the corresponding authorized API.
- **Long work.** Retain the owning session, task ID, deadline and expected
  result. For passive inspection use `tasks.list` for status and
  `fabric.tools.call({ref: "tasks.read", args: {id, offset}})` for output.
  Advance by `next`; `omittedBytes` means lost evidence. Use `tasks.watch`
  with a literal or existing monitor for bounded observation, not polling.
  `tasks.get` and completed `tasks.wait` can acknowledge a pending notice,
  as can terminal `agents.status` and `agents.wait`. Use them only when
  consuming the result is intended and permitted. A wait timeout ends only
  the wait; `running` and `spilled` are not terminal. Check the exit code
  and postcondition even on `exited`. A killed job may already have effects.
  On authorized cancellation, stop each owned process, not just its
  observer. Match handle to owner: `agents.stop` for a worker, `sessions.stop`
  for an interactive child, `jev.stop` for the program. A Jev program's
  interactive sessions end with it; detached tasks belong to the Pi session
  and need separate `tasks.stop` calls. Record child IDs before further
  dispatch. Confirm termination, completed effects,
  pending retries and unknowns by ID. Never replay an unknown outcome. Use
  reviewed digest-pinned `programs.run` for repeatable checks.
- **Runtime issues.** Inspect `components.status` for a failing component,
  `cache.status()` for reuse and `thinking.status()` for effort bounds.
  Diagnostics don't authorize reloads, paid leases or settings changes.

