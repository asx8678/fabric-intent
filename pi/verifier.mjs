// Trusted host adapter. Only the operation name and verb cross the model boundary.
import {createHash, randomUUID} from 'node:crypto'
import {lstatSync, readFileSync, realpathSync} from 'node:fs'
import {isDeepStrictEqual as equal} from 'node:util'
import {evaluate, guarded} from './decision.mjs'

const text=x=>typeof x==='string' && x.trim()!=='' && x.length<=4096
const id=x=>text(x)&&/^[a-zA-Z0-9_-]{1,80}$/.test(x)
const hold=(reason,failed=[])=>({admission:'HOLD',reason,failed})
const hash=x=>createHash('sha256').update(x).digest('hex')
function fingerprint(paths){
  if(!Array.isArray(paths)||!paths.length||paths.length>128)throw Error('inputs')
  let total=0
  return hash(JSON.stringify(paths.map(p=>{
    const stat=lstatSync(p,{bigint:true})
    if(!stat.isFile()||stat.nlink!==1n||realpathSync(p)!==p||(total+=Number(stat.size))>16_777_216)throw Error('input')
    return [p,String(stat.dev),String(stat.ino),String(stat.ctimeNs),hash(readFileSync(p))]
  })))
}
// The binding owns the exhaustive dependency manifest, grant generation, independent
// sources and service journal. Unknown/missing data never falls back to ambient tools.
function snapshot(host,operation){
  const raw=host.describe(), plan=structuredClone(raw)
  if(plan.operation!==operation||![plan.task,plan.target,plan.scope,plan.contract,plan.generation].every(text)||
    !Array.isArray(plan.checks)||!plan.checks.length||plan.checks.length>64||
    !plan.checks.every(c=>id(c.id)&&id(c.rid)&&text(c.source)&&text(c.expected)&&
      ['assertion','review','proof'].includes(c.kind)&&
      (c.kind!=='review'||(text(plan.author)&&plan.author!==c.source))&&
      (c.kind!=='proof'||[c.law,c.body,c.domain,c.assumptions,c.subject].every(text))))throw Error('binding')
  // Opting into an engineering gate requires both kinds of evidence. The host
  // still owns the mapping from assertions to actual consumers.
  if(plan.engineering!==false){
    if(!plan.checks.some(c=>c.kind==='assertion'))throw Error('consumer coverage')
    if(!plan.checks.some(c=>c.kind==='proof'))throw Error('proof coverage')
  }
  plan.revision=fingerprint(plan.inputs)
  const pin=JSON.stringify(plan)
  if(pin.length>131072)throw Error('oversize')
  return {plan,pin}
}
export function verifier(binding,session){
  const operations=Object.freeze([...binding.keys()])
  if(!text(session)||!operations.length||operations.length>32||!operations.every(id))throw Error('bad binding')
  const lifetime=new AbortController(),busy=new Set(),cache=new Map(),uncertain=new Set()
  const current=(host,op,pin,signal)=>!signal.aborted && binding.get(op)===host && snapshot(host,op).pin===pin
  async function invoke(args,external){
    const {operation:op,action}=args??{}
    if(!operations.includes(op)||!['check','dispatch'].includes(action)||Object.keys(args).length!==2)return hold('unsupported request')
    if(busy.has(op))return hold('operation pending')
    busy.add(op)
    const signal=AbortSignal.any([lifetime.signal,AbortSignal.timeout(10000),...(external?[external]:[])])
    const deadline=performance.now()+10000
    const bounded=async fn=>{
      signal.throwIfAborted()
      let stop
      try {
        const aborted=new Promise((_,reject)=>{stop=()=>reject(Error('cancelled'));signal.addEventListener('abort',stop,{once:true})})
        const result=await Promise.race([aborted,fn()]);signal.throwIfAborted()
        if(performance.now()>deadline)throw Error('timeout')
        return result
      } finally {signal.removeEventListener('abort',stop)}
    }
    let claimed=false,blocked=false
    try {
      const host=binding.get(op), {plan,pin}=snapshot(host,op)
      const attempt=randomUUID(), context={session,operation:op,contract:plan.contract,revision:plan.revision,attempt}
      if(!current(host,op,pin,signal))return hold('revalidate inputs')
      if(action==='check'){
        cache.delete(op)
        if(host.canCheck?.(op)!==true)return hold('check not authorized')
        // Trusted code observes the actual outputs, never the expected values passed by an agent.
        const observations=await bounded(()=>host.observe(Object.freeze({...context}),signal))
        if(!current(host,op,pin,signal)||host.canCheck(op)!==true)return hold('inputs or check grant changed')
        if(!Array.isArray(observations)||observations.length>64)return hold('repeat complete checks')
        const rows=[], failed=[], seen=new Set(),gaps=[]
        for(const o of observations){
          const c=plan.checks.find(c=>c.id===o?.id)
          if(!c||!equal(o.context,context)||!text(o.evidence)||seen.has(o.evidence)||o.source!==c.source||
            o.terminal!=='finished'||o.executed!==true||o.truncated!==false||!text(o.actual)||
            (c.kind==='proof'&&(!equal(o.statement,{law:c.law,body:c.body,domain:c.domain,assumptions:c.assumptions,subject:c.subject})||o.proven!==true||o.checked!==true||o.assumes||(o.replay!==undefined&&o.replay!==true)))){
            gaps.push(c?.id??'unbound');continue
          }
          seen.add(o.evidence)
          rows.push({...context,rid:c.rid,id:c.id,source:c.source,ref:o.evidence,status:'observed',actual:o.actual})
          if(o.actual!==c.expected)failed.push(c.rid)
        }
        for(const c of plan.checks)if(rows.filter(r=>r.id===c.id).length!==1)gaps.push(c.id)
        const verdict=evaluate(plan,rows)
        if(gaps.length||verdict==='HOLD')return hold('recheck '+(gaps.join(',')||'contract coverage'),failed)
        if(verdict==='ACCEPT')cache.set(op,{pin,rows,host})
        return {verdict,failed,attempt,observed:rows.length}
      }
      const evidence=cache.get(op);cache.delete(op)
      if(!evidence||evidence.pin!==pin||evidence.host!==host)return hold('run fresh checks')
      if(uncertain.has(op)){
        if(typeof host.reconcile!=='function'||await bounded(()=>host.reconcile(op,signal))!=='confirmed-absent-no-retries')return hold('reconcile operation ID')
        uncertain.delete(op)
      }
      const inspect=()=>{
        const state=host.inspect(op)
        let ok=false
        try {ok=host.canCheck?.(op)===true&&current(host,op,pin,signal)&&performance.now()<=deadline&&state?.owner===true}catch {}
        return {pin,rows:evidence.rows,authorized:ok&&state?.authorized===true,prior:ok&&state?.prior==='clear'?'clear':'unknown',coordinate:ok&&state?.coordinate===true}
      }
      const requireLive=()=>{
        const live=inspect()
        if(!live.authorized||live.prior!=='clear'||(plan.mode==='shared'&&!live.coordinate)){
          blocked=true
          throw Error(plan.mode==='shared'&&!live.coordinate?'coordination':'live authority or prior')
        }
      }
      const call=key=>typeof host[key]==='function'?async (...values)=>{
        requireLive();uncertain.add(op)
        const answer=await host[key](...values,signal)
        return answer
      }:undefined
      const store=host.store&&{
        get:a=>{requireLive();return host.store.get(a,signal)},
        put:a=>{requireLive();claimed=true;return host.store.put(a,signal)},
      }
      const outcome=await bounded(()=>guarded(pin,{inspect,store,attempt,dispatch:call('dispatch'),dispatchIfCurrent:call('dispatchIfCurrent')}))
      // Admission does not imply delivery. Even a timeout consumes the evidence.
      if(outcome.admission==='ACCEPT')return {admission:'ACCEPT',completed:outcome.result?.committed===true,attempt}
      if(!claimed&&blocked)return hold('recheck prerequisites and authority')
      return hold(outcome.reason??(claimed?'claim written; reconcile operation ID':'recheck prerequisites and authority'))
    }catch {cache.delete(op);return hold(uncertain.has(op)?'reconcile operation ID':claimed?'claim written; reconcile operation ID':blocked?'recheck prerequisites and authority':'revalidate binding, inputs and runner')}
    finally {busy.delete(op)}
  }
  return {operations,invoke,close(){lifetime.abort();cache.clear()}}
}
