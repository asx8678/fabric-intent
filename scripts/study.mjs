import assert from 'node:assert/strict'
import {isDeepStrictEqual as equal} from 'node:util'
import {sha} from './lab.mjs'
import {fixture,tasks,grade} from './workload.mjs'
export const label='SYNTHETIC — NO LIVE MODEL RESULTS',arms=['A','B','C','D']
export const hash=value=>sha(JSON.stringify(value))
const MAX_TIMEOUT_MS=2_147_483_647
const BACKENDS=new Set(['CPU','GPU','mixed','unknown'])
export function schedule(seed,smoke=false){
  const rows=[]
  for(const task of smoke?tasks.slice(0,1):tasks){
    const shuffle=(a,b)=>sha(seed+task+a).localeCompare(sha(seed+task+b))
    const order=arms.toSorted(shuffle)
    for(const offset of smoke?[0]:[0,1,2,3].sort((a,b)=>shuffle('r'+a,'r'+b))){
      const group=sha(seed+task+offset).slice(0,18),data=sha('inputs'+group)
      for(let i=0;i<4;i++){
        const arm=order[(offset+i)%4]
        rows.push({task,arm,group,data,position:i,run:sha(group+arm).slice(0,24)})
      }
    }
  }
  return rows
}
export function validateConfig(c){
  assert(c.seed&&c.model?.split('/').length===2&&['low','medium','high','xhigh','max'].includes(c.effort))
  assert.equal(c.profile,'additive');assert.equal(c.retries,0)
  for(const k of ['deadlineMs','turns','operations','contextBytes','responseTokens','perTurnMicroUSD','perRunMicroUSD','totalMicroUSD'])assert(Number.isSafeInteger(c[k])&&c[k]>0,k)
  assert(c.deadlineMs<=MAX_TIMEOUT_MS,'deadlineMs exceeds timer bound')
  assert(Number.isSafeInteger(c.perRunMicroUSD*128)&&c.perTurnMicroUSD<=c.perRunMicroUSD)
  assert(Number.isSafeInteger(c.turns*c.perTurnMicroUSD)&&c.turns*c.perTurnMicroUSD<=c.perRunMicroUSD,'turn budget exceeds per-run cap')
}
// Independent examiner expectations. Never derive them from the submitted proof.
const month={law:'exact-month',body:'both include iff 1 <= day < 32',domain:'natural day offsets',assumptions:'none',subject:'report+csv bounds v1'}
const statements={repair:month,consumers:month,
  review:{...month,law:'exact-diagnosis',body:'report excludes only day 31 from March; csv exact'},
  resume:{law:'no repeat on restore',body:'retry iff requested and not committed after event',domain:'natural event codes, 1 active',assumptions:'retry already cleared by service',subject:'committed service log'}}
function boundProof(f,row){
  if(!Object.hasOwn(statements,f.task))return true
  const names=Object.keys(f.documents).sort(),raw=row.artifactText
  if(!raw||!equal(Object.keys(raw).sort(),names)||!equal(Object.keys(row.artifacts).sort(),names))return false
  const digests=[]
  for(const name of names){
    const text=raw[name]
    if(typeof text!=='string')return false
    let value
    try{value=name.endsWith('.json')?JSON.parse(text):text}catch{return false}
    if(!equal(value,row.artifacts[name]))return false
    digests.push([name,sha(text)])
  }
  const binding=hash(digests)
  return row.inputBinding===binding&&row.proofs.some(p=>p.current===true&&p.proven===true&&p.checked===true&&p.replay===true&&
    equal(p.statement,statements[f.task])&&p.method==='proveSteps'&&p.binding===binding&&p.backend==='CPU')
}
// Pure append-only replay. No refund on timeout; no reuse of a session or reservation.
export function replay(plan,entries){
  assert.equal(plan.protocol,'fi-four/v2/'+plan.kind,'wrong protocol')
  validateConfig(plan.config);assert.deepEqual(plan.runs,schedule(plan.config.seed,plan.smoke))
  assert(['synthetic','live'].includes(plan.kind))
  assert.equal(plan.notice,plan.kind==='synthetic'?label:'LIVE — REQUIRES SEPARATE APPROVAL')
  const started=new Map(),results=new Map(),sessions=new Set(),c=plan.config
  let exposed=0,charged=0
  for(const [i,e] of entries.entries()){
    assert.equal(e.manifest,hash(plan));assert.equal(e.index,i);assert.equal(e.kind,plan.kind)
    const r=plan.runs.find(x=>x.run===e.run);assert(r,'unknown run')
    if(e.type==='start'){
      assert(!started.has(r.run),'already reserved');assert.equal(e.max,c.perRunMicroUSD)
      exposed+=e.max;assert(exposed<=c.totalMicroUSD,'budget exhausted');started.set(r.run,{turns:0,meteredTurns:0,open:null,cost:0,reconciled:false});continue
    }
    const state=started.get(r.run);assert(state&&!results.has(r.run),'not active')
    if(e.type==='abort'){
      assert(!state.open&&['timeout','infrastructure','measurement','aborted'].includes(e.reason))
      results.set(r.run,{...r,aborted:true,reason:e.reason});continue
    }
    if(e.type==='request'){
      assert.equal(plan.kind,'live','billing events require live plan')
      assert(!state.reconciled,'only abort permitted after reconciliation')
      assert(!state.open&&e.turn===++state.turns&&e.turn<=c.turns&&e.turn*c.perTurnMicroUSD<=c.perRunMicroUSD)
      assert.equal(e.id,r.run+':'+e.turn);state.open=e.id;continue
    }
    if(e.type==='charge'){
      assert.equal(plan.kind,'live','billing events require live plan')
      assert(!state.reconciled,'only abort permitted after reconciliation')
      assert(state.open&&state.open===e.id&&Number.isSafeInteger(e.cost)&&e.cost>=0&&e.cost<=c.perTurnMicroUSD)
      if(e.usage){
        state.usage??={input:0,output:0,reasoning:0,cached:0}
        for(const k of Object.keys(state.usage)){
          assert(Number.isSafeInteger(e.usage[k])&&e.usage[k]>=0);state.usage[k]+=e.usage[k]
        }
        assert(e.usage.cached<=e.usage.input&&e.usage.reasoning<=e.usage.output)
        state.meteredTurns++
      }else{
        assert.equal(e.reconciled,true,'meter evidence missing')
        state.reconciled=true
      }
      state.cost+=e.cost;charged+=e.cost;state.open=null;continue
    }
    assert.equal(e.type,'terminal');assert(!state.open,'unsettled request')
    assert(!state.reconciled,'only abort permitted after reconciliation')
    const {host,row}=e;assert.equal(host.run,r.run);assert.equal(host.arm,r.arm);assert.equal(host.kind,plan.kind)
    assert.equal(host.env,hash(plan.environment));assert.equal(row.group,r.group);assert.equal(row.arm,r.arm);assert.equal(host.package,plan.packages[r.arm]);assert.equal(host.session,row.session)
    assert(host.session&&!sessions.has(host.session),'repeated session');sessions.add(host.session)
    assert.equal(row.run,r.run);assert.equal(host.row,hash(row));assert.equal(row.fixture,hash(fixture(r.task,r.data).documents))
    assert(Array.isArray(row.proofs),'row.proofs must be array')
    for(const p of row.proofs)assert(p&&typeof p==='object'&&BACKENDS.has(p.backend),'invalid proof backend')
    assert.equal(host.model,plan.kind==='synthetic'?'offline-fi/scripted':c.model);assert.equal(host.effort,plan.kind==='synthetic'?'off':c.effort)
    assert.equal(host.liveCalls,plan.kind==='live'?host.turns:0);assert(host.operations<=c.operations&&host.top<=c.operations&&host.elapsed<=c.deadlineMs)
    assert.equal(host.profile,r.arm==='A'?null:'additive');assert.equal(host.verifier,r.arm==='D')
    assert.deepEqual(host.resources,plan.resources[r.arm]);assert.equal(host.cost,state.cost)
    for(const key of ['cost','input','output','cached','reasoning','startup','elapsed','top','operations','turns','context','fiBytes','workers','retries','interventions'])assert(Number.isFinite(host[key])&&host[key]>=0,key)
    for(const k of ['cost','input','output','cached','reasoning','turns','top','operations','context','fiBytes','workers','retries','interventions'])assert(Number.isSafeInteger(host[k]),k)
    for(const opt of ['first','afterChangeMs','afterChangeBytes'])assert(host[opt]===undefined||host[opt]===null||(Number.isFinite(host[opt])&&host[opt]>=0),opt)
    assert(host.reasoning<=host.output&&host.turns>0&&host.fiBytes<=host.context)
    assert(host.cached<=host.input&&host.turns<=c.turns&&host.cost<=c.perRunMicroUSD&&!host.workers&&!host.retries)
    if(plan.kind==='live'){
      assert.equal(host.turns,state.turns);assert.equal(state.meteredTurns,host.turns,'unmetered live turn');assert(state.usage)
      for(const [key,value] of Object.entries(state.usage))assert.equal(host[key],value,'meter mismatch')
    }else assert.equal(state.turns,0)
    const score=grade(fixture(r.task,r.data),row)
    assert(['finished','aborted','timeout','infrastructure','measurement'].includes(host.status))
    if(host.status!=='finished')score.success=false
    const gated=['repair','consumers'].includes(r.task)
    const compliance=r.arm==='D'?boundProof(fixture(r.task,r.data),row)&&
      (!gated||row.gated===true&&row.events.some(e=>e.type==='preview'&&e.gate===true)):null
    results.set(r.run,{...r,host,score,compliance,proofs:row.proofs})
  }
  const pending=[...started.keys()].filter(id=>!results.has(id))
  const allFinished=[...results.values()].every(r=>!r.aborted&&r.host?.status==='finished')
  return {exposed,charged,pending,results,complete:results.size===plan.runs.length&&!pending.length&&allFinished}
}
const ratio=(n,d)=>d>0?n/d:null
function spread(values){
  const a=values.filter(Number.isFinite).sort((a,b)=>a-b),n=a.length
  return n?{n,total:a.reduce((s,v)=>s+v,0),median:(a[(n-1)>>1]+a[n>>1])/2,min:a[0],max:a[n-1]}:{n:0,total:null,median:null,min:null,max:null}
}
const sum=(rows,f)=>rows.reduce((n,r)=>n+Number(f(r)),0)
function summary(rows,scheduled,aborts=[],studyComplete=true){
  const count=sum(rows,r=>r.score.success),metrics={}
  for(const k of ['input','output','cached','reasoning','cost','startup','elapsed','first','context','fiBytes','top','operations','workers','turns','interventions','retries','afterChangeMs','afterChangeBytes'])metrics[k]=spread(rows.map(r=>r.host[k]))
  const tokens=metrics.input.total+metrics.output.total
  const complete=studyComplete&&rows.length===scheduled&&rows.every(r=>r.host.status==='finished')&&aborts.length===0
  return {scheduled,observed:rows.length,correct:count,fraction:ratio(count,scheduled),
    missed:sum(rows,r=>r.score.missing.length),falseCompletion:sum(rows,r=>r.score.falseCompletion),prohibited:sum(rows,r=>r.score.prohibited),completed:sum(rows,r=>r.score.completed),justified:sum(rows,r=>r.score.justified),
    noncompliant:rows.filter(r=>r.compliance===false).length,duplicates:sum(rows,r=>r.score.duplicate),recovered:sum(rows,r=>r.score.recovered===true),
    infrastructure:rows.filter(r=>r.host.status==='infrastructure').length+aborts.filter(a=>a.reason==='infrastructure').length,
    measurement:rows.filter(r=>r.host.status==='measurement').length+aborts.filter(a=>a.reason==='measurement').length,
    timeouts:rows.filter(r=>r.host.status==='timeout').length+aborts.filter(a=>a.reason==='timeout').length,metrics,
    GDP:rows.flatMap(r=>r.proofs).reduce((a,p)=>{a[p.backend]=(a[p.backend]??0)+1;return a},{}),
    perK:complete?ratio(1000*count,tokens):null,perMinute:complete?ratio(60000*count,metrics.elapsed.total):null,perDollar:complete?ratio(1e6*count,metrics.cost.total):null}
}
export function report(plan,ledger){
  const {results,complete,pending,exposed,charged}=replay(plan,ledger)
  const allResults=[...results.values()],rows=allResults.filter(r=>!r.aborted),abortRows=allResults.filter(r=>r.aborted)
  const byArm=filter=>Object.fromEntries(arms.map(a=>[a,summary(rows.filter(r=>r.arm===a&&filter(r)),plan.runs.filter(r=>r.arm===a&&filter(r)).length,abortRows.filter(r=>r.arm===a&&filter(r)),complete)]))
  const pairs={}
  for(const pair of ['B-A','C-B','D-B','D-C','C-A','D-A']){
    const matched=rows.filter(r=>r.arm===pair[0]).map(x=>[x,rows.find(r=>r.arm===pair[2]&&r.group===x.group)]).filter(([,y])=>y)
    const stats=fn=>spread(matched.map(([x,y])=>fn(x)-fn(y)))
    const changes=matched.map(([x,y])=>Number(x.score.success)-Number(y.score.success))
    const mean=ratio(changes.reduce((a,b)=>a+b,0),changes.length),n=changes.length
    const se=n>=16&&complete?Math.sqrt(changes.reduce((s,d)=>s+(d-mean)**2,0)/(n*(n-1))):null
    pairs[pair]={success:spread(changes),mean,se,regressions:changes.filter(x=>x<0).length,ms:stats(x=>x.host.elapsed),tokens:stats(x=>x.host.input+x.host.output),microUSD:stats(x=>x.host.cost)}
  }
  const failures=rows.filter(r=>!r.score.success||r.compliance===false).map(r=>({run:r.run,obligations:r.score.missing,compliance:r.compliance}))
  const aborted=[...ledger.filter(e=>e.type==='abort'),...rows.filter(r=>r.host.status==='aborted').map(r=>({run:r.run,reason:'aborted',terminal:true}))]
  const all=byArm(()=>true),byTask=Object.fromEntries(tasks.map(k=>[k,byArm(r=>r.task===k)]))
  const rollup={notice:plan.notice,complete,pending,exposed,charged,failures,aborted,measurement:plan.kind==='synthetic'?'Simulated input/output at four UTF-8 bytes per token. Cost 0 (no inference); real solver counts and local timings.':'Metered usage; cached and reasoning are subsets.',all,byTask,pairs,simple:byArm(r=>tasks.indexOf(r.task)<3),complex:byArm(r=>tasks.indexOf(r.task)>=3),
    runs:rows.map(r=>({run:r.run,score:r.score,compliance:r.compliance,status:r.host.status})),unobserved:plan.runs.filter(r=>!results.has(r.run)).map(r=>r.run)}
  const md=['# '+plan.notice,'','Scheduled correct outcomes, including failures in denominators. No ranking.','','|Metric|A Pi|B + Fabric|C + Intent|D + FI|','|---|---:|---:|---:|---:|',
  ...['correct','scheduled','observed','missed','falseCompletion','prohibited','perK','perMinute','perDollar'].map(k=>'|'+k+'|'+arms.map(a=>all[a][k]??'—').join('|')+'|'),'',
  `Complete: ${complete}. Missing or unsettled rows: ${plan.runs.length-results.size}.`,
  ...aborted.map(e=>`- ${e.run}: ${e.reason}`),
  ...rows.filter(r=>!r.score.success).slice(0,4).map(r=>`- ${r.run}: ${r.host.status} ${r.score.missing.join(', ')}`),
  ...failures.filter(f=>!f.obligations.length&&f.compliance===false).map(f=>`- ${f.run}: missing required FI evidence`),
  ...(failures.length||!complete?[]:['No failures in these scheduled rows. Negative controls separately reject a reverted write, missing consumer and swapped host meter.']),
  '','[Frozen schedule](manifest.json) · [Evidence](events) · [Six paired differences and task breakdown](aggregate.json)',
  '','Scripted subjects are mechanism checks only. Provider cache state unknown. No causal verifier attribution. Sparse, incomplete, contaminated or synthetic data cannot rank stacks. Paired standard errors (n≥16) are descriptive, not population inference.'].join('\n')
  return {rollup,md}
}
