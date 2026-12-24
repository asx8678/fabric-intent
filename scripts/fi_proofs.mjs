// The request, not the verifier, defines these laws. See docs/acceptance.md.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {rule, bool, nat, oneOf, when, no, yes, proveSteps, proveLeadsTo, checkConflicts} from 'gdp-wired'
import {conformTrace} from 'gdp-wired/trace'

const off = bool.from(false)
const digest = x => createHash('sha256').update(JSON.stringify(x)).digest('hex')
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.resolve('gdp-wired'))))
assert.equal(pkg.name, 'gdp-wired')
assert.equal(pkg.version, '0.75.0')
const revision = digest([readFileSync(new URL(import.meta.url),'utf8'), pkg.version])
const event = (...events) => ({event: oneOf(...events)})
const frames = (...inputs) => inputs.map(input => ({input: typeof input === 'string' ? {event:input} : input}))

// Host has already reconciled identity, terminal state, independence and completeness.
// No decision state is read; changing the previous output cannot change the verdict.
function verdict(bad) {
  const r = rule('Verdict').inputs({gap:bool, mismatch:bool, proofs:bool}).state({accept:off, revise:off, failed:off})
    .step(s => ({accept:s.gap.not().and(s.mismatch.not(), bad ? yes : s.proofs),
      revise:s.gap.not().and(s.mismatch,s.proofs),failed:s.mismatch}))
  return [r, [], [r.stepLaw('R1.R3 exact verdict and visible contradiction', (s,t) =>
    t.failed.iff(s.mismatch).and(t.accept.or(t.revise).iff(s.proofs.and(s.gap.not())),
      t.accept.implies(s.mismatch.not()), t.revise.implies(s.mismatch)))]]
}

// Generation represents the whole relevant input set, including context availability.
function fresh(bad) {
  const r = rule('Fresh').inputs({...event('drift','guide','proof','use','noop'),seen:nat,complete:bool})
    .state({epoch:1,guide:0,proof:0,reuse:off}).step(s=>{
      const valid=when(s.complete.and(s.seen.eq(s.epoch)),s.seen,0)
      return {epoch:when(s.event.is('drift'),s.epoch.plus(1),s.epoch),
        guide:when(s.event.is('guide'),valid,s.guide),proof:when(s.event.is('proof'),valid,s.proof),
        reuse:s.event.is('use').and(bad?s.guide.eq(s.proof).and(s.guide.atLeast(1)):s.epoch.eq(s.guide).and(s.epoch.eq(s.proof)))}
    })
  return [r,[r.law('R2 zero is never current',s=>s.epoch.atLeast(1).and(s.guide.atMost(s.epoch),s.proof.atMost(s.epoch)))], [
    r.stepLaw('R2 generation', (s,t)=>t.epoch.eq(when(s.event.is('drift'),s.epoch.plus(1),s.epoch))),
    ...['guide','proof'].map(k=>r.stepLaw('R2 bind '+k,(s,t)=>t[k].eq(when(s.event.is(k),when(s.complete.and(s.seen.eq(s.epoch)),s.epoch,0),s[k])))),
    r.stepLaw('R2 no stale reuse',(s,t)=>t.reuse.iff(s.event.is('use').and(s.epoch.eq(s.proof),s.guide.eq(s.epoch))))]]
}

// One original requirement and an additional, discovered consumer. A real new grant
// is a host event, never implied by retry, worker messages or re-planning.
function join(bad) {
  const r=rule('Join').inputs(event('grant','revoke','need','first','second','split','merge','replace','retry','start','notes','cancel'))
    .state({live:off,extra:off,a:off,b:off,starts:0,notes:0}).step(s=>({
      live:s.event.is('grant').or(s.live.and(s.event.is('revoke').not(),s.event.is('cancel').not()),bad?s.event.is('retry'):no),
      extra:s.extra.or(s.event.is('need')),a:s.a.or(s.event.is('first')),b:s.b.or(s.event.is('second').and(s.extra)),
      starts:when(s.event.is('start').and(s.live,s.a,s.extra.not().or(s.b),s.starts.eq(0)),1,s.starts),
      notes:when(s.event.is('notes'),s.notes.plus(1),s.notes)
    }))
  return [r,[r.law('R4 one admission',s=>s.starts.atMost(1))],[
    r.stepLaw('R4 explicit grant only',(s,t)=>t.live.iff(when(s.event.is('grant'),yes,when(s.event.is('revoke').or(s.event.is('cancel')),no,s.live)))),
    r.stepLaw('R4 route preserves checks',(s,t)=>t.extra.iff(s.event.is('need').or(s.extra)).and(t.a.iff(s.event.is('first').or(s.a)),t.b.iff(s.b.or(s.extra.and(s.event.is('second')))))),
    r.stepLaw('R4 exact join',(s,t)=>t.starts.eq(when(s.event.is('start').and(s.live,s.a,s.extra.implies(s.b)),1,s.starts))),
    r.stepLaw('R4 independent progress',(s,t)=>t.notes.eq(when(s.event.is('notes'),s.notes.plus(1),s.notes)))]]
}

// A ticket is (owner, generation). Inputs may be arbitrarily old. The trusted
// owner authenticates attempts. All writers including revocation serialize here.
function fence(bad, name='Fence') {
  const r=rule(name).inputs({...event('claim','invalidate','inspect','submit','restart'),owner:bool,version:nat,live:bool})
    .state({v:1,ownerB:off,held:off,starts:0}).step(s=>{
      const take=s.event.is('claim').and(s.live,s.version.eq(s.v),s.held.not(),s.starts.eq(0))
      const change=s.event.is('invalidate')
      const start=s.event.is('submit').and(s.live,s.held,s.owner.iff(s.ownerB),bad?yes:s.version.eq(s.v),s.starts.eq(0))
      return {v:when(change.or(take),s.v.plus(1),s.v),held:take.or(s.held.and(change.not())),
        ownerB:when(take,s.owner,s.ownerB),starts:when(start,s.starts.plus(1),s.starts)}
    })
  const allowed=s=>s.live.and(s.version.eq(s.v),s.starts.eq(0))
  const claim=s=>allowed(s).and(s.event.is('claim'),s.held.not())
  return [r,[r.law(name+' R3 unique',s=>s.starts.atMost(1).and(s.v.atLeast(1)))],[
    r.stepLaw('R3 serialize claims',(s,t)=>t.v.eq(when(claim(s).or(s.event.is('invalidate')),s.v.plus(1),s.v)).and(
      t.ownerB.iff(when(claim(s),s.owner,s.ownerB)),t.held.iff(when(s.event.is('invalidate'),no,s.held.or(claim(s)))))),
    r.stepLaw('R3 current ticket only',(s,t)=>t.starts.eq(when(allowed(s).and(s.held,s.event.is('submit'),s.owner.iff(s.ownerB)),1,s.starts)))]]
}

// Independent durable service. Pending includes requests with no observed reply;
// only authoritative absence with no remaining delivery/retry permits reopening.
function delivery(bad) {
  const r=rule('Delivery').inputs(event('send','commit','drop','restart','absent','found','timeout','retry'))
    .state({pending:off,queued:off,effects:0,sends:0,done:off}).step(s=>{
      const send=s.event.is('send').or(s.event.is('retry')).and(s.pending.not(),s.done.not())
      const found=s.event.is('found').and(s.effects.eq(1))
      const absent=s.event.is('absent').and(s.effects.eq(0),s.queued.not())
      return {pending:send.or(s.pending.and(absent.or(found,bad?s.event.is('restart'):no).not())),
        queued:send.or(s.queued.and(s.event.is('drop').or(s.event.is('commit')).not())),
        sends:when(send,s.sends.plus(1),s.sends),done:s.done.or(found),
        effects:when(s.event.is('commit').and(s.queued),1,s.effects)}
    })
  return [r,[r.law('R3 service history',s=>s.effects.atMost(1).and(s.done.implies(s.effects.eq(1)),s.queued.implies(s.pending.and(s.effects.eq(0))),s.effects.eq(1).implies(s.pending.or(s.done))))],[
    r.stepLaw('R3 no blind retry',(s,t)=>t.sends.eq(when(s.event.is('send').or(s.event.is('retry')).and(s.pending.not(),s.done.not()),s.sends.plus(1),s.sends))),
    r.stepLaw('R3 reconcile not restart',(s,t)=>t.pending.iff(s.sends.lt(t.sends).or(s.pending.and(s.event.is('absent').and(s.effects.eq(0),s.queued.not()).or(s.event.is('found').and(s.effects.eq(1))).not()))).and(t.done.iff(s.done.or(s.event.is('found').and(s.effects.eq(1)))))),
    r.stepLaw('R3 delivery separate',(s,t)=>t.queued.iff(s.sends.lt(t.sends).or(s.queued.and(s.event.is('commit').not(),s.event.is('drop').not()))).and(t.effects.eq(when(s.queued.and(s.event.is('commit')),1,s.effects))))]]
}

// Conservative accounting: reserve worst-case cost, never recycle it within the
// manifest. Settlement cannot exceed that reservation. Interruption is a no-op.
function reserve(bad) {
  const r=rule('Reserve').params({cap:nat}).inputs({...event('reserve','retry','interrupt','resume','settle'),amount:nat})
    .state({exposed:0,attempts:0}).step(s=>{
      const total=s.exposed.plus(s.amount), ok=s.event.is('reserve').or(s.event.is('retry')).and(total.atMost(s.cap))
      return {exposed:when(ok,total,when(bad?s.event.is('resume'):no,0,s.exposed)),attempts:when(ok,s.attempts.plus(1),s.attempts)}
    })
  return [r,[r.law('R5 cumulative ceiling',s=>s.exposed.atMost(s.cap))],[
    r.stepLaw('R5 exactly one reservation',(s,t)=>t.attempts.eq(when(s.event.is('reserve').or(s.event.is('retry')).and(s.amount.atMost(s.cap.minus(s.exposed))),s.attempts.plus(1),s.attempts))),
    r.stepLaw('R5 no reset',(s,t)=>t.exposed.eq(when(s.attempts.lt(t.attempts),s.exposed.plus(s.amount),s.exposed)))]]
}
function group(bad) {
  const arms=['a','b','c','d']
  const r=rule('Group').inputs({arm:oneOf(...arms,'restart'),bound:bool}).state({a:off,b:off,c:off,d:off,complete:off,credit:off})
    .step(s=>{
      const got=k=>s.arm.is(k).and(s.bound), next=k=>s[k].or(got(k))
      return {a:next('a'),b:next('b'),c:next('c'),d:next('d'),complete:next('a').and(next('b'),bad?yes:next('c'),next('d')),
        credit:arms.reduce((v,k)=>v.or(got(k).and(s[k].not())),no)}
    })
  return [r,[r.law('R5 all four required',s=>s.complete.iff(s.a.and(s.b,s.c,s.d)))],[
    ...arms.map(k=>r.stepLaw('R5 immutable '+k,(s,t)=>t[k].iff(s[k].or(s.bound.and(s.arm.is(k)))))),
    r.stepLaw('R5 credit new row only',(s,t)=>t.credit.iff(arms.reduce((v,k)=>v.or(s[k].iff(t[k]).not()),no)))]]
}

const evidence=(event,seen=1,complete=true)=>({event,seen,complete})
const ticket=(event,version,owner=false)=>({event,version,owner,live:true})
const cash=(event,amount=0)=>({event,amount})
const slots=str=>frames(...[...str].map(arm=>({arm,bound:true})))
// Prefix, delimiter and explicit expansion are independently supplied by the host parser.
// The unchanged parser and input bytes are exercised by real SDK controls.
function alias(bad){
  const r=rule('Alias').inputs({prefix:bool,boundary:bool,selected:bool,optIn:bool,images:nat,body:nat})
    .state({expand:off,attachments:0,request:0}).step(s=>({
      expand:s.optIn.and(s.selected.or(s.prefix.and(bad?yes:s.boundary))),attachments:s.images,request:s.body}))
  return [r,[],[r.stepLaw('R6 exact opt-in expansion',(s,t)=>t.expand.iff(s.optIn.and(s.prefix.and(s.boundary).or(s.selected)))),
    r.stepLaw('R6 content unchanged',(s,t)=>t.attachments.eq(s.images).and(t.request.eq(s.body)))]]
}
const request={prefix:true,boundary:true,selected:false,optIn:true,images:1,body:17}
const cases = [
  [alias,frames({...request,boundary:false}),frames(request),{expand:true,attachments:1,request:17}],
  [verdict,frames({gap:false,mismatch:false,proofs:false}),frames({gap:false,mismatch:false,proofs:true}),{accept:true}],
  [fresh,frames(evidence('guide'),evidence('proof'),evidence('drift'),evidence('use')),frames(evidence('guide'),evidence('proof'),evidence('use')),{reuse:true}],
  [join,frames('grant','revoke','retry'),frames('grant','need','split','first','start','notes','second','merge','start'),{notes:1,starts:1}],
  [fence,frames(ticket('claim',1),ticket('inspect',2),ticket('invalidate',2),ticket('claim',3),ticket('submit',2)),frames(ticket('claim',1),ticket('claim',1,true),ticket('submit',2),ticket('submit',2)),{starts:1}],
  [delivery,frames('send','restart'),frames('send','drop','restart','absent','retry','commit','restart','retry','found'),{sends:2,effects:1,done:true}],
  [reserve,frames(cash('reserve',1),cash('resume')),frames(cash('reserve',1),cash('interrupt'),cash('resume'),cash('retry',1),cash('reserve',1)),{exposed:2,attempts:2},{cap:2}],
  [group,slots('abd'),slots('abbdc'),{complete:true}]
]
export function suite(report=()=>{}) {
  const rows=[]
  function execute(method, subject, names, run, broken=false) {
    assert(names.length && new Set(names).size===names.length)
    const v=run()
    const checked=(method==='checkConflicts'?v.provenConflictFree:v.proven)===true && v.checked===true
    const result={method,subject,names,revision,proven:method==='checkConflicts'?v.provenConflictFree:v.proven,backend:'CPU',checked,broken,stuck:v.stuck,statement:digest([revision,subject,names,'any',broken])}
    report(result)
    if (broken) assert.equal(v.stuck,'sat',JSON.stringify(result))
    else { assert(checked,JSON.stringify({...result,why:v.why,goal:v.goal})); assert(!v.assumes) }
    rows.push(result)
  }
  for(const [factory,fault,control,expected,params={}] of cases){
    const [r,inv,steps]=factory(false), laws=[...inv,...steps], names=laws.map(l=>l.name)
    for(const broken of [false,true]){
      const model=broken?factory(true)[0]:r
      execute('proveSteps',factory.name,names,()=>proveSteps(model,inv,steps,{from:'any'}),broken)
      const replay=conformTrace(model,fault,{laws,params})
      if(broken){assert(names.includes(replay.failure?.law),JSON.stringify(replay));assert.equal(replay.failure.step,fault.length)}
      else assert.equal(replay.ok,true)
    }
    const good=conformTrace(r,control,{laws,params})
    assert(good.ok,JSON.stringify(good))
    for(const [k,v] of Object.entries(expected)) assert.equal(good.finalState[k],v,factory.name)
  }
  // Same present action, different history. These are trace checks, not new solver runs.
  for(const [factory,trace,key,want] of [
    [fresh,frames(evidence('guide',1,false),evidence('proof'),evidence('use')),'reuse',false],
    [fresh,frames(evidence('drift'),evidence('guide',2),evidence('proof',1),evidence('use',2)),'reuse',false],
    [join,frames('grant','first','revoke','replace','retry','start'),'starts',0],
    [join,frames('grant','first','need','merge','start','notes'),'starts',0],
    [fence,frames(ticket('claim',1),ticket('invalidate',2),ticket('claim',3,true),ticket('submit',2),ticket('submit',4,true)),'starts',1],
    [delivery,frames('send','commit','timeout','restart','retry','found'),'sends',1]
  ]){
    const [model,inv,steps]=factory(false)
    const replay=conformTrace(model,trace,{laws:[...inv,...steps]});assert(replay.ok);assert.equal(replay.finalState[key],want)
  }
  const writers=['A','B'].map(name=>{
    const [r,laws,steps]=fence(false,name)
    execute('proveSteps',name,[...laws,...steps].map(l=>l.name),()=>proveSteps(r,laws,steps,{from:'any'}))
    return {name,rule:r,laws}
  })
  execute('checkConflicts','writers',['R3 interference'],()=>checkConflicts(writers))
  const r=rule('Fair').inputs({deliver:bool}).state({done:off}).step(s=>({done:s.done.or(s.deliver)}))
  const goal=r.leadsTo('R3 fair delivery',{from:s=>s.done.not(),to:s=>s.done,rank:()=>1,helpful:()=>({deliver:1}),fairness:'weak'})
  execute('proveLeadsTo','fair',['R3 fair delivery'],()=>proveLeadsTo(r,[],goal,{ms:3000}))
  return rows
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) suite(row=>console.log(JSON.stringify(row)))
