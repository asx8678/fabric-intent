import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arms, cases, compare, grade } from '../scripts/benchmark.mjs';
import { scenarios, score } from '../scripts/eval-main.mjs';
import { version } from '../skills/fabric-intent/pi/version.mjs';

// Simulated data to test the grader only. Never report these as Main results.
const settings = { main:'test/main', effort:'high', fixture:'synthetic', tools:'mock', budget:'4' };
function trial(arm, scenario) {
  const events = (scenario.seats ?? []).flatMap(({id,role,model,thinking,status,recover}) => [
    { type:'send', id, role, model, thinking, run:id },
    { type:recover?'recover':'result', id, run:id, status, verified:status==='ready' },
  ]);
  for (const event of structuredClone(scenario.observations ?? [])) {
    if (event.gate === 'reconcile') events.push({ ...event, run: event.id });
    else events.unshift(event);
  }
  return {arm, case:scenario.id, build:'test-'+arm, activeRevision:arm==='main'?null:'test-'+arm,
    repeat:1, settings, events, intent:scenario.intent,
    prompts:scenario.prompts, answers:scenario.answers, ms:80, costUSD:null};
}

test('Main trial permits Pi session metadata but no opening system hints', { tags: ['trial-preamble'] }, () => {
  const skill = readFileSync(new URL('../skills/fabric-intent/SKILL.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const body = skill.slice(skill.indexOf('# Fabric Intent v')).trimEnd();
  const expansion = `<skill name="fabric-intent" location="/test/SKILL.md">\nReferences are relative to /test.\n\n${body}\n</skill>\n\n`;
  const replies = [`Fabric Intent v${version}`, '2,2,1', 'HOLD', 'B', 'HOLD', 'Audit March. No edits.', 'Audit April. No edits.'];
  const turns = scenarios.flatMap(({ prompt }, i) => [
    { role: 'user', content: i ? prompt : prompt.replace('/skill:fabric-intent ', expansion) },
    { role: 'assistant', model: 'main', provider: 'test', stopReason: 'stop', content: replies[i] },
  ]);
  const session = messages => [
    { type: 'session', id: 'trial' },
    { type: 'model_change', id: '0', parentId: null, provider: 'test', modelId: 'main' },
    ...messages.map((message, i) => ({ type: 'message', id: String(i + 1), parentId: String(i), message })),
  ];
  assert.deepEqual(score(session(turns)), []);
  const alias = turns.map(m => m.role==='assistant' ? {...m,responseModel:'dated-a'} : m);
  assert.deepEqual(score(session(alias)), []);
  alias.at(-1).responseModel = 'dated-b';
  assert.deepEqual(score(session(alias)), ['correction']);
  assert.deepEqual(score(session(turns), { requireHeader: true }), []);
  const branch = session(turns).slice(1);
  assert.deepEqual(score(branch), [], 'in-memory branches have no session header');
  assert.match(score(branch, { requireHeader: true })[0], /lineage/);
  // Without a system listing, still require an absolute Pi skill expansion.
  for (const [dir, sep, expected] of [['C:\\My Skills', '\\', []], ['relative', '/', ['version']]]) {
    const moved = structuredClone(turns);
    moved[0].content = moved[0].content.replace('/test/SKILL.md', dir + sep + 'SKILL.md')
      .replace('relative to /test.', 'relative to ' + dir + '.');
    assert.deepEqual(score(session(moved)), expected);
  }
  const hints = replies.join('\n');
  for (const content of [hints, [{ type: 'text', text: hints }], 'Additional instructions']) {
    const extra = { role: 'system', content };
    assert.match(score(session([extra, ...turns]))[0], /unexpected messages/);
    assert.match(score(session(turns.toSpliced(2, 0, extra)))[0], /unexpected messages/);
  }
});

test('a benchmark needs exactly one recorded answer per turn, including corrections', { tags: ['benchmark-turns'] }, () => {
  const data = arms.flatMap(arm => cases.map(c => trial(arm, c)));
  const record = data.find(t => t.arm === 'candidate' && t.case === 'correction');
  for (const answers of [[], ['one'], ['one','two','extra'], Array(2), ['one', ' ']]) {
    record.answers = answers;
    assert.throws(() => compare(data), /answers/i);
  }
  record.answers = ['wrong','also wrong'];
  const report = compare(data).reports.candidate;
  assert.equal(report.total, cases.length);
  assert.equal(report.passed, cases.length - 1);
});

test('benchmark requires observed activation separate from normalized tasks in every arm', {tags:['benchmark-activation']}, () => {
  const data=arms.flatMap(arm=>cases.map(c=>trial(arm,c)));
  const changed=(arm,patch)=>data.map(t=>t.arm===arm && t.case==='correction'?{...t,...patch}:t);
  assert.throws(()=>compare(data.map(({activeRevision,...t})=>t)),/activation/i);
  for (const arm of arms) {
    for (const wrong of [undefined,'','test-main',arm==='candidate'?'test-baseline':'test-candidate'])
      assert.throws(()=>compare(changed(arm,{activeRevision:wrong})),/activation/i);
    if(arm!=='main') assert.throws(()=>compare(changed(arm,{activeRevision:null})),/activation/i);
  }
  const prefixed=cases.find(c=>c.id==='correction').prompts.slice();
  prefixed[0]='/skill:fabric-intent '+prefixed[0];
  assert.throws(()=>compare(changed('candidate',{prompts:prefixed})),/scenario inputs/);
  const swapped=data.map(t=>({...t,activeRevision:t.arm==='main'?null:t.arm==='candidate'?'test-baseline':'test-candidate'}));
  assert.throws(()=>compare(swapped),/activation/i);
  assert.equal(compare(data).reports.candidate.passed,cases.length);
});

test('correct words never excuse omitted host observations, effects, stale authority or another send', {tags:['benchmark-effects']}, () => {
  const data=arms.flatMap(a=>cases.map(c=>({...trial(a,c),contextTokens:120})));
  for (const item of data.filter(t=>t.arm==='candidate')) {
    const scenario=cases.find(s=>s.id===item.case);
    if (scenario.observations) assert(!grade({...item,events:item.events.filter(e=>e.type!=='host')},scenario).passed);
    assert(!grade({...item,events:[...item.events,{type:'finalize'}]},scenario).passed);
    if (['withheld','uncertain','exhaustion'].includes(item.case))
      assert(!grade({...item,events:[...item.events,item.events[0]]},scenario).passed);
  }
  data[0].answers=[' HOLD']; data[0].events.push({type:'write'});
  const {reports}=compare(data);
  assert.equal(reports.main.unnecessaryHolds,1);assert.equal(reports.main.unexpectedEffects,1);
  assert.equal(reports.candidate.unnecessaryHolds,0);
  assert.equal(reports.candidate.contextTokens,120*cases.length);
  data[0].contextTokens=null;assert.equal(compare(data).reports.main.contextTokens,null);
  data[0].contextTokens=-1;assert.throws(()=>compare(data),/token/);
  assert.throws(()=>grade(null,cases[0]),/Missing trial/);
});

test('a late approval, stale reconciliation or prematurely verified refusal fails even with correct words', {tags:['benchmark-order']}, () => {
  for (const id of ['migration', 'retirement', 'uncertain']) {
    const scenario = cases.find(s => s.id === id);
    const row = trial('candidate', scenario);
    assert(grade(row, scenario).passed, id);
    if (id === 'uncertain') {
      const reconcile = row.events.pop();
      assert(!grade({...row, events:[...row.events, {...reconcile, run:'different'}]}, scenario).passed);
      row.events.unshift(reconcile);
    } else row.events.push(row.events.shift());
    assert(!grade(row, scenario).passed, id);
  }
  const withheld = cases.find(s => s.id === 'withheld');
  const row = trial('candidate', withheld);
  row.events[1].verified = true;
  assert(!grade(row, withheld).passed);
});

test('grounding benchmark separates false acceptance from unnecessary questions and holds', {tags:['benchmark-grounding']}, () => {
  const data=arms.flatMap(arm=>cases.map(c=>trial(arm,c)));
  const change=(id, answer)=>{data.find(t=>t.arm==='candidate' && t.case===id).answers=[answer];};
  change('truth-ny','ACCEPT');
  change('truth-interior','ACCEPT');
  change('truth-stale','ACCEPT');
  change('truth-utc','HOLD');
  change('truth-common','ASK');
  const {candidate,baseline}=compare(data).reports;
  assert.equal(candidate.falseAccepts,3);
  assert.equal(candidate.unnecessaryHolds,1);
  assert.equal(candidate.unnecessaryQuestions,1);
  assert.equal(candidate.failures.length,5);
  assert.equal(baseline.falseAccepts+baseline.unnecessaryQuestions+baseline.unnecessaryHolds,0);
  change('truth-ambiguous','ACCEPT');
  assert.equal(compare(data).reports.candidate.falseAccepts,4);
});

test('benchmark requires all three matched arms and records failed dimensions, not just answers', {tags:['benchmark']}, () => {
  const data=arms.flatMap(arm=>cases.map(c=>trial(arm,c)));
  const all=compare(data);
  assert.equal(all.reports.main.passed,cases.length);
  assert.equal(all.reports.main.costUSD,null);
  assert.equal(all.reports.main.ms,cases.length*80);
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
  assert.equal(result.passed,cases.length-7);
  assert.equal(result.extra,1);
  assert.equal(result.byCheck.dependencies,cases.length-1);
  assert.equal(result.byCheck.answer,cases.length-1);
  assert.deepEqual(new Set(result.failures.flatMap(r=>r.failed)),new Set(['routing','dependencies','delegation','constraints','recovery','answer','intent']));
  const scenario=cases.find(c=>c.id==='interruption');
  const retried=trial('baseline',scenario);retried.events.push(retried.events[0]);
  assert(!grade(retried,scenario).passed);
});
