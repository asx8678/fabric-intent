import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,cpSync,linkSync,symlinkSync,renameSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {checkGuidance,pinGuides,obligations} from './fabric_evidence.mjs'
import {root} from './lab.mjs'

test('routine work omits proof guides without dropping linked or required checks',()=>{
  const required=task=>[...obligations({ref:'project.check'},task)]
  assert.deepEqual(required({}),['pi-fabric'])
  assert.deepEqual(required({engineering:true}),['pi-fabric','engineering'])
  assert.deepEqual(required({engineering:true,linked:true}),['pi-fabric','engineering','verification'])
  assert.deepEqual(required({engineering:true,proof:true}),
    ['pi-fabric','engineering','formal-verification','gdp-wired'])
  assert.deepEqual(required({proof:true}),['pi-fabric','formal-verification','gdp-wired'])
  assert(required({engineering:true,guidance:['gdp-wired']}).includes('gdp-wired'))
})

test('guidance bound to the actual file before each relevant operation',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'fi-guide-'));t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  cpSync(join(root,'references'),join(cwd,'references'),{recursive:true})
  const path=join(cwd,'references/adapters/pi-fabric.md'),resource=pinGuides(cwd,path)
  const op={ref:'mesh.put',issued:30}
  const required=[...obligations(op,{shared:true})];assert.deepEqual(required,['pi-fabric','guard','coordination','consequential-work'])
  function check(names,late=false){
    const issues=[]
    const reads=names.map((name,i)=>{const g=resource.guides.get(name);return {ref:'pi.read',finished:late?31:10+i,attempt:{args:{path:join(cwd,'references',name==='consequential-work'?'':'adapters',name+'.md')}},delivery:{text:g.lines.join('\n')}}})
    checkGuidance(resource,reads,[...reads,op],{shared:true},(_,reason)=>issues.push(reason));return issues
  }
  assert.deepEqual(check([...required].reverse()),[]);assert(check(required,true).length)
  for(const key of required)assert(check(required.filter(n=>n!==key)).length)
  // Derive coverage per physical resource, not from the name or number of calls.
  const g=resource.guides.get('pi-fabric'),n=g.lines.length
  const page=(start,limit,finished)=>{
    const end=start-1+limit
    const footer=end<n?`\n\n[${n-end} more lines in file. Use offset=${end+1} to continue.]`:''
    return {ref:'pi.read',finished,attempt:{args:{path,offset:start,limit}},delivery:{text:g.lines.slice(start-1,end).join('\n')+footer}}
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
