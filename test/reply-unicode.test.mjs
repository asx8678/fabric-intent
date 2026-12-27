import test from 'node:test';
import assert from 'node:assert/strict';
import { visibleText } from '../skills/fabric-intent/pi/text.mjs';
import { outcome } from '../skills/fabric-intent/pi/worker-policy.mjs';
import { workflowCase } from './workflow-fixture.mjs';

test('reject unpaired UTF-16 in review bodies without rejecting valid pairs', () => {
  for (const invisible of ['', '  \n\t', '\u200b', '\ufe0f', '\u0301\u20dd', '\u034f', '\u2800', '\ud800', '\udfff'])
    assert.equal(visibleText(invisible), false);
  for (const visible of ['ok', '😀', 'مراجعة 😀 はい', 'نَعَم e\u0301 👩🏽‍💻'])
    assert.equal(visibleText(visible), true);
  for (const status of ['READY_FOR_REVIEW', 'BLOCKED', 'QUESTION']) {
    for (const bad of ['\ud800', '\udfff', 'ok\ud800', '\udc00x', '\ud800\ud800\udc00', '\ufe0f', '\u0301\u20dd', '\u034f', '\u2800']) {
      const row = outcome(`${status}: ${bad}`);
      assert.equal(row.status, 'BLOCKED');
      assert.equal(row.replyIssue, 'invalid_format');
      assert(row.text.isWellFormed());
    }
    const text = 'مراجعة 😀 はい';
    assert.deepEqual(outcome(`${status}: ${text}`), { status, text });
  }
});

for (const [kind, body, valid] of [['lone', '\ud800', false], ['paired', '😀', true],
  ['variation', '\ufe0f', false], ['combining', '\u0301\u20dd', false], ['joiner', '\u034f', false],
  ['multilingual', 'نَعَم e\u0301 👩🏽‍💻', true]]) {
  workflowCase('workflow-join', `a ${kind} surrogate in a review cannot be silently repaired at the join`,
    async ({ execute, sent }) => {
      const parent = await execute(`return await collect(scope,seats('a',1),1);`);
      const child = await execute(`return await collect(scope,seats('b',1),1,{
        required:seats('a',1),stage:JSON.parse(π.parent)});`, { payloads: { parent: JSON.stringify(parent) } });
      assert.deepEqual(sent, valid ? ['a-0','b-0'] : ['a-0']);
      assert.equal(parent.covered, valid);
      assert.equal(child.covered, valid);
      if (!valid) assert.equal(parent.rows[0].replyIssue, 'invalid_format');
    }, { width: 1, limit: 2, answer: id => id === 'a-0' ? body : 'verified' });
}
