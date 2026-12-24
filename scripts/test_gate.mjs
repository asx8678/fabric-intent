// Adversarial mock bindings only. Real GDP and real Pi are exercised in test_runtime.
import {verifier} from '../pi/verifier.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'fi-gate-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const files=['orders','config'].map(name=>join(realpathSync(dir),name))
  for(const file of files)writeFileSync(file,'fixture')
  const service={attempts:0,effects:0,admissions:0}
  const plan={operation:'release',task:'month',contract:'v1',scope:'local-preview',target:'preview',
    generation:'1',mode:'local',inputs:files,requirements:['R1','R2','R3'],checks:[
      {id:'report',rid:'R1',kind:'assertion',source:'report',expected:'["A","B"]'},
      {id:'csv',rid:'R2',kind:'assertion',source:'csv',expected:'["A","B"]'},
      {id:'bounds',rid:'R3',kind:'proof',source:'GDP',expected:'proven',law:'month',
        body:'1 <= day < 32',domain:'natural',assumptions:'none',subject:'bounds'}
    ]}
  const host={describe:()=>plan,canCheck:()=>true,
    inspect:()=>({authorized:true,owner:true,prior:service.effects?'committed':'clear'}),
    dispatch(){service.attempts++;assert.equal(service.effects,0);service.admissions++;service.effects++;return {committed:true}}}
  const observe=context=>plan.checks.map(({id,source,expected,law,body,domain,assumptions,subject})=>({id,source,context,actual:expected,executed:true,terminal:'finished',truncated:false,evidence:id,statement:{law,body,domain,assumptions,subject},proven:true,checked:true})).reverse()
  host.observe=observe
  const create=()=>verifier(new Map([['release',host]]),'session'),gate=create()
  const call=(action,signal)=>gate.invoke({operation:'release',action},signal)
  return {host,observe,gate,create,call,service,files,plan}
}
for(const [name,damage] of Object.entries({
  missing:r=>r.pop(),empty:r=>r.length=0,skip:r=>r[2].executed=false,truncated:r=>r[1].truncated=true,
  duplicate:r=>r.push(r[1]),forged:r=>r[0].evidence=r[1].evidence,session:r=>r[2].context.session='other',
  source:r=>r[1].source='worker',stale:r=>r[0].context={...r[0].context,revision:'wrong'},
  failedReplay:r=>r[0].replay=false, replayNull:r=>r[0].replay=null, replayZero:r=>r[0].replay=0,
  replayObject:r=>r[0].replay={ok:false}, assumption:r=>r[0].assumes='unverified',
  unchecked:r=>r[0].checked=false,unproven:r=>r[0].proven=false,substitution:r=>r[0].statement.body='true',
  partial:r=>delete r[0].statement.domain,absent:r=>r.shift(),replay:r=>r[1].context={...r[1].context,attempt:'yesterday'},
  setup:()=>{throw Error('private stack')},invented:r=>r[2].id='other',
}))test('zero attempts: '+name,async t=>{
  const {host,call,service,observe}=fixture(t)
  host.observe=c=>{const rows=structuredClone(observe(c));damage(rows);return rows}
  assert.equal((await call('check')).admission,'HOLD');assert.equal((await call('dispatch')).admission,'HOLD');assert.equal(service.attempts,0)
})
test('proof replay accepts explicit true or omitted undefined',async t=>{
  for(const replay of [undefined,true]){
    const {host,call,service,observe}=fixture(t)
    host.observe=c=>{const rows=structuredClone(observe(c));if(replay!==undefined)rows[0].replay=replay;return rows}
    assert.equal((await call('check')).verdict,'ACCEPT')
    assert.equal((await call('dispatch')).admission,'ACCEPT')
    assert.equal(service.attempts,1)
  }
})
for(const omit of ['assertion','proof'])for(const eng of [undefined,true])test(`engineering (${eng??'default'}) cannot omit ${omit} from the binding`,async t=>{
  const {plan,call,service}=fixture(t)
  if(eng!==undefined)plan.engineering=eng
  plan.checks=plan.checks.filter(c=>c.kind!==omit)
  plan.requirements=plan.checks.map(c=>c.rid) // Complete on paper, incomplete for engineering.
  assert.equal((await call('check')).admission,'HOLD')
  assert.equal((await call('dispatch')).admission,'HOLD')
  assert.equal(service.attempts,0)
})
test('an independent review cannot stand in for a consumer assertion',async t=>{
  const {plan,call,service}=fixture(t)
  plan.engineering=true;plan.author='writer'
  for(const check of plan.checks)if(check.kind==='assertion')check.kind='review'
  assert.equal((await call('check')).admission,'HOLD')
  assert.equal((await call('dispatch')).admission,'HOLD')
  assert.equal(service.attempts,0)
  // Positive control: the exact same review+proof plan is valid when non-engineering.
  plan.engineering=false
  assert.equal((await call('check')).verdict,'ACCEPT')
  assert.equal((await call('dispatch')).admission,'ACCEPT')
  assert.equal(service.attempts,1)
})
test('wrong IDs with equal cardinality and individual contradiction next to a gap',async t=>{
  const {host,call,service,observe}=fixture(t)
  host.observe=c=>{const r=observe(c);r[2].actual='["A","C"]';return r}
  assert.equal((await call('check')).verdict,'REVISE');await call('dispatch')
  const wrong=host.observe;host.observe=c=>wrong(c).slice(1)
  const result=await call('check');assert.deepEqual(result.failed,['R1']);assert.equal(result.admission,'HOLD');assert.equal(service.attempts,0)
})
for(const mode of ['fixture','dirty','amend','revoked','pending','unknown','worker','cancel','restart','reviewer','changed during'])test('freshness and grant: '+mode,async t=>{
  const {plan,call,create,gate,files,service,host,observe}=fixture(t)
  if(mode==='changed during')host.observe=c=>{writeFileSync(files[0],'[]');return observe(c)}
  if(mode==='reviewer'){plan.author='csv';plan.checks[1].kind='review'}
  const check=await call('check')
  if(['changed during','reviewer'].includes(mode))assert.equal(check.admission,'HOLD');else assert.equal(check.verdict,'ACCEPT')
  if(mode==='dirty'||mode==='fixture')writeFileSync(files[Number(mode==='dirty')],'{}')
  if(mode==='amend')plan.checks.pop()
  if(mode==='cancel')gate.close()
  if(['revoked','pending','unknown','worker'].includes(mode))host.inspect=()=>({owner:true,authorized:mode==='worker'?'approved':mode!=='revoked',prior:['unknown','pending'].includes(mode)?mode:'clear'})
  const result=mode==='restart'?await create().invoke({operation:'release',action:'dispatch'}):await call('dispatch')
  assert.equal(result.admission,'HOLD');assert.equal(service.attempts,0)
})
test('a withdrawn check permission invalidates cached evidence before use',async t=>{
  const {host,call,service}=fixture(t)
  assert.equal((await call('check')).verdict,'ACCEPT');host.canCheck=()=>false
  assert.equal((await call('dispatch')).admission,'HOLD');assert.equal(service.attempts,0)
})
test('revocation then route replacement cannot revive a grant',async t=>{
  const {host,call,plan,service}=fixture(t)
  let live=true;host.inspect=()=>({owner:true,prior:'clear',authorized:live})
  assert.equal((await call('check')).verdict,'ACCEPT')
  live=false;plan.generation='2';assert.equal((await call('dispatch')).admission,'HOLD')
  plan.checks.reverse();assert.equal((await call('check')).verdict,'ACCEPT')
  assert.equal((await call('dispatch')).admission,'HOLD');assert.equal(service.attempts,0)
})
test('single flight, worker cannot forge consent, loss reconciled by operation',async t=>{
  const {host,call,create,service,gate}=fixture(t)
  assert.equal((await gate.invoke({operation:'release',action:'dispatch',authorized:true})).admission,'HOLD')
  const dispatch=host.dispatch
  host.dispatch=()=>{dispatch();throw Error('lost reply')}
  await call('check');const both=await Promise.all([call('dispatch'),call('dispatch')]);assert(both.every(r=>r.admission==='HOLD'))
  const restarted=create();for(const action of ['check','dispatch'])await restarted.invoke({action,operation:'release'})
  assert.equal(service.attempts,1);assert.equal(service.effects,1)
})
test('lost request and no pending delivery permits exactly one reconciled retry',async t=>{
  const {host,call,service}=fixture(t),dispatch=host.dispatch
  host.dispatch=()=>{service.attempts++;throw Error('timeout')}
  await call('check');await call('dispatch');host.dispatch=dispatch
  await call('check');await call('dispatch');assert.equal(service.attempts,1)
  host.reconcile=async op=>op==='release'?'confirmed-absent-no-retries':'unknown'
  await call('check');await call('dispatch');assert.deepEqual(service,{attempts:2,effects:1,admissions:1})
})
test('cancelled in flight disregards late success, leaves unrelated checks runnable',async t=>{
  const {host,call,service,observe}=fixture(t),ctrl=new AbortController();let release
  host.observe=c=>new Promise(resolve=>release=()=>resolve(observe(c)))
  const pending=call('check',ctrl.signal);ctrl.abort();release();assert.equal((await pending).admission,'HOLD');await call('dispatch');assert.equal(service.effects,0)
  host.observe=observe;assert.equal((await call('check')).verdict,'ACCEPT')
})
for(const mode of ['missing','race','current','initially-denied','revoked-before-get1','revoked-before-put','revoked-before-get2','revoked','unknown'])test('conditional admission '+mode,async t=>{
  const {plan,host,call,service}=fixture(t);plan.mode='shared';let record,reads=0,writes=0
  host.observe=((observe)=>c=>{record={key:'fi/operations/release',version:2,value:{revision:c.revision,contract:c.contract,state:'open'}};return observe(c)})(host.observe)
  let coordinate=mode==='initially-denied'?false:true,scheduled=false
  const revokeLater=value=>{if(!scheduled){scheduled=true;queueMicrotask(()=>{coordinate=value})}}
  host.inspect=()=>{
    if(mode==='revoked-before-get1'&&reads===0&&writes===0)revokeLater(false)
    if(mode==='revoked-before-put'&&reads===1&&writes===0)revokeLater(false)
    if(mode==='revoked-before-get2'&&reads===1&&writes===1)revokeLater(false)
    if((mode==='revoked'||mode==='unknown')&&reads===2&&writes===1)revokeLater(mode==='revoked'?false:undefined)
    return {owner:true,coordinate,authorized:true,prior:'clear'}
  }
  host.store={get(){reads++;return record},
    put({key,value,ifVersion}){assert.equal(ifVersion,record.version);writes++;return record={key,value,version:ifVersion+1}}}
  if(mode!=='missing')host.dispatchIfCurrent=claim=>{
    service.attempts++;if(mode==='race')record.version++
    if(record.version!==claim.version||claim.owner!==record.value.owner)return {admitted:false}
    service.admissions++;service.effects++;return {admitted:true,result:{committed:true}}
  }
  await call('check');const result=await call('dispatch');assert.equal(result.admission,mode==='current'?'ACCEPT':'HOLD')
  const expectedReads={missing:0,'initially-denied':0,'revoked-before-get1':0,'revoked-before-put':1,'revoked-before-get2':1,race:2,current:2,revoked:2,unknown:2}[mode]
  const expectedWrites={missing:0,'initially-denied':0,'revoked-before-get1':0,'revoked-before-put':0,'revoked-before-get2':1,race:1,current:1,revoked:1,unknown:1}[mode]
  assert.equal(reads,expectedReads,'unexpected shared store read count')
  assert.equal(writes,expectedWrites,'unexpected shared store write count')
  assert.equal(service.attempts,Number(mode==='current'||mode==='race'))
  assert.equal(service.admissions,Number(mode==='current'));assert.equal(service.effects,service.admissions)
  if(['initially-denied','revoked-before-get1','revoked-before-put'].includes(mode))
    assert.equal(result.reason,'recheck prerequisites and authority')
  if(['revoked-before-get2','revoked','unknown'].includes(mode))
    assert.match(result.reason,/reconcile/)
})

test('R1: deadline crossed during final synchronous callback prevents caching, store calls and dispatch',async t=>{
  let now=1000
  t.mock.method(performance,'now',()=>now)

  // Local check crossing deadline during final canCheck does not cache receipt.
  {
    const {host,call,service}=fixture(t)
    let checks=0
    host.canCheck=()=>{checks++;if(checks===10)now+=10001;return true}
    assert.equal((await call('check')).admission,'HOLD')
    now=1000;checks=0;host.canCheck=()=>true
    assert.equal((await call('dispatch')).admission,'HOLD')
    assert.equal(service.attempts,0)
  }

  // Local dispatch crossing deadline during final canCheck starts zero effects.
  {
    const {host,call,service}=fixture(t)
    now=1000
    assert.equal((await call('check')).verdict,'ACCEPT')
    let n=0
    host.inspect=()=>{n++;return {authorized:true,owner:true,prior:'clear'}}
    host.canCheck=()=>{if(n===4)now+=10001;return true}
    const res=await call('dispatch')
    assert.equal(res.admission,'HOLD')
    assert.equal(service.attempts,0)
    assert.equal(service.effects,0)
  }

  // Shared boundaries: crossing deadline right before get1, put, get2 or dispatchIfCurrent stops before that call.
  for(const stage of [1,2,3,4]){
    const {plan,host,call,service}=fixture(t)
    plan.mode='shared'
    let rec,gets=0,puts=0,submits=0
    host.observe=((orig)=>c=>{rec={key:'fi/operations/release',version:2,value:{revision:c.revision,contract:c.contract,state:'open'}};return orig(c)})(host.observe)
    host.store={
      get(){gets++;return rec},
      put({key,value,ifVersion}){puts++;return rec={key,value,version:ifVersion+1}},
    }
    host.dispatchIfCurrent=()=>{submits++;service.attempts++;return {admitted:true,result:{committed:true}}}
    now=1000
    assert.equal((await call('check')).verdict,'ACCEPT')
    let inspectCount=0
    host.inspect=()=>{
      inspectCount++
      if(inspectCount===stage*2)now+=10001
      return {owner:true,coordinate:true,authorized:true,prior:'clear'}
    }
    const res=await call('dispatch')
    assert.equal(res.admission,'HOLD',`stage ${stage}`)
    if(stage===1)assert.deepEqual([gets,puts,submits],[0,0,0])
    if(stage===2)assert.deepEqual([gets,puts,submits],[1,0,0])
    if(stage===3)assert.deepEqual([gets,puts,submits],[1,1,0])
    if(stage===4)assert.deepEqual([gets,puts,submits],[2,1,0])
  }

  // Control: dispatch started before deadline whose reply arrives late still marks uncertain and requires reconciliation.
  {
    const {host,call,service}=fixture(t)
    now=1000
    assert.equal((await call('check')).verdict,'ACCEPT')
    host.dispatch=async()=>{service.attempts++;service.effects++;now+=10001;return {committed:true}}
    const res=await call('dispatch')
    assert.equal(res.admission,'HOLD');assert.equal(res.reason,'reconcile operation ID')
    assert.equal(service.effects,1)
  }
})

test('R2 & Ergo L1: cancellation holds busy until runner settles, unrelated op stays runnable, invalid signal does not wedge busy',async t=>{
  const {host,plan,observe,files}=fixture(t)
  const plan2=structuredClone(plan);plan2.operation='other'
  const host2={...host,describe:()=>plan2,observe:c=>plan2.checks.map(({id,source,expected,law,body,domain,assumptions,subject})=>({id,source,context:c,actual:expected,executed:true,terminal:'finished',truncated:false,evidence:id,statement:{law,body,domain,assumptions,subject},proven:true,checked:true}))}
  const gate=verifier(new Map([['release',host],['other',host2]]),'session')

  // Ergo L1: invalid external signal throws without stranding busy.
  await assert.rejects(()=>gate.invoke({operation:'release',action:'check'},{}),{code:'ERR_INVALID_ARG_TYPE'})
  assert.equal((await gate.invoke({operation:'release',action:'check'})).verdict,'ACCEPT')

  // R2: abort returns HOLD while cleanup stays pending; same op stays busy, unrelated op runs.
  let finishCleanup
  host.observe=()=>new Promise(res=>{finishCleanup=()=>res([])})
  const ac=new AbortController()
  const p=gate.invoke({operation:'release',action:'check'},ac.signal)
  ac.abort()
  assert.equal((await p).admission,'HOLD')
  assert.equal((await gate.invoke({operation:'release',action:'check'})).reason,'operation pending')
  assert.equal((await gate.invoke({operation:'other',action:'check'})).verdict,'ACCEPT')
  finishCleanup()
  await new Promise(r=>setTimeout(r,5))
  host.observe=observe
  assert.equal((await gate.invoke({operation:'release',action:'check'})).verdict,'ACCEPT')
  gate.close()
})

test('R3: invalid static plans fail before observe executes',async t=>{
  for(const [name,breakPlan] of Object.entries({
    missingMode:p=>{delete p.mode},
    missingRequirements:p=>{delete p.requirements},
    duplicateCheckId:p=>{p.checks[1].id=p.checks[0].id},
    uncoveredRequirement:p=>{p.requirements.push('R9')},
  })){
    const {plan,host,call,observe}=fixture(t)
    breakPlan(plan)
    let calls=0
    host.observe=c=>{calls++;return observe(c)}
    const res=await call('check')
    assert.equal(res.admission,'HOLD',name)
    assert.equal(calls,0,name)
  }
})

test('R4 confirmed commit consumes op ID and R5 lost shared put requires reconciliation',async t=>{
  // Confirmed commit consumes op ID even after generation bump and fresh check.
  {
    const {plan,host,call,files}=fixture(t)
    let inspects=0
    host.inspect=()=>{inspects++;return {authorized:true,owner:true,prior:'clear'}}
    assert.equal((await call('check')).verdict,'ACCEPT')
    assert.equal((await call('dispatch')).completed,true)
    plan.generation='2';writeFileSync(files[0],'changed')
    assert.equal((await call('check')).verdict,'ACCEPT')
    const before=inspects
    const again=await call('dispatch')
    assert.equal(again.admission,'HOLD')
    assert.match(again.reason,/already committed/)
    assert.equal(inspects,before)
  }

  // R5: cancelled/lost shared store.put requires reconciliation before another put or dispatch.
  {
    const {plan,host,call}=fixture(t)
    plan.mode='shared'
    let rec,puts=0,reconciles=0,submits=0,finishPut1
    host.observe=((orig)=>c=>{rec={key:'fi/operations/release',version:1,value:{revision:c.revision,contract:c.contract,state:'open'}};return orig(c)})(host.observe)
    host.inspect=()=>({owner:true,coordinate:true,authorized:true,prior:'clear'})
    host.reconcile=()=>{reconciles++;return reconciles>1?'confirmed-absent-no-retries':'unknown'}
    host.store={
      get:async()=>structuredClone(rec),
      put:async({key,ifVersion,value})=>{
        puts++
        if(puts===1)return new Promise(res=>{finishPut1=()=>res({key,version:ifVersion+1,value})})
        rec={key,version:ifVersion+1,value}
        return structuredClone(rec)
      },
    }
    host.dispatchIfCurrent=async()=>{submits++;return {admitted:true,result:{committed:true}}}
    assert.equal((await call('check')).verdict,'ACCEPT')
    const ac=new AbortController()
    const d1p=call('dispatch',ac.signal)
    await new Promise(r=>setTimeout(r,5))
    ac.abort()
    const d1=await d1p
    assert.equal(d1.admission,'HOLD');assert.match(d1.reason,/claim uncertain; reconcile/)
    finishPut1();await new Promise(r=>setTimeout(r,5))
    assert.equal((await call('check')).verdict,'ACCEPT')
    const d2=await call('dispatch')
    assert.equal(d2.admission,'HOLD');assert.equal(d2.reason,'reconcile operation ID')
    assert.equal(puts,1);assert.equal(reconciles,1);assert.equal(submits,0)
    // Once reconcile confirms absent, retry succeeds cleanly.
    assert.equal((await call('check')).verdict,'ACCEPT')
    const d3=await call('dispatch')
    assert.equal(d3.admission,'ACCEPT');assert.equal(d3.completed,true)
    assert.equal(puts,2);assert.equal(reconciles,2);assert.equal(submits,1)
  }
})

test('Opus L2 / Ergo L2: deduplicated proof gaps, contradictory proof telemetry blocked, Unicode separators rejected in discovery',async t=>{
  const {host,call,observe,service}=fixture(t)
  // Deduplicated gap when proof fails.
  host.observe=c=>{
    const rows=structuredClone(observe(c))
    const p=rows.find(r=>r.id==='bounds')
    p.proven=false;p.checked=false;p.execution={id:'ex1',method:'proveSteps',backend:'CPU',outcome:'refuted'}
    return rows
  }
  const refuted=await call('check')
  assert.equal(refuted.admission,'HOLD')
  assert.equal(refuted.reason,'recheck bounds')

  // Contradictory proof claiming proven:true, checked:true with execution.outcome:'refuted' must HOLD.
  host.observe=c=>{
    const rows=structuredClone(observe(c))
    const p=rows.find(r=>r.id==='bounds')
    p.proven=true;p.checked=true;p.execution={id:'ex2',method:'proveSteps',backend:'CPU',outcome:'refuted'}
    return rows
  }
  const contr=await call('check')
  assert.equal(contr.admission,'HOLD');assert.equal(contr.reason,'recheck bounds')
  assert.equal((await call('dispatch')).admission,'HOLD');assert.equal(service.attempts,0)

  // Ergo L2: U+2028, U+2029 and C1 controls rejected in discovery list.
  for(const bad of ['a\u2028b','a\u2029b','a\u0085b']){
    const g=verifier(new Map([['release',{...host,discover:()=>bad}]]),'s')
    assert.deepEqual((await g.invoke({action:'list'})).operations,[])
    g.close()
  }
})
