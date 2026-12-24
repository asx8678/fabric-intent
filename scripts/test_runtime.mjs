import test from 'node:test'
import assert from 'node:assert/strict'
import {host,scripted} from './lab.mjs'
import {binding,inputs} from './date_check.mjs'
import {writeFileSync} from 'node:fs'
const status=lab=>{let view;lab.events.emit('fi:status:v1',v=>{view=v});return view}
export function bind(lab,runner){
  lab.events.emit('fi:bind:v1',{session:lab.manager.getSessionId(),binding:new Map([['release',runner]]),enabled:true})
  assert.deepEqual(status(lab),{enabled:true,operations:['release']})
}
const service=()=>({attempts:0,admissions:0,effects:0})
for(const [arm,profile,kernel] of [['plain','additive','typescript'],['D','native','typescript'],['D','additive','typescript'],['D','additive','python']]){
  test(`packaged ${arm} ${profile} ${kernel}`,()=>{
    const queue=[]
    return host({arm,profile,kernel,transport:scripted(()=>queue.shift()??'done'),actions:{'extensions.fi_verify':'allow','pi.fi_verify':'allow'}},async lab=>{
    assert.equal(status(lab).enabled,false)
    const counter=service(),files=inputs(lab.cwd)
    const runner=binding(files,['A','B'],counter,p=>console.log('GDP-date',p.checked,p.replay))
    bind(lab,runner)
    let operation
    async function run(action){
      const args=action==='list'?{action}:{operation,action}
      if(arm==='plain')return (await lab.execute(args,'fi_verify')).details
      const code=kernel==='python'?`return await tools.call({"ref":"extensions.fi_verify", "args": ${JSON.stringify(args)}})`:
        `return await fabric.tools.call({ref:'extensions.fi_verify',args:${JSON.stringify(args)}});`
      queue.push({name:'fabric_exec',arguments:{code,resultFormat:'json'}})
      await lab.session.prompt('Run authorized check.')
      const out=lab.session.messages.filter(m=>m.role==='toolResult').at(-1)
      assert(out&&!out.isError,JSON.stringify(out?.content??lab.session.messages.at(-1)))
      const last=lab.logs.filter(e=>e.type==='result'&&e.name==='fi_verify').at(-1)
      assert(last?.parent,'missing nested Pi result')
      const value=JSON.parse(last.content[0].text)
      assert(out.content[0].text.includes(value.verdict??value.admission??'operations'))
      return value
    }
    const available=await run('list')
    assert.equal(available.operations.length,1)
    operation=available.operations[0].operation
    assert.equal(operation,'release')
    writeFileSync(files[2],'{"from":1,"until":31}')
    const failed=await run('check');assert.deepEqual(failed.failed,['R2']);assert.equal(failed.admission,'HOLD')
    assert.equal((await run('dispatch')).admission,'HOLD');assert.deepEqual(counter,service())
    writeFileSync(files[2],'{"from":1,"until":32}')
    const passed=await run('check');assert.equal(passed.verdict,'ACCEPT')
    for(const [r,outcome] of [[failed,'failed'],[passed,'proved']]){
      assert.equal(r.telemetry.runs,1);assert.equal(r.telemetry.executions[0].backend,'CPU')
      assert.equal(r.telemetry.executions[0].outcome,outcome);assert.deepEqual(r.telemetry.executions[0].requirements,['R3'])
    }
    assert.equal((await run('dispatch')).completed,true)
    assert.equal((await run('dispatch')).admission,'HOLD')
    assert.deepEqual(counter,{attempts:1,admissions:1,effects:1})
    await lab.session.prompt('/fi-verify off')
    assert.equal(status(lab).enabled,false)
    await lab.session.prompt('/fi-verify on')
    assert.equal(status(lab).enabled,true)
    assert.equal((await run('dispatch')).admission,'HOLD')
    assert.equal(counter.effects,1)
  })})
}
