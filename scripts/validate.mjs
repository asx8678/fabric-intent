// Maintainer-only offline release checks. No supplied JSON or cached receipt can enter main().
import assert from 'node:assert/strict'
import {readFileSync,realpathSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {root,environment,sha,inventory} from './lab.mjs'
const hash=x=>sha(JSON.stringify(x))
const cpu='0.75.0',source='31e152ed14008bab22d0796f5b4af7451b419d4efd3a754c04f66666316c0535'
const families={alias:2,verdict:1,fresh:5,join:5,fence:3,delivery:4,reserve:3,group:6,boundary:2,access:3,accounting:2,policy:1,visibility:1,approval:1,settlement:1,scoring:1,binding:1,A:3,B:3,writers:1,fair:1}
const counts=Object.keys(families).slice(0,17)
const proofFile=join(root,'scripts/fi_proofs.mjs')
const presentationProofFile=join(root,'scripts/presentation_proofs.mjs')
const presentationSource='c994bfb1fa70e7f0e76f9864fbca70d6d9afd08aa571101d54c50fca9167c645'
const presentationFamilies={strictFormat:2,nonAuthority:3,joinRules:2,scopePlan:4,interruption:2,verdictHonesty:3,publicIsolation:1}
function requirePresentationCoverage(rows,revision){
  const seen=new Set();let proved=0,refuted=0
  assert.equal(rows.length,Object.keys(presentationFamilies).length*2,'missing or extra presentation family')
  for(const r of rows){
    assert(Object.hasOwn(presentationFamilies,r.subject));assert.equal(typeof r.broken,'boolean')
    const key=r.subject+':'+r.broken;assert(!seen.has(key));seen.add(key)
    assert.equal(r.revision,revision);assert.equal(r.backend,'CPU')
    assert.equal(r.method,r.subject==='publicIsolation'?'proveTwoRuns':'proveSteps')
    assert.equal(r.names.length,presentationFamilies[r.subject]);assert.equal(new Set(r.names).size,r.names.length)
    assert.equal(r.statement,hash([revision,r.subject,r.names,'any',r.broken]))
    if(r.broken){assert(r.stuck==='sat'&&r.checked===false&&r.proven===false);refuted++}
    else {assert(r.proven===true&&r.checked===true&&!r.stuck,'unchecked presentation proof');proved+=r.names.length}
  }
  assert.equal(proved,17);assert.equal(refuted,7)
  assert.equal(sha(rows.map(row=>JSON.stringify(row)+'\n').join('')),'3ddc31180f000ff3ec19a1b2afc75d1d19bc3b72336b7a1f24f4a4ccf78ff7a1','substituted presentation statements')
  return {proved,refuted}
}
export function preflight(){
  const url=import.meta.resolve('gdp-wired'),base=fileURLToPath(new URL('../../',url))
  const pkg=JSON.parse(readFileSync(join(base,'package.json')))
  assert.equal(pkg.name,'gdp-wired');assert.equal(pkg.version,cpu)
  for(const sub of ['machine','trace','relational','agent-consult','infer'])assert(realpathSync(fileURLToPath(import.meta.resolve('gdp-wired/'+sub))).startsWith(realpathSync(base)+'/dist/'))
  const hashes=['25207b8ea4cd40090e63f850edaaa676eb24fa03f3641fd1c77f1250cb576f23','c08252ab2059d5f9913a5e216a021b1647f732034778acc51ec68e366c53b531','2c359e76bd2449a106191f18a2844db142a7f8cbd4680b11b7dc5cd37ff13a50','7989b90a203fc7a126b20ed0f0c6ccd8716610a57be73199861ca17275e55709']
  for(const [i,file] of ['core/dsl','core/solver','kernel/kernel','kernel/prove'].entries())assert.equal(sha(readFileSync(join(base,'dist',file+'.js'))),hashes[i],'GDP build mismatch')
  assert.equal(realpathSync(fileURLToPath(url)),realpathSync(join(base,'dist/core/dsl.js')))
  assert.equal(sha(readFileSync(proofFile)),source,'review FI proof source and coverage pin')
  assert.equal(sha(readFileSync(join(root,'scripts/test_proofs.mjs'))),'669222c870235654fab2bb809f0107d5be00e6bf1a56fa37c50923f4b03b6aac')
  assert.equal(sha(readFileSync(join(root,'scripts/test_validation.mjs'))),'e06fd69c03e35da4f9fed31a44d12dbebdb9454b0d1f88f55fef71d8e5480cfa')
  assert.equal(sha(readFileSync(join(root,'scripts/date_check.mjs'))),'0d95d2b2fcc64403ee9168c1592b641f556e8b9bc009ce8bbdd91b28ca99b30c')
  return hash([readFileSync(proofFile,'utf8'),cpu])
}
export function requireCoverage(rows,revision){
  const seen=new Set();let proved=0,refuted=0
  assert.equal(rows.length,Object.keys(families).length+counts.length,'missing or extra family')
  for(const r of rows){
    assert(Object.hasOwn(families,r.subject));assert.equal(typeof r.broken,'boolean')
    const key=r.subject+':'+r.broken;assert(!seen.has(key));seen.add(key)
    assert.equal(r.revision,revision);assert.equal(r.backend,'CPU')
    assert.equal(r.method,({writers:'checkConflicts',fair:'proveLeadsTo'})[r.subject]??'proveSteps')
    assert.equal(r.names.length,families[r.subject]);assert.equal(new Set(r.names).size,r.names.length)
    assert.equal(r.statement,hash([revision,r.subject,r.names,'any',r.broken]))
    if(r.broken){assert(counts.includes(r.subject)&&r.stuck==='sat'&&r.checked===false&&r.proven===false);refuted++}
    else {assert(r.proven===true&&r.checked===true&&!r.stuck,'unchecked required proof');proved+=r.names.length}
  }
  assert.equal(proved,50);assert.equal(refuted,17)
  // Pin the reviewed family order and complete law identities independently of
  // names in the result. This is a coverage check, never proof of execution.
  assert.equal(sha(rows.map(row=>JSON.stringify(row)+'\n').join('')),'1bed10a8cee242eff5d806ef2c8d76cd6167b4b9d8c57155aa82b69bdda2f616','substituted statements')
  return {proved,refuted}
}
export function terminal(result){
  if(result.error||result.signal||result.status!==0)throw Error(`blocked or failing check ${result.error?.code??result.signal??result.status}: ${String(result.stderr).slice(-1400)} ${String(result.stdout).slice(-1600)}`)
  return result.stdout
}
export function testReport(text,min){
  const metric=k=>Number(text.match(new RegExp('(?:#|ℹ) '+k+' ([0-9]+)'))?.[1])
  assert(metric('tests')>=min&&metric('tests')===metric('pass')&&metric('skipped')===0&&metric('todo')===0&&metric('cancelled')===0,'missing, failed or skipped tests')
  return metric('pass')
}
const fingerprint=()=>hash(['scripts','pi','references','docs','assets','agents'].map(dir=>inventory(join(root,dir)).filter(([name])=>!name.includes('__pycache__'))).concat(['LICENSE','package.json','SKILL.md','CHANGELOG.md','README.md'].map(file=>sha(readFileSync(join(root,file))))))
function main(){
  assert.equal(process.argv.length,2,'the release validator accepts no bypass flags')
  console.log('host',environment())
  const revision=preflight(),start=fingerprint(),base=mkdtempSync(join(realpathSync(tmpdir()),'fi-validation-'))
  assert(!base.startsWith(root))
  const {PI_SDK_PATH,PI_FABRIC_PATH,PATH,INTENT_BASELINE_ARCHIVE}=process.env
  function run(args,seconds=120,python=false){
    const env={PATH,PI_SDK_PATH,PI_FABRIC_PATH,HOME:base,TMPDIR:base,USERPROFILE:base,PI_OFFLINE:'1',NODE_DISABLE_COMPILE_CACHE:'1',PYTHONDONTWRITEBYTECODE:'1',GIT_NO_LAZY_FETCH:'1',INTENT_BASELINE_ARCHIVE}
    const isolate=process.platform==='darwin'?['/usr/bin/sandbox-exec','-D','ROOT='+base,'-p','(version 1)(allow default)(deny network*)(deny file-write*)(allow file-write* (subpath (param "ROOT")) (literal "/dev/null"))']:['unshare','-n','--']
    const result=spawnSync('timeout',['-k','3',String(seconds),...isolate,...args],{cwd:root,env,timeout:(seconds+10)*1000,encoding:'utf8',maxBuffer:8e6})
    const text=terminal(result)
    return python?text+'\n'+result.stderr:text
  }
  try{
    const output=run([process.execPath,'scripts/fi_proofs.mjs'])
    const rows=output.trim().split('\n').map(l=>JSON.parse(l));console.log('FI CPU',rows.length,requireCoverage(rows,revision),revision)
    assert.equal(sha(readFileSync(presentationProofFile)),presentationSource,'review presentation proof source and coverage pin')
    const presRev=hash([readFileSync(presentationProofFile,'utf8'),cpu])
    const presOut=run([process.execPath,'scripts/presentation_proofs.mjs'])
    const presRows=presOut.trim().split('\n').map(l=>JSON.parse(l));console.log('Presentation CPU',presRows.length,requirePresentationCoverage(presRows,presRev),presRev)
    const historical=run([process.execPath,'scripts/test_proofs.mjs'])
    const count=(historical.match(/GDP-CPU /g)??[]).length;assert.equal(count,76);console.log('historical CPU',count,'tests',testReport(historical,25))
    {
      for(const args of [['scripts/regression.py','selftest'],['scripts/verify_fixture.py','selftest'],['-m','unittest','discover','-s','scripts','-v']]){
        const text=run(['python3','-B',...args],120,true)
        if(args[0]==='-m'){
          assert(Number(text.match(/Ran (\d+) tests/)?.[1])>=184&&/\nOK\s*$/.test(text),'empty or skipped Python controls')
        }
        console.log(args.join(' '),text.trim().slice(-160))
      }
      const suites=['test_pi','test_fabric','test_gate','test_adaptive','test_runtime','test_validation','test_four','test_guidance','test_boundaries','test_protocol','test_presentation'].map(k=>'scripts/'+k+'.mjs')
      const out=run([process.execPath,'--test','--test-concurrency=1',...suites],240)
      assert.equal((out.match(/GDP-date true true/g)??[]).length,4);assert.equal((out.match(/GDP-date false false/g)??[]).length,4)
      for(const family of ['relational','trial-control'])for(const verdict of ['true','false']){
        assert.equal(out.split(`GDP-${family} ${verdict}`).length-1,2,'missing checked positive or negative control')
      }
      for(const required of ['R1: deadline crossed','P1: interrupted verifier telemetry','B3-B10: pre-approval reads','Ergo L3/L4'])assert(out.includes(required),'missing required control: '+required)
      console.log('integration',testReport(out,219),'CPU date calls',8,'relational',4,'trial controls',4)
      console.log(run([process.execPath,'scripts/archive.mjs','verify']).trim())
    }
    assert.equal(preflight(),revision);assert.equal(fingerprint(),start,'candidate changed during validation');console.log('bound candidate',start)
  }finally{rmSync(base,{recursive:true,force:true})}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main()
