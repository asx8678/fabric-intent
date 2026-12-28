// Fabric Intent reviews v1. A Fabric async function body, not a Node
// module. No ambient provider authority: each operation goes through the
// calling root's approval, disclosure, budget, and cancellation boundaries.
type Scope = { grant: string; task: string; revision: string; boundary: string; model: string; thinking: string };
type Seat = { worker: string; operation: string; question: string; prompt: string };
type Receipt = Record<string, unknown>;
type Snapshot = {
  enabled: boolean; availability: string; grant: string; task?: string; roleProfile: string;
  reviewAuthorization?: { maxParallel: number }; requestBudget: { remaining: number };
  inputId?: string; heldSlots?: number; workers: Receipt[];
  opinionLimits?: { questionUtf16: number; combinedUtf16: number };
  routes: { model: string; activation: string; roles: string[]; efforts: string[];
    blocked?: { secondOpinion?: string }; remaining: number | null }[];
};

// Check the objects we unpack before copying them. A misplaced constraint
// must not disappear when a seat is combined with the approved route.
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
}

function hasFields(value: unknown, required: string[], optional: string[] = []) {
  return isRecord(value) && required.every(k => Object.prototype.hasOwnProperty.call(value, k)) &&
    Object.keys(value).every(k => required.includes(k) || optional.includes(k));
}

function hasStrings(value: object, fields: string[]) {
  return hasFields(value, fields) && Object.values(value).every(v => typeof v === 'string');
}

function copyScope(scope: Scope) {
  if (!hasStrings(scope, ['grant', 'task', 'revision', 'boundary', 'model', 'thinking']))
    throw Error('Invalid Intent reviews scope. Put dependencies in collect.after.');
  return { ...scope };
}

function copySeats(seats: Seat[]) {
  if (!Array.isArray(seats)) throw Error('Invalid Intent reviews seat list.');
  return Array.from(seats, s => {
    if (!hasStrings(s, ['worker', 'operation', 'question', 'prompt']))
      throw Error('Invalid Intent reviews seat. Supply only worker, operation, question and prompt as strings. ' +
        'Use collect.after or request.jobs[].dependsOn for dependencies.');
    return { ...s };
  });
}

// Pure-JS FIPS 180-4 SHA-256 over UTF-8, matching host node:crypto createHash('sha256').
const sha256K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
function utf8Bytes(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let cp = text.codePointAt(i)!;
    if (cp > 0xffff) i++;
    else if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return out;
}
function sha256Hex(text: string): string {
  const bytes = utf8Bytes(text);
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while ((bytes.length % 64) !== 56) bytes.push(0);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  bytes.push((hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff,
    (lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff);
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Array<number>(64);
  const rotr = (v: number, n: number) => (v >>> n) | (v << (32 - n));
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      const j = off + i * 4;
      w[i] = ((bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + sha256K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map(n => n.toString(16).padStart(8, '0')).join('');
}
function briefHash(role: string, question: unknown, prompt: string): string {
  const payload = role === 'worker' ? [role, prompt] : [role, question, prompt];
  return sha256Hex(JSON.stringify(payload));
}

// Older hosts also advertise plannerVersion 1. Check the live delivery
// contract after local validation but before booking IDs or spending.
let deliveryProtocol: number | undefined;
let protocolNegotiated = false;
async function requireConfirmation() {
  type Field = { type?: string; items?: { type?: string }; maxItems?: number };
  type Contract = { type?: string; required?: string[]; properties?: Record<string, Field> };
  const describe = async (ref: string) => await fabric.tools.describe({ ref }).catch(() => undefined) as
    { ref?: string; inputSchema?: Contract } | undefined;
  const action = await describe('intent.confirm');
  const workers = await describe('intent.workers');
  const echo = workers?.inputSchema?.properties?.received;
  const proto = workers?.inputSchema?.properties?.deliveryProtocol;
  const pages = workers?.inputSchema?.properties?.presented;
  const contract = action?.inputSchema;
  const keys = contract?.required;
  if (action?.ref !== 'intent.confirm' || contract?.type !== 'object' || !Array.isArray(keys) || keys.length !== 3 ||
      !['grant', 'run', 'handoff'].every(key => keys.includes(key) && contract.properties?.[key]?.type === 'string') ||
      workers?.ref !== 'intent.workers' || workers.inputSchema?.type !== 'object' ||
      echo?.type !== 'array' || echo.items?.type !== 'string' || (echo.maxItems ?? 15) < 15 ||
      (proto !== undefined && (proto.type !== 'integer' || pages?.type !== 'array' ||
        pages.items?.type !== 'string' || (pages.maxItems ?? 15) < 15)))
    throw Error('This workflow requires intent.confirm and compatible intent.workers delivery and paging. Reload the matching Intent worker extension.');
  // 6.9.0 advertises the same fields but accepts only v2. Require the
  // completed-turn protocol before booking a seat with a versioned host.
  deliveryProtocol = proto?.type === 'integer' ? 3 : undefined;
}

function batchSize(left: number, slots: number, busy: number, task: number, model: number | null) {
  if (left > task || (model !== null && left > model)) return 0;
  return Math.max(0, Math.min(left, slots - busy));
}

// Only the caller that awaited a confirmation may commit it at the next
// status check. Keep these one-use IDs out of reports and recovery pages,
// and delete echoed IDs only after intent.workers succeeds.
const received = new Map<string, string | undefined>();
async function getLive(required: { worker: string }[] = [], batch = false, presented?: string[]): Promise<Snapshot> {
  const focus = required.map(s => s.worker);
  const ids = [...received.keys()].slice(0, 15);
  const args = { focus, ...(deliveryProtocol && { deliveryProtocol }) };
  const read = async (extra: Record<string, unknown> = {}) => {
    const snapshot = await fabric.tools.call({ ref: 'intent.workers', args: { ...args, ...extra } }) as Snapshot;
    if (typeof snapshot?.enabled !== 'boolean' || (snapshot.enabled && (!Array.isArray(snapshot.workers) ||
        snapshot.workers.some(w => typeof w?.worker !== 'string')))) throw Error('Missing worker status');
    if (deliveryProtocol) protocolNegotiated = true;
    return snapshot;
  };
  if (!ids.length) return await read(presented ? { presented } : {});
  const echo: Record<string, unknown> = { received: ids };
  // Keep each batch private until the terminal report is sized and checked.
  const pages = ids.flatMap(id => received.get(id) ?? []);
  if (deliveryProtocol && (batch || pages.length)) echo.presented = batch ? [] : pages;
  const snapshot = await read(echo);
  for (const id of ids) received.delete(id);
  // A result hook can detach the echo snapshot before withdrawing a route.
  // Read once after that hook finishes, without replaying any delivery ID.
  return deliveryProtocol && !batch ? await read() : snapshot;
}

function workersById(live: Snapshot) {
  const index = new Map<unknown, Receipt>();
  for (const row of live.workers ?? []) index.set(row.worker, row);
  return index;
}

function checkReceipt(row: Receipt, current: Receipt | undefined, expected: Receipt): row is Receipt & { run: string } {
  if (!current || current.deliveryPending || typeof row?.run !== 'string' || !row.run || current.run !== row.run ||
      !checkpoint(row) || row.status !== current.status || row.replyIssue !== current.replyIssue) return false;
  if (expected.inputId !== undefined && typeof current.recoveryChars !== 'number') return false;
  if (row.status !== 'READY_FOR_REVIEW' && current.diagnosticVerified !== true) return false;
  for (const r of [row, current]) {
    if (r.stale || (r.truncated && r.replyIssue !== 'truncated') ||
        Object.entries(expected).some(([key, value]) => r[key] !== value)) return false;
  }
  // A newer confirmed sibling changes escalation eligibility, not this body.
  if (current.supersededForEscalation) row.supersededForEscalation = true;
  else delete row.supersededForEscalation;
  return true;
}

function currentReceipts(scope: Scope, required: Seat[], rows: Receipt[], live: Snapshot) {
  const { grant, ...target } = scope;
  if (!live.enabled || live.grant !== grant || !live.roleProfile || !live.inputId || rows.length !== required.length) return [];
  const workers = workersById(live);
  const runs = new Set<string>();
  return rows.filter((r, i) => {
    const seat = required[i]; // parallel returns input order, not completion order
    const current = workers.get(seat.worker);
    const expectedBrief = briefHash('secondOpinion', seat.question, seat.prompt);
    const expected: Receipt = {
      ...target, inputId: live.inputId, role: 'secondOpinion', worker: seat.worker, operation: seat.operation,
      ...((typeof r?.briefHash === 'string' || typeof current?.briefHash === 'string') && { briefHash: expectedBrief }),
    };
    if (r?.grant !== grant || !checkReceipt(r, current, expected) || runs.has(r.run)) return false;
    runs.add(r.run);
    return true;
  });
}

function checkpoint(r: Receipt) {
  return r.status === 'READY_FOR_REVIEW' || r.status === 'QUESTION' || r.status === 'BLOCKED';
}

function allReady(count: number, verified: Receipt[]) {
  return count > 0 && verified.length === count &&
    verified.every(r => r.status === 'READY_FOR_REVIEW' && !r.truncated && !r.replyIssue);
}

function covered(scope: Scope, required: Seat[], rows: Receipt[], live: Snapshot) {
  return allReady(required.length, currentReceipts(scope, required, rows, live));
}


function validBriefs(required: Seat[], live: Snapshot) {
  const limits = live.opinionLimits;
  const token = (v: string) => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(v);
  // In Unicode mode Cs matches only lone surrogates, not valid pairs.
  const text = (v: string) => typeof v === 'string' && !/\p{Cs}/u.test(v) && /[^\s\p{Cc}\p{Cf}\p{M}\p{Default_Ignorable_Code_Point}\u2800]/u.test(v);
  return limits && required.every(s => token(s.worker) && token(s.operation) && text(s.question) && text(s.prompt) &&
    s.question.length <= limits.questionUtf16 && s.question.length + s.prompt.length <= limits.combinedUtf16);
}

// Leave space for formatting under the stock 50,000-character output cap.
const pageChars = 30000;
function report(stage: { covered: boolean; rows: Receipt[]; notStarted: string[]; reason?: string }, paged = false) {
  const inline = { ...stage, next: null };
  // A sibling can change the escalation flag during the final status read.
  if (!paged && JSON.stringify(inline).length + stage.rows.reduce((n, row) => n + escalationRoom(row), 0) <= pageChars) return inline;
  // Retain status and diagnostics, but page every body, including questions.
  const rows = stage.rows.map(({ text, ...receipt }) => receipt);
  return { ...stage, rows, next: 0 };
}

// A correction or loss of scope can arrive while the confirmation is in flight.
// Retain local handles and attempt phases only, even if the route was removed.
function withdrawn(row: Receipt): Receipt {
  const { grant, worker, operation, run, task, revision, boundary, model, thinking, role } = row;
  const requests = Array.isArray(row.requests) ? row.requests.flatMap(r =>
    r?.phase === 'primary' || r?.phase === 'summary' ? [{ phase: r.phase }] : []) : [];
  return { grant, worker, operation, run, task, revision, boundary, model, thinking, role, requests,
    status: 'BLOCKED', stale: true, replyIssue: 'superseded', truncated: false,
    text: 'Review no longer current. Recheck the input and worker scope before continuing.' };
}

function unverified({ worker, operation }: Receipt): Receipt {
  return { worker, operation, status: 'UNVERIFIED' };
}

// Older hosts retain just the stop handle on deselection. A temporary
// UNAVAILABLE entry has no run and must stay eligible for a fresh read.
function withheld(row: Receipt, current?: Receipt) {
  const local = current && checkpoint(current) && current.run === row.run &&
    current.operation === row.operation && current.model === row.model &&
    current.task === undefined && current.revision === undefined && current.requests === undefined;
  return typeof row.run === 'string' && (!current || current.stale || local) ? withdrawn(row) : unverified(row);
}

// Confirm only after the guest has the actual receipt and verified it fits.
// The challenge is single-use and root-local; never persist or return it.
async function fetchReceipt(action: 'assign' | 'recover', args: Record<string, unknown>) {
  const callArgs = deliveryProtocol && !protocolNegotiated
    ? { ...args, deliveryProtocol } : args;
  const value = await fabric.tools.call({ ref: 'intent.' + action, args: callArgs }) as Receipt;
  if (deliveryProtocol && !protocolNegotiated) protocolNegotiated = true;
  if (!value || typeof value.text !== 'string' || value.grant !== args.grant || value.worker !== args.worker ||
      value.operation !== args.operation || typeof value.run !== 'string' || !value.run ||
      (action === 'recover' && value.run !== args.replyTo)) throw Error('Missing original receipt');
  const { handoff, ...row } = value;
  return { row, handoff };
}

async function confirmReceipt(row: Receipt, handoff: unknown): Promise<Receipt> {
  if (row.status === 'READY_FOR_REVIEW') {
    if (typeof handoff !== 'string' || row.stale || row.replyIssue) throw Error('Unconfirmed reply');
    const ack = await fabric.tools.call({ ref: 'intent.confirm', args: { grant: row.grant, run: row.run, handoff } }) as Receipt;
    if (ack.confirmed === null) return withdrawn(row);
    if (ack.confirmed !== row.run || typeof ack.delivery !== 'string' || !ack.delivery) throw Error('Unconfirmed reply');
    received.set(ack.delivery, row.inputId ? String(row.run) : undefined);
  }
  return row;
}

async function pendingReceipt(action: 'assign' | 'recover', args: Record<string, unknown>): Promise<Receipt> {
  const { row, handoff } = await fetchReceipt(action, args);
  return await confirmReceipt(row, handoff);
}

// Unlike a wave, a direct call has no subsequent join. Validate the exact
// checkpoint here even if middleware copied the acknowledgement before a pause.
async function receive(action: 'assign' | 'recover', args: Receipt) {
  await requireConfirmation();
  const row = await pendingReceipt(action, args);
  // Even a null acknowledgement can be a temporary outage. Resolve it
  // against the focused status before reporting a permanent withdrawal.
  const { grant, worker, operation, task, revision, boundary, model, thinking } = args;
  if (typeof worker !== 'string') throw Error('Missing worker');
  let live: Snapshot;
  try { live = await getLive([{ worker }]); }
  catch { return unverified(row); }
  const current = workersById(live).get(worker);
  const reserved = action === 'recover' || row.inputId !== undefined;
  const role = action === 'recover' ? 'secondOpinion' : args.role ?? 'worker';
  const expectedBrief = action === 'assign' && typeof args.prompt === 'string'
    ? briefHash(String(role), args.question, args.prompt) : undefined;
  const expected: Receipt = {
    worker, operation, task, revision, boundary, model, thinking, role,
    inputId: reserved ? live.inputId : undefined,
    ...(expectedBrief && (typeof row.briefHash === 'string' || typeof current?.briefHash === 'string') && { briefHash: expectedBrief }),
  };
  // A continuation during the echo can put a different run in the fresh
  // snapshot. Retain the original stop handle, never the newer answer.
  if (!live.enabled || live.grant !== grant || ((reserved || live.reviewAuthorization) && !live.inputId) ||
      (typeof current?.run === 'string' && current.run !== row.run))
    return row.stale ? row : withdrawn(row);
  return checkReceipt(row, current, expected) ? row : withheld(row, current);
}

function joined(stage: Parameters<typeof report>[0], live: Snapshot | 'stale' | 'interrupted', verified: Receipt[] = [], paged = false) {
  const workers = typeof live === 'string' ? undefined : workersById(live);
  let recoverable = live === 'interrupted' && stage.rows.length > 0;
  const rows = stage.rows.map(r => {
    if (verified.includes(r)) return r;
    if (live === 'interrupted') return unverified(r);
    const w = workers?.get(r.worker);
    const { text, ...receipt } = withheld(r, w);
    if (receipt.status === 'UNVERIFIED' && w && live !== 'stale' && (w.status === 'UNAVAILABLE' ||
        (w.inputId === live.inputId && w.operation === r.operation && checkpoint(w) &&
          typeof w.recoveryChars === 'number'))) recoverable = true;
    return receipt;
  });
  const result = report({ ...stage, rows }, paged);
  return recoverable ? { ...result, next: 0 } : result;
}

// Only release verified runs whose bodies made the actual report. This also
// handles a small earlier wave followed by a question with no delivery ID.
async function finish(stage: Parameters<typeof report>[0], live: Snapshot, verified: Receipt[], required: Seat[]) {
  const result = joined(stage, live, verified);
  if (!deliveryProtocol || !verified.some(r => r.status === 'READY_FOR_REVIEW')) return result;
  const presented = result.rows.flatMap(r => r.status === 'READY_FOR_REVIEW' && typeof r.run === 'string' &&
    typeof r.text === 'string' ? [r.run] : []);
  let now: Snapshot;
  try { now = await getLive(required, false, presented); }
  catch { return joined({ ...stage, covered: false, reason: 'Reconcile delivery' }, 'interrupted'); }
  if (!now.enabled || now.grant !== live.grant || now.inputId !== live.inputId)
    return joined({ ...stage, covered: false, reason: 'Check grant and input' }, 'stale');
  const workers = workersById(now);
  const keep = verified.filter(row => {
    const { worker, operation, role, model, thinking, task, revision, boundary, inputId, briefHash } = row;
    return checkReceipt(row, workers.get(worker), { worker, operation, role, model, thinking, task, revision, boundary, inputId, briefHash });
  });
  // Never turn a compact receipt into an inline answer just because a
  // sibling was withdrawn during the final read. Refresh compact flags too.
  if (keep.length === verified.length) return presented.length ? result : joined(stage, now, keep, true);
  return joined({ ...stage, covered: false, reason: stage.reason ?? 'Incomplete batch' }, now, keep, !presented.length);
}

function sendWave(wave: { scope: Scope; seat: Seat }[]) {
  return workflow.parallel(wave.map(({ scope, seat }) => async (): Promise<Receipt> => {
    try {
      return await pendingReceipt('assign', { ...scope, ...seat, role: 'secondOpinion' });
    } catch { return unverified(seat); }
  }), { concurrency: wave.length });
}

// Mixed models: propose first. Supply the reviewed proposal in a fresh root.
type PlannedScope = {grant:string; inputId:string; task:string; revision:string; boundary:string};
type RequestPlan = PlannedScope & {allowance:number; jobs:Record<string,unknown>[]; preferences?:Record<string,unknown>[]; maxParallel?:number; distinctModels?:boolean; diversify?:boolean};
type Proposal = PlannedScope & {status:string; next:string[]; assignments:{id:string; model?:string; thinking?:string; mode?:string; requires?:Receipt[]}[]};
async function propose(plan: RequestPlan) {
  const result = await fabric.tools.call({ref:'intent.workers',args:{plan}}) as {plan?:Proposal};
  if (!result.plan) throw Error('Planner unavailable');
  return result.plan;
}
// Compare the complete JSON value. Object key order carries no meaning,
// while seat order and every value are part of the reviewed proposal.
function proposalKey(value: Proposal) {
  return JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
}
async function reviewWave(request:RequestPlan, approved:Proposal, seats:Seat[]) {
  seats = copySeats(seats);
  const input:RequestPlan = JSON.parse(JSON.stringify(request));
  const pin = proposalKey(approved);
  const stop = (reason:string) => report({covered:false,reason,rows:[],notStarted:seats.map(s=>s.operation)});
  await requireConfirmation();
  const plan = await propose(input);
  if (proposalKey(plan)!==pin || !seats.length || seats.length!==plan.next.length ||
      !seats.every((s,i)=>s.worker===plan.next[i] && s.operation===s.worker)) return stop('Recheck proposal');
  const {grant,task,revision,boundary,inputId}=plan;
  const before=await getLive(seats);
  if (before.grant!==grant || before.inputId!==inputId || !validBriefs(seats,before)) return stop('Check scope and briefs');
  const wave=seats.map(s=>{
    const row=plan.assignments.find(r=>r.id===s.worker);
    if (row?.mode!=='reserve' || !row.model || !row.thinking) throw Error('Expected automatic opinions only');
    const scope:Scope={grant,task,revision,boundary,model:row.model,thinking:row.thinking};
    return {scope,seat:s,requires:row.requires};
  });
  let reservedAny = false;
  try {
    for (const {scope,seat,requires} of wave) {
      const ack=await fabric.tools.call({ref:'intent.reserve',args:{...scope,operations:[seat.operation],workers:[seat.worker],
        ...(requires && {requires})}}) as {reserved:number};
      if (ack.reserved!==1) return stop(reservedAny ? 'Unconfirmed reservation; reconcile IDs' : 'Unconfirmed reservation');
      reservedAny = true;
    }
    for (const {scope,seat} of wave) {
      const ack=await fabric.tools.call({ref:'intent.admit',args:{...scope,operations:[seat.operation]}}) as {admitted:string[]};
      if (ack.admitted.length!==1 || ack.admitted[0]!==seat.operation) return stop('Slots changed; reconcile IDs');
    }
  } catch { return stop('Reservation or admission refused; reconcile IDs'); }
  const rows = await sendWave(wave);
  let now:Snapshot;
  try {now=await getLive(seats,true);} catch {return joined({covered:false,rows,notStarted:[],reason:'Reconcile delivery'},'interrupted');}
  if (!now.enabled || now.grant !== grant || now.inputId !== inputId)
    return joined({ covered: false, rows, notStarted: [], reason: 'Check grant and input' }, 'stale');
  const verified = wave.flatMap(({ scope, seat }, i) => currentReceipts(scope, [seat], [rows[i]], now));
  const allOk = allReady(seats.length, verified);
  return finish({ covered: allOk, rows, notStarted: [],
    ...(!allOk && { reason: 'Incomplete wave' }) }, now, verified, seats);
}

// Single-route groups.
type Parent = { required: Seat[]; stage: ReturnType<typeof report> };
function copyParent(parent: Parent) {
  if (!hasFields(parent, ['required', 'stage']) ||
      !hasFields(parent.stage, ['covered', 'rows'], ['notStarted', 'reason', 'next']))
    throw Error('Invalid Intent reviews prerequisite. Use collect.after with required and stage.');
  const { covered, rows, notStarted, reason, next } = parent.stage;
  if (typeof covered !== 'boolean' || !Array.isArray(rows) || !rows.every(isRecord) ||
      (notStarted !== undefined && (!Array.isArray(notStarted) || !notStarted.every(id => typeof id === 'string') ||
        (covered && notStarted.length))) || (reason !== undefined && typeof reason !== 'string') ||
      (next !== undefined && next !== null && next !== 0)) throw Error('Invalid Intent reviews report in collect.after.');
  return { required: copySeats(parent.required), stage: { covered, next, rows: rows.map(r => ({ ...r })) } };
}

async function collect(scope: Scope, required: Seat[], allowance: number, after?: Parent) {
  // Snapshot before the first await. The same approved fields must reach dispatch.
  required = copySeats(required);
  scope = copyScope(scope);
  const parent = after === undefined ? undefined : copyParent(after);
  const rows: Receipt[] = [];
  let submitted = 0, reserved = false, inputId: string | undefined;
  let live: Snapshot | undefined;
  const hold = (reason: string, state?: 'stale' | 'interrupted') => {
    const stage = { covered: false, reason, rows, notStarted: required.slice(submitted).map(s => s.operation) };
    if (state) return joined(stage, state);
    return live && rows.length ? finish(stage, live, rows, required) : report(stage);
  };
  if (parent && (parent.stage.covered !== true || parent.stage.next !== null))
    return hold('Incomplete prerequisite');
  if (!required.length || !Number.isSafeInteger(allowance) || required.length > allowance ||
      new Set(required.map(s => s.worker)).size !== required.length ||
      new Set(required.map(s => s.operation)).size !== required.length) return hold('Check plan and allowance');

  await requireConfirmation();
  for (;;) {
    try { live = await getLive(required, true); }
    catch { return hold('Discovery failed', 'interrupted'); }
    inputId ??= live.inputId;
    if (!live.enabled || !inputId || live.inputId !== inputId || live.grant !== scope.grant)
      return hold('Check grant and input', 'stale');
    const missingParent = parent && !covered(scope, parent.required, parent.stage.rows, live);
    const verified = submitted ? currentReceipts(scope, required.slice(0, submitted), rows, live) : [];
    if (missingParent || (submitted && !allReady(submitted, verified))) {
      return finish({ covered: false, reason: missingParent ? 'Incomplete prerequisite' : 'Incomplete batch',
        rows, notStarted: required.slice(submitted).map(s => s.operation) }, live, verified, required);
    }
    if (submitted === required.length) return finish({ covered: true, rows, notStarted: [] }, live, verified, required);
    if (!reserved && !validBriefs(required, live)) return hold('Check review briefs and host limits');
    const taken = new Set(live.workers.map(w => w.worker));
    if (required.slice(submitted).some(s => taken.has(s.worker))) return hold('Use fresh worker IDs');
    if (!live.roleProfile || !live.reviewAuthorization || (live.task && live.task !== scope.task)) return hold('Check grant');
    const route = live.routes.find(r => r.model === scope.model && r.activation === 'auto' &&
      r.roles.includes('secondOpinion') && r.efforts.includes(scope.thinking));
    if (route?.blocked?.secondOpinion === 'parallel_limit') return hold('Insufficient slots or attempts');
    if (live.availability !== 'available') return hold('Check grant');
    if (!route || route.blocked?.secondOpinion) return hold('Route unavailable');
    const busy = live.workers.filter(w => w.status === 'RUNNING').length + (live.heldSlots ?? 0);
    const n = batchSize(required.length - submitted, live.reviewAuthorization.maxParallel,
      busy, live.requestBudget.remaining, route.remaining);
    if (!n) return hold('Insufficient slots or attempts');
    if (!reserved) {
      try {
        const ack = await fabric.tools.call({ ref: 'intent.reserve', args: {
          ...scope, operations: required.map(s => s.operation), workers: required.map(s => s.worker),
          ...(parent && { requires: parent.stage.rows.map(({ worker, operation, run, briefHash: rowBrief }, i) => ({
            worker, operation, run,
            ...(typeof rowBrief === 'string' && { briefHash: briefHash('secondOpinion', parent.required[i].question, parent.required[i].prompt) }),
          })) })
        } }) as { reserved: number };
        if (ack.reserved !== required.length) return hold('Reservation unconfirmed');
      } catch { return hold('Plan not reserved'); }
      reserved = true;
      continue; // approval may have changed slot availability
    }
    const proposed = required.slice(submitted, submitted + n);
    const operations = proposed.map(s => s.operation);
    let batch: Seat[];
    try {
      const { admitted } = await fabric.tools.call({ ref: 'intent.admit', args: {
        ...scope, operations
      } }) as { admitted: string[] };
      if (!Array.isArray(admitted) || !admitted.length || admitted.length > n ||
          !admitted.every((id, i) => id === operations[i])) return hold('No confirmed slots', 'interrupted');
      batch = proposed.slice(0, admitted.length);
    } catch { return hold('Wave not admitted', 'interrupted'); }
    submitted += batch.length;
    rows.push(...await sendWave(batch.map(seat => ({ scope, seat }))));
  }
}

// A new sibling may add this field between the size hint and the final join.
function escalationRoom(row: Receipt) {
  return row.status === 'READY_FOR_REVIEW' && !row.supersededForEscalation
    ? ',"supersededForEscalation":true'.length : 0;
}

// A pending answer is eligible here. Only the final join can establish delivery.
function matchesRecovery(row: Receipt, expected: Receipt) {
  return checkpoint(row) && !row.stale && (!row.truncated || row.replyIssue === 'truncated') &&
    Object.entries(expected).every(([key, value]) => row[key] === value);
}

// The cursor counts original seats, including missing results.
async function recoverCompleted(scope: Scope, required: Seat[], start = 0) {
  required = copySeats(required);
  scope = copyScope(scope);
  if (!Number.isSafeInteger(start) || start < 0 || start > required.length) throw Error('Invalid page');
  if (new Set(required.map(s => s.worker)).size !== required.length ||
      new Set(required.map(s => s.operation)).size !== required.length)
    throw Error('Invalid Intent reviews recovery. Use distinct workers and operations.');
  await requireConfirmation();
  const live = await getLive(required), workers = workersById(live);
  const rows: Receipt[] = [], seats: Seat[] = [];
  const stopped = () => ({ covered: false, rows: [], unresolved: required.slice(start).map(s => s.operation), next: null });
  const { grant, ...target } = scope;
  if (!live.enabled || live.grant !== grant || !live.inputId || !live.roleProfile ||
      (live.task && live.task !== scope.task)) return stopped();
  const legacy = !deliveryProtocol && !('deliveryProtocol' in live);
  const end = Math.min(required.length, start + 5);
  // Reserve room for the envelope and every possible unresolved ID.
  let i = start, chars = JSON.stringify({ covered: false, rows, next: null,
    unresolved: required.slice(start, end).map(s => s.operation) }).length;
  for (; i < end; i++) {
    const seat = required[i], { worker, operation } = seat;
    const w = workers.get(worker);
    if (w && typeof w.run === 'string' && w.run && typeof w.recoveryChars === 'number') {
      // Bind both sides before accepting a handoff. Only older hosts may
      // omit the brief hash, and then both sides must omit it.
      const expected = { ...target, worker, operation, inputId: live.inputId, role: 'secondOpinion',
        briefHash: legacy && w.briefHash === undefined ? undefined : briefHash('secondOpinion', seat.question, seat.prompt) };
      if (!matchesRecovery(w, expected)) continue;
      // Don't fetch and discard the first answer of the next page. Never
      // trust the hint alone: the receipt can change while the read is pending.
      if (rows.length && chars + w.recoveryChars + escalationRoom(w) + 1 > pageChars) break;
      try {
        const { row, handoff } = await fetchReceipt('recover', { ...scope, worker, operation, replyTo: w.run });
        if (row.status !== w.status || row.replyIssue !== w.replyIssue || !matchesRecovery(row, expected)) continue;
        const size = JSON.stringify(row).length + escalationRoom(row) + 1;
        if (typeof row.text !== 'string' || (!rows.length && chars + size > pageChars)) throw Error('Missing or oversized reply');
        if (chars + size > pageChars) break;
        const confirmed = await confirmReceipt(row, handoff);
        chars += size;
        seats.push(seat);
        rows.push(confirmed);
      } catch {
        // Even the first body can be withdrawn during delivery. Keep queued
        // delivery IDs for the final status check if this probe fails transiently.
        try {
          const now = await getLive(required);
          if (now.inputId !== live.inputId || now.grant !== scope.grant) return stopped();
        } catch {}
      }
    }
  }
  const final = rows.length ? await getLive(required) : live;
  if (final.inputId !== live.inputId || final.grant !== scope.grant) return stopped();
  const keep = currentReceipts(scope, seats, rows, final);
  const resolved = new Set(keep.map(r => r.operation));
  const unresolved = required.slice(start, i).map(s => s.operation).filter(id => !resolved.has(id));
  return { covered: false, rows: keep, unresolved, next: i < required.length ? i : null };
}

// Entrypoint: structured JSON only. Never evaluate a brief as code.
type ReviewCommand = { version: 1 } & (
  | { action: 'propose'; request: RequestPlan }
  | { action: 'reviewWave'; request: RequestPlan; approved: Proposal; seats: Seat[] }
  | { action: 'collect'; scope: Scope; required: Seat[]; allowance: number; after?: Parent }
  | { action: 'recoverPage'; scope: Scope; required: Seat[]; start: number }
  | { action: 'assign' | 'recover'; args: Record<string, unknown> }
);
const command = input as ReviewCommand;
if (!isRecord(command) || command.version !== 1) throw Error('Expected Intent reviews v1');
// A misspelled dependency must not silently turn into an independent send.
const fields: Record<string, string[]> = {
  propose:['request'], reviewWave:['request','approved','seats'],
  collect:['scope','required','allowance'], recoverPage:['scope','required','start'],
  assign:['args'], recover:['args'],
};
const needed = typeof command.action === 'string' && Object.prototype.hasOwnProperty.call(fields, command.action)
  ? fields[command.action] : undefined;
if (!needed || !hasFields(command, ['version', 'action', ...needed], command.action === 'collect' ? ['after'] : []) ||
    (command.action === 'propose' && !isRecord(command.request)) ||
    (command.action === 'reviewWave' && (!isRecord(command.request) || !isRecord(command.approved))) ||
    ((command.action === 'assign' || command.action === 'recover') && !isRecord(command.args)))
  throw Error('Invalid Intent reviews command');
switch (command.action) {
  case 'propose': return await propose(command.request);
  case 'reviewWave': return await reviewWave(command.request, command.approved, command.seats);
  case 'collect': return await collect(command.scope, command.required, command.allowance, command.after);
  case 'recoverPage': return await recoverCompleted(command.scope, command.required, command.start);
  case 'assign': case 'recover': {
    const row = await receive(command.action, command.args);
    // Preserve the original host receipt internally, but return only local
    // attempt phases for a withdrawn reply at the public program boundary.
    return row.stale ? withdrawn(row) : row;
  }
  default: throw Error('Unknown Intent reviews action');
}
