import test from 'node:test'
import assert from 'node:assert/strict'
import {requireCoverage,preflight,terminal,testReport} from './validate.mjs'
import {hash} from './study.mjs'
import {resumeProof,dateProof,limits} from './date_check.mjs'
import {rule, bool, nat, when, proveMigration} from 'gdp-wired'
import {noninterference,proveTwoRuns} from 'gdp-wired/relational'
import {conformTrace} from 'gdp-wired/trace'

// A different operation's grant cannot admit this one. A reload invalidates the
// cache but is NOT allowed to erase authoritative service history.
test('isolated history and restore at the service boundary',()=>{
  const verify=(v,want)=>{
    console.log('GDP-relational',v.proven)
    assert.equal(v.proven,want)
    if(want){assert.equal(v.checked,true);assert(!v.assumes)}
  }
  for(const bad of [true,false]){
    const r=rule('visible admission').inputs({self:bool,other:bool,ready:bool,submit:bool})
      .state({started:0}).step(s=>({started:when(s.submit.and(s.ready,bad?s.other:s.self),1,s.started)}))
    const once=r.law('one effect',s=>s.started.atMost(1))
    const view=proveTwoRuns(noninterference(r,{secret:['other'],visible:['started']}))
    verify(view,!bad)
    if(bad)assert(view.run.trace.some(s=>s.a_other!==s.b_other))
    const frames=[{input:{self:0,other:1,ready:1,submit:1},after:{started:0}}]
    assert.equal(conformTrace(r,frames,{laws:[once],strict:true}).ok,!bad)
    const service=rule('journal').inputs({commit:bool}).state({started:0})
      .step(s=>({started:when(s.commit,1,s.started)}))
    const invariant=service.law('admitted once',s=>s.started.atMost(1))
    const landed=proveMigration(service,service,{v1Laws:[invariant],v2Laws:[invariant],
      migrate:s=>({started:bad?0:s.started}),preserves:(old,next)=>old.started.eq(next.started)})
    verify(landed,!bad)
    if(bad)assert.equal(landed.migrationLands.witness.v1_started,1)
    assert(conformTrace(service,[{input:{commit:1},after:{started:1}},{input:{commit:0},after:{started:1}}],{strict:true,laws:[invariant]}).ok)
  }
})
test('actual trial laws and minimized non-boolean event regression',()=>{
  for(const [result,expected] of [[resumeProof(true),false],[resumeProof(),true],[dateProof({from:1,until:31},limits,true),true],[dateProof(limits,limits,true),false]]){
    console.log('GDP-trial-control',result.checked)
    assert.equal(result.checked,expected);assert.equal(result.proven,expected);assert.equal(result.replay,expected)
  }
})
// These are intentionally NOT proof executions. Only the validator spawns the trusted suite.
test('no skipped, failed, timed out, missing or empty validation can pass',()=>{
  for(const result of [{status:1},{status:null,signal:'SIGKILL'},{error:Error('unavailable')},{status:0,signal:'SIGTERM'}])assert.throws(()=>terminal(result))
  for(const out of ['', '# tests 0\n# pass 0\n# skipped 0','# tests 1\n# pass 1\n# skipped 1'])assert.throws(()=>testReport(out,1))
  const revision=preflight();assert.throws(()=>requireCoverage([],revision))
  const families={alias:2,verdict:1,fresh:5,join:5,fence:3,delivery:4,reserve:3,group:6,boundary:2,access:3,accounting:2,policy:1,visibility:1,approval:1,settlement:1,scoring:1,binding:1,A:3,B:3,writers:1,fair:1}
  const rows=Object.entries(families).flatMap(([subject,n],i)=>(i<17?[false,true]:[false]).map(broken=>{
    const names=Array.from({length:n},(_,j)=>subject+j)
    return {subject,names,revision,broken,method:({writers:'checkConflicts',fair:'proveLeadsTo'})[subject]??'proveSteps',proven:!broken,checked:!broken,stuck:broken?'sat':undefined,backend:'CPU',statement:hash([revision,subject,names,'any',broken])}
  }))
  assert.throws(()=>requireCoverage(rows,revision),/substituted statements/)
  for(const alter of [r=>r.pop(),r=>r.splice(1,1,r[0]),r=>r[2].names.pop(),r=>r[4].revision='old',r=>r[8].checked=false,r=>r[10].proven=false,r=>r[12].names[0]='substitute',r=>r[3].stuck='unknown']){
    const copy=structuredClone(rows);alter(copy);assert.throws(()=>requireCoverage(copy,revision))
  }
})
