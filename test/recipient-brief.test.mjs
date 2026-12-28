import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { checkAssignment, WORKER_LIMITS } from '../skills/fabric-intent/pi/worker-policy.mjs';
import { opinionLimits, reviewBrief } from '../skills/fabric-intent/pi/worker-roles.mjs';
import { createRecovery } from '../skills/fabric-intent/pi/worker-recovery.mjs';
import { pinBrief, takeBrief } from '../skills/fabric-intent/pi/worker-preparation.mjs';

test('recipient checks precede preparation; an amended brief cannot use the original approval', { tags:['recipient-brief'] }, () => {
  const guide = name => readFileSync(new URL(`../skills/fabric-intent/references/${name}.md`,import.meta.url),'utf8');
  assert.match(guide('workers'),/tool-free recipient/);
  assert.match(guide('workflows'),/Before reserving any group/);
  assert.match(guide('handoff'),/fresh checkout/);
  const question = 'Does option B distinguish the exports? Review only.';
  const material = 'B compares frequencies. Source [12,31,44], export [12,12,44]. Report missing and repeated IDs.';
  for (const role of ['secondOpinion','council']) {
    const root = {grant:{budget:{automatic:false}},pending:new Map(),briefs:new Map()};
    const calls = new Map([['root',root]]), recovery=createRecovery();
    const request={worker:'review',operation:'review',boundary:'synthetic',task:'orders',revision:'v1',role,question,prompt:material};
    const prepare = args => pinBrief(calls,recovery,'assign',args,{parentToolCallId:'root'},(_,a)=>{
      checkAssignment(a);reviewBrief(a,new Map());
    });
    assert.throws(() => prepare({...request, prompt:'a'.repeat(WORKER_LIMITS.promptUtf16)}), /too long/);
    const longQuestion = 'q'.repeat(opinionLimits.questionUtf16 - 1) + '🔎';
    assert.throws(() => prepare({...request, question: longQuestion}), /question/);
    assert(!recovery.spent(request.operation));
    const max=opinionLimits.combinedUtf16-question.length;
    assert(reviewBrief({...request,prompt:material.padEnd(max)},new Map()).length <= WORKER_LIMITS.promptUtf16);
    const prepared=prepare(request);
    assert.equal(prepared.prompt,material);
    assert(reviewBrief(prepared,new Map()).endsWith(material));
    assert.equal(takeBrief(root,'assign',{...prepared,prompt:'Check option B from above.'}).unchanged,false);
    assert.throws(()=>takeBrief(root,'assign',prepared),/brief/);
  }
});
