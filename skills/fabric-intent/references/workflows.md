# Bounded workflows

Use [planning](planning.md) for multiple routes or dependencies. Bound starts,
retain siblings and join the required set before dependent steps. A rejected
parallel call need not stop queued jobs. Stop on cancellation.

## Quickstart (Happy path)

Before reserving any group, [check every recipient's final brief](workers.md#check-the-assembled-brief)
against the available evidence, disclosure authority and live combined limits.
Do not auto-forward a parent's text or repair briefs inside a prepared call.

**1. Save & promote once** (additive TypeScript; writes project state, requires
authority; pass trusted file path to [reviews.ts](../programs/reviews.ts) in
`π.path`):

```ts
const code = await pi.read(π.path);
return await programs.save({name:'intent-reviews-v1',kernel:'typescript',code});
```

Keep the **full digest**, verify `programs.get({ref})` against the trusted file,
status and kernel, and have the user promote it.

**2. Run an action** in a fresh root with string payloads `digest` and `request`
(≤64 KiB decoded):

```ts
return await programs.run({ref:π.digest,requirePromoted:true,input:JSON.parse(π.request)});
```

- **Mixed-model / branching:** run `{"version":1,"action":"propose","request":...}`,
  review the proposal, then run `{"version":1,"action":"reviewWave","request":...,"approved":...,"seats":[...]}`
  in `approved.next` order.
- **Single-route batch:** run `{"version":1,"action":"collect","scope":...,"required":[...],"allowance":N}`
  (add `"after":{"required":[...],"stage":...}` for a dependent group).
- **Large / interrupted output (`next:0`):** page with `recoverPage` from
  `start:0` until `next:null` (no resends).

Never paste, eval, switch profiles, bypass policy or dispatch twice. Otherwise
use [direct calls](workers.md) only if authorized and sufficient, or HOLD.
Every seat still needs approval.

## Request v1

Include `version:1` and one `action`. A scope is `{grant,task,revision,boundary,
model,thinking}`. A seat is `{worker,operation,question,prompt}`. Both require
exactly these fields, all strings (including parent and recovery seats). Put
`after` on `collect` and the route in `scope`; for `reviewWave`, put
`dependsOn`, `models` and `thinking` on the job in [the request](planning.md).
Any extra field rejects the whole command before reservation.

Check the assembled brief, live `opinionLimits`, well-formed Unicode and fresh
IDs **before** reserving. Allow 90 s per one-shot wave plus overhead within
host limits. For reusable workers, budget separately for each stream: a split
turn may add two summaries to the primary. Keep original inputs.

| action | Other fields | Result |
|---|---|---|
| `propose` | `request` | Read-only proposal. |
| `reviewWave` | unchanged `request`, reviewed `approved`, `seats` in `next` order | One automatic mixed wave. |
| `collect` | `scope`, all `required` seats, `allowance`, optional `after:{required,stage}` | One exact route. Pass original parent seats and report for dependencies; omit for independent work. |
| `recoverPage` | `scope`, original `required`, `start` (seat index) | Read and confirm only; see [recovery](recovery.md). Group mixed work by exact route. |
| `assign` / `recover` | `args` per [workers](workers.md) | One direct call, confirmation for a ready answer, and a final live receipt check. |

## Low-level protocol & edge cases

- **Native JS profile:** Pi Fabric 0.154.x injects TypeScript into saved calls.
  Only an approved host may supply [reviews.native.js](../programs/reviews.native.js)
  verbatim as top-level `fabric_exec` code with `request` JSON in payloads.
- **Pre-spend protocol negotiation:** `propose` is read-only. Other actions
  verify `intent.confirm`, `intent.workers.received`, `presented`, and negotiate
  `deliveryProtocol: 3` before reserving, sending or recovering. If the check
  fails, stop and reload the matching extension. A changed saved program needs
  a new digest and user promotion. Pending `delivery` IDs are cleared only after
  `intent.workers` succeeds.
- **Report delivery:** use matching program and host versions. Return the whole
  report, preferably with `resultFormat:"json"`. Pi must finish the turn with
  each matching run and full body before that result can support new work.
  Start dependent work in the next turn. If a report is lost, clipped or
  altered, use `recoverPage` in a fresh root without another provider request.
- **Canonical brief binding:** the host records a SHA-256 `briefHash` for every
  completed review. `collect`, `reviewWave`, and `recoverPage` verify each
  receipt's `briefHash` against the approved seat's `(question, prompt)` and
  bind `requires[].briefHash` on dependent reservations.
- **Capacity & joins:** `collect` requires room for all attempts up front (e.g.,
  5 seats with 2 slots start 2,2,1; 4 attempts cannot cover 5). `intent.reserve`
  pins IDs, names and exact parent runs; `intent.admit` holds the live prefix.
  The host inherits prior waves and ancestors, not siblings. The program never
  retries. `covered` describes the join, not independent verification,
  disclosure authority or permission for a new send.
- **Paginated parents (`next:0`):** wait before starting a dependent group. Read
  every page in order, match every run and operation to the original report, and
  stop on any unresolved seat. Once the last page returns `next:null`, pass the
  original compact report with `next:null` in `after.stage` and keep the
  original `after.required`. Omitting the cursor blocks the child. A single
  page cannot make an incomplete parent covered. For mixed waves, recover
  each exact route before replanning. The host holds unread parent runs even
  when the compact report includes a valid run and brief hash.
- **Incomplete joins:** `collect` and `reviewWave` keep text only for rows
  matching live receipts. Changed diagnostics and uncertain replies are
  `UNVERIFIED`, including when the final status response is lost. Withdrawn
  replies are `BLOCKED` with `stale:true` and retain local handles and attempt
  phases only.
  Follow `next:0` to read the original without resending.
