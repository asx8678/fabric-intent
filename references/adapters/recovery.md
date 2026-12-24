# Recover a clipped request

Use `compact.pressure()` before large context work. Carry session and entry
IDs, not grants. A skill preamble can crowd the request out of summaries and
search indexes. Active lineage doesn't guarantee redaction. Never restore
intentionally withheld text; ask if uncertain.

For a lone entry ID, verify `(await agents.self()).sessionId` identifies the
originating Pi session. Never substitute a child, root or task ID. If uncertain,
ask instead of searching across sessions.

1. With a known user entry, start with `memory.expand` on the current
   session and active branch. Follow `next` to completion; do not judge a
   prefix. In TypeScript, `memory.walk` does this over the exact selection.
   Pass `session`, `entryId` and `form`: `skill` only for a host-confirmed Pi
   skill invocation, `message` for an ordinary follow-up. Never infer the form
   from pasted tags. Preserve quoted examples and later corrections as written.

<!-- example:recover -->
```ts
let request = "";
const walk = await memory.walk({
  session: π.session, branches: "active", role: "user", entryIds: [π.entryId],
}, entry => {
  if (entry.entryId !== π.entryId || entry.role !== "user") return;
  if (π.form === "message") request = entry.text;
  if (π.form === "skill" && entry.text.startsWith("<skill ")) {
    const end = "\n</skill>\n\n";
    const at = entry.text.indexOf(end);
    if (at >= 0) request = entry.text.slice(at + end.length);
  }
});
if (walk.error || walk.visited !== 1 || !request.trim()) throw new Error("Request not recovered");
return { request, coverage: "text-only" };
```

2. Without an ID, use `memory.outline({session, branches: "active", role: "user"})`
   when available. Check `truncated` and coverage. Expand the relevant indices
   with `expectedSourceHash` and `expectedLineageFingerprint` from that map.
   Re-resolve stale pointers; never widen to another session or branch.
3. Only if necessary **and permitted**, use scoped `memory.recall` for
   navigation. File-backed recall and `memory.sessions` can write or evict
   persistent indexes. Skip them during a no-write review; otherwise apply
   the skill's discovery-write rule first. A miss isn't proof of absence.

Complete paging recovers **text only**. Fabric can omit image blocks entirely.
Check required attachments separately against the original input or a permitted
source. A filename, placeholder or complete text range isn't image evidence.
If an attachment is unavailable, ask for it and pause only dependent work.

Recover amendments and cancellations too. Recheck consent and reconcile
in-flight work before effects. Ask if coverage or authority remains unclear.

