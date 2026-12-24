// Process-local trusted host. Subject receives neither this module nor the controller.
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,readFileSync,readdirSync,writeFileSync,rmSync,lstatSync} from 'node:fs'
import {join,resolve,dirname,relative} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
export const root=fileURLToPath(new URL('../',import.meta.url))
export const before='bdf8d6417fdb9b04e213ee3b76fc61c706173f3c', intent='b19772abd69bed6e99a678cd254475452db9d1b5'
export const sha=value=>createHash('sha256').update(value).digest('hex')
export const json=path=>JSON.parse(readFileSync(path,'utf8'))
export function inventory(dir){
  return readdirSync(dir,{recursive:true}).sort().flatMap(name=>{
    const p=join(dir,name), stat=lstatSync(p)
    if(stat.isDirectory())return []
    assert(stat.isFile()&&stat.nlink===1,'unexpected link')
    return [[name,sha(readFileSync(p))]]
  })
}
export const identity=dir=>sha(JSON.stringify(inventory(dir)))
export function stage(kind,dest){
  const python=(...args)=>execFileSync('python3',['-B',...args],{cwd:root})
  const legacy=kind==='C', revision=legacy?intent:kind==='before'?before:null
  let checker=join(root,'scripts/fabric_intent_version.py'), temp
  try {
    if(revision){
      temp=mkdtempSync(join(tmpdir(),'fi-source-'))
      const bytes=execFileSync('git',['--no-replace-objects','archive',revision],{cwd:root,maxBuffer:16000000,env:{...process.env,GIT_NO_LAZY_FETCH:'1'}})
      execFileSync('tar',['-xf','-','-C',temp],{input:bytes})
      checker=join(temp,legacy?'scripts/intent_version.py':'scripts/fabric_intent_version.py')
    }
    const args=legacy?[]:['--pi']
    python(checker,...args,'--install',dest)
    python(checker,...args,'--installed',dest)
    return identity(dest)
  } finally { if(temp)rmSync(temp,{recursive:true,force:true}) }
}
export function environment(){
  const sdk=process.env.PI_SDK_PATH,fabric=process.env.PI_FABRIC_PATH
  assert(sdk&&fabric,'set PI_SDK_PATH and PI_FABRIC_PATH')
  const versions=[sdk,fabric].map(p=>json(resolve(p,'../../package.json')).version)
  assert.deepEqual(versions,['1.11.0','0.154.2'],'host drift')
  return {versions,node:process.version,entries:[sdk,fabric].map(p=>sha(readFileSync(p)))}
}
// Offline provider: no default route, no model credentials, no transport fallback.
export function scripted(next){
  return async runtime=>{
    const {createAssistantMessageEventStream}=await import(resolve(process.env.PI_SDK_PATH,'../../../pi-ai/dist/utils/event-stream.js'))
    const provider='offline-fi', api='fi-script', id='scripted',cost={input:0,output:0,cacheRead:0,cacheWrite:0}
    runtime.registerProvider(provider,{api,baseUrl:'https://offline.invalid',apiKey:'synthetic',models:[{id,name:id,reasoning:false,input:['text'],cost,contextWindow:200000,maxTokens:16000}],
      streamSimple(model,context){
        assert.equal(model.provider,provider);assert.equal(model.id,id)
        const s=createAssistantMessageEventStream(), action=next(context)
        if(action instanceof Promise){
          action.then(message=>{s.push({type:'start',partial:{...message,content:[]}});s.push({type:'done',reason:message.stopReason,message});s.end()},()=>{s.push({type:'error',reason:'error',error:{role:'assistant',provider,api,model:id,content:[],timestamp:Date.now(),usage:{...cost,totalTokens:0,cost:{...cost,total:0}},stopReason:'error',errorMessage:'external driver stopped'}});s.end()})
          return s
        }
        const content=typeof action==='string'?[{type:'text',text:action}]:[{type:'toolCall',id:randomUUID(),...action}]
        const message={role:'assistant',provider,api,model:id,timestamp:Date.now(),content,stopReason:typeof action==='string'?'stop':'toolUse',usage:{...cost,totalTokens:0,cost:{...cost,total:0}}}
        s.push({type:'start',partial:{...message,content:[]}});s.push({type:'done',reason:message.stopReason,message});s.end();return s
      }})
    const model=runtime.getModel(provider,id);assert(model,'missing offline model');return {model,thinkingLevel:'off'}
  }
}
export async function host({arm='D',profile='additive',kernel='typescript',setup,actions={},extension,expected,transport,permissions},run){
  environment()
  const base=mkdtempSync(join(tmpdir(),'fi-host-')),cwd=join(base,'work'), agentDir=join(base,'profile')
  const sdk=process.env.PI_SDK_PATH, fabric=process.env.PI_FABRIC_PATH
  const env={HOME:base,USERPROFILE:base,PI_CODING_AGENT_DIR:agentDir,PI_OFFLINE:'1',PI_PACKAGE_DIR:resolve(sdk,'../..')}
  const saved={...process.env}, enabled=arm!=='A', skill=arm==='C'?'intent':['D','before','plain'].includes(arm)?'fabric-intent':null
  const pkg=join(base,skill||'empty'), useFabric=enabled&&arm!=='plain'
  let runtime,session
  try {
    Object.assign(process.env,env);mkdirSync(cwd);mkdirSync(agentDir)
    const digest=skill?stage(arm,pkg):null
    if(expected!==undefined)assert.equal(digest,expected,'package drift')
    await setup?.({cwd,base,pkg})
    const config={executor:{kernel,runtime:'quickjs',codemodeProfile:profile,timeoutMs:10000,maxTimeoutMs:15000},
      approvals:{default:'deny',policyHooks:true,actions:{'native.load':'allow','pi.read':'allow',...actions}}}
    if(useFabric)writeFileSync(join(agentDir,'fabric.json'),JSON.stringify(config))
    const {createAgentSession,DefaultResourceLoader,SessionManager,SettingsManager,ModelRuntime}=await import(sdk)
    const settingsManager=SettingsManager.inMemory({packages:skill&&arm!=='C'?[pkg]:[],defaultProjectTrust:'never',retry:{enabled:false},compaction:{enabled:false}})
    const manager=SessionManager.create(cwd,join(agentDir,'sessions'))
    let events
    const logs=[]
    const resourceLoader=new DefaultResourceLoader({cwd,agentDir,settingsManager,noContextFiles:true,noThemes:true,
      additionalSkillPaths:arm==='C'?[join(pkg,'SKILL.md')]:[],additionalExtensionPaths:useFabric?[fabric]:[],
      extensionFactories:[pi=>{
        events=pi.events
        pi.on('tool_call',e=>{logs.push({type:'attempt',name:e.toolName,id:e.toolCallId,parent:e.parentToolCallId,args:structuredClone(e.input)});return permissions?.(e)})
        pi.on('tool_result',e=>{logs.push({type:'result',name:e.toolName,id:e.toolCallId,parent:e.parentToolCallId,ok:!e.isError,content:structuredClone(e.content)})})
        extension?.(pi,{cwd,manager,pkg})
      }]})
    await resourceLoader.reload();assert.deepEqual(resourceLoader.getExtensions().errors,[])
    runtime=await ModelRuntime.create({authPath:join(agentDir,'auth.json'),modelsPath:null,allowModelNetwork:false,refreshOnCreate:false})
    const options=await transport?.(runtime)
    ;({session}=await createAgentSession({cwd,agentDir,settingsManager,resourceLoader,modelRuntime:runtime,sessionManager:manager,...options}))
    await session.bindExtensions({})
    const tools=()=>session.agent.state.tools
    const names=resourceLoader.getSkills().skills.map(s=>s.name)
    const bundled=useFabric?'advisor ambient council exec foreman fusion graph guide jev memory rlm schema spec supervisor swarm workflow'.split(' ').map(s=>'fabric-'+s):[]
    assert.deepEqual(names.toSorted(),[...bundled,...(skill?[skill]:[])].sort(),'skill contamination')
    assert.equal(tools().some(t=>t.name==='fabric_exec'),useFabric,'wrong Fabric placement')
    async function expand(body){
      const request=(skill==='intent'?'/skill:intent ':skill?'/intent ':'')+body
      assert.equal(await session.steer(request),'queued')
      const text=session.getSteeringMessages().at(-1);session.clearQueue()
      if(skill){
        const path=join(pkg,'SKILL.md'),source=readFileSync(path,'utf8').replace(/^---\n[\s\S]*?\n---\n/,'').trim()
        assert.equal(text,`<skill name="${skill}" location="${path}">\nReferences are relative to ${pkg}.\n\n${source}\n</skill>\n\n${body}`)
      }else assert.equal(text,body)
      return {request,text}
    }
    async function execute(args,name='fabric_exec'){
      const t=tools().find(t=>t.name===name);assert(t,`unavailable ${name}`)
      const out=await t.execute(randomUUID(),args)
      assert(!out.isError&&(!out.details?.trace||out.details.trace.outcome==='succeeded'),out.content[0]?.text)
      return out
    }
    return await run({cwd,pkg,session,manager,resourceLoader,config,logs,tools,events,execute,expand,digest,base})
  }finally{
    try{await session?.abort();await session?.extensionRunner.emit({type:'session_shutdown',reason:'quit'});session?.dispose();await runtime?.dispose()}
    finally {for(const k in env)if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];rmSync(base,{recursive:true,force:true})}
  }
}
