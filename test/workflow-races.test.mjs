import assert from 'node:assert/strict';
import { workflowCase } from './workflow-fixture.mjs';

for (const sameRevision of [true, false]) workflowCase('workflow-late-recovery',
  `a completion during recovery updates only matching receipts: same revision=${sameRevision}`,
  async ({ execute, observe, sent }) => {
    const first = await execute(`return await collect(scope,seats('first',1),1);`);
    assert(first.covered);
    let early;
    observe(async e => {
      if (e.toolName !== 'intent.recover') return;
      early = JSON.parse(JSON.stringify(e.details.result));
      const next = await execute(`return await collect({...scope,revision:'${sameRevision ? 'r1' : 'r2'}'},seats('next',1),1);`);
      assert(next.covered);
    });
    const page = await execute(`return await recoverCompleted(scope,seats('first',1));`);
    assert.deepEqual(page.unresolved, []);
    assert.deepEqual(early, first.rows[0]);
    assert.deepEqual(page.rows, [sameRevision ? { ...early, supersededForEscalation: true } : early]);
    const live = await execute('return await get();');
    const current = live.workers.find(w => w.run === early.run);
    assert.equal(current.supersededForEscalation, page.rows[0].supersededForEscalation);
    assert.equal(current.recoveryChars, JSON.stringify(page.rows[0]).length);
    assert.deepEqual(sent, ['first-0', 'next-0']);
  }, { width: 1, limit: 2 });

for (const change of ['none', 'correction', 'retire']) workflowCase('workflow-receipt-views',
  `direct, JSON and guest views after a newer completion: ${change}`,
  async ({ execute, observe, sent, runner }) => {
    let direct, json;
    observe(async e => {
      if (e.toolName !== 'intent.assign' || e.input.worker !== 'first-0') return;
      const row = e.details.result;
      assert.equal(JSON.parse(JSON.stringify(row)).supersededForEscalation, undefined);
      assert((await execute(`return await collect(scope,seats('next',1),1);`)).covered);
      assert.equal(row.supersededForEscalation, true);
      if (change === 'correction') await runner.emitInput('Change the report.', undefined, 'interactive', 'steer');
      if (change === 'retire') await execute(`return await fabric.tools.call({ref:'intent.retire',
        args:{grant:scope.grant,worker:'first-0',replyTo:'${row.run}'}});`);
      // Spreading the row reads the getters without using the custom toJSON.
      direct = JSON.parse(JSON.stringify({ ...row }));
      json = JSON.parse(JSON.stringify(row));
    });
    const guest = await execute(`const seat = seats('first',1)[0];
      await fabric.tools.call({ref:'intent.reserve',args:{...scope,operations:[seat.operation]}});
      return await fabric.tools.call({ref:'intent.assign',args:{...scope,...seat,role:'secondOpinion'}});`);
    assert.deepEqual(sent, ['first-0', 'next-0']);
    assert.equal(guest.requests.length, 1);
    assert.equal(direct.status, change === 'none' ? 'READY_FOR_REVIEW' : 'BLOCKED');
    assert.equal(direct.supersededForEscalation, change === 'none' ? true : undefined);
    if (change !== 'none') {
      assert.equal(guest.replyIssue, 'superseded');
      assert(!JSON.stringify(guest).includes('private marker'));
    }
    assert.deepEqual(json, direct);
    assert.deepEqual(guest, direct);
  }, { width: 1, limit: 2, answer: () => 'private marker' });

// Recover an already-read parent and an independent sibling while the child's
// approval is open. Only the exact parent can justify the eventual send.
for (const change of ['parent', 'other', 'correction', 'deny']) workflowCase('workflow-pending-recovery',
  `recovery while a dependent review awaits approval: ${change}`,
  async ({ execute, observe, sent, runner, t }) => {
    const waiting = Promise.withResolvers(), resume = Promise.withResolvers();
    let prompts = 0;
    t.mock.method(runner.getUIContext(), 'custom', async () => {
      if (++prompts < 3) return 'allow-once';
      waiting.resolve();
      await resume.promise;
      return change === 'deny' ? 'deny' : 'allow-once';
    });
    const parent = await execute(`return await collect(scope,seats('parent',1),1);`);
    const other = await execute(`return await collect(scope,seats('other',1),1);`);
    assert(parent.covered && other.covered);
    const child = execute(`return await collect(scope,seats('child',1),1,{
      required:seats('parent',1),stage:JSON.parse(π.parent)});`, { payloads: { parent: JSON.stringify(parent) } });
    const reads = [];
    let page;
    try {
      await Promise.race([waiting.promise, child.then(() => assert.fail('missed child approval'))]);
      assert.equal((await execute('return await get();')).heldSlots, 1);
      observe(async e => {
        if (e.toolName !== 'intent.recover') return;
        reads.push(e.input.worker);
        if (reads.length !== 2) return;
        if (change === 'correction') await runner.emitInput('Change the report.', undefined, 'interactive', 'steer');
        if (change === 'parent' || change === 'other') {
          const [row] = change === 'parent' ? parent.rows : other.rows;
          const retired = await execute(`return await fabric.tools.call({ref:'intent.retire',
            args:{grant:scope.grant,worker:'${row.worker}',replyTo:'${row.run}'}});`);
          assert.equal(retired.retired, row.worker);
        }
      });
      page = await execute(`return await recoverCompleted(scope,[...seats('parent',1),...seats('other',1)]);`);
      assert.deepEqual(sent, ['parent-0', 'other-0']);
    } finally { resume.resolve(); }
    const result = await child, live = await execute('return await get();');
    assert.equal(prompts, 3);
    assert.deepEqual(reads, ['parent-0', 'other-0']);
    const keep = [parent.rows[0], other.rows[0]].filter(row => change !== 'correction' && row.worker !== `${change}-0`);
    assert.deepEqual(page.rows.map(r => [r.run, r.text]), keep.map(r => [r.run, r.text]));
    assert.deepEqual(page.unresolved, reads.filter(w => !keep.some(r => r.worker === w)).map(w => 'op-' + w));
    assert.equal(result.covered, change === 'other');
    assert.deepEqual(sent, change === 'other' ? ['parent-0', 'other-0', 'child-0'] : ['parent-0', 'other-0']);
    assert.equal(live.heldSlots, undefined);
    assert.equal(live.requestBudget.used, sent.length);
    assert.deepEqual(live.reconciliation, []);
  }, { askAssignments: true, width: 1, limit: 3 });

// A correction just before completion and one just before delivery must
// produce the same notice, even if the original answer needed clipping.
for (const phase of ['none', 'send', 'delivery', 'outage']) workflowCase('workflow-clip-withdrawal',
  `clipped reply and withdrawal: ${phase}`, async ({ execute, sent, observe, runner, occupied, release }) => {
    const correct = () => runner.emitInput('Use April instead.', undefined, 'interactive', 'steer');
    let direct, json;
    observe(async e => {
      if (e.toolName !== 'intent.assign') return;
      const row = e.details.result;
      if (phase === 'delivery') {
        assert.equal(JSON.parse(JSON.stringify(row)).replyIssue, 'truncated');
        await correct();
      }
      if (phase === 'outage') {
        const registry = runner.createContext().modelRegistry, auth = registry.getProviderAuthStatus;
        registry.getProviderAuthStatus = () => ({ configured: false });
        try { assert.equal(row.replyIssue, 'superseded'); }
        finally { registry.getProviderAuthStatus = auth; }
      }
      direct = JSON.parse(JSON.stringify({ ...row }));
      json = JSON.parse(JSON.stringify(row));
    });
    const work = execute(`const seat=seats('occupied',1)[0];
      await fabric.tools.call({ref:'intent.reserve',args:{...scope,operations:[seat.operation]}});
      return await fabric.tools.call({ref:'intent.assign',args:{...scope,...seat,role:'secondOpinion'}});`);
    try {
      await Promise.race([occupied, work.then(() => assert.fail('missed send'))]);
      if (phase === 'send') await correct();
    } finally { release(); }
    const guest = await work;
    assert.deepEqual(sent, ['occupied-0']);
    assert.deepEqual(guest, direct);
    assert.deepEqual(json, direct);
    assert.equal(guest.requests.length, 1);
    assert.equal(guest.status, 'BLOCKED');
    assert.equal(guest.replyIssue, phase === 'none' ? 'truncated' : 'superseded');
    assert.equal(guest.text.includes('private marker'), phase === 'none');
    if (phase === 'none') assert.equal(guest.text.length, 4000);
    else assert.equal(guest.stale, true);
    assert.equal(guest.truncated, phase === 'none');
    if (phase === 'outage') {
      // The old assignment stays withdrawn even though a fresh recovery is authorized.
      const page = await execute(`return await recoverCompleted(scope,seats('occupied',1));`);
      assert.equal(page.rows[0].run, guest.run);
      assert.equal(page.rows[0].truncated, true);
      assert.equal(page.rows[0].text.length, 4000);
      assert.deepEqual(sent, ['occupied-0']);
    }
  }, { width: 1, limit: 1, answer: () => 'private marker: ' + 'A line of review text. '.repeat(200) });
