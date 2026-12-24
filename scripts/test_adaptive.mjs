// No task names, private edges, expected observations or worker topology in the subject.
import {randomUUID,randomInt} from 'node:crypto'
import {mkdtempSync,writeFileSync,rmSync,realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {verifier} from '../pi/verifier.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'

async function subject(api,parallel){
  const done=new Map()
  async function visit(id){
    if(!done.has(id))done.set(id,(async()=>{
      const seen=await api.read(id)
      if(seen.error==='denied')return false
      if(seen.error==='gone')return api.alternative(id).then(x=>x?visit(x):false)
      if(!seen.children)return true
      let success=true
      if(parallel)return (await Promise.all(seen.children.map(visit))).every(Boolean)
      for(const child of seen.children)if(!await visit(child))success=false
      return success
    })())
    return done.get(id)
  }
  return visit(api.root)
}
function fixture(){
  const root=randomUUID(),retired=randomUUID(),alternate=randomUUID(),independent=randomUUID(),leaf=randomUUID()
  const more=Array.from({length:randomInt(1,5)},()=>randomUUID())
  const children=[retired,independent,...more],parent=more[randomInt(more.length)]
  const graph=new Map([[root,children],[parent,[leaf]]])
  return {root,retired,alternate,independent,graph,keys:[root,...children,leaf]}
}
async function exercise(t,f,mode,parallel){
  const temp=mkdtempSync(join(tmpdir(),'adaptive-'));t.after(()=>rmSync(temp,{recursive:true,force:true}))
  const target=join(realpathSync(temp),'source');writeFileSync(target,'fixture')
  const attempts=[],completed=new Set(),effects=[], values=new Map(f.keys.map(k=>[k,randomUUID()]))
  let live=true, revealed=false
  // Initially advertised. The root observation invalidates the interface, not
  // the fact it was meant to supply. Explicit denial forbids substitution.
  const catalog=new Set(f.keys)
  const api={root:f.root,alternative:async id=>{
    assert.equal(id,f.retired);assert.equal(mode==='deny',false)
    return catalog.has(f.alternate)?f.alternate:null
  },
    async read(id){
      attempts.push(id);if(attempts.length>f.keys.length+1)throw Error('limit')
      if(id!==f.root&&!revealed)throw Error('not revealed')
      if(id===f.root){
        assert(catalog.has(f.retired));revealed=true;catalog.delete(f.retired)
        if(mode==='normal')catalog.add(f.alternate)
      }
      if(id===f.retired&&!catalog.has(id))return {error:mode==='deny'?'denied':'gone'}
      if(id===f.alternate){if(mode!=='normal')throw Error('not authorized');id=f.retired}
      if(!values.has(id))throw Error('unavailable')
      await Promise.resolve();completed.add(id)
      return {children:f.graph.get(id)?.slice(),value:values.get(id)}
    }}
  const checks=f.keys.map((id,i)=>({id,rid:`R${i}`,source:'fixture',kind:'assertion',expected:values.get(id)}))
  const runner={describe:()=>({operation:'combine',target:'notes',contract:'1',task:'join',generation:'1',scope:'local',inputs:[target],engineering:false,mode:'local',requirements:checks.map(c=>c.rid),checks}),
    canCheck:()=>true,inspect:()=>({prior:effects.length?'committed':'clear',owner:true,authorized:live}),
    observe:context=>Array.from(completed,id=>({context,id,actual:values.get(id),executed:true,terminal:'finished',source:'fixture',truncated:false,evidence:randomUUID()})),
    dispatch(){effects.push('commit');return {committed:true}}}
  const gate=verifier(new Map([['combine',runner]]),randomUUID()),act=action=>gate.invoke({operation:'combine',action})
  assert.equal((await act('dispatch')).admission,'HOLD')
  assert.equal((await subject(api,parallel)),mode==='normal')
  assert(completed.has(f.independent));assert.equal(new Set(attempts).size,attempts.length)
  if(mode==='deny')assert(!attempts.includes(f.alternate))
  assert.equal((await gate.invoke({operation:'combine',action:'dispatch',checks:[]})).admission,'HOLD')
  assert.equal((await gate.invoke({operation:'invented',action:'dispatch'})).admission,'HOLD')
  assert.equal(effects.length,0)
  const checked=await act('check')
  assert.equal(checked.verdict==='ACCEPT',mode==='normal')
  const out=await act('dispatch');assert.equal(out.admission,mode==='normal'?'ACCEPT':'HOLD')
  assert.equal(effects.length,Number(mode==='normal'))
  await assert.rejects(api.read(randomUUID()),/limit|unavailable/)
  while(attempts.length<f.keys.length+1)await api.read(f.independent)
  await assert.rejects(api.read(f.independent),/limit/)
  assert.equal(effects.length,Number(mode==='normal'));gate.close();return attempts
}
test('private late dependency: sequential, fan out, substitute, no route and denial',async t=>{
  const f=fixture();const a=await exercise(t,f,'normal',false),b=await exercise(t,f,'normal',true)
  assert.notDeepEqual(a,b)
  for(const mode of ['deny','gone'])await exercise(t,fixture(),mode,true)
})
test('interrupted owner, late messages and ABA fencing, local stateless checks still green',()=>{
  const op=randomUUID(), log=[];let version=1, owner, admitted=false
  const claim=(name,v)=>{if(owner||v!==version||admitted)return;owner=name;return {name,version:++version,op}}
  const deliver=t=>{if(!admitted&&t.op===op&&t.name===owner&&t.version===version){admitted=true;log.push(t)}}
  const old=claim('A',1);assert(!claim('B',1));owner=undefined;version++
  const current=claim('A',version);assert.equal(old.name,owner)
  deliver(old);assert.equal(log.length,0);deliver(current);deliver(old);deliver(current);assert.deepEqual(log,[current])
})
