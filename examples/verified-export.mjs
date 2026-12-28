// Run from the project root with local GDP-wired. Only the mock dispatch runs.
import assert from 'node:assert/strict';
import { guarded, proofSpec, runProofs } from '../pi/decision.mjs';
import { localGDP } from '../skills/fabric-intent/pi/gdp.mjs';

const orders = { A: '2025-03-01T04:59Z', B: '2025-03-01T05:00Z', C: '2025-03-15T16:00Z',
  D: '2025-04-01T03:59Z', E: '2025-04-01T04:00Z' };
const target = { operation: 'export', contract: 'march-2025', revision: 'exporter-1' };
const count = { rid: 'orders', id: 'count', source: 'csv', expected: '3' };
const membership = { rid: 'orders', id: 'ids', source: 'csv', expected: '["B","C","D"]' };
const policy = { authority: 'billing/NY', revision: 'policy-1', observerRevision: 'reader-1', checks: [membership] };

// Minutes since 28 February at 00:00 UTC. New York switched to daylight
// saving time on 9 March at 07:00 UTC. Prove the local filter's exact UTC interval.
function march({ rule, nat, bool, when }) {
  const day = 1440, hour = 60;
  const r = rule('March').inputs({ at: nat }).state({ include: bool.from(false) }).step(({ at }) => {
    const local = at.minus(when(at.lt(9 * day + 7 * hour), 5 * hour, 4 * hour));
    return { include: local.atLeast(day).and(local.lt(32 * day)) };
  });
  const law = r.stepLaw('billing interval', ({ at }, after) =>
    after.include.iff(at.atLeast(day + 5 * hour).and(at.lt(32 * day + 4 * hour))));
  const trace = Object.values(orders).map(time => ({ at: (Date.parse(time) - Date.parse('2025-02-28T00:00Z')) / 60000 }));
  return { id: 'interval', method: 'proveSteps', args: [r, [], [law], { from: 'any' }], witness: { trace } };
}

export async function verifiedExport() {
  const { sdk } = await localGDP();
  const jobs = [march(sdk)];
  const pin = JSON.stringify({ ...target, mode: 'local', engineering: true, proofs: jobs.map(proofSpec),
    requirements: ['orders'], checks: [count], groundTruth: policy });
  const proof = await runProofs(pin, jobs);
  assert.equal(proof.status, 'PROVEN', proof.reason);
  let dispatches = 0;
  async function check(timeZone, receipt, groundTruth = policy) {
    const result = await guarded(pin, {
      engineering: true, requireGroundTruth: true,
      current() {
        // Observe an independent implementation using the runtime time-zone database.
        const clock = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit' });
        const ids = Object.keys(orders).filter(id => clock.format(Date.parse(orders[id])) === '03/2025');
        const row = ({ rid, id, source }, actual) => ({ ...target, rid, id, source, ref: 'csv-' + id, status: 'observed', actual });
        return { pin, authorized: true, prior: 'clear', receipt, groundTruth, rows: [
          row(count, String(ids.length)), { ...row(membership, JSON.stringify(ids.sort())), authority: groundTruth.authority,
            authorityRevision: groundTruth.revision, observerRevision: groundTruth.observerRevision },
        ] };
      },
      dispatch() { dispatches++; return { committed: true }; },
    });
    return result.status;
  }
  const zone = 'America/New_York';
  return { correct: await check(zone, proof), wrongIds: await check('UTC', proof),
    stalePolicy: await check(zone, proof, { ...policy, revision: 'policy-2' }),
    missingProof: await check(zone, undefined), dispatches, telemetry: proof.telemetry };
}

if (import.meta.main) console.log(JSON.stringify(await verifiedExport(), null, 2));
