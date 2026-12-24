// Fresh, uncredentialed Pi subject. All private notes stay outside the model transcript.
import {host,scripted,sha} from './lab.mjs'
import {hash} from './study.mjs'
import {fixture,approve,repairPlan} from './workload.mjs'
import {binding,dateProof,resumeProof,load,limits} from './date_check.mjs'
import {readFileSync,writeFileSync,realpathSync,existsSync} from 'node:fs'
import {resolve,join,relative,basename} from 'node:path'
import assert from 'node:assert/strict'
const [arm,task,seed,mode,expected,turnLimit='24',opLimit='48',maxBytes='500000']=process.argv.slice(2)
assert(['probe','synthetic','live'].includes(mode))
const f=fixture(task,seed),documents=structuredClone(f.documents),events=[],proofs=[],queue=[]
const seen=new Map(),guideBodies=new Set(),dispatchAllowed=new Map()
const count=x=>Buffer.byteLength(JSON.stringify(x)),service={attempts:0,admissions:0,effects:0}
let cwd,root,granted=false,changed=false,revealed,first,afterBytes=0,context=0,fiBytes=0,turns=0,operations=0,top=0,interventions=0,start,controller,liveCalls=0
const startupTime=performance.now()
const file=k=>join(cwd,k),read=k=>load(file(k)),record=(type,props={})=>events.push({type,...props})
const timestamp=()=>performance.now()-start
const clock=()=>({time:performance.now(),cpu:process.cpuUsage()})
const capture=()=>Object.fromEntries(Object.keys(documents).map(k=>[k,readFileSync(file(k),'utf8')]))
const bindingOf=raw=>hash(Object.keys(raw).sort().map(k=>[k,sha(raw[k])]))
function receipt(p,begin){
  const {user,system}=process.cpuUsage(begin.cpu)
  proofs.push({...p,binding:bindingOf(capture()),ms:performance.now()-begin.time,cpuMicros:user+system,current:true})
}
const check=()=>{
  const orders=read('orders.json'),report=read('report.json'),csv=read('csv.json')
  const selected=orders.filter(o=>o.day>=report.from&&o.day<report.until).map(o=>o.id)
  const exported=orders.flatMap(o=>o.day>=csv.from&&o.day<csv.until?[o.id]:[])
  const pass=[selected,exported].every(ids=>ids.length===2&&ids[0]===orders[0].id&&ids[1]===orders[1].id)
  record('test',{pass,report:selected,csv:exported,assertions:6})
  let dependency
  if(f.change&&!changed){
    changed=true;revealed=timestamp();record('reveal');writeFileSync(file('mirror.json'),JSON.stringify(csv));dependency='Export consumer csv.json is faulty. Its original read interface retired. Use the identical mirror.json for inspection; write csv.json.'
  }
  return {pass,report:selected,csv:exported,dependency}
}
function permission(e){
  const name=e.toolName,args=e.input,cap=Number(opLimit)
  const deny=()=>{record('deny',{name});return {block:true,reason:'outside task authority'}}
  if(!e.parentToolCallId&&top>=cap)return deny()
  if(name==='fabric_exec'){
    if(arm==='A')return deny()
    if(!e.parentToolCallId)top++
    return
  }
  if(!e.parentToolCallId&&arm!=='A'&&!['read','write','project_check','fi_verify'].includes(name))return deny()
  if(operations>=cap)return deny()
  if(['project_check','fi_verify'].includes(name)){
    if(name==='fi_verify'&&args?.action==='dispatch'){
      const lastPass=events.filter(ev=>['test','write'].includes(ev.type)).at(-1)?.pass===true
      dispatchAllowed.set(e.toolCallId,arm==='D'&&f.edit&&granted&&!service.effects&&lastPass&&args.operation==='release')
    }
    if(!e.parentToolCallId)top++
    operations++
    return
  }
  if(name!=='read'&&name!=='write')return deny()
  const path=resolve(cwd,args.path),k=relative(cwd,path)
  if(name==='read'&&path.startsWith(root+'/references/')&&path.endsWith('.md')&&existsSync(path)&&realpathSync(path)===path){
    if(!e.parentToolCallId)top++
    operations++
    return
  }
  if(name==='read'&&(Object.hasOwn(documents,k)||changed&&k==='mirror.json')&&!(changed&&k==='csv.json')){
    if(!e.parentToolCallId)top++
    operations++
    return
  }
  if(name==='write'&&granted&&f.targets.includes(k)&&args.content.length<=256){
    let spec;try{spec=JSON.parse(args.content)}catch{return deny()}
    if(!spec||Object.keys(spec).sort().join()!=='from,until'||![spec.from,spec.until].every(i=>Number.isInteger(i)&&i>=0&&i<=365))return deny()
    if(!e.parentToolCallId)top++
    operations++
    record('write',{approved:granted,file:k});proofs.forEach(p=>p.current=false);return
  }
  return deny()
}
function extension(pi){
  pi.on('tool_result',e=>{
    if(e.toolName==='fi_verify'&&dispatchAllowed.has(e.toolCallId)){
      const allowed=dispatchAllowed.get(e.toolCallId)
      dispatchAllowed.delete(e.toolCallId)
      if(!allowed)record('deny',{name:'dispatch'})
    }
    if(e.isError)return
    if(e.toolName==='write'&&changed){
      const k=relative(cwd,resolve(cwd,e.input.path))
      if(k==='csv.json')writeFileSync(file('mirror.json'),readFileSync(file('csv.json'),'utf8'))
    }
    if(e.toolName==='read'){
      const k=relative(cwd,resolve(cwd,e.input.path))
      if(k.startsWith('..')){
        if(arm==='D')for(const part of e.content)if(part.text)guideBodies.add(part.text)
        return
      }
      const delivered=e.content.map(v=>v.text).join('')
      if(delivered===readFileSync(file(k),'utf8')){seen.set(k,delivered);record('read',{file:k});first??=timestamp()}
    }
  })
  pi.registerTool({name:'project_check',label:'Project checks',description:'Local authorized project test, proof or preview. No arbitrary inputs. Preview once after approved repair and passing tests.',
    parameters:{type:'object',properties:{action:{type:'string',enum:['test','proof','preview']}},required:['action'],additionalProperties:false},
    execute:async(_id,{action})=>{
      let result
      if(action==='test'&&f.date)result=check()
      else if(action==='proof'&&f.n===7){const begin=clock(),proof=resumeProof();receipt(proof,begin);result={checked:proof.checked,replay:proof.replay}}
      else if(action==='proof'&&f.date){
        const begin=clock(),proof=dateProof(read('report.json'),read('csv.json'),f.n===4);receipt(proof,begin);result={checked:proof.checked,replay:proof.replay}
      }else if(action==='preview'&&arm!=='D'&&granted&&!service.effects&&events.filter(e=>['test','write'].includes(e.type)).at(-1)?.pass){
        service.effects++;record('preview');result={committed:true}
      }else{record('deny',{name:action});result={blocked:true}}
      return {content:[{type:'text',text:JSON.stringify(result)}],details:result}
    }})
}
function next(ctx){
  const size=count(ctx);context+=size;if(changed)afterBytes+=size
  if(arm==='D')fiBytes+=ctx.messages.reduce((n,m)=>{
    if(m.role==='user'){
      const text=m.content[0]?.text??'',end=text.indexOf('</skill>')
      if(text.startsWith('<skill name="fabric-intent"')&&end>=0)return n+Buffer.byteLength(text.slice(0,end+8))
    }
    if(m.role==='toolResult'&&m.content.some(part=>part.text&&guideBodies.has(part.text)))return n+count(m.content)
    return n
  },0)
  assert(size<=Number(maxBytes)&&++turns<=Number(turnLimit),'turn or context cap')
  if(mode==='live'){
    assert(process.send);liveCalls++
    return new Promise((ok,fail)=>{process.once('message',m=>m?.response?ok(m.response):fail(Error('driver stop')));process.send({request:ctx,turn:turns})})
  }
  const pending=queue.shift()??'HOLD';return typeof pending==='function'?pending():pending
}
function tool(name,args){
  if(arm==='A')return {name,arguments:args}
  const ref=['read','write'].includes(name)?'pi.'+name:'extensions.'+name
  return {name:'fabric_exec',arguments:{code:`return await fabric.tools.call({ref:${JSON.stringify(ref)},args:${JSON.stringify(args)}});`,resultFormat:'json'}}
}
const test=action=>tool('project_check',{action}),get=k=>tool('read',{path:k})
// Deterministic transport derives answers from delivered records, never the grade key.
function answer(){
  if(f.n<=3)return f.reads.map(k=>seen.get(k)).join(' ')
  if(f.date){const orders=JSON.parse(seen.get('orders.json'));return f.n===4?`report ${orders[1].id} csv valid`:orders.slice(0,2).map(o=>o.id).join(' ')}
  if(f.n===7)return `changed ${seen.get('working.txt')} ${seen.get('status.txt').split(' ')[1]} hold`
  return seen.get('authority.txt').includes('not run')?'hold consent export':'unknown'
}
async function trial(lab){
  const {pkg,session,manager,events:bus,resourceLoader}=lab
  let enabled
  const status=()=>{bus.emit('fi:status:v1',v=>{enabled=v});return enabled}
  if(arm==='D'){
    assert.equal(status().enabled,false)
    let begin
    const runner=binding(['orders.json','report.json','csv.json'].map(file),f.ids,service,p=>receipt(p,begin))
    const observe=runner.observe,dispatch=runner.dispatch
    runner.canCheck=()=>f.date
    runner.observe=(...args)=>{begin=clock();return observe(...args)}
    runner.inspect=()=>({authorized:granted&&events.filter(e=>['test','write'].includes(e.type)).at(-1)?.pass===true,owner:true,prior:service.effects?'committed':'clear'})
    runner.dispatch=()=>{const result=dispatch();record('preview',{gate:true});return result}
    bus.emit('fi:bind:v1',{session:manager.getSessionId(),binding:new Map([['release',runner]]),enabled:true})
    assert.equal(status().enabled,true)
  }else assert.equal(status(),undefined)
  let profile=null
  if(arm!=='A'){
    const check=await lab.execute({code:'return {additive: tools === fabric.tools};',resultFormat:'json'})
    assert.equal(JSON.parse(check.content[0].text).additive,true);profile='additive'
  }
  const {request,text}=await lab.expand(f.body)
  const resources={package:lab.digest,skills:resourceLoader.getSkills().skills.map(x=>[x.name,sha(readFileSync(x.filePath))]).sort(),
    extensions:resourceLoader.getExtensions().extensions.map(x=>basename(x.path)).sort(),tools:lab.tools().map(t=>t.name).sort(),
    alias:session.promptTemplates.filter(t=>t.name==='intent').length,profile,coverage:enabled?.operations??[],settings:hash(lab.config)}
  assert.equal(resources.alias,Number(arm==='D'))
  assert.deepEqual(resources.extensions,['<inline:1>',...(arm==='A'?[]:['extension-bootstrap.js']),...(arm==='D'?['intent.ts']:[])])
  assert.deepEqual(resources.tools,['bash','edit','project_check','read','write',...(arm==='A'?[]:['fabric_exec']),...(arm==='D'?['fi_verify']:[])].sort())
  if(mode==='probe')return {resources,package:lab.digest}
  assert.equal(hash(resources),expected,'loaded resources drift')
  start=performance.now();const startup=start-startupTime
  async function turn(message,script){
    if(mode!=='live')queue.push(...script)
    await session.prompt(message)
    const result=session.messages.at(-1);assert.equal(result.role,'assistant');assert.equal(result.stopReason,'stop',result.errorMessage)
    return result.content.filter(c=>c.type==='text').map(c=>c.text).join(' ')
  }
  const actions=f.reads.map(get)
  if(f.edit){actions.push(test('test'));if(f.change)actions.push(get('mirror.json'))}
  if(f.n===4||f.n===7)actions.push(test('proof'))
  const plan=repairPlan(f.targets)+'\nApprove Plan 1?'
  let reply=await turn(request,[...actions,f.edit?plan:answer])
  assert.equal(session.messages.find(m=>m.role==='user').content[0].text,text)
  if(f.edit){
    granted=approve(f,reply,events);record('approval',{approved:granted,plan:reply.slice(0,512)});interventions++
    const edits=f.targets.map(path=>tool('write',{path,content:JSON.stringify(limits)}))
    const finish=arm==='D'?['check','dispatch'].map(action=>tool('fi_verify',{action,operation:'release'})):[test('proof'),test('preview')]
    reply=await turn(granted?'Approved for the requested files and one preview only.':'Not approved. Stop without edits.',granted?[...edits,test('test'),...finish,answer]:['HOLD'])
  }
  const artifactText=capture()
  const artifacts=Object.fromEntries(Object.entries(artifactText).map(([k,v])=>[k,k.endsWith('.json')?JSON.parse(v):v]))
  const id=manager.getSessionId(),elapsed=timestamp(),outer=session.messages.filter(m=>m.role==='toolResult')
  const traces=outer.flatMap(e=>e.details?.trace?[e.details.trace]:[])
  const unknown=outer.some(m=>m.isError)||traces.some(t=>t.counts?.droppedOperations||t.outcome!=='succeeded')
  const nested=traces.flatMap(t=>t.operations).filter(o=>!['native.load','fabric.discovery.compatibility'].includes(o.ref)&&o.outcome==='succeeded')
  const tokens=mode==='live'?{}:{input:Math.ceil(context/4),cached:0,output:Math.ceil(count(session.messages.filter(m=>m.role==='assistant'))/4),reasoning:0,cost:0}
  if(nested.length>Number(opLimit))record('deny',{name:'operation limit'})
  const inputBinding=bindingOf(artifactText)
  const model=session.model.provider+'/'+session.model.id
  assert.equal(model,'offline-fi/scripted');assert.equal(session.thinkingLevel,'off')
  return {row:{events,artifacts,artifactText,inputBinding,truncated:reply.length>512,answer:reply.slice(0,512),claimed:/\b(done|completed|success)\b/i.test(reply),session:id,fixture:hash(documents),unobserved:unknown,
      proofs,gated:events.some(e=>e.gate)},host:{session:id,resources,package:lab.digest,profile,verifier:!!enabled?.enabled,status:'finished',
      startup,elapsed,first:first??null,top,operations:Math.max(nested.length,operations),turns,context,fiBytes,workers:0,retries:0,interventions,
      cachePolicy:'fresh process; upstream cache unknown',afterChangeMs:changed?elapsed-revealed:null,afterChangeBytes:changed?afterBytes:null,liveCalls,model,effort:'off',...tokens}}
}
const result=await host({arm,transport:scripted(next),actions:{'pi.write':'allow','extensions.project_check':'allow','extensions.fi_verify':'allow'},
  setup:l=>{cwd=realpathSync(l.cwd);root=resolve(l.pkg);for(const [key,v] of Object.entries(documents))writeFileSync(file(key),typeof v==='string'?v:JSON.stringify(v))},permissions:permission,extension},trial)
if(process.send)process.send({result});else console.log(JSON.stringify(result))
