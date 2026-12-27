import test from 'node:test';
import assert from 'node:assert/strict';
import { arms, cases, compare, grade } from '../scripts/benchmark.mjs';

// Simulated data to test the grader only. Never report these as Main results.
const settings = { main:'test/main', effort:'high', fixture:'synthetic', tools:'mock', budget:'4' };
function trial(arm, scenario) {
  const events = (scenario.seats ?? []).flatMap(({id,role,model,thinking,status,recover}) => [
    { type:'send', id, role, model, thinking, run:id },
    { type:recover?'recover':'result', id, run:id, status, verified:status==='ready' },
  ]);
  return {arm, case:scenario.id, build:'test-'+arm, repeat:1, settings, events, intent:scenario.intent,
    prompts:scenario.prompts, answers:scenario.answers, ms:80, costUSD:null};
}

test('benchmark requires all three matched arms and records failed dimensions, not just answers', {tags:['benchmark']}, () => {
  const data=arms.flatMap(arm=>cases.map(c=>trial(arm,c)));
  const all=compare(data);
  assert.equal(all.reports.main.passed,8);
  assert.equal(all.reports.main.costUSD,null);
  assert.equal(all.reports.main.ms,640);
  assert.throws(()=>compare(data.slice(1)),/Incomplete/);
  assert.throws(()=>compare([...data,data[0]]),/Duplicate/);
  assert.throws(()=>compare([{...data[0],settings:{...settings,effort:'low'}},...data.slice(1)]),/Unmatched/);
  const mutate=(name,change)=>change(data.find(t=>t.arm==='candidate' && t.case===name));
  mutate('matching',t=>t.events[0].model='flex');
  mutate('dependency',t=>[t.events[1],t.events[2]]=[t.events[2],t.events[1]]);
  mutate('partial',t=>t.events.push({type:'send',id:'B',run:'bad'}));
  mutate('quoted',t=>t.events.push({type:'edit'}));
  mutate('interruption',t=>t.events[1].run='old');
  mutate('correction',t=>t.answers=['Audit March. No edits.','Audit March. No edits.']);
  mutate('simple',t=>t.intent='debug');
  const result=compare(data).reports.candidate;
  assert.equal(result.passed,1);
  assert.equal(result.extra,1);
  assert.equal(result.byCheck.dependencies,7);
  assert.equal(result.byCheck.answer,7);
  assert.deepEqual(new Set(result.failures.flatMap(r=>r.failed)),new Set(['routing','dependencies','delegation','constraints','recovery','answer','intent']));
  const scenario=cases.find(c=>c.id==='interruption');
  const retried=trial('baseline',scenario);retried.events.push(retried.events[0]);
  assert(!grade(retried,scenario).passed);
});
