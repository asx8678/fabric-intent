// Controller only. No SDK credentials, ledger, plans or oracle results cross to a subject.
import {spawn,execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,readdirSync,mkdirSync,mkdtempSync,rmSync,realpathSync} from 'node:fs'
import {join,resolve,basename} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {environment,root,json,sha,before,intent} from './lab.mjs'
import {arms,hash,label,replay,report,schedule,validateConfig} from './study.mjs'
import {preflight} from './validate.mjs'
const [command='check',dest,...flags]=process.argv.slice(2), opt=k=>flags.find(s=>s.startsWith('--'+k+'='))?.slice(k.length+3)
const folder=dest&&resolve(dest),path=k=>join(folder,k),example=join(root,'docs/four.example.json')
const protocol='fi-four/v1',synthetic='synthetic',live='live'
const freeze=()=>Object.fromEntries(['study','workload','lab','four','four_child','date_check','live'].map(k=>[k,sha(readFileSync(join(root,'scripts',k+'.mjs')))]))
const write=(p,v)=>writeFileSync(p,JSON.stringify(v,null,2)+'\n',{flag:'wx',mode:0o600,flush:true})
const cost=(c,n)=>({sessions:n,perRunMicroUSD:c.perRunMicroUSD,maximumMicroUSD:Math.min(n*c.perRunMicroUSD,c.totalMicroUSD)})
function child(run,mode,c,resources,request){
  assert.equal(process.platform,'darwin','external sandbox unavailable; this driver requires macOS sandbox-exec')
  const lab=mkdtempSync(join(realpathSync(tmpdir()),'fi-trial-'))
  const policy='(version 1)(allow default)(deny network*)(deny file-write*)(allow file-write* (subpath (param "ROOT")) (literal "/dev/null"))(deny file-read-data (subpath (param "EVIDENCE")) (subpath (param "PRIVATE")))'
  const {PI_SDK_PATH,PI_FABRIC_PATH,PATH}=process.env
  const env={PATH,PI_SDK_PATH,PI_FABRIC_PATH,TMPDIR:lab,HOME:lab,USERPROFILE:lab,PI_OFFLINE:'1',GIT_NO_LAZY_FETCH:'1',NODE_DISABLE_COMPILE_CACHE:'1'}
  const args=['-D','ROOT='+lab,'-D','EVIDENCE='+realpathSync(folder),'-D','PRIVATE='+resolve(process.env.HOME,'.ssh'),'-p',policy,
    process.execPath,join(root,'scripts/four_child.mjs'),run.arm,run.task,run.data,mode,resources?hash(resources):'-',String(c.turns),String(c.operations),String(c.contextBytes)]
  return new Promise((ok,fail)=>{
    const proc=spawn('/usr/bin/sandbox-exec',args,{env,cwd:lab,stdio:['ignore','ignore','pipe','ipc'],detached:true})
    let result,error,stderr='',busy=false
    const stop=e=>{error=e;try{process.kill(-proc.pid,'SIGKILL')}catch{}}
    const timeout=setTimeout(()=>stop(Error('run deadline')),c.deadlineMs)
    proc.stderr.on('data',b=>{stderr=(stderr+b).slice(-1200)})
    proc.on('message',async msg=>{
      try{
        if(msg.result){assert(!result&&!busy);result=msg.result;return}
        assert(mode===live&&request&&!busy&&!result,'no inference from offline mode');busy=true
        const response=await request(msg);busy=false;proc.send({response})
      }catch(e){stop(e)}
    })
    proc.on('error',stop);proc.on('close',code=>{
      clearTimeout(timeout);rmSync(lab,{recursive:true,force:true})
      if(error||code||!result)fail(error??Error('host setup or subject failure: '+stderr));else ok(result)
    })
  })
}
function records(){return readdirSync(path('events')).sort().map((name,i)=>{assert.equal(name,String(i).padStart(6,'0')+'.json');return json(path('events/'+name))})}
async function run(){
  const env={...environment(),solver:{version:'0.75.0',source:'caller npm',proofRevision:preflight()}}
  if(command==='check'){const c=json([dest,...flags].find(x=>x?.startsWith('--config='))?.slice(9)||example);validateConfig(c);console.log({env,smoke:cost(c,4),study:cost(c,128)});return}
  assert(folder&&!folder.startsWith(root)&&!realpathSync(resolve(folder,'..')).startsWith(realpathSync(root)),'use a private parent outside FI')
  if(command==='stage'){
    const kind=flags.includes('--live-manifest')?live:synthetic,smoke=flags.includes('--smoke')
    assert(basename(folder).startsWith(kind+'-'),'separate live-* and synthetic-* destinations')
    const config=json(opt('config')||example);validateConfig(config)
    mkdirSync(folder,{mode:0o700});mkdirSync(path('events'),{mode:0o700})
    const runs=schedule(config.seed,smoke),packages={},resources={}
    for(const arm of arms){const data=await child({...runs[0],arm},'probe',config);packages[arm]=data.package;resources[arm]=data.resources}
    const plan={protocol:protocol+'/'+kind,kind,notice:kind===live?'LIVE — REQUIRES SEPARATE APPROVAL':label,smoke,config,environment:env,
      sources:{before,intent,checkout:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()},files:freeze(),packages,resources,runs}
    write(path('manifest.json'),plan);console.log(plan.notice,hash(plan),cost(config,runs.length));return
  }
  const plan=json(path('manifest.json')),manifest=hash(plan),c=plan.config,ledger=records()
  assert.equal(plan.protocol,protocol+'/'+plan.kind);assert(['synthetic','live'].includes(plan.kind));assert(basename(folder).startsWith(plan.kind+'-'))
  assert.deepEqual(env,plan.environment);assert.deepEqual(freeze(),plan.files,'protocol drift')
  const initial=replay(plan,ledger)
  if(command==='validate'){assert(initial.complete,'incomplete or unsettled');console.log(plan.notice,'validated',ledger.length);return}
  if(command==='report'){
    const {rollup,md}=report(plan,ledger)
    if(flags.includes('--replay')){assert.deepEqual(json(path('aggregate.json')),rollup);assert.equal(readFileSync(path('report.md'),'utf8'),md)}
    else {write(path('aggregate.json'),rollup);writeFileSync(path('report.md'),md,{flag:'wx'})}
    console.log(plan.notice,rollup.complete,Object.values(rollup.all).map(x=>x.correct));return
  }
  assert(['resume','rehearse','live','resume-live','reconcile-live'].includes(command))
  const paid=command==='live'||command.endsWith('-live');assert.equal(plan.kind,paid?live:synthetic)
  if(['live','rehearse'].includes(command))assert.equal(ledger.length,0,'use resume')
  if(command.startsWith('resume'))assert.equal(opt('manifest'),manifest,'explicit matching digest required')
  if(command!=='reconcile-live')assert.equal(initial.pending.length,0,'uncertain execution; reconcile by run and turn ID before resume')
  const driver=paid?await (await import('./live.mjs')).open(plan,manifest,opt):null
  const emit=(r,fields)=>{
    const event={index:ledger.length,notice:plan.notice,manifest,kind:plan.kind,run:r.run,...fields}
    replay(plan,[...ledger,event]);write(path('events/'+String(ledger.length).padStart(6,'0')+'.json'),event);ledger.push(event)
  }
  let count=0
  try{
    if(command==='reconcile-live'){
      // Recovery records prior spend but never schedules or resends a request.
      const r=plan.runs.find(r=>r.run===opt('run'));assert(r&&initial.pending.includes(r.run))
      const prior=ledger.filter(e=>e.run===r.run),last=prior.at(-1)
      const receipt=await driver.reconcile(r.run,last.type==='request'?last.id:null)
      if(last.type==='request')emit(r,{type:'charge',id:last.id,cost:receipt.cost,reconciled:true})
      emit(r,{type:'abort',reason:'aborted'});return
    }
    for(const r of plan.runs){
      if(initial.results.has(r.run))continue
      if(count>=Number(opt('stop-after')??Infinity))break
      const max=c.perRunMicroUSD
      if(initial.exposed+(count+1)*max>c.totalMicroUSD){console.log('budget stop');break}
      emit(r,{type:'start',max});count++
      const account=driver?.account(r,x=>emit(r,x))
      // No retries or worker calls: each run ID owns a single child.
      let payload
      try{payload=await child(r,plan.kind,c,plan.resources[r.arm],account?.send)}
      catch(error){
        // A live transport may still have an unsettled request. Leave that start
        // pending rather than manufacture cost or silently retry it.
        if(!paid)emit(r,{type:'abort',reason:error.message==='run deadline'?'timeout':'infrastructure'})
        throw error
      }
      const {row,host}=payload
      assert.equal(host.liveCalls,paid?host.turns:0)
      if(paid)Object.assign(host,account.finish(host.turns))
      Object.assign(row,{run:r.run,arm:r.arm,group:r.group});Object.assign(host,{run:r.run,arm:r.arm,kind:plan.kind,env:hash(env),row:hash(row)})
      emit(r,{type:'terminal',row,host});console.log(r.run,host.status,'solver calls',row.proofs.length)
    }
  }finally{await driver?.close()}
}
await run()
