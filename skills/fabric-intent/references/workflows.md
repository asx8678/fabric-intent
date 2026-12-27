# Bounded workflows

Use [planning](planning.md) for multiple routes or dependencies. Bound starts,
retain siblings and join the required set before dependent steps. A rejected
parallel call need not stop queued jobs. Stop on cancellation.

## Use the packaged program

**Additive TypeScript**: use [reviews.ts](../programs/reviews.ts). Saving writes
project state. Only with authority, supply the trusted file path as `π.path`:

```ts
const code = await pi.read(π.path);
return await programs.save({name:'intent-reviews-v1',kernel:'typescript',code});
```

Keep the **full digest**. Check `programs.get({ref})` against the trusted file,
status and kernel. After user promotion, in a fresh root pass the digest and
JSON as string payloads `digest` and `request` (≤64 KiB decoded):

```ts
return await programs.run({ref:π.digest,requirePromoted:true,input:JSON.parse(π.request)});
```

**Native JS**: Fabric 0.154.3 injects TypeScript into saved calls. Only an
approved host may supply [reviews.native.js](../programs/reviews.native.js)
verbatim as top-level `fabric_exec` code with `request` JSON in payloads.

Never paste, eval, switch profiles, bypass policy or dispatch twice. Otherwise
use [direct calls](workers.md) only if authorized and sufficient, or HOLD.
Every seat still needs approval.

`propose` is read-only. Other actions check that the live extension supports
`intent.confirm` and accepts `received` IDs in `intent.workers` before reserving,
sending or recovering. If the check fails, stop and check the loaded extension.
A changed saved program needs a new digest and user promotion.

## Request v1

Include `version:1` and one `action`. A scope is `{grant,task,revision,boundary,
model,thinking}`. A seat is `{worker,operation,question,prompt}`. Both require
exactly these fields, all strings. This includes parent and recovery seats.
For `collect`, put `after` on the command and the route in `scope`. For
`reviewWave`, put `dependsOn`, `models` and `thinking` on the corresponding
job in [the request](planning.md). An extra field on any seat rejects the
whole command before reservation.

Check the assembled brief, live `opinionLimits`, well-formed Unicode and fresh
IDs **before** reserving. Allow 90 s per wave plus overhead within host limits
when setting the outer timeout. Keep original inputs.

| action | Other fields | Result |
|---|---|---|
| `propose` | `request` | Read-only proposal. |
| `reviewWave` | unchanged `request`, reviewed `approved`, `seats` in `next` order | One automatic mixed wave. |
| `collect` | `scope`, all `required` seats, `allowance`, optional `after:{required,stage}` | One exact route. Pass the original parent list and report for dependencies. Omission means independent. |
| `recoverPage` | `scope`, original `required`, `start` (seat index) | Read and confirm only; see [recovery](recovery.md). For mixed work, group original seats by exact route. |
| `assign` / `recover` | `args` per [workers](workers.md) | One direct call, confirmation for a ready answer and a final live receipt check. |

`collect` requires room for all attempts up front. Five seats with two slots
start 2,2,1; four attempts cannot cover five. `intent.reserve` pins IDs, names
and exact parent runs. `intent.admit` holds the live prefix, not every slot.
The host inherits prior waves and ancestors, not siblings. The program never
retries. Recheck current evidence after waiting. `covered` describes the join,
not independent verification, disclosure authority or permission for a new send.
Read every page and reconcile unknowns before using any result.

A dependent group requires an explicit `next:null` on its covered parent.
A missing cursor or `next:0` blocks the group.
Read every page in order. Match every run and operation to the original report
and stop on any unresolved seat. Once the last page returns `next:null`, pass
the original compact report with `next:null` in `after.stage`. Keep the original
`after.required`. A page alone cannot turn an incomplete parent into a covered one.

On an incomplete join, `collect` and `reviewWave` keep text only for rows
that match live receipts. Changed diagnostics and uncertain receipts
are `UNVERIFIED`. Withdrawn replies retain local handles and attempt phases only.
Follow `next:0` to read the original without a new send.
