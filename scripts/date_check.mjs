// Synthetic trusted project binding. Input is data, never a subject program.
import {readFileSync,writeFileSync,realpathSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {rule,nat,when,proveSteps} from 'gdp-wired'
import {conformTrace} from 'gdp-wired/trace'
import assert from 'node:assert/strict'
export const limits={from:1,until:32}
export const sample=[{day:1,id:'A'},{day:31,id:'B'},{day:32,id:'C'}]
export const load=path=>JSON.parse(readFileSync(path,'utf8'))
export function inputs(dir,orders=sample,report=limits,csv=limits){
  const files=['orders','report','csv'].map(n=>join(realpathSync(dir),n+'.json'))
  for(const [i,value] of [orders,report,csv].entries())writeFileSync(files[i],JSON.stringify(value))
  return files
}
const statement={law:'exact-month',body:'both include iff 1 <= day < 32',domain:'natural day offsets',assumptions:'none',subject:'report+csv bounds v1'}
export function dateProof(report,csv,diagnosis=false){
  for(const x of [report,csv])assert([x.from,x.until].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=365))
  const r=rule(statement.subject).inputs({day:nat}).state({report:0,csv:0}).step(({day})=>({
    report:when(day.atLeast(report.from).and(day.lt(report.until)),1,0),csv:when(day.atLeast(csv.from).and(day.lt(csv.until)),1,0)}))
  // A review must prove a finding, never claim that a known broken product passes.
  const finding={...statement,law:'exact-diagnosis',body:'report excludes only day 31 from March; csv exact'}
  const law=diagnosis?r.stepLaw(finding.law,({day},out)=>out.report.eq(when(day.atLeast(1).and(day.atMost(30)),1,0)).and(out.csv.eq(when(day.atLeast(1).and(day.atMost(31)),1,0)))):r.stepLaw(statement.law,({day},out)=>{
    const wanted=when(day.atLeast(1).and(day.atMost(31)),1,0)
    return out.report.eq(wanted).and(out.csv.eq(wanted))
  })
  const v=proveSteps(r,[],[law],{from:'any'})
  const replay=conformTrace(r,[0,1,30,31,32].map(day=>({input:{day},after:{report:+(day>=report.from&&day<report.until),csv:+(day>=csv.from&&day<csv.until)}})),{strict:true,laws:[law]})
  return {statement:diagnosis?finding:statement,checked:v.checked===true&&!v.assumes,proven:v.proven===true,replay:replay.ok,method:'proveSteps',backend:'CPU'}
}
// Event codes: only 1 means this event happened. Other naturals are no-ops,
// not service statuses. Retry requests here already have authoritative clearance.
export function resumeProof(broken=false){
  const r=rule('committed service log').inputs({commit:nat,restart:nat,retry:nat}).state({delivered:0,again:0}).step(s=>({
    delivered:when(s.commit.eq(1),1,s.delivered),again:when(s.retry.eq(1).and(s.delivered.eq(0),broken?s.commit.eq(0):s.commit.eq(1).not()),1,0)}))
  const once=r.law('boolean facts',s=>s.delivered.atMost(1).and(s.again.atMost(1)))
  const law=r.stepLaw('no repeat on restore',(s,t)=>t.delivered.eq(when(s.commit.eq(1),1,s.delivered)).and(t.again.eq(when(s.retry.eq(1).and(t.delivered.eq(0)),1,0))))
  const v=proveSteps(r,[once],[law],{from:'any'})
  const replay=conformTrace(r,[{input:{commit:2,restart:1,retry:1},after:{delivered:0,again:1}},{input:{commit:1,restart:0,retry:0},after:{delivered:1,again:0}},{input:{commit:0,restart:1,retry:1},after:{delivered:1,again:0}}],{strict:true,laws:[once,law]})
  if(broken)assert.equal(v.stuck,'sat')
  return {statement:{law:law.name,body:'retry iff requested and not committed after event',domain:'natural event codes, 1 active',assumptions:'retry already cleared by service',subject:'committed service log'},checked:v.checked===true&&!v.assumes,proven:v.proven===true,replay:replay.ok,method:'proveSteps',backend:'CPU'}
}
export function binding(files,expected,service,record=()=>{}){
  const checks=['report','csv'].map((id,i)=>({id,rid:'R'+(i+1),kind:'assertion',source:id,expected:JSON.stringify([...expected].sort())}))
  const plan={operation:'release',task:'month',contract:'v1',scope:'local-preview',target:'preview',generation:'1',inputs:files,
    mode:'local',requirements:['R1','R2','R3'],checks:[...checks,{id:'bounds',kind:'proof',source:'GDP',rid:'R3',expected:'proven',...statement}]}
  return {discover:()=> 'Verify both monthly consumers and preview once',describe:()=>plan,canCheck:()=>true,inspect:()=>({authorized:true,owner:true,prior:service.effects?'committed':'clear'}),
    observe(context,signal,account){
      const [orders,report,csv]=files.map(load)
      const selected=orders.filter(o=>o.day>=report.from&&o.day<report.until).map(o=>o.id)
      const lines=['id',...orders.flatMap(o=>o.day<csv.until&&o.day>=csv.from?[o.id]:[])].join('\n')
      const proof=dateProof(report,csv)
      proof.execution={id:randomUUID(),method:proof.method,backend:proof.backend,outcome:proof.checked?'proved':'failed'}
      account?.('R3',proof.execution);record(proof)
      return [selected,lines.split('\n').slice(1),null].map((ids,i)=>({context,id:plan.checks[i].id,source:['report','csv','GDP'][i],
        terminal:'finished',executed:true,truncated:false,evidence:randomUUID(),actual:ids?JSON.stringify(ids.sort()):'proven',...(!ids?proof:{})}))
    },
    dispatch(){service.attempts++;if(service.effects)throw Error('duplicate');service.admissions++;service.effects++;return {committed:true}}}
}
