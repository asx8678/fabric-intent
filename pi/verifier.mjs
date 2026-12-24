// Trusted host adapter. Only the operation name and verb cross the model boundary.
import {createHash, randomUUID} from 'node:crypto'
import {lstatSync, readFileSync, realpathSync} from 'node:fs'
import {isDeepStrictEqual as equal} from 'node:util'
import {evaluate, guarded, hasText, isThenable, ownsClaim} from './decision.mjs'

export const PROOF_LEDGER_CAP=4096
const TELEMETRY_CAP=128
const VALID_OUTCOMES=new Set(['proved','refuted','failed','unknown','cached','blocked'])
const UNSAFE_DISCOVERY=/[\x00-\x1f\x7f-\x9f\u2028\u2029]/

const text=x=>hasText(x)&&x.length<=4096
const canonical=x=>text(x)&&x.trim()===x
const id=x=>text(x)&&/^[a-zA-Z0-9_-]{1,80}$/.test(x)
const hash=x=>createHash('sha256').update(x).digest('hex')
const normalizeBackend=x=>['CPU','GPU','mixed'].includes(x)?x:'unknown'
const runnable=host=>['canCheck','describe','observe'].every(key=>typeof host?.[key]==='function')
const receipt=e=>e!==null&&typeof e==='object'&&!Array.isArray(e)&&id(e.id)&&id(e.method)
const proved=row=>row.checked===true&&row.proven===true&&!row.assumes&&
  (row.replay===undefined||row.replay===true)&&
  (!row.execution||!('method' in row)||row.method===row.execution.method)
const statementOf=c=>({law:c.law,body:c.body,domain:c.domain,assumptions:c.assumptions,subject:c.subject})

function suppressThenable(value){
  if(isThenable(value)){Promise.resolve(value).catch(()=>{});return true}
  return false
}

function emptyTelemetry(){
  return {runs:0,cacheHits:0,blocked:0,executions:[]}
}

export function createSessionState(){
  return {busy:new Map(),uncertain:new Set(),committed:new Set(),proofs:new Map()}
}

export function disabledResult(action){
  if(action==='list')return {action:'list',status:'HOLD',reason:'disabled',operations:[]}
  if(action==='check')return {action:'check',status:'HOLD',reason:'disabled',attempt:null,observed:0,failed:[],telemetry:emptyTelemetry()}
  if(action==='dispatch')return {action:'dispatch',status:'HOLD',reason:'disabled',attempt:null,effect:'not_started',reconcileRequired:false,failed:[]}
  return {action:'invalid',status:'HOLD',reason:'disabled',failed:[]}
}

function resolveState(sharedState){
  if(sharedState===undefined||sharedState===null)return createSessionState()
  if(typeof sharedState!=='object')throw Error('bad sharedState')
  const ensure=(key,Ctor)=>{
    const existing=sharedState[key]
    if(existing!==undefined){
      if(!(existing instanceof Ctor))throw Error('bad sharedState')
      return existing
    }
    const fresh=new Ctor()
    if(Object.isExtensible(sharedState)){
      try{sharedState[key]=fresh}catch{}
    }
    return fresh
  }
  return {
    busy:ensure('busy',Map),
    uncertain:ensure('uncertain',Set),
    committed:ensure('committed',Set),
    proofs:ensure('proofs',Map),
  }
}

function makeResponse(action,status,reason,extra={}){
  if(action==='list')return {action:'list',status,reason,operations:extra.operations??[]}
  if(action==='check')return {action:'check',status,reason,attempt:extra.attempt??null,observed:extra.observed??0,failed:extra.failed??[],telemetry:extra.telemetry??emptyTelemetry()}
  if(action==='dispatch')return {action:'dispatch',status,reason,attempt:extra.attempt??null,effect:extra.effect??'not_started',reconcileRequired:extra.reconcileRequired??false,failed:extra.failed??[]}
  return {action:'invalid',status:'HOLD',reason:reason??'unsupported request',failed:[]}
}

// Only the trusted runner knows execution identity. Rows and calls are not 1:1.
// Session proof history saturates at PROOF_LEDGER_CAP without evicting entries.
function accounting(history){
  const receipts=new Map(),proofs=new Map(),proofRids=new Set(),covered=new Set(),used=new Set()
  let complete=true,finished=true,finalized=false,saturated=false,activeRevision=null
  function begin(plan){
    finished=false
    activeRevision=plan.revision
    for(const c of plan.checks)if(c.kind==='proof'){proofs.set(c.id,c);proofRids.add(c.rid)}
  }
  function poison(eid){
    if(!id(eid))return
    if(history.has(eid)){history.set(eid,null);return}
    if(history.size<PROOF_LEDGER_CAP){history.set(eid,null);return}
    saturated=true;complete=false
  }
  function track(rid,e,revision){
    const backend=normalizeBackend(e?.backend)
    if(id(e?.id)){
      const valid=receipt(e)&&e.outcome==='proved'&&text(revision)
      if(history.has(e.id)){
        const prev=history.get(e.id)
        const same=valid&&prev!==null&&prev.method===e.method&&prev.backend===backend&&prev.revision===revision
        history.set(e.id,same?prev:null)
      }else if(history.size<PROOF_LEDGER_CAP){
        history.set(e.id,valid?{method:e.method,backend,revision}:null)
      }else{
        saturated=true;complete=false
      }
    }
    if(!proofRids.has(rid)||!receipt(e)||!VALID_OUTCOMES.has(e.outcome)){
      complete=false;return
    }
    const prior=receipts.get(e.id)
    if(prior){
      if(prior.method!==e.method||prior.outcome!==e.outcome||prior.backend!==backend){
        complete=false
        poison(e.id)
      }else if(!prior.requirements.includes(rid)){
        prior.requirements.push(rid)
      }
    }else if(receipts.size<TELEMETRY_CAP){
      receipts.set(e.id,{id:e.id,method:e.method,backend,outcome:e.outcome,requirements:[rid]})
    }else{
      complete=false
    }
  }
  function record(rid,e){
    track(rid,e,activeRevision)
  }
  function finish(rows,context){
    if(finalized)return
    finalized=true
    if(!Array.isArray(rows)||rows.length>64){complete=false;return}
    for(const row of rows){
      const c=proofs.get(row?.id)
      if(!c)continue
      if(!equal(row.context,context)){
        complete=false
        if(id(row?.execution?.id))poison(row.execution.id)
        continue
      }
      if(!row.execution){complete=false;continue}
      covered.add(c.id)
      track(c.rid,row.execution,context.revision)
      const rowValid=text(row.evidence)&&row.source===c.source&&
        row.terminal==='finished'&&row.executed===true&&row.truncated===false&&
        text(row.actual)&&row.actual===c.expected&&
        proved(row)&&equal(row.statement,statementOf(c))&&
        (!c.method||row.execution.method===c.method)
      if(!rowValid)poison(row.execution.id)
    }
    finished=covered.size===proofs.size&&!saturated
  }
  function summary(){
    const executions=[...receipts.values()].map(e=>({...e,requirements:[...e.requirements]}))
    const cacheHits=executions.filter(e=>e.outcome==='cached').length
    const blocked=executions.filter(e=>e.outcome==='blocked').length
    return {runs:complete&&finished&&!saturated?executions.length-cacheHits-blocked:null,cacheHits,blocked,executions}
  }
  function accepts(c,row,revision){
    if(!proved(row)||!equal(row.statement,statementOf(c)))return false
    const e=row.execution
    if(!receipt(e)||e.outcome!=='proved')return false
    const backend=normalizeBackend(e.backend)
    const entry=history.get(e.id)
    if(!entry||entry.method!==e.method||entry.backend!==backend||entry.revision!==revision||
       (c.method&&c.method!==e.method))return false
    used.add(e.id)
    return true
  }
  return {begin,record,finish,summary,accepts,poison,used}
}

function fingerprint(paths,authorize,assertLive){
  if(!Array.isArray(paths)||!paths.length||paths.length>128)throw Error('inputs')
  let total=0
  const entries=[]
  for(let i=0;i<paths.length;i++){
    if(!(i in paths)||typeof paths[i]!=='string')throw Error('input')
    const p=paths[i]
    authorize()
    const stat=lstatSync(p,{bigint:true})
    if(!stat.isFile()||stat.nlink!==1n||realpathSync(p)!==p||(total+=Number(stat.size))>16_777_216)throw Error('input')
    assertLive()
    authorize()
    const digest=hash(readFileSync(p))
    assertLive()
    entries.push([p,String(stat.dev),String(stat.ino),String(stat.ctimeNs),digest])
  }
  return hash(JSON.stringify(entries))
}

// The binding owns the exhaustive dependency manifest, grant generation, independent
// sources and service journal. Unknown/missing data never falls back to ambient tools.
function snapshot(host,operation,authorize,assertLive){
  authorize()
  const raw=host.describe()
  if(suppressThenable(raw))throw Error('async describe')
  assertLive()
  const plan=structuredClone(raw)
  if(!plan||plan.operation!==operation||![plan.task,plan.target,plan.scope,plan.contract,plan.generation].every(text)||
    !['local','shared'].includes(plan.mode)||
    !Array.isArray(plan.requirements)||!plan.requirements.length||
    !Array.isArray(plan.checks)||!plan.checks.length||plan.checks.length>64)throw Error('binding')
  for(let i=0;i<plan.requirements.length;i++)if(!(i in plan.requirements)||!text(plan.requirements[i]))throw Error('binding')
  const required=new Set(plan.requirements),checkIds=new Set(),covered=new Set()
  if(required.size!==plan.requirements.length)throw Error('binding')
  for(let i=0;i<plan.checks.length;i++){
    if(!(i in plan.checks))throw Error('binding')
    const c=plan.checks[i]
    if(!c||!id(c.id)||!id(c.rid)||!required.has(c.rid)||checkIds.has(c.id)||!text(c.source)||!text(c.expected)||
      !['assertion','review','proof'].includes(c.kind)||
      (c.kind==='review'&&(!canonical(plan.author)||!canonical(c.source)||plan.author.toLowerCase()===c.source.toLowerCase()))||
      (c.kind==='proof'&&(![c.law,c.body,c.domain,c.assumptions,c.subject].every(text)||
        (Object.hasOwn(c,'method')&&!id(c.method)))))throw Error('binding')
    checkIds.add(c.id);covered.add(c.rid)
  }
  if(covered.size!==required.size)throw Error('binding')
  if(plan.engineering!==false){
    if(!plan.checks.some(c=>c.kind==='assertion'))throw Error('consumer coverage')
    if(!plan.checks.some(c=>c.kind==='proof'))throw Error('proof coverage')
  }
  plan.revision=fingerprint(plan.inputs,authorize,assertLive)
  const pin=JSON.stringify(plan)
  if(pin.length>131072)throw Error('oversize')
  assertLive()
  return {plan,pin}
}

export function verifier(binding,session,sharedState){
  if(!binding||typeof binding!=='object'||typeof binding.get!=='function'||typeof binding.keys!=='function')throw Error('bad binding')
  const operations=Object.freeze([...binding.keys()])
  if(!text(session)||operations.length>32||!operations.every(id)||
     !operations.some(op=>typeof binding.get(op)?.discover==='function'||runnable(binding.get(op))))throw Error('bad binding')
  const state=resolveState(sharedState)
  const lifetime=new AbortController(),cache=new Map()
  const {busy,uncertain,committed,proofs:history}=state
  function list(){
    if(lifetime.signal.aborted)return makeResponse('list','HOLD','disabled')
    const visible=[]
    for(const operation of operations){
      try{
        const host=binding.get(operation),description=host?.discover?.(session,operation)
        if(suppressThenable(description))continue
        if(binding.get(operation)===host&&text(description)&&description.length<=160&&!UNSAFE_DISCOVERY.test(description))
          visible.push({operation,description})
      }catch{} // Not explicitly visible. Never fingerprint inputs for discovery.
    }
    return lifetime.signal.aborted?makeResponse('list','HOLD','disabled'):makeResponse('list','OK',null,{operations:visible})
  }
  async function invoke(args,external){
    const keys=args&&typeof args==='object'&&!Array.isArray(args)?Object.keys(args):null
    if(keys&&args.action==='list'&&keys.every(k=>k==='action'||(k==='operation'&&args.operation===undefined))){
      return external?.aborted?makeResponse('list','HOLD','cancelled'):list()
    }
    const meter=accounting(history)
    const result=await execute(args,external,meter)
    return result.action==='check'?{...result,telemetry:meter.summary()}:result
  }
  async function execute(args,external,meter){
    const {operation:op,action}=args&&typeof args==='object'?args:{}
    const keys=args&&typeof args==='object'&&!Array.isArray(args)?Object.keys(args):null
    if(!keys||!['check','dispatch'].includes(action))return makeResponse('invalid','HOLD','unsupported request')
    if(!operations.includes(op)||keys.length!==2)return makeResponse(action,'HOLD','unsupported request')
    if(busy.has(op))return makeResponse(action,'HOLD','operation pending')
    let signal
    try{
      signal=AbortSignal.any([lifetime.signal,AbortSignal.timeout(10000),...(external?[external]:[])])
    }catch{
      return makeResponse(action,'HOLD','invalid signal')
    }
    const deadline=performance.now()+10000
    const lease=Symbol(op)
    busy.set(op,lease)
    const assertLive=()=>{
      if(signal.aborted)throw Error('cancelled')
      if(performance.now()>deadline)throw Error('timeout')
    }
    let inflight=null
    const bounded=async fn=>{
      assertLive()
      let stop
      try{
        const aborted=new Promise(resolve=>{stop=()=>resolve();signal.addEventListener('abort',stop,{once:true})})
        let settled=false
        const tracked=Promise.resolve(fn()).then(
          v=>{settled=true;return v},
          e=>{settled=true;throw e}
        )
        tracked.catch(()=>{})
        inflight={promise:tracked,isSettled:()=>settled}
        const result=await Promise.race([aborted,tracked])
        assertLive()
        return result
      }finally{signal.removeEventListener('abort',stop)}
    }
    let putStarted=false,putConfirmed=false,dispatchEntered=false,blocked=false,attempt=null
    try{
      // Every admitted attempt consumes the old receipt, even an aborted replacement.
      const evidence=cache.get(op)
      cache.delete(op)
      assertLive()
      const host=binding.get(op)
      if(!runnable(host))return makeResponse(action,'HOLD','missing runner')
      if(action==='dispatch'&&(!evidence||evidence.host!==host))return makeResponse('dispatch','HOLD','run fresh checks')
      const authorize=()=>{
        assertLive()
        if(!host||binding.get(op)!==host)throw Error('input access denied')
        const allowed=host.canCheck?.(op)
        if(suppressThenable(allowed)||allowed!==true)throw Error('input access denied')
        assertLive()
        if(binding.get(op)!==host)throw Error('input access denied')
      }
      const {plan,pin}=snapshot(host,op,authorize,assertLive)
      const proofsValid=()=>action==='check'||evidence.ids.every(key=>{
        const entry=history.get(key)
        return entry!==null&&entry!==undefined&&entry.revision===plan.revision
      })
      const current=()=>snapshot(host,op,authorize,assertLive).pin===pin&&proofsValid()
      attempt=randomUUID()
      const context={session,operation:op,contract:plan.contract,revision:plan.revision,attempt}
      if(action==='check'){
        authorize()
        meter.begin(plan)
        const obsPromise=Promise.resolve().then(()=>host.observe(Object.freeze({...context}),signal,meter.record))
        // Record terminal proof contradictions even if the caller times out or aborts.
        obsPromise.then(lateRows=>meter.finish(lateRows,context),()=>{})
        const observations=await bounded(()=>obsPromise)
        meter.finish(observations,context)
        assertLive()
        if(!current())return makeResponse('check','HOLD','inputs or check grant changed',{attempt})
        if(!Array.isArray(observations)||observations.length>64)return makeResponse('check','HOLD','repeat complete checks',{attempt})
        const rows=[],failedSet=new Set(),seen=new Set(),gaps=new Set()
        for(const o of observations){
          const c=plan.checks.find(x=>x.id===o?.id)
          if(!c||!equal(o.context,context)||!text(o.evidence)||seen.has(o.evidence)||o.source!==c.source||
            o.terminal!=='finished'||o.executed!==true||o.truncated!==false||!text(o.actual)||
            (c.kind==='proof'&&!meter.accepts(c,o,plan.revision))){
            if(c?.kind==='proof'&&id(o?.execution?.id))meter.poison(o.execution.id)
            gaps.add(c?.id??'unbound');continue
          }
          seen.add(o.evidence)
          rows.push({...context,rid:c.rid,id:c.id,source:c.source,ref:o.evidence,status:'observed',actual:o.actual})
          if(o.actual!==c.expected)failedSet.add(c.rid)
        }
        for(const c of plan.checks)if(rows.filter(r=>r.id===c.id).length!==1)gaps.add(c.id)
        const failed=[...failedSet]
        const verdict=evaluate(plan,rows)
        assertLive()
        if(gaps.size||verdict==='HOLD')return makeResponse('check','HOLD','recheck '+([...gaps].join(',')||'contract coverage'),{attempt,observed:rows.length,failed})
        if(verdict==='ACCEPT')cache.set(op,{pin,rows,host,ids:[...meter.used]})
        return makeResponse('check',verdict,verdict==='REVISE'?'evidence mismatch':null,{attempt,observed:rows.length,failed})
      }
      if(evidence.pin!==pin||!proofsValid())return makeResponse('dispatch','HOLD','run fresh checks',{attempt})
      if(committed.has(op))return makeResponse('dispatch','HOLD','operation already committed; use a new operation ID',{attempt,effect:'committed'})
      if(uncertain.has(op)){
        if(typeof host.reconcile!=='function'||await bounded(()=>host.reconcile(op,signal))!=='confirmed-absent-no-retries')
          return makeResponse('dispatch','HOLD','reconcile operation ID',{attempt,effect:'unknown',reconcileRequired:true})
        uncertain.delete(op)
      }
      // Pi host.inspect() is synchronous; guarded() calls current() directly before
      // each resource boundary with no intervening await or duplicate snapshot.
      const confirm=()=>{
        assertLive()
        if(typeof host.inspect!=='function'){blocked=true;throw Error('missing inspect')}
        const st=host.inspect(op)
        if(suppressThenable(st)){
          blocked=true
          return {pin,rows:evidence.rows,authorized:false,prior:'unknown',coordinate:false}
        }
        assertLive()
        let ok=false
        try{ok=current()&&st?.owner===true}catch(e){if(signal.aborted||performance.now()>deadline)throw e}
        assertLive()
        const live={pin,rows:evidence.rows,authorized:ok&&st?.authorized===true,prior:ok&&st?.prior==='clear'?'clear':'unknown',coordinate:ok&&st?.coordinate===true}
        if(!live.authorized||live.prior!=='clear'||(plan.mode==='shared'&&!live.coordinate))blocked=true
        return live
      }
      const call=key=>typeof host[key]==='function'?((...values)=>{
        assertLive()
        dispatchEntered=true
        uncertain.add(op)
        return host[key](...values,signal)
      }):undefined
      const store=plan.mode==='shared'&&typeof host.store?.get==='function'&&typeof host.store.put==='function'&&{
        get:a=>{assertLive();return host.store.get(a,signal)},
        put:a=>{
          assertLive()
          const currentStore=host.store
          if(typeof currentStore?.put!=='function')throw Error('missing store method')
          putStarted=true
          uncertain.add(op)
          return Promise.resolve(currentStore.put(a,signal)).then(res=>{
            if(ownsClaim(res,a.key,plan,attempt)&&res.version>a.ifVersion)putConfirmed=true
            return res
          })
        },
      }
      const outcome=await bounded(()=>guarded(pin,{current:confirm,store,attempt,dispatch:call('dispatch'),dispatchIfCurrent:call('dispatchIfCurrent')}))
      // Admission does not imply delivery. Even a timeout consumes the evidence.
      if(outcome.status==='ACCEPT'){
        const completed=outcome.effect==='committed'
        if(completed){uncertain.delete(op);committed.add(op)}
        return makeResponse('dispatch','ACCEPT',null,{attempt,effect:outcome.effect,reconcileRequired:outcome.reconcileRequired})
      }
      if(!putStarted&&!dispatchEntered&&blocked)return makeResponse('dispatch','HOLD','recheck prerequisites and authority',{attempt})
      const unc=dispatchEntered||putConfirmed||putStarted||outcome.reconcileRequired
      const reason=outcome.reason??(dispatchEntered?'reconcile operation ID':putConfirmed?'claim written; reconcile operation ID':putStarted?'claim uncertain; reconcile operation ID':'recheck prerequisites and authority')
      return makeResponse('dispatch',outcome.status,reason,{attempt,effect:unc?'unknown':'not_started',reconcileRequired:unc})
    }catch{
      cache.delete(op)
      if(action==='check')return makeResponse('check','HOLD','revalidate binding, inputs and runner',{attempt})
      const unc=dispatchEntered||putConfirmed||putStarted||uncertain.has(op)
      const reason=dispatchEntered?'reconcile operation ID':putConfirmed?'claim written; reconcile operation ID':putStarted?'claim uncertain; reconcile operation ID':uncertain.has(op)?'reconcile operation ID':blocked?'recheck prerequisites and authority':'revalidate binding, inputs and runner'
      return makeResponse('dispatch','HOLD',reason,{attempt,effect:unc?'unknown':'not_started',reconcileRequired:unc})
    }finally{
      if(inflight&&!inflight.isSettled()){
        inflight.promise.catch(()=>{}).finally(()=>{if(busy.get(op)===lease)busy.delete(op)})
      }else if(busy.get(op)===lease){
        busy.delete(op)
      }
    }
  }
  return {operations,invoke,close(){lifetime.abort();cache.clear()}}
}
