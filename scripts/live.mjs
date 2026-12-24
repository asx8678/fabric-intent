// Loaded ONLY by the explicit live commands, outside the uncredentialed subject.
// A trusted external metering gateway must issue single-use, capped credentials;
// a local rate table or a post-hoc estimate is not an enforceable ceiling.
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
export async function open(plan,digest,opt){
  const c=plan.config
  assert.equal(plan.protocol,'fi-four/v2/live');assert.equal(plan.kind,'live');assert.equal(opt('approve'),digest)
  assert.equal(opt('model'),c.model);assert.equal(opt('effort'),c.effort)
  assert.equal(Number(opt('ceiling')),c.totalMicroUSD);assert(c.totalMicroUSD>0)
  assert(c.gateway&&process.env.FI_METER_TOKEN,'trusted capped meter unavailable')
  const origin=new URL(c.gateway);assert(origin.protocol==='https:'&&origin.href===origin.origin+'/')
  const post=async (route,body,signal)=>{
    const response=await fetch(new URL(route,origin),{method:'POST',redirect:'error',headers:{'content-type':'application/json',authorization:'Bearer '+process.env.FI_METER_TOKEN},body:JSON.stringify({manifest:digest,...body}),signal})
    assert(response.ok);return response.json()
  }
  assert(typeof c.revision==='string'&&c.revision.trim(),'exact immutable provider revision required')
  const contract={model:c.model,revision:c.revision,effort:c.effort,total:c.totalMicroUSD,run:c.perRunMicroUSD,turn:c.perTurnMicroUSD,turns:c.turns,children:0,retries:0,deadlineMs:c.deadlineMs,responseTokens:c.responseTokens,contextBytes:c.contextBytes}
  const lease=await post('/v1/preflight',{contract},AbortSignal.timeout(10000))
  assert.deepEqual(lease,{manifest:digest,enforced:contract,isolated:true,billing:'hard-microUSD-v1'})
  async function reconcile(run,id){
    const receipt=await post('/v1/reconcile',{run,operation:id},AbortSignal.timeout(10000))
    assert(receipt.manifest===digest&&receipt.run===run&&receipt.id===id&&receipt.final===true&&receipt.noPending===true&&receipt.fenced===true)
    assert(Number.isSafeInteger(receipt.cost)&&receipt.cost>=0&&receipt.cost<=c.perTurnMicroUSD)
    if(id===null)assert.equal(receipt.cost,0,'unexpected cost with no open request')
    return receipt
  }
  const {ModelRuntime}=await import(process.env.PI_SDK_PATH)
  const base=mkdtempSync(join(tmpdir(),'fi-driver-'))
  const runtime=await ModelRuntime.create({authPath:join(base,'auth.json'),modelsPath:null,allowModelNetwork:false,refreshOnCreate:false})
  const [provider,id]=c.model.split('/'),model=runtime.getModel(provider,id)
  assert(model&&model.id===id&&model.provider===provider&&model.reasoning,'no exact model')
  return {reconcile,close:async()=>{await runtime.dispose();rmSync(base,{recursive:true,force:true})},account(r,append){
    const runSignal=AbortSignal.timeout(c.deadlineMs),usage={input:0,cached:0,output:0,reasoning:0,cost:0,model:c.model,effort:c.effort}
    let n=0
    return {async send({request,turn},externalSignal){
      const signal=externalSignal?AbortSignal.any([runSignal,externalSignal]):runSignal
      assert(++n===turn&&turn<=c.turns&&Buffer.byteLength(JSON.stringify(request))<=c.contextBytes)
      signal.throwIfAborted();const call=r.run+':'+turn
      append({type:'request',turn,id:call})
      const ticket=await post('/v1/reserve',{contract,operation:call},signal)
      assert(ticket.id===call&&ticket.singleUse===true&&ticket.max===c.perTurnMicroUSD&&typeof ticket.key==='string'&&ticket.key)
      const endpoint=new URL(ticket.baseUrl)
      assert.equal(endpoint.origin,origin.origin);assert(!endpoint.username&&!endpoint.password)
      assert.equal(ticket.manifest,digest)
      signal.throwIfAborted()
      const result=await runtime.completeSimple({...model,baseUrl:ticket.baseUrl},request,{apiKey:ticket.key,signal,reasoning:c.effort,maxTokens:c.responseTokens,maxRetries:0,sessionId:r.run,headers:{'x-fi-call':call}})
      assert.equal(result.provider,provider);assert.equal(result.model,id)
      const m=await post('/v1/receipt',{operation:call},signal)
      assert(m.manifest===digest&&m.revision===c.revision&&m.final===true&&m.id===call&&m.model===c.model&&m.effort===c.effort&&m.calls===1&&m.noPending===true)
      const fields=['input','output','reasoning','cached','cost']
      for(const k of fields)assert(Number.isSafeInteger(m[k])&&m[k]>=0&&Number.isSafeInteger(usage[k]+m[k]))
      assert(m.cost<=ticket.max&&m.cached<=m.input&&m.reasoning<=m.output)
      const u=result.usage
      for(const k of ['input','cacheRead','cacheWrite','output'])assert(Number.isSafeInteger(u[k])&&u[k]>=0)
      assert.equal(u.input+u.cacheRead+u.cacheWrite,m.input);assert.equal(u.output,m.output)
      assert.equal(u.cacheRead,m.cached)
      // An invalid receipt leaves both the outstanding request and usage intact.
      for(const k of fields)usage[k]+=m[k]
      append({type:'charge',id:call,cost:m.cost,usage:{input:m.input,output:m.output,cached:m.cached,reasoning:m.reasoning}})
      if(!['stop','toolUse'].includes(result.stopReason)){
        throw Object.assign(Error('unsupported stopReason: '+result.stopReason),{settled:true})
      }
      return result
    },finish(turns){assert.equal(n,turns);return usage}}
  }}
}
