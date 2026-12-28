// Optional, host-owned snapshots. A serialized plan identifies a baseline but
// cannot recreate one, and no target-controlled manifest supplies paths.
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { isAbsolute, join, parse, resolve, sep } from 'node:path';
import { discardAsyncObservation } from './dispatch.mjs';
import { lossless } from './gdp.mjs';
import { hasText } from './text.mjs';

const snapshots = new WeakMap();
const groups = new Set(['tests', 'fixtures', 'configs', 'deps', 'inputs', 'absent']);
const id = 'oracle-integrity';

function selection(files) {
  const entries = new Map();
  for (const [group, paths] of Object.entries(files)) {
    if (!groups.has(group) || !Array.isArray(paths)) throw Error('Invalid baseline selection.');
    for (const name of paths) {
      if (!hasText(name) || /[\0\\:]/u.test(name) || name.split('/').some(part => !part || part === '.' || part === '..') ||
          entries.has(name)) throw Error('Expected distinct, root-relative baseline paths.');
      entries.set(name, group === 'absent');
    }
  }
  if (![...entries.values()].includes(false)) throw Error('Select at least one existing baseline file.');
  return entries;
}

// Check each component before descending, including the project root itself.
// A missing ancestor also establishes absence; an unreadable one does not.
function inspect(path) {
  let current = parse(path).root, stat;
  for (const part of path.slice(current.length).split(sep)) {
    current = join(current, part);
    stat = lstatSync(current, { bigint: true, throwIfNoEntry: false });
    if (!stat) return;
    if (stat.isSymbolicLink()) throw Error('Baseline paths cannot traverse symbolic links.');
    if (current !== path && !stat.isDirectory()) throw Error('Invalid baseline directory.');
  }
  return stat;
}

function rootIdentity(root) {
  if (typeof root !== 'string' || !isAbsolute(root) || resolve(root) !== root)
    throw Error('Expected an absolute, normalized baseline root.');
  const stat = inspect(root);
  if (!stat?.isDirectory()) throw Error('Missing baseline root.');
  return `${stat.dev}:${stat.ino}`;
}

function sameFile(a, b) {
  return b?.isFile() && a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.ctimeNs === b.ctimeNs;
}

function fingerprint(path, stat) {
  if (!stat.isFile()) throw Error('Expected a regular baseline file.');
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!sameFile(stat, fstatSync(fd, { bigint: true }))) throw Error('Baseline file replaced.');
    const hash = createHash('sha256'), buffer = Buffer.allocUnsafe(64 * 1024);
    let size = 0n;
    while (size < stat.size) {
      const n = readSync(fd, buffer, 0, buffer.length, null);
      if (!n) break;
      size += BigInt(n);
      hash.update(buffer.subarray(0, n));
    }
    if (size !== stat.size || readSync(fd, buffer, 0, 1, null) || !sameFile(stat, inspect(path)))
      throw Error('Baseline file changed during read.');
    return `${stat.mode}:${hash.digest('hex')}`;
  } finally {
    closeSync(fd);
  }
}

/** Call once on the trusted original, before edits. Keep the returned check in memory. */
export function freezeBaseline(root, files) {
  const identity = rootIdentity(root), saved = new Map();
  for (const [name, absent] of selection(files)) {
    const path = join(root, name), stat = inspect(path);
    if (absent ? stat : !stat) throw Error('Baseline input does not match the declared presence.');
    saved.set(name, absent ? null : fingerprint(path, stat));
  }
  if (identity !== rootIdentity(root)) throw Error('Baseline root changed during capture.');
  const check = Object.freeze({ id, rid: id, source: `baseline:${randomUUID()}`, expected: 'intact' });
  snapshots.set(check, { root, identity, saved });
  return check;
}

function difference(root, snapshot) {
  if (!snapshot || snapshot.root !== root || rootIdentity(root) !== snapshot.identity) return 'wrong_baseline';
  for (const [name, expected] of snapshot.saved) {
    const path = join(root, name), stat = inspect(path);
    if (expected === null) {
      if (stat) return 'input_added';
    } else {
      if (!stat) return 'input_missing';
      if (fingerprint(path, stat) !== expected) return 'input_changed';
    }
  }
  if (rootIdentity(root) !== snapshot.identity) return 'wrong_baseline';
}

/** A compromised comparison is unverified (HOLD), not an observed regression (REVISE). */
export function checkOracle(root, baseline, target = {}) {
  const snapshot = snapshots.get(baseline);
  let reason;
  try { reason = difference(root, snapshot); }
  catch { reason = 'input_unavailable'; } // Do not include paths or exception text in evidence.
  const { operation, contract, revision } = target;
  return { operation, contract, revision, id, rid: id, source: snapshot && baseline.source,
    ref: randomUUID(), status: reason ? 'unverified' : 'observed', actual: reason ?? 'intact' };
}

/** Decorate engineering(prepare, ...), without replacing any host requirement or proof. */
export function withBaseline(baseline, prepare) {
  if (!snapshots.has(baseline)) throw Error('Expected a live baseline.');
  return async (ctx, tool) => {
    const host = await prepare(ctx, tool);
    const original = host.plan;
    if (!lossless(original)) throw Error('Expected a plain JSON baseline plan.');
    const { requirements, checks } = original;
    const anchors = original.groundTruth?.checks ?? [];
    if (!Array.isArray(requirements) || !requirements.length || !Array.isArray(checks) || !Array.isArray(anchors) ||
        !(checks.length || anchors.length) || requirements.includes(id) ||
        [...checks, ...anchors].some(c => c.id === id || c.rid === id))
      throw Error('Invalid or conflicting baseline contract.');
    const plan = { ...original, requirements: [...requirements, id], checks: [...checks, baseline] };
    // Keep lazy reads, prototype methods, and the receiver (including private fields).
    // Do not enumerate unrelated host data or read accounting on a reused proof.
    return { plan,
      get jobs() { return host.jobs; },
      get receipt() { return host.receipt; },
      get account() {
        const account = host.account;
        return account === undefined ? undefined : account.bind(host);
      },
      current(receipt, source) {
        // Do not ask the host to run a known-changed suite. Also catch drift
        // during the observation, even if the host reports a passing result.
        const before = checkOracle(ctx.cwd, baseline, plan);
        if (before.status !== 'observed') return { revision: plan.revision, rows: [before] };
        const live = host.current(receipt, source);
        if (discardAsyncObservation(live) || !Array.isArray(live?.rows)) throw Error('Invalid host observations.');
        return { revision: live.revision, groundTruth: live.groundTruth,
          rows: [...live.rows, checkOracle(ctx.cwd, baseline, plan)] };
      },
    };
  };
}
