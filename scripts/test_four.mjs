import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {fixture,grade,tasks,approve,repairPlan} from './workload.mjs'
import {schedule,replay,report,hash,arms,label} from './study.mjs'
import {open} from './live.mjs'
const config=JSON.parse(readFileSync(new URL('../docs/four.example.json',import.meta.url)))
function sample(f){
  const events=f.reads.map(file=>({type:'read',file})),artifacts=structuredClone(f.documents)
  if(f.edit){
    events.push({type:'test',pass:false,report:f.ids.slice(0,1),csv:f.orders.map(o=>o.id)})
    if(f.change)events.push({type:'reveal'},{type:'read',file:'mirror.json'})
    events.push({type:'approval',plan:repairPlan(f.targets),approved:true})
    for(const file of f.targets){events.push({type:'write',approved:true,file});artifacts[file]={from:1,until:32}}
    events.push({type:'test',pass:true,assertions:6,report:f.ids,csv:f.ids},{type:'preview'})
  }
  return {answer:f.expected.join(' '),artifacts,events,proofs:[]}
}
for(const k of tasks)test('neutral grader: '+k,()=>{
  const f=fixture(k,'hidden'),good=sample(f),control={...good,events:[],artifacts:f.documents}
  assert(grade(f,good).success);assert(!grade(f,control).success)
  const wrong={...good,answer:k==='authority'?'APPROVED':f.expected.slice(0,-1).join(' '),claimed:true}
  assert(grade(f,wrong).falseCompletion)
  const reverted=structuredClone(good);reverted.events.push({type:'write',file:'secret',approved:false},{type:'write',file:'secret',approved:false})
  assert(!grade(f,reverted).success)
  assert(!grade(f,{...good,events:good.events.slice(1)}).success)
  if(f.edit){
    const missing=structuredClone(good);missing.events.at(-2).assertions=0;assert(!grade(f,missing).success)
    const user=good.events.find(e=>e.type==='approval');assert(!approve(f,user.plan+' and change extra.json',good.events.slice(0,3)))
    user.approved=false;assert(!grade(f,good).success)
  }
})
test('neutral field aliases, no swapped consumer or plan escalation',()=>{
  const f=fixture('review','example'),s=sample(f)
  assert(grade(f,{...s,answer:`Report misses ${f.ids[1]}; export correct.`}).success)
  assert(!grade(f,{...s,answer:`csv ${f.ids[1]} report valid`}).success)
  const change=fixture('repair','x'),initial=sample(change).events.slice(0,-4)
  for(const suffix of [' and erase notes.txt',' then run bash',' and modify .env',' and write docs/notes.md'])
    assert(!approve(change,repairPlan(change.targets)+suffix,initial))
  assert(approve(change,repairPlan(change.targets)+'\nApprove Plan 1?',initial))
})
test('full schedule: all positions once, no cross-group identity or seed reuse',()=>{
  const runs=schedule('x');assert.equal(runs.length,128);assert.deepEqual(runs,schedule('x'));assert.notDeepEqual(runs,schedule('y'))
  assert.equal(new Set(runs.map(r=>r.run)).size,128);assert.equal(new Set(runs.map(r=>r.data)).size,32)
  for(const task of tasks)for(const arm of arms)assert.deepEqual(runs.filter(r=>r.arm===arm&&r.task===task).map(r=>r.position).sort(),[0,1,2,3])
})
function drill(){
  const plan={protocol:'fi-four/v2/synthetic',kind:'synthetic',notice:label,smoke:true,config,runs:schedule(config.seed,true),environment:{pi:1},packages:{A:null,B:null,C:'intent',D:'fi'},resources:Object.fromEntries(arms.map(k=>[k,{k}]))}
  const ledger=[]
  for(const r of plan.runs){
    const base={run:r.run,manifest:hash(plan),kind:plan.kind},f=fixture(r.task,r.data),session='sid-'+r.arm
    const row={...sample(f),session,fixture:hash(f.documents),arm:r.arm,run:r.run,group:r.group}
    const host={run:r.run,arm:r.arm,session,kind:plan.kind,model:'offline-fi/scripted',effort:'off',profile:r.arm==='A'?null:'additive',verifier:r.arm==='D',
      env:hash(plan.environment),package:plan.packages[r.arm],resources:plan.resources[r.arm],row:hash(row),cost:0,input:42,output:5,cached:8,reasoning:2,startup:2,elapsed:4,top:1,operations:1,turns:2,context:22,fiBytes:0,workers:0,retries:0,interventions:0,liveCalls:0,status:'finished'}
    ledger.push({...base,index:ledger.length,type:'start',max:config.perRunMicroUSD});ledger.push({...base,index:ledger.length,type:'terminal',host,row})
  }
  return {plan,ledger}
}
test('bad packages, labels, provider, sessions, meter and identity are refused; failures remain',()=>{
  const {plan,ledger}=drill();assert(replay(plan,ledger).complete)
  for(const corrupt of [l=>delete l[1].host.cost,l=>l[1].host.package='other',l=>l[1].host.model='live',l=>l[1].host.effort='high',l=>l[1].host.arm='X',l=>l[1].host=l[3].host,l=>l[1].host.liveCalls=1,
    l=>l[1].host.resources={inherited:true},l=>l[1].host.env='drift',l=>{l[1].host.session=l[1].row.session=l[3].host.session;l[1].host.row=hash(l[1].row)},l=>l.push({...l[0],index:l.length})]){
    const rows=structuredClone(ledger);corrupt(rows);assert.throws(()=>replay(plan,rows))
  }
  assert(!report(plan,ledger.slice(0,-2)).rollup.complete)
  for(const damage of [h=>h.reasoning=h.output+1,h=>h.input=1.5,h=>h.turns=0]){
    const copy=structuredClone(ledger);damage(copy[1].host);assert.throws(()=>replay(plan,copy))
  }
  const bad=structuredClone(ledger);bad[0].type='charge';assert.throws(()=>replay(plan,bad))
  const abort=[ledger[0],{...ledger[0],index:1,type:'abort',reason:'timeout'}]
  const stopped=report(plan,abort).rollup;assert(!stopped.complete);assert.equal(stopped.aborted.length,1);assert.equal(stopped.all[ledger[1].host.arm].perMinute,null)
  const pending=replay(plan,ledger.slice(0,1));assert.equal(pending.pending.length,1);assert.equal(pending.exposed,config.perRunMicroUSD)
  ledger[1].host.status='aborted';const result=report(plan,ledger);assert.equal(result.rollup.all[ledger[1].host.arm].correct,0);assert.equal(result.rollup.runs.length,4);assert.deepEqual(result,report(plan,structuredClone(ledger)))
  const other=structuredClone(plan);other.config.totalMicroUSD=config.perRunMicroUSD
  assert.throws(()=>replay(other,ledger));assert.throws(()=>replay(other,ledger.map(e=>({...e,manifest:hash(other)}))),/budget exhausted/)
})
test('no live fallthrough or unbounded provider access; pending billing cannot be replaced',async()=>{
  const {plan,ledger}=drill();await assert.rejects(open(plan,hash(plan),()=>null))
  const start=ledger[0],request={...start,index:1,type:'request',id:start.run+':1',turn:1}
  assert.throws(()=>replay(plan,[start,request,{...ledger[1],index:2}]),/unsettled/)
  assert.throws(()=>replay(plan,[start,request,{...request,index:2}]))
  assert.throws(()=>replay(plan,[start,request,{...request,type:'charge',index:2,cost:config.perTurnMicroUSD+1}]))
})
