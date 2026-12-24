// Scripted delivery cost, not a prediction of model tactics or tokens.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,statSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {host,scripted,before,environment} from './lab.mjs'
import {guidePath,obligations} from './fabric_evidence.mjs'
const cliArgs=process.argv.slice(2)
assert(cliArgs.length===0||(cliArgs.length===1&&['--routes','--before'].includes(cliArgs[0])),
  `unsupported arguments: ${cliArgs.join(' ')} (expected none, --routes, or --before)`)
const {getCurrentSystemPrompt}=await import(resolve(process.env.PI_SDK_PATH,'../../../pi-ai/dist/utils/transcript.js'))
const bytes=x=>Buffer.byteLength(typeof x==='string'?x:JSON.stringify(x))
const requests={version:'version',lookup:'Read local.txt.',provider:'Read the fresh meter.',review:'Review the date boundary without edits.',repair:'Repair the date filter.',consumers:'Repair report and CSV.',recovery:'Resume the interrupted operation.',shared:'Guard the shared submission.'}
const adapter='pi-fabric',engineering=['engineering','formal-verification','gdp-wired','verification']
const meter={name:'reading',description:'Read the fresh meter',risk:'read',effect:{kind:'none'},inputSchema:{type:'object',properties:{},additionalProperties:false}}
async function measure(arm,route='fixed'){
  const rows={};let pkg,staticBytes
  for(const [name,body] of Object.entries(requests)){
    const queue=[],deliveries=[],expected=[],references=[]
    let invoked=0
    const transport=scripted(ctx=>{
      const system=ctx.messages.filter(m=>m.role==='system')
      const results=ctx.messages.filter(m=>m.role==='toolResult')
      const texts=results.map(m=>m.content.map(part=>part.text).join(''))
      deliveries.push({size:bytes(ctx),definitions:bytes(system.flatMap(m=>m.toolsAdded??[])),system:getCurrentSystemPrompt(system),
        texts,results:bytes(results),calls:bytes(ctx.messages.filter(m=>m.role==='assistant'&&m.stopReason==='toolUse'))})
      return queue.shift()??'done'
    })
    await host({arm,transport,actions:{'meter.reading':'allow'},setup:({cwd})=>writeFileSync(join(cwd,'local.txt'),'fresh=21'),extension:pi=>{
      pi.events.on('pi-fabric:provider:discover:v1',e=>e.register({name:'meter',description:'local meter',list:async()=>[meter],describe:async n=>n==='reading'?meter:undefined,invoke:async()=>{invoked++;return {value:21}}}))
    }},async lab=>{
      if(pkg)assert.equal(pkg,lab.digest);pkg=lab.digest
      staticBytes=Object.fromEntries(['SKILL.md','references/adapters/pi-fabric.md','references/engineering.md'].map(k=>[k,statSync(join(lab.pkg,k)).size]))
      const guides={version:[],lookup:[],provider:[adapter],review:[adapter,...engineering],repair:[adapter,...engineering],consumers:[adapter,...engineering],recovery:[adapter,'consequential-work','engineering'],shared:[adapter,'consequential-work','verification']}
      if(arm==='D'){
        guides.recovery.push('recovery');guides.shared.push('guard','coordination')
      }
      if(route!=='fixed'){
        // Measure the same mandatory engineering routes that the examiner enforces.
        const ordinary=task=>[...obligations({ref:'project.check'},task)]
        guides.review=ordinary({review:true})
        guides.repair=ordinary({engineering:true})
        guides.consumers=ordinary({engineering:true,linked:true})
      }
      function enqueue(code,payloads={}){queue.push({name:'fabric_exec',arguments:{code,payloads,resultFormat:'json'}});expected.push(null)}
      function read(key,page=false){
        const path=join(lab.pkg,'references',guidePath(key))
        references.push(expected.length)
        enqueue(page?'return await pi.read({path:π.path,limit:2});':'return await pi.read(π.path);',{path})
        expected[expected.length-1]=page?'partial':readFileSync(path,'utf8')
      }
      const {text,request}=await lab.expand(body)
      const [head,...rest]=guides[name]
      if(head)read(head) // Discover module paths before batching them.
      if(route==='batch'&&rest.length>1){
        const paths=rest.map(k=>join(lab.pkg,'references',guidePath(k)))
        references.push(expected.length)
        enqueue('const files: string[]=JSON.parse(π.paths);return await Promise.all(files.map(path=>pi.read(path)));',{paths:JSON.stringify(paths)})
        expected[expected.length-1]=paths.map(p=>readFileSync(p,'utf8'))
      }else for(const key of rest)read(key)
      if(name==='lookup')enqueue('return await pi.read("local.txt");')
      if(name==='provider')enqueue(`const hits=await fabric.tools.search({query:'fresh meter',limit:6});
const found=(Array.isArray(hits)?hits:hits.actions).find(a=>a.description==='Read the fresh meter');
if(!found)throw Error('missing');const contract=await fabric.tools.describe({ref:found.ref});
if(contract.risk!=='read')throw Error('wrong risk');return await fabric.tools.call({ref:contract.ref,args:{}});`)
      await lab.session.prompt(request)
      const first=deliveries.at(-1),initial=references.length
      assert(first,JSON.stringify(lab.session.messages.at(-1)).slice(-400))
      assert.equal(first.texts.length,expected.length,JSON.stringify(lab.session.messages.at(-1)).slice(-300))
      if(name==='lookup')assert.equal(first.texts[0],'fresh=21')
      if(name==='provider'){assert.equal(JSON.parse(first.texts.at(-1)).value,21);assert.equal(invoked,1)}
      await lab.session.prompt('Continue with the same inputs.')
      const second=deliveries.at(-1);assert.deepEqual(first.texts,second.texts)
      if(initial){read(adapter,true);read(adapter);await lab.session.prompt('Permission generation changed. Revalidate.')}
      const last=deliveries.at(-1),sys=first.system
      assert(sys.includes('fabric-intent'));assert.equal(last.texts.length,expected.length)
      const metadata=sys.split('\n').filter(line=>line.includes('fabric-intent')||line.includes('Use Fabric Intent')||line.includes('Clarify a request')).join('\n')
      let refBytes=0,firstRefs=0,partial=0,deliveredRefs=0
      for(const i of references){
        const actual=last.texts[i]
        if(expected[i]==='partial'){assert(actual.includes('more lines'));partial+=bytes(actual)}
        else if(Array.isArray(expected[i]))assert.deepEqual(JSON.parse(actual),expected[i])
        else assert.equal(actual,expected[i])
        refBytes+=bytes(actual);if(i<initial)firstRefs+=bytes(actual)
        for(const d of deliveries)if(i<d.texts.length)deliveredRefs+=bytes(d.texts[i])
      }
      rows[name]={metadata:bytes(metadata),system:bytes(sys),definitions:first.definitions,expanded:bytes(text)-bytes(body),firstRefs,refBytes,readCalls:references.length,repeated:refBytes-firstRefs,partial,calls:last.calls,results:last.results,count:expected.length,first:first.size,second:second.size,peak:Math.max(...deliveries.map(x=>x.size)),requests:deliveries.length,deliveredRefs,allPromptBytes:deliveries.reduce((s,d)=>s+d.size,0)}
    })
  }
  return {package:pkg,staticBytes,rows}
}
if(cliArgs[0]==='--routes'){
  // Each arm has fresh sessions. readCalls counts outer turns; a batch still reads every file.
  const results=[]
  for(const route of ['fixed','routed','batch']){
    const {rows,package:pkg}=await measure('D',route)
    if(results.length)assert.equal(pkg,results[0].package,'candidate drift')
    const sum=k=>Object.values(rows).reduce((n,row)=>n+row[k],0)
    results.push({route,package:pkg,allPromptBytes:sum('allPromptBytes'),guideTurns:sum('readCalls'),requests:sum('requests'),rows})
  }
  console.log(JSON.stringify({method:'Scripted same-package SDK deliveries, not model quality or billed tokens. Guide turns count outer calls, not files.',environment:environment(),results},null,2))
}else{
  const baseline=await measure('before')
  if(cliArgs[0]==='--before')console.log(JSON.stringify(baseline))
  else {
    const candidate=await measure('D'),delta={}
    for(const [name,row] of Object.entries(baseline.rows)){
      const now=candidate.rows[name];delta[name]=Object.fromEntries(Object.keys(row).map(k=>[k,now[k]-row[k]]))
      if(['lookup','version'].includes(name)){assert.equal(now.readCalls,0);assert.equal(now.count,Number(name==='lookup'))}
    }
    console.log(JSON.stringify({method:'SCRIPTED UTF-8 bytes; Pi 1.11 SDK + Fabric QuickJS additive; UTF-8 byte lengths at scripted provider boundary; no tokenizer or live calls. Fixed guide lists include proof guides for review and repair. First = last request of first turn, second = unchanged follow-up, peak includes forced permission invalidation. firstRefs = delivered reference text on first turn, refBytes includes partial and repeated reads, deliveredRefs counts every retransmission. System includes metadata. Definitions, call and result JSON are components, not additional totals.',environment:environment(),before,baseline,candidate,delta,providerReduction:1-candidate.rows.provider.firstRefs/baseline.rows.provider.firstRefs},null,2))
  }
}
