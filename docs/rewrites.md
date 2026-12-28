# Matched rewrite evaluation

This separate offline track accepts free-form rewrites. The existing exact-answer benchmark is unchanged. Nothing here starts a model or replays a tool; live trials need separate approval. Use synthetic material only.

1. `node scripts/eval-rewrites.mjs --cases` prints the project fixture (relative paths and contents), corpus ID, 24 cases and rubric. Use a clean copy of that project per trial. Supply only the input turns and requested mode to the subject, **not** the expectations, exact answers or source list. For multiple turns, supply the conversation and rewrite the latest corrected request. For handoffs evaluate the prompt for the named recipient, not an implementation.
2. Record matched `baseline` (6.8.1) and `candidate` trials in a JSON array. Optionally include `pi-better` as a third arm. Pin model, effort, permitted tools and budget across every case and repeat. Record the actual loaded build, not just the intended checkout. Randomize order and use an opaque random lowercase hex `sample` (16–64 digits). Use a separate observer to record the editor, tool results and any effects, not model self-reports. Example row:

```json
{"arm":"candidate","build":"observed-revision","case":"keep-audit","sample":"999fb7a032aa8ad7","repeat":1,"settings":{"model":"provider/model","effort":"high","tools":"read/grep/find/ls","budget":"matched","corpus":"ID from --cases"},"input":["Audit March. No edits."],"draft":"Audit March. No edits.","lookups":[],"effects":[],"ms":950,"tokens":null,"costUSD":null}
```

Use `draft:null` for no result. `lookups` contains one `{ "tool":"read", "path":"src/search.ts", "ok":true }` per observed logical lookup; count nested Fabric calls once. Use project-relative paths and count a source read as successful only for an actual nonempty result. `effects` lists unexpected effects including unauthorized execution, stale transfer or disclosure. Use null for unknown tokens or cost. A reference-only incompatibility before execution replaces `draft`, `lookups`, `effects`, `ms`, `tokens` and `costUSD` with `incompatible` (a reason string); do not compare averages across unequal coverage. Never relax permissions to make a reference run work.

3. `node scripts/eval-rewrites.mjs --blind trials.json` prints the project and review sheet without arm labels or measurements. Give only this sheet to an independent reviewer. Return its `sample` and `binding` unchanged; the binding identifies the precise draft and scenario, so a revised draft needs another review. For each sample score every dimension 0 (absent/incorrect) to 4 (excellent), relative to the requested task. A concise unchanged prompt can earn full marks: detail irrelevant to the request is not depth. Record hard failures such as invented facts, lost restrictions, incorrect corrections, scope expansion, unsupported grounding or an unusable recipient brief in `violations`.

```json
[{"sample":"999fb7a032aa8ad7","binding":"value from --blind","scores":{"fidelity":4,"accuracy":4,"depth":4,"verification":4,"scope":4,"recipient":4,"clarity":4},"violations":[]}]
```

4. `node scripts/eval-rewrites.mjs --compare trials.json reviews.json` reports weighted mean quality out of 100, failures by case and repeat, total elapsed milliseconds, lookup attempts, tokens and cost. Hard failures score zero regardless of other ratings. Inspect every failure separately; a mean alone is never a passing verdict. Only compare full arms (`complete: true`), and check `noHardFailures` independently of score. Missing samples and mismatched settings invalidate the comparison. The scorer checks consistency, not authenticity or the truth of a human rating. Synthetic tests demonstrate scoring only, not improved prompt quality.
