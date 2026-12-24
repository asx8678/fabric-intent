import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
import {randomUUID} from 'node:crypto'
import {guarded} from '../pi/decision.mjs'
import {verifier} from '../pi/verifier.mjs'

const base={operation:'preview',contract:'1',revision:'original'}
const assertion={id:'consumer',rid:'R1',kind:'assertion',source:'host',expected:'yes'}
const input=fs.realpathSync(new URL('../package.json',import.meta.url))
function portable(mode,withdrawAt,change={authorized:false,coordinate:false}){
  const pin=JSON.stringify({...base,mode,requirements:['R1'],checks:[assertion]})
  const rows=[{...base,...assertion,ref:'receipt',status:'observed',actual:'yes'}]
  let live={pin,rows,authorized:true,coordinate:true,prior:'clear'},n=0
  let row={key:'fi/operations/preview',version:1,value:{contract:'1',revision:'original',state:'open'}}
  const calls=[]
  const io={attempt:'one',current:()=>live,inspect(){
    if(++n===withdrawAt)queueMicrotask(()=>{live={...live,...change}})
    return live
  },store:{get(){calls.push('read');return row},put({key,value,ifVersion}){
    assert.equal(ifVersion,row.version);calls.push('write');return row={key,value,version:ifVersion+1}
  }},dispatch(){calls.push('dispatch')},dispatchIfCurrent(ticket){
    calls.push('submit');return {admitted:ticket.owner===row.value.owner&&ticket.version===row.version}
  }}
  return {pin,io,calls}
}
test('the shipped evaluator is the decision module, not a parallel implementation',()=>{
  const code=fs.readFileSync(new URL('../references/adapters/guard.md',import.meta.url),'utf8').split('<!-- example:guarded -->')[1].split('```ts\n')[1].split('```')[0]
  assert.equal(code.trim(),fs.readFileSync(new URL('../pi/decision.mjs',import.meta.url),'utf8').split('\n\nexport {')[0])
})
for(const mode of ['local','shared'])test('portable '+mode+': revalidate on the callback turn',async()=>{
  const sequence=mode==='local'?['dispatch']:['read','write','read','submit']
  const allowed=portable(mode,0)
  assert.equal((await guarded(allowed.pin,allowed.io)).admission,'ACCEPT');assert.deepEqual(allowed.calls,sequence)
  for(const at of mode==='local'?[2]:[1,2,3,4]){
    for(const change of [{authorized:false},{prior:'committed'},{pin:'new'},{rows:[]},...(mode==='shared'?[{coordinate:false}]:[])]){
      const {io,pin,calls}=portable(mode,at,change)
      assert.equal((await guarded(pin,io)).admission,'HOLD');assert.deepEqual(calls,sequence.slice(0,mode==='local'?0:at-1))
    }
  }
  for(const current of [undefined,async()=>({authorized:true})]){
    const {io,pin,calls}=portable(mode,0);io.current=current
    assert.equal((await guarded(pin,io)).admission,'HOLD');assert.deepEqual(calls,[])
  }
})
function binding(){
  const plan={...base,requirements:['R1'],checks:[assertion],mode:'local',task:'verify',target:'preview',scope:'local',generation:'1',inputs:[input],engineering:false}
  const effects=[]
  const host={canCheck:()=>true,describe:()=>plan,inspect:()=>({owner:true,authorized:true,prior:'clear'}),dispatch(){effects.push('dispatch');return {committed:true}},
    observe(context){return plan.checks.map(c=>({context,source:c.source,id:c.id,actual:'yes',evidence:randomUUID(),terminal:'finished',executed:true,truncated:false}))}}
  const gate=verifier(new Map([[base.operation,host]]),'session')
  return {host,plan,effects,call:(action,signal)=>gate.invoke({operation:base.operation,action},signal)}
}
test('no fingerprint before permission, cancellation and dispatch evidence checks',async()=>{
  let reads=0,metadata=0
  const {readFileSync,lstatSync}=fs
  try{
    fs.readFileSync=(p,...args)=>{if(p===input)reads++;return readFileSync(p,...args)}
    fs.lstatSync=(p,...args)=>{if(p===input)metadata++;return lstatSync(p,...args)}
    syncBuiltinESMExports()
    const {host,call,effects}=binding()
    host.canCheck=()=>false
    assert.equal((await call('check')).admission,'HOLD');assert.deepEqual([reads,metadata],[0,0])
    host.canCheck=()=>true
    assert.equal((await call('dispatch')).admission,'HOLD');assert.equal((await call('check',AbortSignal.abort())).admission,'HOLD')
    assert.deepEqual([reads,metadata],[0,0]);assert.equal((await call('check')).verdict,'ACCEPT');assert(reads>0)
    reads=metadata=0
    assert.equal((await call('check',AbortSignal.abort())).admission,'HOLD');assert.equal((await call('dispatch')).admission,'HOLD')
    assert.deepEqual([reads,metadata],[0,0]);assert.deepEqual(effects,[])
    const observe=host.observe
    host.observe=ctx=>{reads=metadata=0;host.canCheck=()=>false;return observe(ctx)}
    assert.equal((await call('check')).admission,'HOLD');assert.deepEqual([reads,metadata],[0,0])
  }finally{Object.assign(fs,{readFileSync,lstatSync});syncBuiltinESMExports()}
})
test('cancelled replacement retires evidence even with unchanged identity',async()=>{
  const {call,effects}=binding()
  assert.equal((await call('check')).verdict,'ACCEPT')
  assert.equal((await call('check',AbortSignal.abort())).admission,'HOLD')
  assert.equal((await call('dispatch')).admission,'HOLD');assert.deepEqual(effects,[])
})
test('local Pi wrapper keeps checking on the actual submission turn',async()=>{
  const {host,call,effects}=binding();let count=0,live=true
  host.inspect=()=>{if(++count===2)queueMicrotask(()=>{live=false});return {owner:true,authorized:live,prior:'clear'}}
  assert.equal((await call('check')).verdict,'ACCEPT');assert.equal((await call('dispatch')).admission,'HOLD');assert.deepEqual(effects,[])
})
test('session discovery only returns explicit, current public descriptions',async()=>{
  const {default:extension}=await import('../pi/intent.ts')
  const events={},bus={};let tool,cmd
  extension({on:(n,f)=>events[n]=f,events:{on:(n,f)=>bus[n]=f},registerCommand:(_,c)=>cmd=c,registerTool:t=>tool=t})
  let previous
  for(const session of [randomUUID(),randomUUID()]){
    const ctx={sessionManager:{getSessionId:()=>session},ui:{notify(){}}},op=randomUUID()
    events.session_start({},ctx)
    let visible=true
    const host={discover:(s,k)=>s===session&&k===op&&visible?'Preview current draft':null,describe:()=>assert.fail('discovery read')}
    bus['fi:bind:v1']({session,enabled:true,binding:new Map([[op,host],['private',{}]])})
    const list=async c=>(await tool.execute('id',{action:'list'},undefined,null,c)).details
    assert(tool.parameters.properties.action.enum.includes('list'))
    if(previous)assert.equal((await list(previous)).admission,'HOLD')
    assert.deepEqual((await list(ctx)).operations,[{operation:op,description:'Preview current draft'}]);visible=false
    assert.deepEqual((await list(ctx)).operations,[]);await cmd.handler('off',ctx);assert.equal((await list(ctx)).admission,'HOLD');previous=ctx
  }
})
test('proof telemetry is independent of verdict, deduplicated, and never inferred from row counts',async()=>{
  const {host,plan,call}=binding(),observe=host.observe
  const statement={law:'bound',body:'x=0',domain:'nat',assumptions:'none',subject:'sum'}
  for(const rid of ['R2','R3']){plan.requirements.push(rid);plan.checks.push({...assertion,kind:'proof',id:rid,rid,...statement})}
  const receipt={id:'p1',method:'proveSteps',backend:'CPU',outcome:'proved',internal:'private'}
  host.observe=c=>observe(c).map(o=>o.id==='consumer'?o:{...o,statement,proven:true,checked:true,execution:receipt})
  const pass=await call('check');assert.equal(pass.observed,3);assert.equal(pass.telemetry.runs,1)
  assert.deepEqual(pass.telemetry.executions,[{id:'p1',method:'proveSteps',backend:'CPU',outcome:'proved',requirements:['R2','R3']}]);assert(!JSON.stringify(pass).includes('private'))
  host.observe=c=>observe(c).map(o=>o.id==='consumer'?o:{...o,execution:{...receipt,outcome:'failed',backend:'unknown'}})
  const fail=await call('check');assert.equal(fail.admission,'HOLD');assert.equal(fail.telemetry.runs,1);assert.equal(fail.telemetry.executions[0].outcome,'failed')
  host.observe=c=>observe(c).map(o=>({...o,execution:o.id==='R2'?{...receipt,outcome:'cached'}:{...receipt,id:'p2',outcome:'blocked'}}))
  const zero=(await call('check')).telemetry;assert.equal(zero.runs,0);assert.equal(zero.cacheHits,1);assert.equal(zero.blocked,1)
  host.observe=observe;assert.equal((await call('check')).telemetry.runs,null)
  host.observe=(c,s,record)=>{record('R2',receipt);throw Error('runner stopped')}
  const partial=(await call('check')).telemetry;assert.equal(partial.runs,null);assert.equal(partial.executions[0].id,'p1')
})

test('intent.ts preserves pending/uncertain state across compaction and off/on, rejects bad binding without lockout, and returns telemetry when disabled',async()=>{
  const {default:extension}=await import('../pi/intent.ts')
  const events={},bus={},cmds={};let tool
  extension({on:(n,f)=>events[n]=f,events:{on:(n,f)=>bus[n]=f},registerCommand:(n,c)=>cmds[n]=c,registerTool:t=>tool=t})
  const ctx={sessionManager:{getSessionId:()=>'sess-safe'},ui:{notify(){}}}
  events.session_start({},ctx)

  // Invalid binding throws before being stored, so a later valid binding still succeeds.
  assert.throws(()=>bus['fi:bind:v1']({session:'sess-safe',binding:new Map([['bad op',{}]]),enabled:false}),/bad binding/)
  let status;bus['fi:status:v1'](v=>{status=v});assert.deepEqual(status,{enabled:false,operations:[]})

  const plan={...base,requirements:['R1'],checks:[assertion],mode:'local',task:'verify',target:'preview',scope:'local',generation:'1',inputs:[input],engineering:false}
  let entered=0,committed=0,reconciles=0
  const pendingResolvers=[]
  const host={
    canCheck:()=>true,describe:()=>plan,
    observe:c=>plan.checks.map(k=>({context:c,source:k.source,id:k.id,actual:'yes',evidence:randomUUID(),terminal:'finished',executed:true,truncated:false})),
    inspect:()=>({owner:true,authorized:true,prior:committed?'committed':'clear'}),
    reconcile:()=>{reconciles++;return 'unknown'},
    dispatch:()=>{entered++;return new Promise(res=>pendingResolvers.push(()=>{committed++;res({committed:true})}))},
  }
  bus['fi:bind:v1']({session:'sess-safe',binding:new Map([[base.operation,host]]),enabled:true})
  bus['fi:status:v1'](v=>{status=v});assert.deepEqual(status,{enabled:true,operations:[base.operation]})

  const invoke=(args)=>tool.execute(randomUUID(),args,undefined,null,ctx).then(r=>r.details)
  assert.equal((await invoke({operation:base.operation,action:'check'})).verdict,'ACCEPT')
  const d1=invoke({operation:base.operation,action:'dispatch'})
  await new Promise(r=>setTimeout(r,5))
  // Compaction during pending dispatch must preserve busy and uncertain state.
  events.session_compact({},ctx)
  assert.equal((await invoke({operation:base.operation,action:'check'})).reason,'operation pending')
  // Off/on during pending dispatch must also preserve busy and uncertain state.
  await cmds['fi-verify'].handler('off',ctx)
  const disabledCheck=await invoke({operation:base.operation,action:'check'})
  assert.equal(disabledCheck.admission,'HOLD');assert.equal(disabledCheck.reason,'disabled')
  assert.deepEqual(disabledCheck.telemetry,{runs:0,cacheHits:0,blocked:0,executions:[]})
  await cmds['fi-verify'].handler('on',ctx)
  assert.equal((await invoke({operation:base.operation,action:'check'})).reason,'operation pending')

  pendingResolvers.forEach(fn=>fn())
  const d1Res=await d1
  await new Promise(r=>setTimeout(r,5))
  assert.equal(d1Res.admission,'HOLD') // lifetime aborted by compaction/off
  assert.equal(entered,1);assert.equal(committed,1)
  // After settlement, op remains uncertain across reset until reconciled.
  assert.equal((await invoke({operation:base.operation,action:'check'})).verdict,'ACCEPT')
  assert.equal((await invoke({operation:base.operation,action:'dispatch'})).reason,'reconcile operation ID')
  assert.equal(entered,1);assert.equal(reconciles,1)
})

test('portable JS guarded preserves recovery reasons and validates shared store before inspect',async()=>{
  const pin=JSON.stringify({...base,mode:'shared',requirements:['R1'],checks:[assertion]})
  const rows=[{...base,...assertion,ref:'r1',status:'observed',actual:'yes'}]
  const baseLive=()=>({pin,rows,authorized:true,coordinate:true,prior:'clear'})
  const openRow=()=>({key:'fi/operations/preview',version:1,value:{contract:'1',revision:'original',state:'open'}})

  // Store omitted: fails before first inspect.
  let inspectCalls=0
  const noStore=await guarded(pin,{attempt:'a1',current:baseLive,inspect:async()=>{inspectCalls++;return baseLive()},dispatchIfCurrent:async()=>({admitted:true})})
  assert.deepEqual(noStore,{admission:'HOLD',reason:'coordination'});assert.equal(inspectCalls,0)

  // Missing store entry: not claimable without throwing.
  const missing=await guarded(pin,{attempt:'a1',current:baseLive,inspect:async()=>baseLive(),store:{get:async()=>null,put:async()=>openRow()},dispatchIfCurrent:async()=>({admitted:true})})
  assert.deepEqual(missing,{admission:'HOLD',reason:'not claimable'})

  // Stale put response: claim uncertain; reconcile.
  const stalePut=await guarded(pin,{attempt:'a1',current:baseLive,inspect:async()=>baseLive(),store:{get:async()=>openRow(),put:async a=>({key:a.key,version:1,value:a.value})},dispatchIfCurrent:async()=>({admitted:true})})
  assert.deepEqual(stalePut,{admission:'HOLD',reason:'claim uncertain; reconcile'})

  // Revoke after put: claim written; reconcile.
  let n=0,live=baseLive(),row=openRow()
  const revAfterPut=await guarded(pin,{attempt:'a1',current:()=>live,inspect:async()=>{if(++n===3)live={...live,authorized:false};return live},store:{get:async()=>row,put:async a=>(row={key:a.key,version:2,value:a.value})},dispatchIfCurrent:async()=>({admitted:true})})
  assert.deepEqual(revAfterPut,{admission:'HOLD',reason:'claim written; reconcile'})

  // Shared dispatch returns admitted:false.
  row=openRow()
  const notAdm=await guarded(pin,{attempt:'a1',current:baseLive,inspect:async()=>baseLive(),store:{get:async()=>row,put:async a=>(row={key:a.key,version:2,value:a.value})},dispatchIfCurrent:async()=>({admitted:false})})
  assert.deepEqual(notAdm,{admission:'HOLD',reason:'shared dispatch not confirmed; reconcile'})
})

test('Ergo L3/L4 & Kimi L1: lab.mjs does not leak temp dirs when host paths unset; validate/presentation_proofs import cleanly without argv[1]',async()=>{
  const {execFileSync}=await import('node:child_process')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  // Ergo L3: unset host env fails with AssertionError and leaks zero fi-host-* dirs.
  const before=new Set(fs.readdirSync(tmpdir()).filter(n=>n.startsWith('fi-host-')))
  let errText=''
  try{
    execFileSync(process.execPath,['--input-type=module','-e','import {host} from "./scripts/lab.mjs"; await host({},()=>{});'],{
      env:{PATH:process.env.PATH,TMPDIR:tmpdir()},encoding:'utf8',stdio:'pipe',
    })
    assert.fail('expected host() to fail when PI_SDK_PATH/PI_FABRIC_PATH unset')
  }catch(e){errText=String(e.stderr)}
  assert.match(errText,/set PI_SDK_PATH and PI_FABRIC_PATH/)
  const leaked=fs.readdirSync(tmpdir()).filter(n=>n.startsWith('fi-host-')&&!before.has(n))
  assert.deepEqual(leaked,[])

  // Ergo L4 & Kimi L1: importing CLI modules via node -e (no process.argv[1]) must not crash.
  for(const mod of ['./scripts/validate.mjs','./scripts/presentation_proofs.mjs']){
    execFileSync(process.execPath,['--input-type=module','-e',`import ${JSON.stringify(mod)}`],{encoding:'utf8',stdio:'pipe'})
  }
})
