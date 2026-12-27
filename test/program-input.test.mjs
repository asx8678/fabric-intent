import assert from 'node:assert/strict';
import { reviewProgram, workflowCase } from './workflow-fixture.mjs';

const seat = id => ({ worker: id, operation: id, question: 'Check?', prompt: 'fixture:' + id });

for (const native of [false, true]) for (const action of ['collect', 'reviewWave']) {
  const profile = native ? 'native' : 'saved';
  workflowCase('program-input', `${profile} ${action} rejects malformed dependencies before reserving any seat`,
    async fixture => {
      const { observe, sent } = fixture;
      const { state, base, scope, run } = await reviewProgram(fixture);
      const seats = [seat('first'), seat('last')];
      let command;
      if (action === 'reviewWave') {
        const request = { ...base, inputId: state.inputId, allowance: 2,
          jobs: seats.map(s => ({ id: s.worker, thinking: 'high' })) };
        const approved = await run({ action: 'propose', request });
        assert.deepEqual(approved.next, ['first', 'last']);
        command = { action, request, approved, seats };
      } else {
        const required = [seat('parent')];
        const stage = await run({ action, scope, required, allowance: 1 });
        assert.equal(stage.covered, true);
        command = { action, scope, required: seats, allowance: 2, after: { required, stage } };
      }

      const started = [];
      observe(e => {
        if (['intent.reserve', 'intent.admit', 'intent.assign'].includes(e.toolName)) started.push(e.toolName);
      });
      const key = action === 'collect' ? 'required' : 'seats';
      for (const invalid of [
        { ...seats[1], dependsOn: ['missing'] },
        { ...seats[1], requires: [{ worker: 'a', operation: 'a', run: 'missing' }] },
        { ...seats[1], extra: true }, { ...seats[1], question: undefined }, { ...seats[1], prompt: 42 }, null,
      ]) {
        await assert.rejects(run({ ...command, [key]: [seats[0], invalid] }), /collect\.after.*dependsOn/);
      }
      if (command.after) {
        const { required, stage } = command.after;
        for (const after of [
          null,
          { required: [{ ...required[0], dependsOn: ['missing'] }], stage },
          { required, stage, requires: ['missing'] },
          { required, stage: { ...stage, dependsOn: ['missing'] } },
        ]) await assert.rejects(run({ ...command, after }), /collect\.after/);
        await assert.rejects(run({ ...command, scope: { ...scope, requires: [] } }), /collect\.after/);
      }
      const prior = command.after ? ['parent'] : [];
      assert.deepEqual(started, []);
      assert.deepEqual(sent, prior);
      // The rejected requests must leave even the first operation ID available.
      assert.equal((await run(command)).covered, true);
      assert.deepEqual(sent.slice(prior.length).sort(), ['first', 'last']);
    }, { native, width: action === 'collect' ? 1 : 2 });
}
