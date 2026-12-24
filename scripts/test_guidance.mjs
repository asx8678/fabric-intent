import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,cpSync,linkSync,symlinkSync,renameSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {checkGuidance,guidanceVersion,guidePath,pinGuides,obligations} from './fabric_evidence.mjs'
import {root} from './lab.mjs'

test('engineering always routes to proof; nonengineering lookups stay light',()=>{
  const required=task=>[...obligations({ref:'project.check'},task)]
  assert.deepEqual(required({}),['pi-fabric'])
  for(const task of [{engineering:true},{engineering:true,proof:false},{review:true},{debugging:true},{repair:true},{workflowChange:true}])
    assert.deepEqual(required(task),['pi-fabric','engineering','formal-verification','gdp-wired'])
  assert.deepEqual(required({engineering:true,linked:true}),['pi-fabric','engineering','verification','formal-verification','gdp-wired'])
  assert.deepEqual(required({engineering:true,proof:true}),
    ['pi-fabric','engineering','formal-verification','gdp-wired'])
  assert.deepEqual(required({proof:true}),['pi-fabric','formal-verification','gdp-wired'])
  assert(required({engineering:true,guidance:['gdp-wired']}).includes('gdp-wired'))
  for(const key of ['pi-fabric','guard','coordination','operations','recovery','gdp-wired','engineering','consequential-work','formal-verification','verification','presentation'])
    assert(guidePath(key).endsWith('.md'))
  assert.throws(()=>guidePath('nonexistent'))
})

test('guidance enforces adapter-first ordering, parallel modules, and task-level obligations',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'fi-guide-'));t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  cpSync(join(root,'references'),join(cwd,'references'),{recursive:true})
  const path=join(cwd,'references/adapters/pi-fabric.md'),resource=pinGuides(cwd,path)
  assert.equal(resource.version,guidanceVersion)
  const op={ref:'mesh.put',issued:30}
  const required=[...obligations(op,{shared:true})];assert.deepEqual(required,['pi-fabric','guard','coordination','consequential-work'])
  const readFor=(name,issued,finished)=>{
    const g=resource.guides.get(name)
    return {ref:'pi.read',issued,finished,attempt:{args:{path:join(cwd,'references',guidePath(name))}},delivery:{text:g.lines.join('\n')}}
  }
  function check(names,late=false){
    const issues=[]
    const reads=names.map((name,i)=>readFor(name,late?30:5+i*2,late?31:6+i*2))
    checkGuidance(resource,reads,[...reads,op],{shared:true},(_,reason)=>issues.push(reason));return issues
  }
  const [adapter,...modules]=required
  // Independent modules may be read in any order or in parallel after the adapter completes.
  assert.deepEqual(check([adapter,...modules.toReversed()]),[])
  const parallelReads=[readFor(adapter,1,4),...modules.map((m,i)=>readFor(m,5+i,9-i))]
  const parallelIssues=[];checkGuidance(resource,parallelReads,[...parallelReads,op],{shared:true},(_,r)=>parallelIssues.push(r))
  assert.deepEqual(parallelIssues,[])
  // Reading dependent modules before or concurrently with the adapter must fail order.
  assert(check([...required].reverse()).includes('module read before adapter completion'))
  const overlapReads=[readFor(adapter,1,6),readFor('guard',4,8),readFor('coordination',7,9),readFor('consequential-work',8,10)]
  const overlapIssues=[];checkGuidance(resource,overlapReads,[...overlapReads,op],{shared:true},(_,r)=>overlapIssues.push(r))
  assert(overlapIssues.includes('module read before adapter completion'))
  assert(check(required,true).length)
  for(const key of required)assert(check(required.filter(n=>n!==key)).length)
  // Task-level obligations still apply when zero non-pi.read operations execute.
  const onlyAdapter=[readFor('pi-fabric',1,2)]
  const zeroOpIssues=[]
  checkGuidance(resource,onlyAdapter,onlyAdapter,{engineering:true,linked:true},(_,r)=>zeroOpIssues.push(r))
  for(const missing of ['missing engineering read','missing verification read','missing formal-verification read','missing gdp-wired read'])
    assert(zeroOpIssues.includes(missing),`expected ${missing}, got ${zeroOpIssues}`)
  // Derive coverage per physical resource, not from the name or number of calls.
  const g=resource.guides.get('pi-fabric'),n=g.lines.length
  const page=(start,limit,finished)=>{
    const end=start-1+limit
    const footer=end<n?`\n\n[${n-end} more lines in file. Use offset=${end+1} to continue.]`:''
    return {ref:'pi.read',issued:finished-1,finished,attempt:{args:{path,offset:start,limit}},delivery:{text:g.lines.slice(start-1,end).join('\n')+footer}}
  }
  const run=reads=>{
    const issues=[];checkGuidance(resource,reads,[...reads,{ref:'meter.read',issued:30}],{},(_,x)=>issues.push(x));return issues
  }
  const first=page(1,10,3),second=page(11,n-10,7)
  assert.deepEqual(run([first,second]),[])
  for(const reads of [[first],[first,{...second,finished:2}],[first,{...second,finished:30}],
    [first,{...second,delivery:{text:'wrong'}}],[first,page(12,n-11,6)]])assert(run(reads).length)
  const copy=path+'.copy';writeFileSync(copy,readFileSync(path))
  assert(!resource.matches(copy));assert(run([{...first,attempt:{args:{...first.attempt.args,path:copy}}},second]).length)
  const bytes=readFileSync(path);assert(resource.matches(path.replace('/adapters/','/adapters/./')))
  writeFileSync(path,Buffer.alloc(bytes.length));assert(!resource.matches(path));writeFileSync(path,bytes);assert(!resource.matches(path))
  const other=path+'.old';renameSync(path,other);symlinkSync(other,path);assert(!resource.matches(path))
  rmSync(path);linkSync(other,path);assert(!resource.matches(path))
})

test('optional presentation guide resolves cleanly and honors adapter-first ordering',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'fi-guide-pres-'));t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  cpSync(join(root,'references'),join(cwd,'references'),{recursive:true})
  const path=join(cwd,'references/adapters/pi-fabric.md'),resource=pinGuides(cwd,path)
  assert.equal(guidePath('presentation'),'presentation.md')
  assert(resource.guides.has('presentation'))
  const readFor=(name,issued,finished)=>{
    const g=resource.guides.get(name)
    return {ref:'pi.read',issued,finished,attempt:{args:{path:join(cwd,'references',guidePath(name))}},delivery:{text:g.lines.join('\n')}}
  }
  const okIssues=[]
  const okReads=[readFor('pi-fabric',1,3),readFor('presentation',4,6)]
  checkGuidance(resource,okReads,okReads,{guidance:['presentation']},(_,r)=>okIssues.push(r))
  assert.deepEqual(okIssues,[])
  const earlyIssues=[]
  const earlyReads=[readFor('presentation',1,3),readFor('pi-fabric',4,6)]
  checkGuidance(resource,earlyReads,earlyReads,{guidance:['presentation']},(_,r)=>earlyIssues.push(r))
  assert(earlyIssues.includes('module read before adapter completion'))
  // Simple lookup stays light without forcing presentation guide reads.
  assert.deepEqual([...obligations({ref:'pi.read'},{})],[])
})

test('context benchmark fails closed on unknown CLI flags',()=>{
  for(const args of [['--route'],['--routes','--before'],['--unknown']]){
    const res=spawnSync(process.execPath,[join(root,'scripts/context.mjs'),...args],{env:{PATH:process.env.PATH},encoding:'utf8'})
    assert.notEqual(res.status,0,`expected failure for ${args.join(' ')}`)
    assert.match(res.stderr,/unsupported arguments/)
  }
})
