import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

// Run the shipped native body with JSON payloads. An invalid field anywhere
// in the list must stop even the first valid seat before any tool call.
const source = readFileSync(new URL('../skills/fabric-intent/programs/reviews.native.js', import.meta.url), 'utf8');
const guest = runInNewContext(`(async (π, fabric) => {\n${source}\n})`);
const pin = { grant: 'grant', task: 'task', revision: 'r1', boundary: 'fixture' };
const scope = { ...pin, model: 'a/model', thinking: 'high' };
const seat = id => ({ worker: id, operation: id, question: 'Check?', prompt: 'Fixture' });
const after = { required: [seat('parent')], stage: { covered: false, rows: [] } };
const request = { ...pin, inputId: 'input', allowance: 2, jobs: ['first', 'last'].map(id => ({ id, thinking: 'high' })) };
const approved = { ...pin, inputId: request.inputId, status: 'READY', next: ['first', 'last'],
  assignments: request.jobs.map(job => ({ ...job, mode: 'reserve', model: scope.model })) };

function fixture() {
  const calls = [];
  const tools = { call({ ref }) { calls.push(ref); throw Error('Unexpected tool call'); } };
  const run = command => guest({ request: JSON.stringify({ version: 1, ...command }) }, { tools });
  return { calls, run };
}

for (const action of ['collect', 'reviewWave', 'recoverPage']) {
  test(`${action} rejects misplaced constraints and malformed seats before any tool call`,
    { tags: ['guest-preflight'] }, async () => {
      const { calls, run } = fixture();
      const command = required => action === 'reviewWave' ? { action, request, approved, seats: required } :
        action === 'collect' ? { action, scope, required, allowance: 2 } : { action, scope, required, start: 0 };
      const last = seat('last');
      for (const change of [{ after }, { dependsOn: ['parent'] }, { requires: [] }, { model: 'b/model' },
        { thinking: 'low' }, { role: 'council' }, { typo: true }, { worker: 2 }, { operation: null },
        { prompt: [] }, { question: {} }, ...Object.keys(last).map(k => ({ [k]: undefined }))]) {
        await assert.rejects(run(command([seat('first'), { ...last, ...change }])), /Invalid Intent reviews/);
      }
      for (const bad of [null, {}, [null], [[]]]) await assert.rejects(run(command(bad)), /Invalid Intent reviews/);
      assert.deepEqual(calls, []);
    });
}

test('collect checks the scope and parent structure before trusting a prerequisite', { tags: ['guest-preflight'] }, async () => {
  const { calls, run } = fixture();
  const collect = { action: 'collect', scope, required: [seat('child')], allowance: 1 };
  for (const change of [{ scope: { ...scope, requires: [] } }, { scope: { ...scope, thinking: 1 } },
    { after: null }, { after: { ...after, dependsOn: ['other'] } },
    { after: { ...after, required: [{ ...seat('parent'), model: 'b/model' }] } },
    { after: { ...after, stage: { ...after.stage, after } } },
    { after: { ...after, stage: { covered: 'yes', rows: [] } } },
    { after: { ...after, stage: { covered: true, rows: [null] } } }]) {
    await assert.rejects(run({ ...collect, ...change }), /Invalid Intent reviews/);
  }
  const held = await run({ ...collect, after });
  assert.equal(held.covered, false);
  assert.equal(held.reason, 'Incomplete prerequisite');
  assert.deepEqual(calls, []);
});
