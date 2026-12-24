// Trusted host adapter. Only the operation name and verb cross the model boundary.
import {createHash, randomUUID} from 'node:crypto'
import {lstatSync, readFileSync, realpathSync} from 'node:fs'
import {isDeepStrictEqual as equal} from 'node:util'
import {evaluate, guarded, hasText} from './decision.mjs'

const text=x=>hasText(x)&&x.length<=4096
const id=x=>text(x)&&/^[a-zA-Z0-9_-]{1,80}$/.test(x)
const hold=(reason,failed=[])=>({admission:'HOLD',reason,failed})
const hash=x=>createHash('sha256').update(x).digest('hex')
const UNSAFE_DISCOVERY=/[\x00-\x1f\x7f-\x9f\u2028\u2029]/
const runnable=host=>['canCheck','describe','observe'].every(key=>typeof host?.[key]==='function')
const proved=row=>row.checked===true&&row.proven===true&&!row.assumes&&
  (row.replay===undefined||row.replay===true)&&
  (!row.execution||!('method' in row)||row.method===row.execution.method)
const receipt=e=>e!==null&&typeof e==='object'&&!Array.isArray(e)&&id(e.id)&&id(e.method)

// Only the trusted runner knows execution identity. Rows and calls are not 1:1.
function accounting(history){
  const receipts=new Map(),proofs=new Map(),covered=new Set(),reported=new Set(),used=new Set()
  let complete=true,finished=true
  function begin(plan){
    finished=false
    for(const c of plan.checks)if(c.kind==='proof')proofs.set(c.id,c.rid)
  }
  function track(rid,e){
    // An execution ID has one method and outcome for the whole session.
    // Null is permanent. A real retry gets its own ID.
    if(id(e?.id)){
      const valid=receipt(e)&&e.outcome==='proved'&&(!history.has(e.id)||history.get(e.id)===e.method)
      history.set(e.id,valid?e.method:null)
    }
    if(![...proofs.values()].includes(rid)||!receipt(e)||
       !['proved','refuted','failed','unknown','cached','blocked'].includes(e.outcome)){
      complete=false;return
    }
    const backend=['CPU','GPU','mixed'].includes(e.backend)?e.backend:'unknown'
    const prior=receipts.get(e.id)
    if(prior){
      const conflict=prior.method!==e.method||prior.outcome!==e.outcome
      if(conflict||prior.backend!==backend)complete=false
      else if(!prior.requirements.includes(rid))prior.requirements.push(rid)
    }else if(receipts.size<128){
      receipts.set(e.id,{id:e.id,method:e.method,backend,outcome:e.outcome,requirements:[rid]})
    }else complete=false
  }
  function record(rid,e){
    reported.add(rid)
    track(rid,e)
  }
  function finish(rows,context){
    if(!Array.isArray(rows)||rows.length>64)return
    for(const row of rows){
      const rid=proofs.get(row?.id)
      if(!rid)continue
      if(!equal(row.context,context)||!row.execution){complete=false;continue}
      covered.add(row.id);track(rid,row.execution)
      if(id(row.execution.id)&&!proved(row))history.set(row.execution.id,null)
    }
    finished=covered.size===proofs.size
  }
  function summary(){
    const executions=[...receipts.values()].map(e=>({...e,requirements:[...e.requirements]}))
    const cacheHits=executions.filter(e=>e.outcome==='cached').length
    const blocked=executions.filter(e=>e.outcome==='blocked').length
    return {runs:complete&&finished?executions.length-cacheHits-blocked:null,cacheHits,blocked,executions}
  }
  function accepts(c,row){
    if(!proved(row)||!equal(row.statement,{law:c.law,body:c.body,domain:c.domain,
      assumptions:c.assumptions,subject:c.subject}))return false
    const e=row.execution
    // Legacy v1 runners may omit execution data entirely for unpinned proofs.
    if(!('execution' in row))return !c.method&&!reported.has(c.rid)
    if(!receipt(e)||e.outcome!=='proved'||history.get(e.id)!==e.method||
       (c.method&&c.method!==e.method))return false
    used.add(e.id)
    return true
  }
  return {begin,record,finish,summary,accepts,used}
}

function fingerprint(paths,authorize,assertLive){
  if(!Array.isArray(paths)||!paths.length||paths.length>128)throw Error('inputs')
  let total=0
  return hash(JSON.stringify(paths.map(p=>{
    authorize()
    const stat=lstatSync(p,{bigint:true})
    if(!stat.isFile()||stat.nlink!==1n||realpathSync(p)!==p||(total+=Number(stat.size))>16_777_216)throw Error('input')
    assertLive()
    authorize()
    const digest=hash(readFileSync(p))
    assertLive()
    return [p,String(stat.dev),String(stat.ino),String(stat.ctimeNs),digest]
  })))
}

// The binding owns the exhaustive dependency manifest, grant generation, independent
// sources and service journal. Unknown/missing data never falls back to ambient tools.
function snapshot(host,operation,authorize,assertLive){
  authorize()
  const raw=host.describe()
  assertLive()
  const plan=structuredClone(raw)
  if(!plan||plan.operation!==operation||![plan.task,plan.target,plan.scope,plan.contract,plan.generation].every(text)||
    !['local','shared'].includes(plan.mode)||
    !Array.isArray(plan.requirements)||!plan.requirements.length||!plan.requirements.every(text)||
    !Array.isArray(plan.checks)||!plan.checks.length||plan.checks.length>64)throw Error('binding')
  const required=new Set(plan.requirements),checkIds=new Set(),covered=new Set()
  if(required.size!==plan.requirements.length)throw Error('binding')
  for(const c of plan.checks){
    if(!c||!id(c.id)||!id(c.rid)||!required.has(c.rid)||checkIds.has(c.id)||!text(c.source)||!text(c.expected)||
      !['assertion','review','proof'].includes(c.kind)||
      (c.kind==='review'&&(!text(plan.author)||plan.author===c.source))||
      (c.kind==='proof'&&(![c.law,c.body,c.domain,c.assumptions,c.subject].every(text)||
        (Object.hasOwn(c,'method')&&!id(c.method)))))throw Error('binding')
    checkIds.add(c.id);covered.add(c.rid)
  }
  if(covered.size!==required.size)throw Error('binding')
  // Opting into an engineering gate requires both kinds of evidence. The host
  // still owns the mapping from assertions to actual consumers.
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

export function verifier(binding,session,sharedState={}){
  const operations=Object.freeze([...binding.keys()])
  if(!text(session)||operations.length>32||!operations.every(id)||
     !operations.some(op=>typeof binding.get(op)?.discover==='function'||runnable(binding.get(op))))throw Error('bad binding')
  const lifetime=new AbortController(),cache=new Map()
  const busy=sharedState.busy??=new Map()
  const uncertain=sharedState.uncertain??=new Set()
  const committed=sharedState.committed??=new Set()
  const history=sharedState.proofs??=new Map()
  function list(){
    if(lifetime.signal.aborted)return hold('disabled')
    const visible=[]
    for(const operation of operations){
      try{
        const host=binding.get(operation),description=host?.discover?.(session,operation)
        if(binding.get(operation)===host&&text(description)&&description.length<=160&&!UNSAFE_DISCOVERY.test(description))
          visible.push({operation,description})
      }catch{} // Not explicitly visible. Never fingerprint inputs for discovery.
    }
    return lifetime.signal.aborted?hold('disabled'):{operations:visible}
  }
  async function invoke(args,external){
    if(args?.action==='list'&&Object.keys(args).length===1)return external?.aborted?hold('cancelled'):list()
    const meter=accounting(history)
    const result=await execute(args,external,meter)
    return args?.action==='check'?{...result,telemetry:meter.summary()}:result
  }
  async function execute(args,external,meter){
    const {operation:op,action}=args??{}
    if(!operations.includes(op)||!['check','dispatch'].includes(action)||Object.keys(args).length!==2)return hold('unsupported request')
    if(busy.has(op))return hold('operation pending')
    // Validate external AbortSignal before acquiring the single-flight slot.
    const signal=AbortSignal.any([lifetime.signal,AbortSignal.timeout(10000),...(external?[external]:[])])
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
      try {
        // Wake the race and let assertLive reject. The runner can abort and
        // throw synchronously before Promise.race attaches its handlers.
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
      } finally {signal.removeEventListener('abort',stop)}
    }
    let putStarted=false,putConfirmed=false,dispatchEntered=false,blocked=false
    try {
      // Every admitted attempt consumes the old receipt, even an aborted replacement.
      const evidence=cache.get(op)
      cache.delete(op)
      assertLive()
      const host=binding.get(op)
      if(!runnable(host))return hold('missing runner')
      if(action==='dispatch'&&(!evidence||evidence.host!==host))return hold('run fresh checks')
      const authorize=()=>{
        assertLive()
        if(!host||binding.get(op)!==host||host.canCheck?.(op)!==true)throw Error('input access denied')
        assertLive()
        if(binding.get(op)!==host)throw Error('input access denied')
      }
      const {plan,pin}=snapshot(host,op,authorize,assertLive)
      // A different operation can contradict a proof while this dispatch waits.
      const current=()=>snapshot(host,op,authorize,assertLive).pin===pin&&
        (action==='check'||evidence.ids.every(key=>history.get(key)!=null))
      const attempt=randomUUID(), context={session,operation:op,contract:plan.contract,revision:plan.revision,attempt}
      if(!current())return hold('revalidate inputs')
      if(action==='check'){
        authorize()
        meter.begin(plan)
        const observations=await bounded(()=>host.observe(Object.freeze({...context}),signal,meter.record))
        meter.finish(observations,context)
        assertLive()
        if(!current())return hold('inputs or check grant changed')
        if(!Array.isArray(observations)||observations.length>64)return hold('repeat complete checks')
        const rows=[], failed=[], seen=new Set(), gaps=new Set()
        for(const o of observations){
          const c=plan.checks.find(c=>c.id===o?.id)
          if(!c||!equal(o.context,context)||!text(o.evidence)||seen.has(o.evidence)||o.source!==c.source||
            o.terminal!=='finished'||o.executed!==true||o.truncated!==false||!text(o.actual)||
            (c.kind==='proof'&&!meter.accepts(c,o))){
            gaps.add(c?.id??'unbound');continue
          }
          seen.add(o.evidence)
          rows.push({...context,rid:c.rid,id:c.id,source:c.source,ref:o.evidence,status:'observed',actual:o.actual})
          if(o.actual!==c.expected)failed.push(c.rid)
        }
        for(const c of plan.checks)if(rows.filter(r=>r.id===c.id).length!==1)gaps.add(c.id)
        const verdict=evaluate(plan,rows)
        assertLive()
        if(gaps.size||verdict==='HOLD')return hold('recheck '+([...gaps].join(',')||'contract coverage'),failed)
        if(verdict==='ACCEPT')cache.set(op,{pin,rows,host,ids:[...meter.used]})
        return {verdict,failed,attempt,observed:rows.length}
      }
      if(evidence.pin!==pin)return hold('run fresh checks')
      if(committed.has(op))return hold('operation already committed; use a new operation ID')
      if(uncertain.has(op)){
        if(typeof host.reconcile!=='function'||await bounded(()=>host.reconcile(op,signal))!=='confirmed-absent-no-retries')return hold('reconcile operation ID')
        uncertain.delete(op)
      }
      const inspect=()=>{
        assertLive()
        const state=host.inspect(op)
        assertLive()
        let ok=false
        try {ok=current()&&state?.owner===true}catch (e) {if(signal.aborted||performance.now()>deadline)throw e}
        assertLive()
        return {pin,rows:evidence.rows,authorized:ok&&state?.authorized===true,prior:ok&&state?.prior==='clear'?'clear':'unknown',coordinate:ok&&state?.coordinate===true}
      }
      // guarded calls this synchronously after every awaited inspection, immediately
      // before the store/dispatch callback; no other promise runs in between.
      const confirm=()=>{
        const live=inspect()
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
          const current=host.store
          if(typeof current?.put!=='function')throw Error('missing store method')
          putStarted=true
          uncertain.add(op)
          return Promise.resolve(current.put(a,signal)).then(res=>{putConfirmed=true;return res})
        },
      }
      const outcome=await bounded(()=>guarded(pin,{inspect,current:confirm,store,attempt,dispatch:call('dispatch'),dispatchIfCurrent:call('dispatchIfCurrent')}))
      // Admission does not imply delivery. Even a timeout consumes the evidence.
      if(outcome.admission==='ACCEPT'){
        const completed=outcome.result?.committed===true
        if(completed){uncertain.delete(op);committed.add(op)}
        return {admission:'ACCEPT',completed,attempt}
      }
      if(!putStarted&&!dispatchEntered&&blocked)return hold('recheck prerequisites and authority')
      return hold(outcome.reason??(dispatchEntered?'reconcile operation ID':putConfirmed?'claim written; reconcile operation ID':putStarted?'claim uncertain; reconcile operation ID':'recheck prerequisites and authority'))
    }catch {
      cache.delete(op)
      return hold(dispatchEntered?'reconcile operation ID':putConfirmed?'claim written; reconcile operation ID':putStarted?'claim uncertain; reconcile operation ID':action==='dispatch'&&uncertain.has(op)?'reconcile operation ID':blocked?'recheck prerequisites and authority':'revalidate binding, inputs and runner')
    } finally {
      if(inflight&&!inflight.isSettled()){
        inflight.promise.catch(()=>{}).finally(()=>{if(busy.get(op)===lease)busy.delete(op)})
      }else if(busy.get(op)===lease){
        busy.delete(op)
      }
    }
  }
  return {operations,invoke,close(){lifetime.abort();cache.clear()}}
}
