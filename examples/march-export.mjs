// In-memory illustration only: fixture IDs, no real data, files, network or GDP proof.
import { pathToFileURL } from 'node:url';
import { evaluate, guarded } from '../pi/decision.mjs';

async function main() {
  // 01 — trace fixture: report 01..42, CSV missing 31; read-only comparison.
  const pad = n => String(n).padStart(2, '0');
  const reportIds = Array.from({ length: 42 }, (_, i) => pad(i + 1));
  const csvIds = reportIds.filter(id => id !== '31');
  const missing = reportIds.filter(id => !csvIds.includes(id));
  console.log(
    `01 trace fixture | report=${reportIds.length}, CSV=${csvIds.length}, ` +
    `missing=${missing.join(', ') || 'none'} | no edits`,
  );

  // 02 — local plan requires count 42 and exact sorted IDs, preserving multiplicities.
  const canonical = ids => [...ids].sort().join(' ');
  const planFor = revision => ({
    operation: 'export',
    contract: 'march',
    revision,
    mode: 'local',
    requirements: ['count', 'ids'],
    checks: [
      { rid: 'count', id: 'csv-count', source: 'in-memory-fixture', expected: String(reportIds.length) },
      { rid: 'ids', id: 'csv-ids', source: 'in-memory-fixture', expected: canonical(reportIds) },
    ],
  });
  const observe = (plan, check, actual, ref) => ({
    operation: plan.operation, contract: plan.contract, revision: plan.revision,
    rid: check.rid, id: check.id, source: check.source, ref,
    status: 'observed', actual,
  });

  const r1Ids = reportIds.map(id => id === '31' ? '12' : id);
  const plan1 = planFor('r1');
  const countOnly = [observe(plan1, plan1.checks[0], String(r1Ids.length), 'r1-count-ref')];
  console.log(`02 r1 count only (${countOnly[0].actual}): ${evaluate(plan1, countOnly)}`);

  const r1Rows = [...countOnly, observe(plan1, plan1.checks[1], canonical(r1Ids), 'r1-ids-ref')];
  const twice12 = r1Ids.filter(id => id === '12').length;
  const missingFromR1 = reportIds.filter(id => !r1Ids.includes(id)).join(', ');
  console.log(`02 r1 count + IDs (12 appears ${twice12} times; missing ${missingFromR1}): ${evaluate(plan1, r1Rows)}`);

  const r2Ids = [...csvIds, ...missing].sort();
  const plan2 = planFor('r2');
  const r2Rows = [
    observe(plan2, plan2.checks[0], String(r2Ids.length), 'r2-count-ref'),
    observe(plan2, plan2.checks[1], canonical(r2Ids), 'r2-ids-ref'),
  ];
  console.log(`02 r2 fresh count + IDs (${r2Rows[0].actual} rows): ${evaluate(plan2, r2Rows)}`);

  // 03 — accepted r2 evidence through actual guarded; fresh local mock per alternative.
  const pin = JSON.stringify(plan2);
  function localMock({ revoke = false, dispatch }) {
    const live = { pin, rows: r2Rows.map(row => ({ ...row })), authorized: true, prior: 'clear' };
    let dispatches = 0;
    return {
      inspect: async () => {
        const snapshot = { ...live };
        if (revoke) live.authorized = false;
        return snapshot;
      },
      current: () => ({ ...live }),
      dispatch() { dispatches += 1; return dispatch(); },
      count: () => dispatches,
    };
  }

  const log = (label, mock, result) => {
    const reason = result.reason ? ` | ${result.reason}` : '';
    console.log(`03 ${label} | ${result.status} / ${result.effect} | ` +
      `reconcile=${result.reconcileRequired} | dispatch=${mock.count()}${reason}`);
  };

  const revoked = localMock({ revoke: true, dispatch: () => ({ committed: true }) });
  log('A revoke during inspection', revoked, await guarded(pin, revoked));
  const lost = localMock({ dispatch: () => { throw new Error('lost reply'); } });
  log('B lost reply', lost, await guarded(pin, lost));
  const committed = localMock({ dispatch: () => ({ committed: true }) });
  log('C committed receipt', committed, await guarded(pin, committed));
}

if (import.meta.main || (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)) await main();
