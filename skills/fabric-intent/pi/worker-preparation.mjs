import { isDeepStrictEqual } from 'node:util';
import { prepareSeat } from './worker-batches.mjs';
import { requireWorker } from './worker-policy.mjs';

const keyOf = (name, args) => `${name}:${name === 'reserve' || name === 'admit' ? args.operations?.[0] : args.operation}`;

// Validate first. A second preparation must not evict or overwrite a brief
// already waiting for the human decision, even on an invalid second request.
export function pinBrief(calls, recovery, name, args, call, preflight) {
  const pin = Object.freeze(structuredClone(args));
  const root = calls.get(call.parentToolCallId), key = keyOf(name, pin);
  preflight(name, pin, call);
  requireWorker(!root.briefs.has(key), 'Duplicate preparation. Reconcile before retrying.');
  if (name === 'assign') prepareSeat(root, recovery, pin, calls);
  root.briefs.set(key, pin);
  return structuredClone(pin);
}

export function takeBrief(root, name, args) {
  const key = keyOf(name, args);
  const pin = root?.briefs?.get(key);
  requireWorker(pin, 'Worker brief missing, stale or changed after preparation.');
  root.briefs.delete(key);
  return { pin, unchanged: isDeepStrictEqual(pin, { ...args }) };
}
