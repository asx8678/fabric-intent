import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { localGDP, proofSpec, runProofs } from '../skills/fabric-intent/pi/gdp.mjs';
import { policies } from '../skills/fabric-intent/pi/improve-policy.mjs';
import { research } from '../skills/fabric-intent/pi/improve-research.mjs';
import { fixture, text } from './improve-fixture.mjs';

// The SDK suite separately exercises the event adapter with real Pi/Fabric.
// These laws cover admissions, a logical lookup and one settled editor transfer,
// not the relevance or semantic accuracy of a language-model response.
test('GDP: rewrite budgets, single accounting and grounded transfer reject reachable defects', { tags:['gdp-rewrite'] }, async t => {
  const { sdk } = await localGDP();
  const { rule, nat, bool, all, any, min, when, yes, replayRefutation } = sdk;
  const hash = createHash('sha256');
  for (const file of ['improve.ts','improve-policy.mjs','improve-research.mjs','improve-runs.mjs','text.mjs'])
    hash.update(readFileSync(new URL('../skills/fabric-intent/pi/'+file,import.meta.url)));
  const revision = hash.digest('hex');
  const executions = new Map();
  async function check(r, laws, steps, params, trace, broken) {
    const id = r.name, encoded = trace.map(x => r.encodeInput(x,params));
    // replayRefutation observes only the last transition. Include temporary faults.
    assert.equal(encoded.some((_,i) => replayRefutation(r,laws,steps,r.encodeParams(params),encoded.slice(0,i+1),1)),broken,id);
    if (!broken) assert(sdk.auditRule(r, laws, {stepLaws: steps}).clean, id);
    const job = {id,method:'proveSteps',args:[r,laws,steps,{from:'any'}],witness:{params,trace}};
    const pin = JSON.stringify({operation:'improve',revision,contract:id,engineering:true,proofs:[proofSpec(job)]});
    const receipt = await runProofs(pin,[job]);
    assert.equal(receipt.telemetry.runs,1,`${id}: ${receipt.code}`);
    for (const execution of receipt.telemetry.executions) {
      assert(!executions.has(execution.id)); executions.set(execution.id,execution);
    }
    if (broken) assert.equal(receipt.code,'refuted');
    else assert.equal(receipt.status,'PROVEN');
  }

  // Modes 0, 1, 2 are wording, adaptive, grounded. All other values
  // represent invalid selectors. Test the decision at the command boundary.
  for (const bug of ['none', 'wordingReads', 'silentFallback']) {
    const r = rule(`mode_${bug}`).inputs({mode: nat, available: bool})
      .state({start: bool.from(false), tools: bool.from(false)}).step(x => ({
        start: any(x.mode.lt(2), all(x.mode.eq(2), bug === 'silentFallback' ? yes : x.available)),
        tools: all(x.available, x.mode.atMost(2), bug === 'wordingReads' ? yes : x.mode.gt(0)),
      }));
    const steps = [
      r.stepLaw('wording', (x,y) => all(y.start, y.tools.not()), x => x.mode.eq(0)),
      r.stepLaw('research', (x,y) => all(y.start, y.tools),
        x => all(x.available, any(x.mode.eq(1), x.mode.eq(2)))),
      r.stepLaw('adaptive_fallback', (x,y) => all(y.start, y.tools.not()),
        x => all(x.available.not(), x.mode.eq(1))),
      r.stepLaw('refuse', (x,y) => all(y.start.not(), y.tools.not()),
        x => any(x.mode.gt(2), all(x.mode.eq(2), x.available.not()))),
    ];
    const modes = ['wording', 'adaptive', 'grounded', 'unknown'];
    const trace = modes.flatMap((_, mode) => [{mode, available: true}, {mode, available: false}]);
    await check(r, [], steps, {}, trace, bug !== 'none');
    if (bug !== 'none') continue;
    for (const x of trace) {
      const vm = r.interpreter();
      const expected = r.decode(vm.step({}, vm.init({}), r.encodeInput(x, {})));
      const f = fixture();
      if (!x.available) f.state.active = [];
      const work = f.start(`--mode=${modes[x.mode]} Check.`);
      assert.equal(f.requests.length, Number(expected.start));
      if (f.requests.length) {
        const block = f.emit('tool_call', {toolName:'fabric_exec', toolCallId:'r',
          input:{code:'return await pi.ls(π.path)', payloads:{path:'.'}}});
        assert.equal(!block, expected.tools);
        f.settle(true);
      }
      await work;
    }
  }

  for (const bug of ['none','ignoreClock','overspend']) {
    const r = rule(`lookup_${bug}`).params({cap:nat}).inputs({wanted:nat,left:nat}).state({used:0,timeout:0})
      .step(x => {
        const admit=all(x.left.atLeast(1),x.wanted.atLeast(1),bug==='overspend'?yes:x.used.lt(x.cap));
        const max=min(30000,x.wanted);
        return {used:when(admit,x.used.plus(1),x.used),timeout:when(admit,bug==='ignoreClock'?max:min(max,x.left),0)};
      });
    const laws=[r.law('budget',x=>x.used.atMost(x.cap))];
    const steps=[
      r.stepLaw('refuse',(x,y)=>all(y.timeout.eq(0),y.used.eq(x.used)),x=>any(x.used.atLeast(x.cap),x.left.eq(0),x.wanted.eq(0))),
      r.stepLaw('admit_once_at_shortest_limit',(x,y)=>all(y.used.eq(x.used.plus(1)),y.timeout.atLeast(1),
        y.timeout.atMost(x.wanted),y.timeout.atMost(30000),y.timeout.atMost(x.left),
        any(y.timeout.eq(x.wanted),y.timeout.eq(x.left),y.timeout.eq(30000))),
        x=>all(x.used.lt(x.cap),x.wanted.atLeast(1),x.left.atLeast(1))),
    ];
    const trace=[{wanted:45000,left:60000},{wanted:2,left:1},{wanted:1,left:1}];
    await check(r,laws,steps,{cap:2},trace,bug!=='none');
    if (bug!=='none') continue;
    assert.deepEqual([policies.wording.limit,policies.adaptive.limit,policies.grounded.limit],[0,4,8]);
    for(const cap of [0,2,4,8]) {
      let now=0;
      const ledger=research(cap,()=>now), vm=r.interpreter(), params={cap};
      let s=vm.init(params);
      for(const [i,x] of [...trace,...Array(8).fill({wanted:11,left:1}),{wanted:1,left:0}].entries()) {
        now=60000-x.left;
        s=vm.step(params,s,x);
        const request={timeout_ms:x.wanted};
        const error=ledger.admit(String(i),'read',request);
        assert.equal(error?0:request.timeout_ms,r.decode(s).timeout);
        assert.equal(ledger.snapshot().used,r.decode(s).used);
      }
    }
  }

  // One admitted ID. A child is not a second completion and the first terminal
  // event closes the ID even when the nested read failed or went unobserved.
  for (const bug of ['none','countTwice','parentOnly']) {
    const r=rule(`outcome_${bug}`).inputs({end:bool,parentOK:bool,childOK:bool,source:bool})
      .state({pending:bool.from(true),finished:0,credit:bool.from(false)}).step(x=>{
        const close=all(x.end,bug==='countTwice'?yes:x.pending);
        return {pending:all(x.pending,x.end.not()),finished:when(close,x.finished.plus(1),x.finished),
          credit:any(x.credit,all(close,x.parentOK,bug==='parentOnly'?yes:all(x.childOK,x.source)))};
      });
    const steps=[
      r.stepLaw('close',(x,y)=>all(y.pending.not(),y.finished.eq(x.finished.plus(1))),x=>all(x.pending,x.end)),
      r.stepLaw('ignore_late_or_nested',(x,y)=>y.finished.eq(x.finished),x=>any(x.pending.not(),x.end.not())),
      r.stepLaw('no_false_source',(x,y)=>y.credit.not(),x=>all(x.credit.not(),any(x.pending.not(),x.end.not(),x.parentOK.not(),x.childOK.not(),x.source.not()))),
      r.stepLaw('credit_source',(x,y)=>all(x.pending,x.end,x.parentOK,x.childOK,x.source).implies(y.credit)),
    ];
    const good={end:true,parentOK:true,childOK:true,source:true};
    // Exercise the first completion on both valid and unsuccessful inputs.
    // The same obligations apply to every variant. Replaying the final end
    // again must never add another completion or resurrect missing evidence.
    const first = bug === 'parentOnly' ? { ...good, childOK:false } : good;
    await check(r,[],steps,{},[{...good,end:false},first,good],bug!=='none');
    if (bug!=='none') continue;
    for (let mask=0;mask<8;mask++) {
      const input={end:true,parentOK:!!(mask&1),childOK:!!(mask&2),source:!!(mask&4)};
      const vm=r.interpreter(), raw=r.encodeInput(input,{});
      const expected=r.decode(vm.step({},vm.step({},vm.init({}),raw),raw));
      const ledger=research(1);
      ledger.admit('root','read',{});
      const child={toolName:'read',parentToolCallId:'root',toolCallId:'root/1'};
      assert(ledger.child(child));
      ledger.finish({...child,isError:!input.childOK,result:{content:[text(input.source?'fact':' ')]}});
      for(let i=0;i<2;i++)ledger.finish({toolName:'fabric_exec',toolCallId:'root',isError:!input.parentOK});
      const actual=ledger.snapshot();
      assert.equal(actual.completed+actual.failed+actual.unknown,expected.finished);
      assert.equal(actual.source,expected.credit);
    }
  }

  for (const bug of ['none','fallback','stale']) {
    const r=rule(`handoff_${bug}`).inputs({requiresRead:bool,source:bool,current:bool,safe:bool})
      .state({copy:bool.from(false)}).step(x=>({copy:all(x.safe,bug==='stale'?yes:x.current,
        any(x.requiresRead.not(),bug==='fallback'?yes:x.source))}));
    const steps=[r.stepLaw('refuse',(x,y)=>y.copy.not(),x=>any(x.safe.not(),x.current.not(),all(x.requiresRead,x.source.not()))),
      r.stepLaw('transfer',(x,y)=>y.copy,x=>all(x.safe,x.current,any(x.requiresRead.not(),x.source)))];
    const trace=Array.from({length:16},(_,i)=>({requiresRead:!!(i&1),source:!!(i&2),current:!!(i&4),safe:!!(i&8)}));
    await check(r,[],steps,{},trace,bug!=='none');
    if (bug!=='none') continue;
    for(const x of trace) {
      const vm=r.interpreter(), expected=r.decode(vm.step({},vm.init({}),r.encodeInput(x,{})));
      const f=fixture(),work=f.start(x.requiresRead?'--mode=grounded Verify.':'Verify.');
      if(x.source) {
        const input={code:'return await pi.read({path:π.path,offset:Number(π.offset),limit:160})',payloads:{path:'fixture',offset:'1'}};
        assert(!f.emit('tool_call',{toolName:'fabric_exec',toolCallId:'r',input}));
        const child={parentToolCallId:'r',toolName:'read',toolCallId:'r/1'};
        assert(!f.emit('tool_call',child));
        f.emit('tool_execution_end',{...child,isError:false,result:{content:[text('fact')]}});
        f.emit('tool_execution_end',{toolName:'fabric_exec',toolCallId:'r',isError:false});
      }
      if(!x.current)f.emit('input',{text:'Correction'});
      f.answer(x.safe?'Draft':'/reload'); f.settle();await work;
      assert.equal(f.editor.length,Number(expected.copy));
    }
  }
  assert.equal(executions.size, 12);
  t.diagnostic(JSON.stringify({rewriteProofs:[...executions.values()]}));
});
