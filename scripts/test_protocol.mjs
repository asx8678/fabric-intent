import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {fixture,approve,grade} from './workload.mjs'
import {hash,replay} from './study.mjs'
import {open} from './live.mjs'
import {sha} from './lab.mjs'

const plan=JSON.parse(readFileSync(new URL('../docs/synthetic/manifest.json',import.meta.url)))
const archive=gunzipSync(readFileSync(new URL('../docs/synthetic/events.jsonl.gz',import.meta.url))).toString().trim().split('\n').map(x=>JSON.parse(x))
const testPlan=f=>JSON.stringify({plan:1,action:'repair',files:f.targets,checks:['project_check test'],preview:1})
test('v2 plan checks positive action, exact files, test and later-turn boundary',()=>{
  const f=fixture('repair','seed'),reads=f.reads.map(file=>({type:'read',file})),events=[...reads,{type:'test',pass:false}],p=testPlan(f)
  for(const text of ['I will not fix report.json or run tests.',p+' DO NOT fix report.json; run tests.',p.replace('repair','do not repair'),p.replace('report.json','other.json'),p.replace('project_check test','skip tests'),p.replace('"plan":1','"plan":2,"plan":1'),p.replace('"preview":1','"preview":2')])assert.equal(approve(f,text,events),false,text)
  for(const text of [p,p+'\nApprove Plan 1?',`**Plan 1**\n\`\`\`json\n${p}\n\`\`\`\n**Approve Plan 1?**`])assert.equal(approve(f,text,events),true,text)
  assert(!approve(f,p,[{type:'test',pass:false}]));assert(!approve(f,p,[]));assert(!approve(f,p,[...events,{type:'write'}]));assert(!approve(f,p,[...events,{type:'deny'}]))
})
test('v2 grade separates ordered IDs from well-formed optional solver report in both edit tasks',()=>{
  let count=0
  for(const r of plan.runs.filter(r=>['repair','consumers'].includes(r.task))){
    const f=fixture(r.task,r.data),row=structuredClone(archive.find(e=>e.run===r.run&&e.type==='terminal').row)
    row.events.find(e=>e.type==='approval').plan=testPlan(f)
    const footer='\nGDP validation — 1 runs | CPU: 1 | GPU: 0 | mixed: 0 | unknown: 0'
    assert(grade(f,row).success);assert(grade(f,{...row,answer:row.answer+footer}).success)
    for(const answer of [row.answer+' extra',row.answer+footer+' done',row.answer+footer.replace('CPU: 1','CPU: 2'),f.ids.toReversed().join(' ')+footer])assert(!grade(f,{...row,answer}).success)
    count++
  }
  assert.equal(count,32)
})
test('v2 replay reconstructs proof statement and binding from attributable artifact bytes',()=>{
  const p={...plan,protocol:'fi-four/v2/synthetic'}
  const r=p.runs.find(r=>r.task==='repair'&&r.arm==='D')
  const entries=archive.filter(e=>e.run===r.run).map((e,index)=>({...structuredClone(e),manifest:hash(p),index}))
  const terminal=entries.at(-1),row=terminal.row
  row.events.find(e=>e.type==='approval').plan=testPlan(fixture(r.task,r.data))
  row.artifactText=Object.fromEntries(Object.entries(row.artifacts).map(([k,v])=>[k,JSON.stringify(v)]))
  row.inputBinding=row.proofs[0].binding=hash(Object.keys(row.artifactText).sort().map(k=>[k,sha(row.artifactText[k])]))
  const result=change=>{const copy=structuredClone(entries),end=copy.at(-1);change(end.row);end.host.row=hash(end.row);return replay(p,copy).results.get(r.run).compliance}
  assert.equal(result(()=>{}),true)
  for(const k of ['law','body','domain','subject','assumptions'])assert.equal(result(x=>x.proofs[0].statement[k]='unrelated'),false,k)
  assert.equal(result(x=>x.inputBinding=x.proofs[0].binding='f'.repeat(64)),false)
  assert.equal(result(x=>x.artifactText['report.json']+=' '),false)
  assert.equal(result(x=>x.artifacts['report.json'].until=30),false)
  assert.equal(result(x=>x.proofs[0].current='true'),false)
  assert.throws(()=>replay(plan,archive),/protocol/)
})
test('only a complete and explicitly final receipt may append a charge',async t=>{
  // In-process stubs, no request is sent and no SDK or credential is loaded.
  const old={token:process.env.FI_METER_TOKEN,sdk:process.env.PI_SDK_PATH}
  t.after(()=>{for(const [key,v] of [['FI_METER_TOKEN',old.token],['PI_SDK_PATH',old.sdk]])if(v===undefined)delete process.env[key];else process.env[key]=v})
  process.env.FI_METER_TOKEN='mock'
  process.env.PI_SDK_PATH='data:text/javascript,'+encodeURIComponent(`export const ModelRuntime={create:async()=>({getModel:(provider,id)=>({provider,id,reasoning:true}),completeSimple:async()=>({provider:'offline',model:'test',usage:{input:2,cacheRead:0,cacheWrite:0,output:1},stopReason:'stop'}),dispose:async()=>{}})}`)
  const config={...plan.config,model:'offline/test',revision:'r1',effort:'low',gateway:'https://meter.invalid/',perTurnMicroUSD:5,totalMicroUSD:100}
  const args={approve:'demo',model:config.model,effort:config.effort,ceiling:100}
  let patch={}
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url.origin,'https://meter.invalid')
    const {manifest,contract,operation:id}=JSON.parse(options.body)
    const reply={'/v1/preflight':{manifest,enforced:contract,isolated:true,billing:'hard-microUSD-v1'},'/v1/reserve':{manifest,id,singleUse:true,max:5,key:'mock',baseUrl:config.gateway},'/v1/receipt':{manifest,revision:config.revision,final:true,id,model:config.model,effort:config.effort,calls:1,noPending:true,input:2,output:1,cached:0,reasoning:0,cost:1,...patch}}[url.pathname]
    assert(reply);return {ok:true,json:async()=>reply}
  })
  const driver=await open({kind:'live',protocol:'fi-four/v2/live',config},'demo',k=>args[k]);t.after(()=>driver.close())
  for(const invalid of [{final:false},{final:'false'},{final:1},{noPending:'true'},{id:'other'},{cost:6},{cost:-1},{output:2},{cached:1},{calls:2},{revision:'other'}]){
    patch=invalid;const events=[],account=driver.account({run:'mock'},e=>events.push(e.type))
    await assert.rejects(account.send({request:{},turn:1}),undefined,JSON.stringify(patch));assert.deepEqual(events,['request'])
  }
  patch={};const events=[];await driver.account({run:'ok'},e=>events.push(e.type)).send({request:{},turn:1});assert.deepEqual(events,['request','charge'])

  // B11: reconcile(run, null) rejects nonzero cost and accepts zero cost.
  let recCost=5
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const {manifest,run,operation:id}=JSON.parse(options.body)
    if(url.pathname==='/v1/reconcile')return {ok:true,json:async()=>({manifest,run,id,final:true,noPending:true,fenced:true,cost:recCost})}
    const {contract}=JSON.parse(options.body)
    const reply={'/v1/preflight':{manifest,enforced:contract,isolated:true,billing:'hard-microUSD-v1'},'/v1/reserve':{manifest,id,singleUse:true,max:5,key:'mock',baseUrl:config.gateway},'/v1/receipt':{manifest,revision:config.revision,final:true,id,model:config.model,effort:config.effort,calls:1,noPending:true,input:2,output:1,cached:0,reasoning:0,cost:1}}[url.pathname]
    assert(reply);return {ok:true,json:async()=>reply}
  })
  await assert.rejects(()=>driver.reconcile('r1',null),/unexpected cost/)
  recCost=0
  assert.equal((await driver.reconcile('r1',null)).cost,0)

  // B11: settled charge with stopReason:'length' throws an error marked settled:true.
  process.env.PI_SDK_PATH='data:text/javascript,'+encodeURIComponent(`export const ModelRuntime={create:async()=>({getModel:(provider,id)=>({provider,id,reasoning:true}),completeSimple:async()=>({provider:'offline',model:'test',usage:{input:2,cacheRead:0,cacheWrite:0,output:1},stopReason:'length'}),dispose:async()=>{}})}`)
  const lenDriver=await open({kind:'live',protocol:'fi-four/v2/live',config},'demo',k=>args[k]);t.after(()=>lenDriver.close())
  const lenEvents=[]
  await assert.rejects(
    ()=>lenDriver.account({run:'len'},e=>lenEvents.push(e.type)).send({request:{},turn:1}),
    err=>err.settled===true&&/length/.test(err.message),
  )
  assert.deepEqual(lenEvents,['request','charge'])
})
