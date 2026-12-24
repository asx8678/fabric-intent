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
