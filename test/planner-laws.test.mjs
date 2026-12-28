import test from 'node:test';
import assert from 'node:assert/strict';
import { proofSpec, runProofs } from '../pi/decision.mjs';
import { version } from '../skills/fabric-intent/pi/version.mjs';

const gdp = await import('gdp-wired').catch(e => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; });

function checker(t, operation, contract) {
  const { replayRefutation } = gdp;
  return async function check(r, laws, trace, broken) {
    const inputs = trace.map(x => r.encodeInput(x, {}));
    const failed = inputs.some((_, i) => replayRefutation(r, [], laws, {}, inputs.slice(0, i + 1), inputs.length));
    assert.equal(failed, broken, r.machine.name);
    const jobs = [{ id:r.machine.name, method:'proveSteps', args:[r, [], laws, {from:'any'}], witness:{trace} }];
    const pin = JSON.stringify({ operation, revision:version, engineering:true, contract, proofs:jobs.map(proofSpec) });
    const receipt = await runProofs(pin, jobs);
    t.diagnostic(JSON.stringify({id:r.machine.name, status:receipt.status, code:receipt.code, proofs:receipt.telemetry}));
    if (broken) assert.equal(receipt.code, 'refuted');
    else assert.equal(receipt.status, 'PROVEN');
  };
}

test('GDP: release integrity checks with a reachable defect for every subject', {
  tags: ['gdp-integrity'], skip:gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const {rule, bool, nat, all, any, when, min} = gdp;
  const check = checker(t,'integrity','Delivery, spend, accounting, reservation, recovery and literal transfer guards');
  for (const broken of [false,true]) {
    // In each conjunction every condition must be independently necessary.
    // Drop the final guard in the mutant and replay each single-fault trace.
    for (const [name,guards] of Object.entries({
      dependency:['live','ready','unchanged','exactRun','guestConfirmed'],
      finalizer:['current','freshProof','observed','accountingSucceeded'],
      body:['wellFormed','bounded','hasVisibleBase'],
      transport:['builtIn','exactRoute','resolvedEndpoint','effortEncodable'],
      editor:['current','literalReply','literalDraft','readbackMatches'],
      witness:['dense','plainData','finite','safeIntegerIfIntegral','preservesSign'],
      occupancy:['sameGrant','sameInput','sameJob','spent'],
      preparation:['authorized','valid','unclaimed'],
      reconciliation:['sent','uncertainResultObserved','exactOriginalRun'],
    })) {
      const fields=Object.fromEntries(guards.map(k=>[k,bool]));
      const policy=rule(`${name}-${broken}`).inputs(fields).state({allowed:bool.from(false)}).step(x=>({
        allowed:all(...guards.slice(0,broken?-1:guards.length).map(k=>x[k]))}));
      const trace=[null,...guards].map(fault=>Object.fromEntries(guards.map(k=>[k,k!==fault])));
      await check(policy,[...guards.map(key=>policy.stepLaw(`refuse without ${key}`,(_,y)=>y.allowed.not(),x=>x[key].not())),
        policy.stepLaw('healthy path',(_,y)=>y.allowed,x=>all(...guards.map(k=>x[k])))],trace,broken);
    }
    // A later approval cannot validate an earlier unapproved send.
    const timeline=rule('approval-order-'+broken).inputs({event:gdp.oneOf('begin','approve','send')})
      .state({approved:bool.from(false),invalid:bool.from(false)})
      .step(x=>({
        approved:all(x.event.is('begin').not(),any(x.approved,x.event.is('approve'))),
        invalid:all(x.event.is('begin').not(),any(broken?all(x.invalid,x.event.is('approve').not()):x.invalid,
          all(x.event.is('send'),x.approved.not()))),
      }));
    await check(timeline,[
      timeline.stepLaw('keep the violation',(_,y)=>y.invalid,x=>all(x.event.is('begin').not(),
        any(x.invalid,all(x.event.is('send'),x.approved.not())))),
      timeline.stepLaw('accept approved send',(_,y)=>y.invalid.not(),x=>all(x.invalid.not(),x.approved,x.event.is('send'))),
    ],['approve','send','begin','send','approve'].map(event=>({event})),broken);
    const order=rule('confirmed-order-'+broken).inputs({sequence:nat,confirmed:bool}).state({latest:0})
      .step(x=>({latest:when(all(broken?gdp.yes:x.confirmed,x.sequence.gt(x.latest)),x.sequence,x.latest)}));
    await check(order,[
      order.stepLaw('late recovery or withheld completion cannot displace', (x,y)=>y.latest.eq(x.latest),
        x=>any(x.confirmed.not(),x.sequence.atMost(x.latest))),
      order.stepLaw('advance on confirmed newer run',(x,y)=>y.latest.eq(x.sequence),x=>all(x.confirmed,x.sequence.gt(x.latest))),
    ],[{sequence:1,confirmed:true},{sequence:3,confirmed:false},{sequence:3,confirmed:true},{sequence:2,confirmed:true}],broken);
    const cap=rule('effective-output-'+broken).inputs({profile:nat,model:nat,need:nat}).state({fit:bool.from(false)})
      .step(x=>({fit:x.need.atMost(min(x.profile,broken?4096:min(4096,x.model)))}));
    await check(cap,[cap.stepLaw('no impossible minimum',(_,y)=>y.fit.not(),x=>any(x.need.gt(x.model),x.need.gt(x.profile),x.need.gt(4096))),
      cap.stepLaw('use legal equality',(_,y)=>y.fit,x=>all(x.need.eq(x.model),x.need.atMost(x.profile),x.need.atMost(4096)))],
      [4000,4001,4096].map(need=>({model:4000,profile:4096,need})),broken);
    const recovery=rule('recovery-cursor-'+broken).inputs({oversize:bool,missing:bool,saved:bool}).state({page:bool.from(false)})
      .step(x=>({page:any(x.oversize,all(x.missing,broken?gdp.yes:x.saved))}));
    await check(recovery,[recovery.stepLaw('page an oversized or recoverable report',(_,y)=>y.page,x=>any(x.oversize,all(x.missing,x.saved))),
      recovery.stepLaw('no spurious cursor',(_,y)=>y.page.not(),x=>all(x.oversize.not(),any(x.saved.not(),x.missing.not())))],
      [[false,true,false],[false,true,true],[true,false,false],[false,false,true]].map(([oversize,missing,saved])=>({oversize,missing,saved})),broken);
  }
});

test('GDP: confirmation before spend, ready continuations and retained citations', {
  tags: ['gdp-confirmed-reviews'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const { rule, bool, nat, all, any, when, yes, no } = gdp;
  const check = checker(t, 'confirmed-reviews', 'Preflight, continuation delivery and escalation on one live worker');
  for (const broken of [false, true]) {
    // One otherwise admissible seat. A direct call has no reservation to undo.
    const host = rule('confirm-preflight-' + broken).inputs({ supported:bool, batch:bool })
      .state({ booked:0, attempts:0 }).step(x => {
        const start = broken ? yes : x.supported;
        return { booked:x.booked.plus(when(all(start,x.batch),1,0)), attempts:x.attempts.plus(when(start,1,0)) };
      });
    await check(host, [
      host.stepLaw('unsupported host never books or sends', (x,y) => all(y.booked.eq(x.booked), y.attempts.eq(x.attempts)), x => x.supported.not()),
      host.stepLaw('supported host accepts one seat', (x,y) => all(y.attempts.eq(x.attempts.plus(1)),
        y.booked.eq(x.booked.plus(when(x.batch,1,0)))), x => x.supported),
    ], [false,true].flatMap(supported => [false,true].map(batch => ({supported,batch}))), broken);

    // Exact reusable worker and run. Non-ready means a question or a block.
    const follow = rule('confirmed-follow-' + broken).inputs({ ready:bool, confirmed:bool, sameTask:bool })
      .state({ send:bool.from(false) }).step(x => ({ send:any(all(x.ready,broken ? yes : x.confirmed), all(x.ready.not(),x.sameTask)) }));
    await check(follow, [
      follow.stepLaw('a ready reply needs confirmation', (x,y) => y.send.iff(x.confirmed), x => x.ready),
      follow.stepLaw('only clarify on the same task', (x,y) => y.send.iff(x.sameTask), x => x.ready.not()),
    ], [false,true].flatMap(sameTask => [{ready:true,confirmed:false,sameTask}, {ready:true,confirmed:true,sameTask},
      {ready:false,confirmed:false,sameTask}]), broken);

    // One evidence domain, successive completions. Replacing the transcript
    // head must not erase the last citation when confirmation is withheld.
    const history = rule('confirmed-history-' + broken).inputs({ sequence:nat, confirmed:bool, sameWorker:bool })
      .state({ citation:0 }).step(x => ({ citation:when(all(x.confirmed,x.sequence.gt(x.citation)),x.sequence,
        when(all(broken ? yes : no,x.sameWorker,x.confirmed.not()),0,x.citation)) }));
    await check(history, [
      history.stepLaw('withholding and late recovery preserve the winner', (x,y) => y.citation.eq(x.citation),
        x => any(x.confirmed.not(),x.sequence.atMost(x.citation))),
      history.stepLaw('a newer confirmation wins', (x,y) => y.citation.eq(x.sequence),
        x => all(x.confirmed,x.sequence.gt(x.citation))),
    ], [{sequence:1,confirmed:true,sameWorker:true}, {sequence:2,confirmed:false,sameWorker:true},
      {sequence:3,confirmed:true,sameWorker:false}, {sequence:2,confirmed:true,sameWorker:true}], broken);
  }
});

test('GDP: confirmation races, partial batch text and whole-group validation', {
  tags: ['gdp-confirmation'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const { rule, bool, oneOf, all, any, yes } = gdp;
  const check = checker(t, 'guest-delivery', 'Current confirmed receipts, independent sibling text and strict seat fields');
  for (const broken of [false, true]) {
    // One ready reply. A newer sibling can affect escalation without withdrawing this body.
    const receipt = rule('confirmation-window-' + broken)
      .inputs({ event: oneOf('confirm', 'newer', 'withdraw', 'return') })
      .state({ live: bool.from(true), confirmed: bool.from(false), visible: bool.from(false) })
      .step(x => ({
        live: all(x.live, x.event.is('withdraw').not()),
        confirmed: any(x.confirmed, all(x.live, x.event.is('confirm'))),
        visible: all(x.event.is('return'), x.confirmed, broken ? yes : x.live),
      }));
    await check(receipt, [
      receipt.stepLaw('withdrawal persists', (_, y) => y.live.not(), x => any(x.live.not(), x.event.is('withdraw'))),
      receipt.stepLaw('withhold expired or pending answers', (_, y) => y.visible.not(), x => any(x.live.not(), x.confirmed.not())),
      receipt.stepLaw('return a current answer', (_, y) => y.visible, x => all(x.event.is('return'), x.live, x.confirmed)),
    ], ['return', 'confirm', 'newer', 'return', 'withdraw', 'return'].map(event => ({ event })), broken);

    // One row of an incomplete batch. A sibling's failed join cannot hide
    // this row, and matching run IDs alone cannot validate a replacement.
    const row = rule('batch-text-' + broken).inputs({ sameRun: bool, sameStatus: bool, pending: bool })
      .state({ keep: bool.from(false) }).step(x => ({
        keep: all(x.sameRun, broken ? yes : all(x.sameStatus, x.pending.not())),
      }));
    await check(row, [
      row.stepLaw('remove unverified text', (_, y) => y.keep.not(), x => any(x.sameRun.not(), x.sameStatus.not(), x.pending)),
      row.stepLaw('keep verified text', (_, y) => y.keep, x => all(x.sameRun, x.sameStatus, x.pending.not())),
    ], [[true, true, false], [true, false, true], [true, false, false], [true, true, true], [false, true, false]]
      .map(([sameRun, sameStatus, pending]) => ({ sameRun, sameStatus, pending })), broken);

    const group = rule('seat-fields-' + broken).inputs({ first: bool, last: bool })
      .state({ reserve: bool.from(false) }).step(x => ({ reserve: all(x.first, broken ? yes : x.last) }));
    await check(group, [
      group.stepLaw('no partial reservation', (_, y) => y.reserve.not(), x => any(x.first.not(), x.last.not())),
      group.stepLaw('both seats valid', (_, y) => y.reserve, x => all(x.first, x.last)),
    ], [{ first: true, last: true }, { first: true, last: false }, { first: false, last: true }], broken);
  }
});

test('GDP: previews and parallel status reads leave a pending confirmation undelivered', {
  tags: ['gdp-confirmation-result'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const { rule, bool, oneOf, all, any, no, yes } = gdp;
  const check = checker(t, 'confirm-result', 'A live unchanged acknowledgement must reach its own guest before the root ends');
  for (const broken of [false, true]) {
    // One root and one pending acknowledgement. "received" denotes an exact
    // one-use ID in that root. Other status reads carry no matching ID.
    const r = rule('confirmation-result-' + broken)
      .inputs({ event: oneOf('preview', 'status', 'received', 'finish', 'withdraw'), unchanged: bool })
      .state({ live: bool.from(true), delivered: bool.from(false) })
      .step(x => {
        const live = all(x.live, x.event.is('withdraw').not(), any(x.event.is('finish').not(), x.delivered));
        const signal = any(x.event.is('received'), broken ? x.event.is('status') : no);
        return { live, delivered: all(live, any(x.delivered, all(signal, x.unchanged))) };
      });
    await check(r, [
      r.stepLaw('withdrawal blocks delivery', (_, y) => y.delivered.not(), x => any(x.live.not(), x.event.is('withdraw'))),
      r.stepLaw('reads and root exit never confirm', (_, y) => y.delivered.not(), x =>
        all(x.delivered.not(), any(x.event.is('preview'), x.event.is('status'), x.event.is('finish'), x.unchanged.not()))),
      r.stepLaw('root exit expires a pending confirmation', (_, y) => y.live.not(), x =>
        all(x.delivered.not(), x.event.is('finish'))),
      r.stepLaw('accept the unchanged receipt', (_, y) => y.delivered, x =>
        all(x.live, x.unchanged, x.event.is('received'))),
    ], ['preview', 'status', 'received', 'withdraw', 'finish', 'received'].map(event => ({ event, unchanged: true })), broken);
  }

  // One reserved answer. A concurrent recovery settles it only when that
  // guest also returned a matching delivery ID and completed its root.
  for (const fault of ['none', 'premature', 'ignored']) {
    const recovery = rule('recovery-rollback-' + fault)
      .inputs({ event: oneOf('finish', 'recover', 'reread', 'peer', 'correct') })
      .state({ delivered: bool.from(false), settled: bool.from(false) })
      .step(x => ({
        delivered: any(x.event.is('recover'), x.event.is('peer'), all(x.delivered, any(x.settled, x.event.is('correct').not()))),
        settled: any(x.settled, all(x.event.is('finish'), fault === 'premature' ? yes : x.delivered),
          fault === 'ignored' ? no : x.event.is('peer')),
      }));
    await check(recovery, [
      recovery.stepLaw('finish settles only a confirmed delivery', (x, y) => y.settled.iff(any(x.settled, x.delivered)),
        x => x.event.is('finish')),
      recovery.stepLaw('a reread cannot settle another call', (x, y) => y.settled.iff(x.settled), x => x.event.is('reread')),
      recovery.stepLaw('a completed peer settles delivery', (_, y) => all(y.delivered, y.settled), x => x.event.is('peer')),
      recovery.stepLaw('only a settled answer survives correction', (x, y) => y.delivered.iff(all(x.delivered, x.settled)),
        x => x.event.is('correct')),
      recovery.stepLaw('successful recovery delivers the answer', (_, y) => y.delivered, x => x.event.is('recover')),
    ], ['finish', 'recover', 'reread', 'peer', 'correct'].map(event => ({ event })), fault !== 'none');
  }
});

test('GDP: in-flight corrections, delayed receipt visibility and execution counts', {
  tags: ['gdp-delivery-accounting'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const { all, any, bool, nat, rule, when } = gdp;
  const check = checker(t, 'delivery', 'No escalation after withdrawal; scoped receipts; fresh execution counts on HOLD');
  for (const broken of [false,true]) {
    // Exact completed run in an otherwise eligible scope. A later follow-up
    // differs from a correction while its result is still in transit.
    const prior = rule('review-delivery-' + broken).inputs({reserved:bool, inFlight:bool, changed:bool, ask:bool})
      .state({eligible:bool.from(true), attempts:1}).step(x => {
        const invalid = all(x.changed, broken ? x.reserved : any(x.reserved,x.inFlight));
        const eligible = all(x.eligible,invalid.not());
        return {eligible, attempts:x.attempts.plus(when(all(eligible,x.ask),1,0))};
      });
    await check(prior,[
      prior.stepLaw('withhold from discovery and spend', (x,y)=>all(y.eligible.not(),y.attempts.eq(x.attempts)),
        x=>any(x.eligible.not(),all(x.changed,any(x.reserved,x.inFlight)))),
      prior.stepLaw('keep a delivered ordinary source', (x,y)=>all(y.eligible,y.attempts.eq(x.attempts.plus(1))),
        x=>all(x.eligible,x.ask,x.changed,x.inFlight.not(),x.reserved.not())),
      prior.stepLaw('only charge for a requested eligible follow-up', (x,y)=>
        y.attempts.eq(x.attempts.plus(when(all(x.ask,y.eligible),1,0)))),
    ], [[false,false,true,true],[false,true,true,false],[false,false,false,true],[true,true,true,true]]
      .map(([reserved,inFlight,changed,ask])=>({reserved,inFlight,changed,ask})),broken);

    const scope = rule('receipt-scope-' + broken).inputs({removed:bool,checkpoint:bool,human:bool})
      .state({selected:bool.from(true), visible:bool.from(false)}).step(x=>{
        const selected=all(x.selected,x.removed.not());
        return {selected,visible:any(x.human,selected,broken?x.checkpoint.not():gdp.no)};
      });
    await check(scope,[
      scope.stepLaw('no delayed provider ID or revival', (_,y)=>y.visible.not(),
        x=>all(x.human.not(),any(x.removed,x.selected.not()))),
      scope.stepLaw('human journal and unrelated receipts survive', (_,y)=>y.visible,
        x=>any(x.human,all(x.selected,x.removed.not()))),
    ], [[false,false,false],[true,false,false],[false,true,false],[false,false,true]]
      .map(([removed,checkpoint,human])=>({removed,checkpoint,human})),broken);

    const runs = rule('execution-count-' + broken).inputs({fresh:bool,proven:bool,current:bool,n:nat})
      .state({count:0}).step(x=>({count:x.count.plus(when(
        broken?all(x.fresh,x.proven,x.current):x.fresh,x.n,0))}));
    await check(runs,[
      runs.stepLaw('all fresh executions count even on HOLD', (x,y)=>y.count.eq(x.count.plus(x.n)), x=>x.fresh),
      runs.stepLaw('reuse adds nothing', (x,y)=>y.count.eq(x.count), x=>x.fresh.not()),
    ], [[true,true,true],[false,true,true],[true,false,true],[true,true,false]]
      .map(([fresh,proven,current])=>({fresh,proven,current,n:2})),broken);

  }
});

// Exact run, unchanged scope and one remaining escalation attempt. Reading
// status, restoring the route and previewing a body are not a handoff.
test('GDP: delivery before spending, distinct prior seats, activation and withdrawal', {
  tags:['gdp-replanning'], skip:gdp?false:'HOLD: local GDP-wired required',
}, async t=>{
  const {rule,oneOf,bool,all,any,when,yes}=gdp;
  const check=checker(t,'replanning','Delivered prior, distinct seats without direct dependencies, observed activation, scoped notices');
  for(const broken of [false,true]) {
    const handoff=rule('handoff-'+broken).inputs({event:oneOf('preview','withdraw','status','deliver','recover','ask'),live:bool,reserved:bool})
      .state({seen:bool.from(false),withdrawn:bool.from(false),attempts:1}).step(x=>{
        const withdrawn=any(x.withdrawn,x.event.is('withdraw'));
        const body=all(x.live,any(all(x.event.is('deliver'),withdrawn.not()),all(x.event.is('recover'),x.reserved)));
        // Defect: a newly visible READY status counts as delivery of a withheld body.
        const seen=any(body,all(x.seen,x.event.is('withdraw').not()),broken?all(x.live,x.event.is('status')):gdp.no);
        const send=all(x.live,x.event.is('ask'),x.attempts.eq(1),seen);
        return {seen,withdrawn,attempts:x.attempts.plus(when(send,1,0))};
      });
    await check(handoff,[
      handoff.stepLaw('withholding revokes the preview',(_,y)=>all(y.seen.not(),y.withdrawn),x=>x.event.is('withdraw')),
      handoff.stepLaw('no implicit recovery', (x,y)=>y.seen.iff(x.seen), x=>any(x.event.is('preview'),x.event.is('status'),
        all(x.event.is('recover'),any(x.reserved.not(),x.live.not())),all(x.event.is('deliver'),x.withdrawn))),
      handoff.stepLaw('a successful handoff is sufficient',(_,y)=>y.seen,x=>all(x.live,any(
        all(x.event.is('recover'),x.reserved),all(x.event.is('deliver'),x.withdrawn.not())))),
      handoff.stepLaw('no spend before delivery or without a request',(x,y)=>y.attempts.eq(x.attempts),
        x=>any(x.seen.not(),x.event.is('ask').not(),x.live.not(),x.attempts.atLeast(2))),
      handoff.stepLaw('allow the requested escalation',(_,y)=>y.attempts.eq(2),
        x=>all(x.event.is('ask'),x.live,x.seen,x.attempts.eq(1))),
    ],['preview','deliver','withdraw','status','ask','deliver','recover','recover','recover','ask','ask']
      .map((event,i)=>({event,live:i!==2&&i!==7,reserved:i!==6})),broken);

    // Even a successful preview isn't visible as evidence to another root.
    const publish=rule('publish-handoff-'+broken).inputs({read:bool,close:bool,accepted:bool})
      .state({pending:bool.from(false),published:bool.from(false)}).step(x=>{
        const local=all(x.accepted,any(x.read,x.pending));
        return {pending:all(local,x.close.not()),published:any(x.published,all(local,broken?yes:x.close))};
      });
    await check(publish,[
      publish.stepLaw('no publication before close or after rejection',(x,y)=>y.published.iff(x.published),
        x=>any(x.close.not(),x.accepted.not(),all(x.pending.not(),x.read.not()))),
      publish.stepLaw('same root keeps valid handoffs',(_,y)=>y.pending,x=>all(x.accepted,x.close.not(),any(x.pending,x.read))),
      publish.stepLaw('publish the final accepted result',(_,y)=>all(y.published,y.pending.not()),x=>all(x.close,x.accepted,x.pending)),
      publish.stepLaw('drop rejected previews',(_,y)=>y.pending.not(),x=>x.accepted.not()),
    ],[[true,false,true],[false,true,false],[true,false,true],[false,true,true],[false,true,false]]
      .map(([read,close,accepted])=>({read,close,accepted})),broken);

    // A is preferred if available. A completed direct review excludes it
    // exactly like a reserved success, but cannot authorize a dependent job.
    const seats=rule('prior-seat-'+broken).inputs({direct:bool,verified:bool,a:bool,b:bool,child:bool})
      .state({reuse:bool.from(false),other:bool.from(false)}).step(x=>{
        const checkpoint=all(x.verified,x.direct.not());
        const allowed=any(x.child.not(),checkpoint);
        const taken=broken?checkpoint:any(x.direct,checkpoint);
        const reuse=all(allowed,x.a,taken.not());
        return {reuse,other:all(allowed,x.b,reuse.not())};
      });
    await check(seats,[
      seats.stepLaw('no repeats across rounds',(_,y)=>y.reuse.not(),x=>any(x.direct,x.verified)),
      seats.stepLaw('a direct result is not a checkpoint',(_,y)=>all(y.reuse.not(),y.other.not()),x=>all(x.child,x.direct)),
      seats.stepLaw('use the eligible alternative or hold', (x,y)=>y.other.iff(x.b),x=>all(x.child.not(),any(x.direct,x.verified))),
      seats.stepLaw('a verified reserved parent permits a distinct child',(_,y)=>y.other,x=>all(x.child,x.verified,x.direct.not(),x.b)),
    ],[[true,false,true,true,false],[true,false,true,false,false],[true,true,true,true,true],[false,true,true,true,true]]
      .map(([direct,verified,a,b,child])=>({direct,verified,a,b,child})),broken);

    const trial=rule('activation-'+broken).inputs({main:bool,recorded:bool,active:bool,matching:bool})
      .state({accept:bool.from(false)}).step(x=>({accept:broken?yes:all(x.recorded,
        any(all(x.main,x.active.not()),all(x.main.not(),x.active,x.matching)))}));
    await check(trial,[
      trial.stepLaw('missing observations fail closed',(_,y)=>y.accept.not(),x=>x.recorded.not()),
      trial.stepLaw('Main must explicitly have no skill',(x,y)=>y.accept.iff(x.active.not()),x=>all(x.recorded,x.main)),
      trial.stepLaw('Intent requires the pinned revision',(x,y)=>y.accept.iff(all(x.active,x.matching)),x=>all(x.recorded,x.main.not())),
    ],[[true,true,false,false],[true,true,true,true],[false,false,false,false],[false,true,true,false],[false,true,true,true]]
      .map(([main,recorded,active,matching])=>({main,recorded,active,matching})),broken);

    const notice=rule('notice-'+broken).inputs({selected:bool,corrected:bool,ready:bool})
      .state({stale:bool.from(false),details:bool.from(false)}).step(x=>({
        stale:any(x.stale,all(x.corrected,broken?x.ready:yes)),details:broken?yes:x.selected}));
    await check(notice,[
      notice.stepLaw('diagnostics also withdraw', (x,y)=>y.stale.iff(any(x.stale,x.corrected))),
      notice.stepLaw('provider fields follow selection independently',(x,y)=>y.details.iff(x.selected)),
    ],[{selected:true,corrected:true,ready:false},{selected:false,corrected:false,ready:false}],broken);
  }
});

// These contracts cover the two-seat allocation and the admission decisions,
// not a proof of arbitrary matching. planner.test compares the actual matcher
// to an independent permutation oracle; integration tests observe real sends.
test('GDP: complete pairing, capacity, parent binding, Council rounds, plan delivery and lineage', {
  tags: ['gdp-planner'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const { all, any, bool, min, nat, rule, when } = gdp;
  const check = checker(t, 'adaptive-planning',
    'Complete distinct pair; fit after pending work; live source and target; viable Council rounds; current proposals at delivery; exact trial lineage');
  for (const broken of [false,true]) {
    const pair = rule('pair-' + broken).inputs({ax:bool, ay:bool, bx:bool, by:bool})
      .state({xy:bool.from(false), yx:bool.from(false)}).step(x => {
        const xy = all(x.ax,x.by);
        return {xy, yx:all(x.ay,x.bx,broken ? x.ax.not() : xy.not())};
      });
    await check(pair,[
      pair.stepLaw('every seat has an eligible edge', (x,y) => all(any(y.xy.not(),all(x.ax,x.by)),any(y.yx.not(),all(x.ay,x.bx)))),
      pair.stepLaw('distinct and complete when feasible', (_,y) => y.xy.iff(y.yx.not()), x => any(all(x.ax,x.by),all(x.ay,x.bx))),
      pair.stepLaw('no partial assignment', (_,y) => all(y.xy.not(),y.yx.not()), x => all(any(x.ax.not(),x.by.not()),any(x.ay.not(),x.bx.not()))),
    ], [[true,true,true,false],[true,false,false,true],[true,false,true,false],[true,true,true,true]]
      .map(([ax,ay,bx,by])=>({ax,ay,bx,by})),broken);

    const budget = rule('capacity-' + broken).inputs({task:nat, model:nat, pending:nat, same:nat, requested:nat})
      .state({fits:bool.from(false)}).step(x => ({fits:all((broken?x.requested:x.requested.plus(x.pending)).atMost(x.task),
        x.requested.plus(x.same).atMost(x.model))}));
    await check(budget,[
      budget.stepLaw('all holds count toward the task', (_,y)=>y.fits.not(), x=>x.task.lt(x.pending.plus(x.requested))),
      budget.stepLaw('same route holds count toward its cap', (_,y)=>y.fits.not(), x=>x.model.lt(x.same.plus(x.requested))),
      budget.stepLaw('exact fit is usable', (_,y)=>y.fits, x=>all(x.pending.plus(x.requested).eq(x.task),x.same.plus(x.requested).eq(x.model))),
    ], [{task:3,model:2,pending:2,same:1,requested:1},{task:2,model:2,pending:2,same:1,requested:1},
      {task:3,model:1,pending:2,same:1,requested:1}],broken);

    const source = rule('source-' + broken).inputs({live:bool, explicit:bool, pinned:bool, same:bool, target:bool})
      .state({send:bool.from(false)}).step(x => ({send:all(x.live,x.target,
        any(all(x.explicit,broken?gdp.yes:x.pinned),all(x.explicit.not(),x.same)))}));
    await check(source,[
      source.stepLaw('no stale source or unauthorized destination', (_,y)=>y.send.not(), x=>any(x.live.not(),x.target.not())),
      source.stepLaw('no wildcard or implicit cross-route', (_,y)=>y.send.not(), x=>any(all(x.explicit,x.pinned.not()),all(x.explicit.not(),x.same.not()))),
      source.stepLaw('valid explicitly mixed chain is usable', (_,y)=>y.send, x=>all(x.live,x.explicit,x.pinned,x.same.not(),x.target)),
    ], [[true,true,true,false,true],[true,true,false,false,true],[true,false,false,false,true],
      [false,true,true,false,true],[true,true,true,false,false],[true,false,false,true,true]]
      .map(([live,explicit,pinned,same,target])=>({live,explicit,pinned,same,target})),broken);

    // Free is already bounded by the requested width. Later is the capacity
    // of the remaining rounds *after* launching a nonempty prefix now.
    const council = rule('council-prefix-' + broken).inputs({free:nat, later:nat, required:nat})
      .state({launch:0}).step(x => {
        const prefix = min(x.free,x.required);
        return {launch:broken ? prefix : when(x.required.atMost(x.free.plus(x.later)),prefix,0)};
      });
    await check(council,[
      council.stepLaw('starting cannot strand a required seat', (x,y)=>any(y.launch.eq(0),x.required.atMost(y.launch.plus(x.later)))),
      council.stepLaw('spend no partial final round', (_,y)=>y.launch.eq(0), x=>all(x.later.eq(0),x.free.lt(x.required))),
      council.stepLaw('use available slots for a viable group', (x,y)=>y.launch.eq(min(x.free,x.required)), x=>x.required.atMost(x.free.plus(x.later))),
    ], [{free:2,later:0,required:2},{free:1,later:0,required:2},{free:1,later:2,required:4},{free:1,later:2,required:3}],broken);

    const delivery = rule('proposal-delivery-' + broken).inputs({sameInput:bool,prior:bool,eligible:bool})
      .state({visible:bool.from(false),withdrawn:bool.from(false)}).step(x => {
        const visible = broken ? x.sameInput : all(x.sameInput,x.prior,x.eligible,x.withdrawn.not());
        return {visible,withdrawn:visible.not()};
      });
    await check(delivery,[
      delivery.stepLaw('no stale or revived plan', (_,y)=>all(y.visible.not(),y.withdrawn),
        x=>any(x.sameInput.not(),x.prior.not(),x.eligible.not(),x.withdrawn)),
      delivery.stepLaw('unchanged evidence remains usable', (_,y)=>all(y.visible,y.withdrawn.not()),
        x=>all(x.sameInput,x.prior,x.eligible,x.withdrawn.not())),
    ], [[true,true,true],[true,false,true],[true,true,true],[true,true,false],[false,true,true]]
      .map(([sameInput,prior,eligible])=>({sameInput,prior,eligible})),broken);

    const lineage = rule('lineage-' + broken).inputs({linked:bool, fresh:bool, exact:bool, settings:bool})
      .state({pass:bool.from(false)}).step(x => ({pass:all(x.exact,x.fresh,x.settings,broken?gdp.yes:x.linked)}));
    await check(lineage,[
      lineage.stepLaw('reject discontinuity, repeated ids, changed settings or wrong answer', (_,y)=>y.pass.not(),
        x=>any(x.linked.not(),x.fresh.not(),x.settings.not(),x.exact.not())),
      lineage.stepLaw('accept exact continuous trial', (_,y)=>y.pass, x=>all(x.linked,x.fresh,x.exact,x.settings)),
    ], [[true,true,true,true],[false,true,true,true],[true,false,true,true],[true,true,false,true],[true,true,true,false]]
      .map(([linked,fresh,exact,settings])=>({linked,fresh,exact,settings})),broken);
  }
});

test('GDP: pending routes, ready order, seat validation and immutable delivery', {
  tags: ['gdp-review-lifecycle'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const { rule, oneOf, bool, all, any, yes, no } = gdp;
  const check = checker(t, 'review-lifecycle', 'Review selection, admission and delivery on the same input');
  for (const broken of [false, true]) {
    // One preferred route for two distinct seats. The other seat may select
    // this route only if the first has neither a pending claim nor a spend.
    const occupancy = rule('overlap-' + broken)
      .inputs({ event: oneOf('reserve', 'claim', 'send', 'cancel', 'retire', 'reset', 'plan') })
      .state({ held: bool.from(false), spent: bool.from(false), reuse: bool.from(false) })
      .step(x => ({
        held: any(x.event.is('reserve'), x.event.is('claim'), all(x.held, x.event.is('plan'))),
        spent: all(x.event.is('reset').not(), any(x.spent, all(x.held, x.event.is('send')))),
        reuse: all(x.event.is('plan'), x.spent.not(), broken ? yes : x.held.not()),
      }));
    await check(occupancy, [
      occupancy.stepLaw('claim before spend', (_, y) => y.held,
        x => any(x.event.is('reserve'), x.event.is('claim'))),
      occupancy.stepLaw('no duplicate before or after transport', (_, y) => y.reuse.not(),
        x => all(x.event.is('plan'), any(x.held, x.spent))),
      occupancy.stepLaw('free route remains usable', (_, y) => y.reuse,
        x => all(x.event.is('plan'), x.held.not(), x.spent.not())),
      occupancy.stepLaw('transfer without a gap', (_, y) => all(y.spent, y.held.not()),
        x => all(x.held, x.event.is('send'))),
      occupancy.stepLaw('cancel only releases the hold', (x, y) => all(y.held.not(), y.spent.iff(x.spent)),
        x => any(x.event.is('cancel'), x.event.is('retire'))),
      occupancy.stepLaw('clear on input change', (_, y) => all(y.held.not(), y.spent.not()), x => x.event.is('reset')),
    ], ['reserve','plan','cancel','plan','claim','plan','send','retire','plan','reset','plan'].map(event => ({event})), broken);

    // Both ready jobs have the same priority. The sibling is already a root
    // of the graph, but the child may appear earlier in the user's request.
    const order = rule('ready-order-' + broken).inputs({ verified:bool, childFirst:bool })
      .state({ child:bool.from(false) }).step(x => ({ child:all(x.verified, broken ? no : x.childFirst) }));
    await check(order, [
      order.stepLaw('earlier ready child wins', (_, y) => y.child, x => all(x.verified, x.childFirst)),
      order.stepLaw('never reorder a sibling or skip a prerequisite', (_, y) => y.child.not(),
        x => any(x.verified.not(), x.childFirst.not())),
    ], [{verified:false,childFirst:true},{verified:true,childFirst:true},{verified:true,childFirst:false}], broken);

    const seat = rule('seat-shape-' + broken).inputs({ exact:bool, parentsReady:bool })
      .state({ reserve:bool.from(false) })
      .step(x => ({ reserve:all(x.parentsReady, broken ? yes : x.exact) }));
    await check(seat, [
      seat.stepLaw('invalid seat or pending parent cannot reserve', (_, y) => y.reserve.not(),
        x => any(x.exact.not(), x.parentsReady.not())),
      seat.stepLaw('admit a valid shape and verified parents', (_, y) => y.reserve,
        x => all(x.exact, x.parentsReady)),
    ], [{exact:true,parentsReady:false},{exact:false,parentsReady:true},{exact:true,parentsReady:true}], broken);

    // Only host-owned escalation eligibility may change during this handoff.
    for (const defect of ['reject-older', 'ignore-accounting']) {
      const delivery = rule(defect + '-' + broken).inputs({ body:bool, accounting:bool, superseded:bool })
        .state({ covered:bool.from(false), escalate:bool.from(false) })
        .step(x => {
          const covered = all(x.body, broken && defect === 'ignore-accounting' ? yes : x.accounting,
            broken && defect === 'reject-older' ? x.superseded.not() : yes);
          return { covered, escalate:all(covered, x.superseded.not()) };
        });
      await check(delivery, [
        delivery.stepLaw('unchanged evidence remains usable', (_, y) => y.covered, x => all(x.body, x.accounting)),
        delivery.stepLaw('changed evidence cannot qualify', (_, y) => y.covered.not(),
          x => any(x.body.not(), x.accounting.not())),
        delivery.stepLaw('only the latest valid result can escalate', (x, y) =>
          y.escalate.iff(all(x.body, x.accounting, x.superseded.not()))),
      ], [[true,true,false],[true,true,true],[true,false,false],[false,true,false]]
        .map(([body,accounting,superseded]) => ({body,accounting,superseded})), broken);
    }
  }
});

test('GDP: display metadata allowlist, delivery-echo retention, pre-spend negotiation and brief-bound prerequisites', {
  tags: ['gdp-hardening'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const { rule, bool, oneOf, all, any, yes, no } = gdp;
  const check = checker(t, 'hardening', 'Lookup display metadata, retryable delivery-echo buffer, pre-spend protocol negotiation and canonical brief binding');
  for (const broken of [false, true]) {
    // 1. /intent-improve lookup allows exact program + valid payloads + valid display, rejects bad display or extra keys.
    const lookup = rule('display-lookup-' + broken)
      .inputs({ exactProgram: bool, validPayloads: bool, noExtraKeys: bool, validDisplay: bool })
      .state({ allowed: bool.from(false) })
      .step(x => ({
        allowed: all(x.exactProgram, x.validPayloads, x.noExtraKeys, broken ? yes : x.validDisplay),
      }));
    await check(lookup, [
      lookup.stepLaw('refuse bad program, payloads, extra keys or display', (_, y) => y.allowed.not(),
        x => any(x.exactProgram.not(), x.validPayloads.not(), x.noExtraKeys.not(), x.validDisplay.not())),
      lookup.stepLaw('allow exact read lookup with valid display', (_, y) => y.allowed,
        x => all(x.exactProgram, x.validPayloads, x.noExtraKeys, x.validDisplay)),
    ], [
      { exactProgram: true, validPayloads: true, noExtraKeys: true, validDisplay: true },
      { exactProgram: true, validPayloads: true, noExtraKeys: true, validDisplay: false },
      { exactProgram: true, validPayloads: true, noExtraKeys: false, validDisplay: true },
      { exactProgram: false, validPayloads: true, noExtraKeys: true, validDisplay: true },
    ], broken);

    // 2. Delivery-echo buffer retains un-echoed IDs across failed intent.workers and never drops a concurrently confirmed ID.
    const echo = rule('echo-buffer-' + broken)
      .inputs({ event: oneOf('confirmFirst', 'echoFail', 'confirmSecond', 'echoFirstOk', 'echoSecondOk') })
      .state({ firstPending: bool.from(false), secondPending: bool.from(false) })
      .step(x => ({
        firstPending: any(
          x.event.is('confirmFirst'),
          all(x.firstPending, x.event.is('echoFirstOk').not(), broken ? x.event.is('echoFail').not() : yes),
        ),
        secondPending: any(
          x.event.is('confirmSecond'),
          all(x.secondPending, x.event.is('echoSecondOk').not()),
        ),
      }));
    await check(echo, [
      echo.stepLaw('failed echo retains pending delivery ID', (x, y) => y.firstPending.iff(x.firstPending),
        x => x.event.is('echoFail')),
      echo.stepLaw('successful echo removes only the sent ID', (x, y) => all(y.firstPending.not(), y.secondPending.iff(x.secondPending)),
        x => x.event.is('echoFirstOk')),
      echo.stepLaw('confirming adds to pending buffer', (_, y) => y.firstPending,
        x => x.event.is('confirmFirst')),
    ], ['confirmFirst', 'echoFail', 'confirmSecond', 'echoFirstOk', 'echoSecondOk'].map(event => ({ event })), broken);

    // 3. Bridged host refuses spend/reservation before deliveryProtocol v2 negotiation.
    const negotiate = rule('negotiate-pre-spend-' + broken)
      .inputs({ bridged: bool, negotiated: bool, readOnly: bool })
      .state({ spent: bool.from(false) })
      .step(x => ({
        spent: all(x.readOnly.not(), any(x.bridged.not(), broken ? yes : x.negotiated)),
      }));
    await check(negotiate, [
      negotiate.stepLaw('un-negotiated bridged caller cannot spend', (_, y) => y.spent.not(),
        x => all(x.bridged, x.negotiated.not())),
      negotiate.stepLaw('negotiated bridged caller may spend', (_, y) => y.spent,
        x => all(x.readOnly.not(), x.bridged, x.negotiated)),
      negotiate.stepLaw('read-only discovery never spends', (_, y) => y.spent.not(),
        x => x.readOnly),
    ], [
      { bridged: true, negotiated: false, readOnly: true },
      { bridged: true, negotiated: false, readOnly: false },
      { bridged: true, negotiated: true, readOnly: false },
      { bridged: false, negotiated: false, readOnly: false },
    ], broken);

    // 4. Parent prerequisite admission requires canonical briefHash match alongside confirmed live run.
    const brief = rule('brief-bound-prerequisite-' + broken)
      .inputs({ runConfirmed: bool, scopeMatch: bool, briefMatch: bool })
      .state({ admitted: bool.from(false) })
      .step(x => ({
        admitted: all(x.runConfirmed, x.scopeMatch, broken ? yes : x.briefMatch),
      }));
    await check(brief, [
      brief.stepLaw('mismatched or missing briefHash blocks dependent spend', (_, y) => y.admitted.not(),
        x => any(x.runConfirmed.not(), x.scopeMatch.not(), x.briefMatch.not())),
      brief.stepLaw('confirmed run with matching scope and briefHash admits child', (_, y) => y.admitted,
        x => all(x.runConfirmed, x.scopeMatch, x.briefMatch)),
    ], [
      { runConfirmed: true, scopeMatch: true, briefMatch: true },
      { runConfirmed: true, scopeMatch: true, briefMatch: false },
      { runConfirmed: false, scopeMatch: true, briefMatch: true },
      { runConfirmed: true, scopeMatch: false, briefMatch: true },
    ], broken);
  }
});

test('GDP: complete parent, current reports, open Council seats, durable limits and trusted strengths', {
  tags: ['gdp-review-676'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const { rule, bool, nat, oneOf, all, any, when, min } = gdp;
  const check = checker(t, 'review-contract',
    'Require explicit completion, preserve verified data only, and count live capacity without trusting request hints');
  for (const broken of [false, true]) {
    const parent = rule('parent-pages-' + broken).inputs({
      cursor: oneOf('missing', 'zero', 'end'), covered: bool, live: bool,
    }).state({ reserve: bool.from(false) }).step(x => ({
      reserve: all(x.covered, x.live, broken ? x.cursor.is('zero').not() : x.cursor.is('end')),
    }));
    await check(parent, [
      parent.stepLaw('wait for an explicit end', (_, y) => y.reserve.not(), x => x.cursor.is('end').not()),
      parent.stepLaw('require the live join', (_, y) => y.reserve.not(), x => any(x.covered.not(), x.live.not())),
      parent.stepLaw('complete parent permits work', (_, y) => y.reserve, x => all(x.cursor.is('end'), x.covered, x.live)),
    ], ['zero', 'missing', 'end'].map(cursor => ({ cursor, covered: true, live: true }))
      .concat({ cursor: 'end', covered: true, live: false }, { cursor: 'end', covered: false, live: true }), broken);

    // A result copied before withdrawal is still in the guest. A subsequent
    // successful lookup is required at the join, even if the call succeeded.
    const batch = rule('batch-visibility-' + broken).inputs({
      event: oneOf('copy', 'join', 'reset'), selected: bool, current: bool, checked: bool,
    }).state({ cached: bool.from(false), expose: bool.from(false) }).step(x => ({
      cached: any(x.event.is('copy'), all(x.cached, x.event.is('reset').not())),
      expose: all(x.event.is('join'), x.cached, broken ? gdp.yes : all(x.selected, x.current, x.checked)),
    }));
    await check(batch, [
      batch.stepLaw('no stale accounting or body', (_, y) => y.expose.not(),
        x => any(x.selected.not(), x.current.not(), x.checked.not(), x.cached.not(), x.event.is('join').not())),
      batch.stepLaw('preserve current siblings', (_, y) => y.expose,
        x => all(x.event.is('join'), x.cached, x.selected, x.current, x.checked)),
    ], ['copy', 'join', 'join', 'join', 'join', 'reset', 'join'].map((event, i) =>
      ({ event, selected: i !== 2, current: i !== 3, checked: i !== 4 })), broken);

    const diagnostic = rule('diagnostic-copy-' + broken).inputs({
      statusMatches: bool, bodyMatches: bool, usageMatches: bool, sameRoot: bool,
    }).state({ keep: bool.from(false) }).step(x => ({
      keep: all(x.statusMatches, x.sameRoot, broken ? gdp.yes : all(x.bodyMatches, x.usageMatches)),
    }));
    await check(diagnostic, [
      diagnostic.stepLaw('reject a changed question or block', (_, y) => y.keep.not(),
        x => any(x.statusMatches.not(), x.bodyMatches.not(), x.usageMatches.not(), x.sameRoot.not())),
      diagnostic.stepLaw('retain the intact diagnostic', (_, y) => y.keep,
        x => all(x.statusMatches, x.bodyMatches, x.usageMatches, x.sameRoot)),
    ], [0, 1, 2, 3, 4].map(i => ({ statusMatches: i !== 1, bodyMatches: i !== 2, usageMatches: i !== 3, sameRoot: i !== 4 })), broken);

    // future counts seats in unopened rounds. Free slots in an already
    // charged round vanish on first finish, independently of future capacity.
    const council = rule('council-open-' + broken).inputs({
      chargedOpen: bool, free: nat, future: nat, need: nat,
    }).state({ fit: bool.from(false) }).step(x => ({
      fit: x.need.atMost(x.future.plus(when(broken ? all(x.chargedOpen, x.future.eq(0)) : x.chargedOpen, x.free, 0))),
    }));
    await check(council, [
      council.stepLaw('closed rounds add no seats', (x, y) => y.fit.iff(x.need.atMost(x.future)), x => x.chargedOpen.not()),
      council.stepLaw('use open seats once', (x, y) => y.fit.iff(x.need.atMost(x.future.plus(x.free))), x => x.chargedOpen),
    ], [[true,1,2,3],[false,1,2,3],[true,1,2,4],[true,1,0,1],[false,2,0,1]]
      .map(([chargedOpen,free,future,need]) => ({ chargedOpen, free, future, need })), broken);

    const summary = rule('worker-allowance-' + broken).inputs({
      task: nat, model: nat, allowance: nat, free: bool,
    }).state({ start: bool.from(false) }).step(x => ({
      start: all(x.free, x.task.gt(0), x.model.gt(0), (broken ? x.task : min(x.task, x.model)).atMost(x.allowance)),
    }));
    await check(summary, [
      summary.stepLaw('no temporary discount', (_, y) => y.start.not(),
        x => any(x.free.not(), x.task.eq(0), x.model.eq(0), all(x.task.gt(x.allowance), x.model.gt(x.allowance)))),
      summary.stepLaw('either durable limit suffices', (_, y) => y.start,
        x => all(x.free, x.task.gt(0), x.model.gt(0), any(x.task.atMost(x.allowance), x.model.atMost(x.allowance)))),
    ], [[15,1,1,true],[1,15,1,true],[15,15,1,true],[1,1,1,false],[0,1,1,true],[1,0,1,true]]
      .map(([task,model,allowance,free]) => ({ task, model, allowance, free })), broken);

    const capability = rule('trusted-strength-' + broken).inputs({
      allowed: bool, sameProfile: bool, sameRevision: bool, listed: bool, hint: bool,
    }).state({ eligible: bool.from(false) }).step(x => ({
      eligible: all(x.allowed, x.sameProfile, x.sameRevision, broken ? any(x.listed, x.hint) : x.listed),
    }));
    await check(capability, [
      capability.stepLaw('hints never qualify a route', (_, y) => y.eligible.not(),
        x => any(x.allowed.not(), x.sameProfile.not(), x.sameRevision.not(), x.listed.not())),
      capability.stepLaw('saved strength works without a hint', (_, y) => y.eligible,
        x => all(x.allowed, x.sameProfile, x.sameRevision, x.listed)),
    ], [0,1,2,3,4].map(i => ({ allowed:i!==1, sameProfile:i!==2, sameRevision:i!==3, listed:i!==4, hint:i===4 })), broken);
  }
});

test('GDP: recovery before confirmation, complete mixed parents and protected escalation sources', {
  tags: ['gdp-review-677'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const { rule, bool, oneOf, all, any, yes, when } = gdp;
  const check = checker(t, 'review-677', 'Bind recovery to the approved brief, finish parent pages and retain required escalation evidence');
  for (const broken of [false, true]) {
    // One pending answer and one older citation on the same model. The
    // faulty guest checks the brief only when returning the page, after echo.
    const recovery = rule('recovery-brief-' + broken).inputs({
      current: bool, checkpointMatches: bool, receiptMatches: bool, echoed: bool,
    }).state({ pending: bool.from(true), priorEligible: bool.from(true), returned: bool.from(false) })
      .step(x => {
        const matches = all(x.checkpointMatches, x.receiptMatches);
        const delivered = all(x.current, x.echoed, broken ? yes : matches);
        return { pending: all(x.pending, delivered.not()), priorEligible: all(x.priorEligible, delivered.not()),
          returned: all(delivered, matches) };
      });
    const valid = { current: true, checkpointMatches: true, receiptMatches: true, echoed: true };
    await check(recovery, [
      recovery.stepLaw('no invisible delivery or loss of the earlier citation', (x, y) =>
        all(y.pending.iff(x.pending), y.priorEligible.iff(x.priorEligible), y.returned.not()),
        x => any(x.current.not(), x.checkpointMatches.not(), x.receiptMatches.not(), x.echoed.not())),
      recovery.stepLaw('successful recovery delivers the body and replaces the earlier citation', (_, y) =>
        all(y.returned, y.pending.not(), y.priorEligible.not()),
        x => all(x.current, x.checkpointMatches, x.receiptMatches, x.echoed)),
      recovery.stepLaw('a later retry cannot reopen delivery', (_, y) => y.pending.not(), x => x.pending.not()),
    ], [{ ...valid, echoed: false }, { ...valid, checkpointMatches: false, receiptMatches: false },
      { ...valid, checkpointMatches: false }, { ...valid, receiptMatches: false }, valid, valid, { ...valid, current: false }], broken);

    // Completion is an inline report or an explicit acknowledgement for
    // the original run and brief. A fresh proposal alone supplies neither.
    const parent = rule('mixed-parent-' + broken).inputs({
      mixed: bool, live: bool, sameRunAndBrief: bool, completion: oneOf('missing', 'unread', 'inline', 'acknowledged'),
    }).state({ reserve: bool.from(false) }).step(x => {
      const complete = any(x.completion.is('inline'), x.completion.is('acknowledged'));
      return { reserve: all(x.live, x.sameRunAndBrief, broken ? any(x.mixed, complete) : complete) };
    });
    await check(parent, [
      parent.stepLaw('both paths wait for the last page', (_, y) => y.reserve.not(),
        x => any(x.completion.is('missing'), x.completion.is('unread'))),
      parent.stepLaw('an acknowledgement cannot revive or replace a parent', (_, y) => y.reserve.not(),
        x => any(x.live.not(), x.sameRunAndBrief.not())),
      parent.stepLaw('a complete current parent permits a child', (_, y) => y.reserve,
        x => all(x.live, x.sameRunAndBrief, any(x.completion.is('inline'), x.completion.is('acknowledged')))),
    ], [false, true].flatMap(mixed => [
      ...['unread', 'missing', 'inline', 'acknowledged'].map(completion => ({ mixed, live: true, sameRunAndBrief: true, completion })),
      { mixed, live: false, sameRunAndBrief: true, completion: 'acknowledged' },
      { mixed, live: true, sameRunAndBrief: false, completion: 'acknowledged' },
    ]), broken);

    // One required Council seat must join the final round. A is preferred,
    // but another delivery on A would supersede the only escalation source.
    const council = rule('council-source-' + broken).inputs({ open: bool, needsA: bool, spareC: bool })
      .state({ chooseA: bool.from(false), chooseC: bool.from(false), attempts: 0 }).step(x => {
        const safeA = broken ? yes : x.needsA.not();
        const chooseA = all(x.open, safeA), chooseC = all(x.open, safeA.not(), x.spareC);
        return { chooseA, chooseC, attempts: x.attempts.plus(when(any(chooseA, chooseC), 1, 0)) };
      });
    await check(council, [
      council.stepLaw('join on C and preserve the only source', (x, y) =>
        all(y.chooseA.not(), y.chooseC, y.attempts.eq(x.attempts.plus(1))), x => all(x.open, x.needsA, x.spareC)),
      council.stepLaw('hold without spending if no safe seat fits', (x, y) =>
        all(y.chooseA.not(), y.chooseC.not(), y.attempts.eq(x.attempts)), x => any(x.open.not(), all(x.needsA, x.spareC.not()))),
      council.stepLaw('retain ordinary priority when A is safe', (x, y) =>
        all(y.chooseA, y.chooseC.not(), y.attempts.eq(x.attempts.plus(1))), x => all(x.open, x.needsA.not())),
    ], [[false, true, true], [true, true, true], [true, true, false], [true, false, true]]
      .map(([open, needsA, spareC]) => ({ open, needsA, spareC })), broken);
  }
});

test('GDP: settled pages, escalation evidence, safe rematching and complete inputs', {
  tags: ['gdp-remediation'], skip: gdp ? false : 'HOLD: local GDP-wired required',
}, async t => {
  const { rule, bool, oneOf, nat, all, any, yes, no } = gdp;
  const check = checker(t, 'review-repairs', 'Preserve current evidence and make safe progress under the original constraints');
  // Start with an already confirmed, settled compact receipt. Each input is
  // relative to this one run, after the host validates the current handoff.
  for (const fault of ['settled', 'foreign', 'early', null]) {
    const r = rule('settled-page-' + fault).inputs({ event: oneOf('compact','inline','full','show','end','visible') })
      .state({ pending: bool.from(true), local: bool.from(false), offered: bool.from(false) }).step(x => {
        const owned = any(x.local, x.event.is('compact'), x.event.is('inline'), x.event.is('full'));
        const offer = all(fault === 'foreign' ? yes : owned, any(x.event.is('inline'), x.event.is('show')));
        const release = all(fault === 'settled' ? no : yes, fault === 'early' ? offer : all(x.offered, x.event.is('visible')));
        return { local: all(owned, x.event.is('end').not()), offered: all(any(x.offered, offer), x.event.is('end').not()),
          pending: all(x.pending, x.event.is('full').not(), release.not()) };
      });
    await check(r, [
      r.stepLaw('root teardown discards presentation rights', (_, y) => all(y.local.not(), y.offered.not()), x => x.event.is('end')),
      r.stepLaw('unrelated roots cannot offer a page', (_, y) => y.offered.not(), x =>
        all(x.event.is('show'), x.local.not(), x.offered.not())),
      r.stepLaw('a confirmed current page releases the run', (_, y) => y.pending.not(), x =>
        any(x.event.is('full'), all(x.event.is('visible'), x.offered))),
      r.stepLaw('an offer alone or a lost report releases nothing', (x, y) => x.pending.iff(y.pending), x =>
        all(x.event.is('full').not(), all(x.event.is('visible'), x.offered).not())),
      r.stepLaw('later echoes cannot reopen a presented run', (_, y) => y.pending.not(), x => x.pending.not()),
    ], ['compact','end','show','compact','show','end','inline','visible','full','compact'].map(event => ({ event })), !!fault);
  }
  for (const broken of [false, true]) {
    // Two required cross-eligible jobs cite B and C. Both cheaper routes are
    // protected. D, when compatible, has one slot; no Council jobs here.
    const r = rule('safe-wave-' + broken).inputs({ allowance: nat, free: nat, forB: bool, forC: bool, cheaperCross: bool })
      .state({ startB: bool.from(false), startC: bool.from(false) }).step(x => {
        const fit = all(x.allowance.atLeast(2), x.free.atLeast(1), broken ? x.cheaperCross.not() : yes);
        return { startB: all(fit, x.forB), startC: all(fit, x.forB.not(), x.forC) };
      });
    await check(r, [
      r.stepLaw('start a safe job if the whole group fits', (_, y) => any(y.startB, y.startC), x =>
        all(x.allowance.atLeast(2), x.free.atLeast(1), any(x.forB, x.forC))),
      r.stepLaw('no starts without capacity', (_, y) => all(y.startB.not(), y.startC.not()), x =>
        any(x.allowance.lt(2), x.free.eq(0))),
      r.stepLaw('only one compatible job', (x, y) => all(y.startB.implies(x.forB), y.startC.implies(x.forC),
        all(y.startB, y.startC).not())),
    ], [[2,2,true,true,true],[2,1,false,true,true],[1,2,true,true,false],[2,0,true,true,false],[2,1,false,false,true]]
      .map(([allowance,free,forB,forC,cheaperCross]) => ({ allowance,free,forB,forC,cheaperCross })), broken);
  }
  // Three distinct destinations B, C, D. A, B, C are still cited, so only
  // D can start. Spending D on A strands the B↔C cycle. The two legal chains
  // are B→D, C→B, A→C and C→D, B→C, A→B. The planner test checks all orders.
  for (const broken of [false,true]) {
    const r = rule('safe-suffix-' + broken).inputs({ab:bool, ac:bool, ad:bool, bc:bool, bd:bool, cb:bool, cd:bool})
      .state({a:bool.from(false), b:bool.from(false), c:bool.from(false)}).step(x => {
        const a = broken ? all(x.ad,x.bc,x.cb) : no;
        const b = all(a.not(),x.bd,x.cb,x.ac);
        return {a,b,c:all(a.not(),b.not(),x.cd,x.bc,x.ab)};
      });
    await check(r, [
      r.stepLaw('leave a complete suffix', (x,y) => all(y.a.not(),y.b.implies(all(x.bd,x.cb,x.ac)),
        y.c.implies(all(x.cd,x.bc,x.ab)),all(y.b,y.c).not())),
      r.stepLaw('start a feasible chain', (_,y) => any(y.b,y.c), x => any(all(x.bd,x.cb,x.ac),all(x.cd,x.bc,x.ab))),
    ], [[false,true,true,true,true,true,false],[true,false,false,true,false,false,true],[false,false,true,true,false,true,false]]
      .map(([ab,ac,ad,bc,bd,cb,cd]) => ({ab,ac,ad,bc,bd,cb,cd})), broken);
  }
  // Independent witness for each missing condition, plus the positive path.
  for (const [decision, keys] of Object.entries({
    escalate: ['current','confirmed','presented','latest','differentModel'],
    preflight: ['lossless','consumerCoverage','validProofs'],
    consume: ['samePlan','sameProject','visible','wellFormed','observed'],
    release: ['summary','historical','current','groups'],
  })) {
    const fields = Object.fromEntries(keys.map(k => [k, bool]));
    const trace = [null, ...keys].map(missing => Object.fromEntries(keys.map(k => [k, k !== missing])));
    for (const omit of [null, ...keys]) {
      const r = rule(`${decision}-${omit}`).inputs(fields).state({ allow: bool.from(false) })
        .step(x => ({ allow: all(...keys.filter(k => k !== omit).map(k => x[k])) }));
      await check(r, [r.stepLaw('accept exactly complete evidence', (x, y) => y.allow.iff(all(...keys.map(k => x[k]))))], trace, !!omit);
    }
  }
});
