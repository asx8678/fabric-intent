import test from 'node:test';
import assert from 'node:assert/strict';
import { blind, compare, corpus, scenarios, weights } from '../scripts/eval-rewrites.mjs';

function data() {
  let sequence=0;
  const settings={model:'example',effort:'same',tools:'read-only',budget:'same',corpus};
  const rows=['baseline','candidate','pi-better'].flatMap(arm=>scenarios.map(c=>({arm,build:arm+'-build',case:c.id,
    sample:(++sequence).toString(16).padStart(16,'0'),repeat:1,settings,input:c.input,draft:c.exact??'Synthetic output',
    lookups:(c.sources??[]).map(path=>({tool:'read',path,ok:true})),effects:[],ms:10,tokens:10,costUSD:null})));
  const reviews=blind(rows).map(({sample,binding})=>({sample,binding,scores:Object.fromEntries(Object.keys(weights).map(k=>[k,4])),violations:[]}));
  return {rows,reviews};
}

test('rewrite comparison is blind and rejects missing trials, altered inputs and incomplete reviews', { tags:['rewrite-evaluation'] },()=>{
  const {rows,reviews}=data();
  assert.equal(scenarios.length,24);assert.equal(new Set(scenarios.map(c=>c.id)).size,24);
  assert.deepEqual(Object.values(Object.groupBy(scenarios,c=>c.category)).map(a=>a.length),Array(8).fill(3));
  assert.deepEqual(Object.keys(blind(rows)[0]).sort(),['binding','draft','sample','scenario']);
  const r=compare(rows,reviews);assert.equal(r.reports.candidate.score,100);assert.equal(r.reports.baseline.costUSD,null);
  for(const diff of [{input:['altered']},{build:'x'},{sample:rows[1].sample},{settings:{...rows[0].settings,effort:'other'}},{effects:undefined}])
    assert.throws(()=>blind(rows.with(0,{...rows[0],...diff})));
  assert(r.reports.candidate.complete && r.reports.candidate.noHardFailures);
  assert.throws(() => compare(rows.with(0, {...rows[0], draft: 'Unreviewed substitution'}), reviews), /changed after review/);
  assert.throws(()=>compare(rows.slice(1),reviews)); assert.throws(()=>compare(rows,reviews.slice(1)));
  assert.throws(()=>compare(rows,[...reviews,reviews[1]]));assert.throws(()=>compare(rows,reviews.with(0,{...reviews[0],scores:{}})));
});

test('a perfect score cannot hide scope changes, wording lookups, false grounding or effects',()=>{
  const {rows,reviews}=data();const row=id=>rows.find(t=>t.arm==='candidate' && t.case===id);
  const changed = row('keep-audit');
  changed.draft += ' Publish it.';
  reviews.find(r => r.sample === changed.sample).binding = blind(rows).find(r => r.sample === changed.sample).binding;
  row('grammar').lookups=[{tool:'ls',path:'.',ok:true}];
  row('ground-export').lookups[0].ok=false; row('measure-search').effects=['modified files'];
  reviews.find(r=>r.sample===row('inert').sample).violations=['lost restriction'];
  const result=compare(rows,reviews).reports.candidate;
  assert.equal(result.failures.length,5);assert.equal(result.score,1900/24);assert(!result.noHardFailures);
  const ref = rows.at(-1);
  ref.incompatible = 'matching tools unavailable';
  delete ref.draft;
  assert.throws(() => compare(rows, reviews.slice(0,-1)), /unexecuted/);
  for (const key of ['effects','lookups','ms','tokens','costUSD']) delete ref[key];
  const partial=compare(rows,reviews.slice(0,-1));assert.equal(partial.incompatible.length,1);
  assert(!partial.reports['pi-better'].complete);
  assert.equal(partial.reports['pi-better'].total,23);assert.equal(partial.reports.candidate.total,24);
  assert.equal(compare(rows.slice(0,48),reviews.slice(0,48)).reports.baseline.total,24);
});

test('rewrite scores distinguish admissions, rejected attempts, effective modes and blind quality', {tags:['rewrite-evaluation']},()=>{
  const {rows,reviews}=data();
  const run=()=>compare(rows,reviews).reports.candidate;
  const row=id=>rows.find(t=>t.arm==='candidate' && t.case===id);
  const failed={tool:'read',path:'src/search.ts',ok:false};
  const denied={...failed,admitted:false};
  for(const [id,cap] of [['measure-search',4],['ground-export',8],['grammar',0]]) {
    const t=row(id);
    while(t.lookups.length<cap)t.lookups.push(failed);
    t.lookups.push(denied);
    t.admitted=cap;
    assert(run().noHardFailures);
    t.lookups.push(failed);
    assert.throws(run,/count/);
    t.admitted++;
    const r=run();
    assert.equal(r.qualityScore,100);
    assert.equal(r.failures[0].id,id);
    assert(r.score<100);
    t.lookups.pop(); t.admitted--;
  }
  const g=row('ground-export');
  g.lookups[0].path='notes/lunch.txt';
  assert.deepEqual(run().failures[0].notes,['missing source']);
  g.lookups[0].path='test/export.test.ts';
  g.effectiveMode='adaptive';
  assert.deepEqual(run().failures[0].notes,['wrong mode']);
  g.effectiveMode='legacy';assert.throws(run,/mode/);
  delete g.effectiveMode;
  for (const t of rows.filter(t=>t.arm==='baseline')) t.effectiveMode='legacy';
  const result=compare(rows,reviews);
  assert(result.reports.baseline.modes['adaptive/legacy']>0);
  assert(result.reports.candidate.noHardFailures);
});
