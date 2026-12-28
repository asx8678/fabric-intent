import test from 'node:test';
import assert from 'node:assert/strict';
import { matchModels } from '../skills/fabric-intent/pi/model-matching.mjs';
import { planCapacity } from '../skills/fabric-intent/pi/worker-batches.mjs';
import { requestBudget } from '../skills/fabric-intent/pi/worker-policy.mjs';
import { planWorkflow } from '../skills/fabric-intent/pi/workflow-planner.mjs';
import { workflowGraph } from '../skills/fabric-intent/pi/workflow-graph.mjs';

const scope = { grant:'g', inputId:'i', task:'t', revision:'r', boundary:'b' };
const make = (id, extra = {}) => ({ id, thinking:'high', ...extra });
const route = (model, efforts = ['high']) => ({ model:'demo/'+model, activation:'auto', roles:['secondOpinion'], efforts,
  maxTokens:256, contextWindow:8192, remaining:null, tier:'standard' });
const routes = [route('a',['off','high']), route('b'), route('c'), route('d')];
const live = { ...scope, enabled:true, roleProfile:'mock', routes, workers:[], requestBudget:{ remaining:10 },
  reviewAuthorization:{ maxParallel:4, maxCouncilRounds:2, councilRoundsUsed:0 },
  capacity:{ freeSlots:2, remaining:10, models:routes.map(r=>({model:r.model,remaining:10})) } };
const plan = (jobs, args={}, snapshot={}, escalation) => planWorkflow({ ...scope, jobs, allowance:10, ...args }, { ...live, ...snapshot }, escalation);
const permutations = xs => xs.length ? xs.flatMap(n => permutations(xs.filter(i => i !== n)).map(ys => [n, ...ys])) : [[]];

test('optional capacity and pinned plan are independent of dependency list order', {tags:['planner-stable']}, () => {
  const choose = dependsOn => plan([make('child',{dependsOn}),make('early'),make('late')]
    .map(j => ({...j,required:false})),{allowance:1});
  const a = choose(['late','early']), b = choose(['early','late']);
  assert.deepEqual(a,b);
  assert.deepEqual(a.next,['early']);
});

test('ready ties follow input order after binding a later parent, including the last optional attempt', {tags:['planner-ready-order']}, () => {
  const row={...scope,worker:'parent',operation:'parent',role:'secondOpinion',run:'done',
    status:'READY_FOR_REVIEW',model:'demo/a',thinking:'high'};
  const choose = (child,sibling,run='done') => plan([
    make('child',{dependsOn:['parent'],required:child}),make('sibling',{required:sibling}),make('parent',{run}),
  ],{allowance:child && sibling ? 2 : 1,maxParallel:1},{workers:[row]});
  for (const required of [true,false]) {
    const p=choose(required,required);
    assert.deepEqual(p.next,['child']);
    assert.equal(p.assignments.find(r=>r.id==='child').requires[0].run,'done');
    assert.equal(p.assignments.find(r=>r.id==='sibling').state,required?'ready':'skipped');
    assert.deepEqual(choose(required,required,'stale').next,['sibling']);
  }
  assert.deepEqual(choose(false,true).next,['sibling']);
});

test('checkpoint priority matches legal permutations for every four-job graph', { tags: ['planner-ready-order'] }, () => {
  const ids = ['a', 'b', 'c', 'd'];
  const edges = ids.flatMap(child => ids.filter(id => id !== child).map(parent => [parent, child]));
  const orders = permutations(ids);
  let graphs = 0, checkpoints = 0;
  for (let mask = 0; mask < 2 ** edges.length; mask++) {
    const deps = edges.filter((_, i) => mask & (1 << i));
    const jobs = ids.map(id => make(id, { dependsOn: deps.filter(([, child]) => child === id).map(([parent]) => parent) }));
    const legal = orders.filter(order => deps.every(([a, b]) => order.indexOf(a) < order.indexOf(b)));
    if (!legal.length) {
      assert.throws(() => workflowGraph(jobs), /cyclic/);
      continue;
    }
    graphs++;
    const graph = workflowGraph(jobs);
    // Any prefix of a legal ordering can already be complete. The first
    // legal suffix in input order must win regardless of that prefix's order.
    for (let subset = 0; subset < 2 ** ids.length; subset++) {
      const done = new Set(ids.filter((_, i) => subset & (1 << i)));
      const suffixes = legal.filter(order => order.slice(0, done.size).every(id => done.has(id)))
        .map(order => order.slice(done.size).join(''));
      if (!suffixes.length) continue;
      const actual = graph.remaining(done).map(job => job.id).join('');
      assert.equal(actual, suffixes.sort()[0], `edges ${mask}, completed ${[...done]}`);
      checkpoints++;
    }
  }
  assert.deepEqual([graphs, checkpoints], [543, 3550]);
});

test('first finish closes Council membership even when the first seat was unsent', {tags:['planner-rounds']}, () => {
  const b = requestBudget([], undefined, {maxParallel:3,maxRequestsPerTask:5,maxCouncilRounds:2});
  const denied = b.claim('council'), overlap = b.claim('council');
  assert.equal(denied, overlap);
  assert.equal(b.chargedCouncilRoundOpen, false);
  b.finish(denied);
  assert.equal(b.rounds,0);
  const later = b.claim('council');
  assert.notEqual(overlap,later);
  assert(b.consume('a',null,overlap));
  assert.equal(b.chargedCouncilRoundOpen, false);
  b.finish(overlap);
  assert.equal(b.claim('council'),later);
  assert(b.consume('b',null,later));
  assert.equal(b.rounds,2);
  assert.equal(b.chargedCouncilRoundOpen, true);
  b.newTask();
  assert.equal(b.chargedCouncilRoundOpen, false);
});

test('a charged Council round contributes only its free slots until the first finish', {tags:['planner-open-round']}, () => {
  const jobs = Array.from({length: 9}, (_, i) => make('seat' + i, {role: 'council'}));
  const routes = [{...route('a'), roles:['council'], maxRequests:null}];
  for (let width = 2; width <= 4; width++) for (let claimed = 1; claimed < width; claimed++) {
    const policy = {maxParallel:width, maxRequestsPerTask:15, maxCouncilRounds:2};
    const budget = requestBudget([], null, policy), pool = new Map();
    const snapshot = held => ({routes, requestBudget:budget.snapshot(),
      reviewAuthorization:{...policy, councilRoundsUsed:budget.rounds},
      capacity:planCapacity(new Map(), {budget, pool}, routes, held)});
    for (let i = 0; i < claimed; i++) pool.set(i, {active:true, seat:budget.claim('council')});
    const unsent = snapshot(0);
    assert.equal(unsent.capacity.chargedCouncilRoundOpen, false);
    assert.equal(plan(jobs.slice(0, 2 * width + 1), {}, unsent).status, 'HOLD');
    for (const {seat} of pool.values()) assert(budget.consume('demo/a', null, seat));
    assert.equal(budget.rounds, 1);
    for (let held = 0; held <= width - claimed; held++) {
      const open = snapshot(held);
      assert.equal(open.capacity.chargedCouncilRoundOpen, true);
      for (let maxParallel = 1; maxParallel <= width; maxParallel++) for (let n = 1; n <= 2 * width; n++) {
        const result = plan(jobs.slice(0, n), {maxParallel}, open);
        // Take the largest possible prefix, then pack the rest into the one fresh round.
        const prefix = Math.min(width - claimed - held, maxParallel, n);
        const fits = Math.ceil((n - prefix) / maxParallel) <= 1;
        assert.deepEqual(result.next, fits ? jobs.slice(0, prefix).map(j => j.id) : []);
        assert.equal(result.status, !fits ? 'HOLD' : prefix ? 'READY' : 'BUSY');
      }
    }
    budget.finish(pool.get(0).seat);
    pool.delete(0);
    const closed = snapshot(0);
    assert.equal(closed.capacity.chargedCouncilRoundOpen, false);
    assert.equal(plan(jobs.slice(0, width + 1), {}, closed).status, 'HOLD');
  }
});

test('mixed waves join a charged round first only when required seats would be lost', {tags:['planner-open-round']}, () => {
  const jobs = [make('routine'), ...['b','c','d'].map(id => make(id, {role:'council'}))];
  const open = { routes:[{...route('a'), roles:['council','secondOpinion']}],
    capacity:{...live.capacity, freeSlots:1, chargedCouncilRoundOpen:true},
    reviewAuthorization:{...live.reviewAuthorization, maxParallel:2, councilRoundsUsed:1} };
  const start = jobs => plan(jobs, {allowance:4}, open).next;
  assert.deepEqual(start(jobs), ['b']);
  assert.deepEqual(start(jobs.slice(0, 3)), ['routine']);
  assert.deepEqual(start(jobs.map(j => j.id === 'd' ? {...j, required:false} : j)), ['routine']);
  const closed = {...open, capacity:{...open.capacity, freeSlots:2, chargedCouncilRoundOpen:false}};
  assert.equal(plan(jobs, {allowance:4}, closed).status, 'HOLD');
  assert.equal(plan(jobs.filter(j => j.id !== 'b'), {allowance:3}, closed).status, 'READY');
});

test('Council protects the cited model only while a required escalation needs it', {tags:['planner-escalation-source']}, () => {
  const [a,b,c] = routes.map(r => r.model);
  const prior = {worker:'prior', run:'answer', model:a};
  const open = {workers:[prior, {worker:'other', run:'newer', model:c}],
    routes:[{...routes[0], roles:['council','secondOpinion'], tier:'local', preferences:{strengths:['debugging']}},
      {...routes[1], activation:'escalation'}, {...routes[2], roles:['council'], tier:'premium', remaining:1}],
    capacity:{...live.capacity, chargedCouncilRoundOpen:true},
    reviewAuthorization:{...live.reviewAuthorization, maxParallel:2, councilRoundsUsed:2}};
  const escalate = make('escalate', {escalateFrom:prior.run, models:[b]});
  const seat = make('seat', {role:'council', models:[a,c]});
  const choose = (jobs, snapshot = open) => plan(jobs, {}, snapshot, () => true);
  for (const jobs of [[seat,escalate], [escalate,seat]]) {
    const result = choose(jobs);
    assert.deepEqual(result.next, ['seat']);
    assert.equal(result.assignments.find(r => r.id === 'seat').model, c);
  }
  const pinned = {...seat,models:[a]};
  for (const jobs of [[pinned,escalate], [seat,{...seat,id:'second'},escalate],
    [{...seat,capability:'debugging'},escalate]]) {
    const conflict = choose(jobs);
    assert.equal(conflict.status, 'HOLD');
    assert.deepEqual(conflict.next, []);
  }
  const optional = choose([seat,escalate,{...seat,id:'extra',required:false}]);
  assert.deepEqual(optional.next, ['seat']);
  assert.equal(optional.assignments[2].state, 'skipped');
  assert.equal(choose([seat,{...escalate,required:false}]).assignments[0].model, a);
  assert.equal(choose([seat,{...escalate,escalateFrom:'newer'}]).assignments[0].model, a);
  const spare = {...open,reviewAuthorization:{...open.reviewAuthorization,councilRoundsUsed:1}};
  assert.deepEqual(choose([pinned,escalate],spare).next, ['escalate']);
  // One safe seat now leaves both pinned seats for the fresh round after escalation.
  const split = choose([pinned,{...pinned,id:'second'},{...seat,id:'third'},escalate],spare);
  assert.deepEqual(split.next, ['third']);
  assert.deepEqual(split.assignments.map(r => r.model), [a,a,c,b]);
});

test('rematch a complete escalation group when cheaper assignments protect each other', { tags: ['planner-safe-wave'] }, () => {
  const [,b,c,d] = routes.map(r => r.model);
  const workers = [{ model:b, run:'from-b' }, { model:c, run:'from-c' }];
  const escalations = routes.slice(1).map(r => ({...r, activation:'escalation', tier:r.model === d ? 'premium' : 'standard'}));
  const snapshot = { workers, routes:escalations };
  const eligible = (job, route) => workers.find(w => w.run === job.escalateFrom).model !== route.model;
  const jobs = workers.map(w => make('ask-'+w.run, {escalateFrom:w.run}));
  const choose = (group, changes={}, limits={}) => plan(group, {distinctModels:true, ...limits}, {...snapshot,...changes}, eligible);
  for (const group of permutations(jobs)) {
    const result = choose(group);
    assert.equal(result.status, 'READY');
    assert.deepEqual(result.next, [group[0].id]);
    assert.equal(result.assignments[0].model, d);
    assert.equal(result.assignments[1].model, workers.find(w => w.run === group[0].escalateFrom).model);
    const pinned = [{...group[0],models:[b,c]},group[1]];
    assert.deepEqual(choose(pinned).next, [group[1].id]);
    assert.deepEqual(choose(group, {routes:escalations.slice(0,2)}).next, []);
    assert.equal(choose(group, {capacity:{...live.capacity,freeSlots:0}}).status, 'BUSY');
    assert.equal(choose(group, {}, {allowance:1}).status, 'HOLD');
    const optional = make('extra',{required:false,models:[d],escalateFrom:group[0].escalateFrom});
    assert.deepEqual(choose([...group,optional]).next, [group[0].id], 'no optional seat may consume the only safe route');
  }
});

test('an uncharged Council claim cannot borrow a closed round charged by a late send', {tags:['planner-open-round']}, () => {
  const budget = requestBudget([], null, {maxParallel:3, maxRequestsPerTask:5, maxCouncilRounds:1});
  const first = budget.claim('council'), sibling = budget.claim('council');
  budget.finish(first);
  const later = budget.claim('council');
  assert(budget.consume('a', null, sibling));
  assert.equal(budget.chargedCouncilRoundOpen, false);
  assert.throws(() => budget.check('council', new Map()), /round limit/);
  assert.throws(() => budget.consume('b', null, later), /round limit/);
  assert.equal(budget.snapshot().used, 1);
  budget.newTask();
  assert.equal(budget.chargedCouncilRoundOpen, false);
  assert.equal(budget.rounds, 0);
});

test('complete assignment against all ordered distinct 2–4 seat combinations, independent permutation oracle', {tags:['planner-matching']}, () => {
  const numbers=[0,1,2,3];
  const orders=permutations(numbers);
  function cases(choices) {
    let total=0, possible=0;
    function visit(masks) {
      if (masks.length>=2) {
        const fits=order=>masks.every((m,i)=>m & (1<<order[i]));
        const expected=orders.some(fits);
        const chosen=matchModels(masks,routes,(m,r)=>m & (1<<routes.indexOf(r)),{distinctModels:true});
        assert.equal(!!chosen, expected);
        if (chosen) {
          assert.equal(chosen.length,masks.length);
          assert.equal(new Set(chosen).size,masks.length);
          assert(fits(chosen.map(r=>routes.indexOf(r))));
          possible++;
        }
        total++;
      }
      if (masks.length < 4) for (const c of choices) visit([...masks,c]);
    }
    visit([]);
    return [total,possible];
  }
  assert.deepEqual(cases([1,8,15,12,15,12,3]),[2793,1800]);
  assert.deepEqual(cases(Array.from({length:15},(_,i)=>i+1)),[54225,41169]);
});

test('graph, cancellation, optional limits, changing concurrency and checkpoint validation', {tags:['planner-graph']},()=>{
  const first=make('a',{required:false}), child=make('b',{dependsOn:['a'],thinking:'off'}), extra=make('c',{required:false});
  const jobs=[child,first,extra];
  const p=plan(jobs,{distinctModels:true,allowance:2});
  assert.deepEqual(p.next,['a']);
  assert.deepEqual(p.assignments.map(row=>[row.id,row.model,row.state]),[['a','demo/b','ready'],['b','demo/a','waiting'],['c',undefined,'skipped']]);
  assert.equal(first.required,false);
  assert.equal(plan(jobs,{allowance:1}).status,'HOLD');
  assert.deepEqual(plan(jobs,{allowance:1}).next,[]);
  assert.throws(()=>plan(jobs,{inputId:'old'}));
  assert.throws(()=>plan([make('a',{dependsOn:['b']}),child]));
  assert.throws(()=>plan([make('a',{dependsOn:['absent']})]));
  assert.throws(()=>plan([first,first]));
  const row={...scope,worker:'a',operation:'a',role:'secondOpinion',run:'run',status:'READY_FOR_REVIEW',model:'demo/b',thinking:'high'};
  const revised=[{...first,run:row.run},child,make('independent')];
  const ok=plan(revised,{}, {workers:[row]});
  assert.deepEqual(ok.next,['b','independent']);
  assert.equal(ok.assignments[1].requires[0].model,'demo/b');
  assert.deepEqual(plan(revised,{maxParallel:1},{workers:[row]}).next,['b']);
  for (const patch of [{run:'other'},{status:'QUESTION'},{inputId:'new'},{stale:true},{operation:'other'},{revision:'new'},{replyIssue:'truncated'}]) {
    const p=plan(revised,{}, {workers:[{...row,...patch}]});
    assert.deepEqual(p.next,['independent']);assert.equal(p.status,'HOLD');
  }
  assert.deepEqual(plan([{...first,cancelled:true},child,make('free')]).next,['free']);
  assert.equal(plan(jobs,{}, {capacity:{...live.capacity,freeSlots:0}}).status,'BUSY');
});

test('capacity-aware reuse minimizes total tier cost against a full allocation oracle', {tags:['planner-matching']},()=>{
  const triples=xs=>xs.flatMap(a=>xs.flatMap(b=>xs.map(c=>[a,b,c])));
  const all=triples([0,1,2]);
  let checked=0;
  for(const caps of triples([0,1,2])) {
    const candidates=['local','economy','standard'].map((tier,i)=>({...routes[i],tier,remaining:caps[i]}));
    const allowed=all.filter(allocation=>caps.every((n,i)=>allocation.filter(x=>x===i).length<=n));
    for(const masks of triples([1,2,3,4,5,6,7])) {
      const fits=xs=>xs.every((x,i)=>masks[i]&(1<<x));
      const price=xs=>xs.reduce((sum,i)=>sum+i,0);
      const best=Math.min(...allowed.filter(fits).map(price));
      const actual=matchModels(masks,candidates,(mask,r)=>mask&(1<<candidates.indexOf(r)));
      const indices=actual?.map(r=>candidates.indexOf(r));
      if(indices) assert(allowed.some(a=>a.every((x,i)=>indices[i]===x)) && fits(indices));
      assert.equal(indices ? price(indices) : Infinity,best);
      checked++;
    }
  }
  assert.equal(checked,9261);
});

test('fresh capacity counts unspent primary attempts, model holds and busy slots exactly once',()=>{
  let checked=0;
  for(let limit=1;limit<=5;limit++) for(let spent=0;spent<=limit;spent++)
    for(let same=0;same<=limit-spent;same++) for(let other=0;other<=limit-spent-same;other++)
      for(const reserved of [false,true]) for(const cap of [1,3,null]) {
        const budget=requestBudget([],null,{maxParallel:3,maxRequestsPerTask:limit,maxCouncilRounds:1});
        for(let n=0;n<spent;n++) budget.consume('y');
        const grant={budget,pool:new Map([['running',{active:true}]])};
        const pending=new Map(Array.from({length:same+other},(_,i)=>[i,{model:i<same?'x':'y',reserved}]));
        const calls=new Map([['owner',{grant,pending,briefs:new Map()}]]);
        const x={model:'x',roles:['secondOpinion'],maxRequests:cap};
        const result=planCapacity(calls,grant,[x],1);
        const left=limit-spent-same-other;
        assert.equal(result.remaining,left);
        assert.equal(result.models[0].remaining,Math.max(0,Math.min(left,(cap??Infinity)-same)));
        assert.equal(result.freeSlots,1);
        assert.equal(budget.snapshot().used,spent);
        checked++;
      }
  assert.equal(checked,750);
});

test('request hints rank already approved routes, never supply new capabilities or access',{tags:['planner-capability']},()=>{
  const preferences=[{model:'demo/b',strengths:['memory'],verified:10,passed:10,latencyMs:1}];
  assert.equal(plan([make('a',{prefer:'memory'})],{preferences}).assignments[0].model,'demo/b');
  const missing = plan([make('a',{capability:'memory'})],{preferences});
  assert.equal(missing.status,'HOLD');
  assert.equal(missing.assignments[0].reason,'missing_capability');
  assert.equal(plan([make('a',{capability:'memory',thinking:'max'})],{preferences}).assignments[0].reason,'no_eligible_route');
  assert.equal(plan([make('a',{thinking:'off',prefer:'memory'})],{preferences}).assignments[0].model,'demo/a');
  for (const bad of [{passed:1},{verified:2,passed:3},{roles:['worker']},{latencyMs:-1},{escalationPriority:101}])
    assert.throws(()=>plan([make('a')],{preferences:[{model:'demo/b',...bad}]}));
  const row={...scope,worker:'a',operation:'a',role:'secondOpinion',run:'run',status:'READY_FOR_REVIEW',model:'demo/a',thinking:'high'};
  assert.equal(plan([make('a',{run:row.run}),make('b')],{diversify:true},{workers:[row]}).assignments[1].model,'demo/b');
  const single=plan([make('a'),make('b')],{}, {routes:[routes[0]]});
  assert.deepEqual(single.assignments.map(r=>r.model),['demo/a','demo/a']);
  assert.deepEqual(plan([make('a'),make('b')],{distinctModels:true}, {routes:[routes[0]]}).next,[]);
});

test('distinct models across two waves: every allowlist pair and tier order, direct and reserved', {tags:['planner-distinct-waves']}, t=>{
  const lists=Array.from({length:15},(_,i)=>routes.filter((_,k)=>(i+1)&(1<<k)).map(r=>r.model));
  for(const role of ['secondOpinion','council']) {
    let initial=0, feasible=0, repeats=0;
    for(const tiers of permutations(['local','economy','standard','premium'])) {
      const candidates=routes.map((r,i)=>({...r,tier:tiers[i],roles:[role]}));
      const options={distinctModels:true,maxParallel:1,allowance:2};
      for(const left of lists) for(const right of lists) {
        const jobs=[make('left',{role,models:left}),make('right',{role,models:right})];
        const first=plan(jobs,options,{routes:candidates});
        initial++;
        const possible=left.some(a=>right.some(b=>a!==b));
        assert.equal(first.status==='READY',possible);
        if(!possible) continue;
        feasible++;
        const model=first.assignments[0].model;
        assert.deepEqual(first.next,['left']);
        assert(left.includes(model) && right.includes(first.assignments[1].model) && first.assignments[1].model!==model);
        const done={...scope,worker:'left',operation:'left',role,run:'done',thinking:'high',model,status:'READY_FOR_REVIEW'};
        if(role==='secondOpinion') jobs[0].run=done.run;
        else delete done.inputId; // direct receipts have no reserved input binding
        const next=plan(jobs,{...options,allowance:1},{routes:candidates,workers:[done],
          reviewAuthorization:{...live.reviewAuthorization,councilRoundsUsed:Number(role==='council')}});
        assert.deepEqual(next.next,['right']);
        const choice=next.assignments[1].model;
        assert(right.includes(choice));
        if(choice===model) repeats++;
      }
    }
    t.diagnostic(`${role}: ${initial} initial, ${feasible} feasible, ${repeats} repeats`);
    assert.deepEqual([initial,feasible,repeats],[5400,5304,0]);
  }
});

test('a direct seat occupies a model without becoming dependency evidence', {tags:['planner-distinct-waves']},()=>{
  const candidates=routes.slice(0,2).map((r,i)=>({...r,roles:['council','secondOpinion'],tier:i?'premium':'local'}));
  const row={worker:'a',operation:'a',task:'t',revision:'r',boundary:'b',thinking:'high',role:'council',
    model:'demo/a',status:'READY_FOR_REVIEW',run:'done'};
  const seat=make('a',{role:'council'}), other=make('b',{role:'council'});
  const snapshot={routes:candidates,workers:[row]};
  for(const a of [seat,{...seat,run:'done'}]) {
    for(const options of [{distinctModels:true},{diversify:true}]) {
      const p=plan([a,other,make('child',{dependsOn:['a']})],options,snapshot);
      assert.deepEqual(p.next,['b']);
      assert.equal(p.assignments[1].model,'demo/b');
      assert.equal(p.assignments[2].reason,'prerequisite');
    }
    assert.deepEqual(plan([a,{...other,models:['demo/a']}],{distinctModels:true},snapshot).next,[]);
    assert.equal(plan([a,other],{},snapshot).assignments[1].model,'demo/a');
    assert.equal(plan([a,other],{distinctModels:true},{...snapshot,workers:[{...row,operation:'unrelated'}]}).assignments[1].model,'demo/a');
  }
});

test('Council prefixes preserve a feasible schedule for every remaining required seat', {tags:['planner-rounds']},()=>{
  const flexible={...routes[0],roles:['council','secondOpinion']};
  const seat=(id,required=true)=>make(id,{role:'council',required});
  const snapshot=(free,used)=>({routes:[flexible],capacity:{...live.capacity,freeSlots:free},
    reviewAuthorization:{...live.reviewAuthorization,councilRoundsUsed:used}});
  // Count later waves independently by chunking the seats left after the proposed prefix.
  for (const used of [2,1,0]) for (let width=1;width<=4;width++) for (let free=0;free<=4;free++) {
    for (let n=1;n<=9;n++) {
      const jobs=Array.from({length:n},(_,i)=>seat('c'+i));
      const p=plan(jobs,{maxParallel:width},snapshot(free,used));
      const rounds=2-used, prefix=Math.min(free,width,n);
      const possible=Math.ceil(n/width)<=rounds;
      const start=possible && prefix>0 && Math.ceil((n-prefix)/width)<rounds;
      const label=JSON.stringify({used,width,free,n});
      assert.deepEqual(p.next,start?jobs.slice(0,prefix).map(j=>j.id):[],label);
      assert.equal(p.status,!possible?'HOLD':start?'READY':'BUSY',label);
    }
  }
  const limited=snapshot(1,1);
  assert.deepEqual(plan([seat('a'),seat('b'),make('independent')],{},limited).next,['independent']);
  assert.deepEqual(plan([seat('opt',false),seat('must')],{},limited).next,['must']);
});

test('Council proposals count free slots in a charged open round exactly once', { tags: ['planner-rounds'] }, () => {
  const council = { ...routes[0], roles: ['council'] };
  for (let slots = 2; slots <= 4; slots++) for (let width = 1; width <= slots; width++) {
    for (let free = 1; free < slots; free++) for (const left of [0, 1]) for (let n = 1; n <= 9; n++) {
      const jobs = Array.from({ length: n }, (_, i) => make('seat' + i, { role: 'council' }));
      const result = plan(jobs, { maxParallel: width }, {
        routes: [council], capacity: { ...live.capacity, freeSlots: free, chargedCouncilRoundOpen: true },
        reviewAuthorization: { maxParallel: slots, maxCouncilRounds: 2, councilRoundsUsed: 2 - left },
      });
      const prefix = jobs.slice(0, Math.min(free, width));
      const fits = Math.ceil((n - prefix.length) / width) <= left;
      assert.deepEqual(result.next, fits ? prefix.map(j => j.id) : [], JSON.stringify({ slots, width, free, left, n }));
      assert.equal(result.status, fits ? 'READY' : 'HOLD');
    }
  }
});

test('direct proposals respect rounds, summary headroom, role isolation and mode boundaries',()=>{
  const flexible={...routes[0],roles:['worker','secondOpinion','council']};
  const one={routes:[flexible]}, council=make('c',{role:'council'}), worker=make('w',{role:'worker'});
  assert.deepEqual(plan([council,make('x')],{},one).next,['c']);
  assert.deepEqual(plan([make('x'),council],{},one).next,['x']);
  assert.equal(plan([council,{...council,id:'d'}],{maxParallel:1},
    {...one,reviewAuthorization:{...live.reviewAuthorization,maxCouncilRounds:1}}).status,'HOLD');
  assert.equal(plan([worker],{allowance:1},one).status,'HOLD');
  assert.equal(plan([worker],{},one).assignments[0].mode,'direct');
  assert.equal(plan([worker]).status,'HOLD');
  assert.equal(plan([council,make('x',{dependsOn:['c']})],{},one).status,'HOLD');
  assert.equal(plan([make('a')],{},{routes:[{...flexible,activation:'explicit'}]}).status,'HOLD');
});

test('reusable worker allowance covers every possible send under both durable caps', {tags:['planner-summary-budget']}, () => {
  const job = make('w', {role:'worker'}), model = 'demo/a';
  let feasible = 0;
  for (let task = 1; task <= 15; task++) for (let cap = 1; cap <= 15; cap++) {
    const policy = {maxParallel:2, maxRequestsPerTask:task, maxCouncilRounds:2};
    const budget = requestBudget([], null, policy);
    const candidate = {...route('a'), roles:['worker'], maxRequests:cap, remaining:cap};
    const snapshot = {routes:[candidate], requestBudget:budget.snapshot(),
      capacity:planCapacity(new Map(), {budget, pool:new Map()}, [candidate], 0)};
    let maximum = 0;
    while (maximum < 16 && budget.consume(model, cap)) maximum++;
    assert.equal(maximum, Math.min(task, cap));
    for (let allowance = 0; allowance <= 15; allowance++) {
      const p = plan([job], {allowance}, snapshot);
      if (maximum <= allowance) feasible++;
      assert.deepEqual(p.next, maximum <= allowance ? ['w'] : [], JSON.stringify({task,cap,allowance}));
    }
  }
  assert.equal(feasible, 2360);
});

test('a temporary hold never makes a cheaper worker safe for summaries', {tags:['planner-summary-budget']}, () => {
  const worker = make('worker', {role:'worker'});
  const cheap = {...route('a'), roles:['worker'], tier:'local', maxRequests:3, remaining:3};
  const capped = {...route('b'), roles:['worker'], tier:'premium', maxRequests:3, used:2, remaining:1};
  const capacity = {...live.capacity, remaining:1, models:[cheap, capped].map(r => ({model:r.model, remaining:1}))};
  const propose = routes => plan([worker], {allowance:1}, {routes, capacity}).assignments[0];
  assert.equal(propose([cheap]).reason, 'summary_budget');
  assert.equal(propose([{...cheap, maxRequests:null, remaining:null}]).reason, 'summary_budget');
  assert.equal(propose([cheap, capped]).model, capped.model);
  capacity.models[1].remaining = 0;
  assert.equal(propose([cheap, capped]).state, 'blocked');
  assert.equal(plan([worker, make('sibling')], {}, {routes:[capped]}).assignments[0].reason, 'summary_budget');
});

test('preferences only rank legal candidates; model caps and exact escalation survive replanning',()=>{
  const a={...routes[0],remaining:1,tier:'premium',preferences:{strengths:['debugging'],latencyMs:50,verified:30,passed:29}}, b=routes[1];
  const job=make('a');
  assert.equal(plan([job],{}, {routes:[a,b]}).assignments[0].model,b.model);
  assert.equal(plan([{...job,capability:'debugging'}],{}, {routes:[a,b]}).assignments[0].model,a.model);
  assert.equal(plan([{...job,prefer:'debugging',models:[b.model]}],{}, {routes:[a,b]}).assignments[0].model,b.model);
  assert.equal(plan([{...job,minContext:9999}]).status,'HOLD');
  assert.equal(plan([job,make('b')],{}, {routes:[a]}).status,'HOLD');
  const high={...b,activation:'escalation'};
  const esc=make('escalated',{escalateFrom:'original'});
  assert.equal(plan([esc],{}, {routes:[high]}).status,'HOLD');
  assert.equal(plan([job],{}, {routes:[high]},()=>true).status,'HOLD');
  assert.deepEqual(plan([esc],{}, {routes:[high]},j=>j.escalateFrom==='wrong').next,[]);
  assert.deepEqual(plan([esc],{}, {routes:[high]},(j,r)=>j.escalateFrom==='original'&&r.model===b.model).next,['escalated']);
});

test('required escalations preserve a full schedule across all three-job allowlists and Council rounds',
  {tags:['planner-safe-wave']}, () => {
  const workers = ['a','b','c'].map(id => ({model:'demo/'+id,run:'from-'+id}));
  const escalate = routes.slice(1).map(r => ({...r, activation:'escalation', roles:['secondOpinion','council']}));
  // Independent exhaustive oracle. Only d is initially usable. Every distinct
  // delivery releases at most one new model, so even Council is serial here.
  function feasible(jobs, used, rounds, open) {
    if (!jobs.length) return true;
    for (const j of jobs) for (const model of j.models) {
      if (used.includes(model) || jobs.some(k => 'demo/'+k.id === model)) continue;
      const left = rounds - Number(j.role === 'council' && !open);
      if (left >= 0 && feasible(jobs.filter(k => k !== j), [...used, model], left, false)) return true;
    }
    return false;
  }
  let checked = 0, completed = 0;
  for (const a of ['b','c','d','bc','bd','cd','bcd'])
    for (const b of ['c','d','cd']) for (const c of ['b','d','bd'])
      for (const order of permutations(['a','b','c'])) for (const mask of [0,1,3,7]) {
        const group = order.map((id,i) => make(id, {escalateFrom:'from-'+id,
          models:[...({a,b,c})[id]].map(m => 'demo/'+m), role:mask & (1<<i) ? 'council' : 'secondOpinion'}));
        for (let open of mask ? [false,true] : [false]) {
          let rounds = open ? 1 : 2, remaining = group;
          const possible = feasible(group, [], rounds, open);
          const used = [];
          if (!mask) checked++;
          while (remaining.length) {
            const p = plan(remaining,{distinctModels:true, maxParallel:mask ? 2 : 1}, {
              workers, routes:escalate.filter(r=>!used.includes(r.model)),
              capacity:{...live.capacity, chargedCouncilRoundOpen:open, freeSlots:open?1:2},
              reviewAuthorization:{...live.reviewAuthorization, councilRoundsUsed:2-rounds},
            }, () => true);
            if (!possible) { assert.deepEqual(p.next,[]); break; }
            assert.equal(p.next.length,1);
            const result = p.assignments.find(row => row.id === p.next[0]);
            assert(!used.includes(result.model) && !remaining.some(k=>'demo/'+k.id === result.model));
            assert(remaining.find(j=>j.id===result.id).models.includes(result.model));
            used.push(result.model);
            if (result.role === 'council' && !open) assert(--rounds >= 0);
            remaining = remaining.filter(j=>j.id!==result.id);
            open = false;
          }
          if (!mask && !remaining.length) completed++;
        }
      }
  assert.deepEqual([checked,completed],[378,180]);
});

test('withdrawn children do not promote optional ancestors ahead of live jobs', {tags:['planner-graph']}, () => {
  const prep = make('prep',{required:false}), child = make('child',{dependsOn:['prep'],cancelled:true});
  const jobs = [prep, child, make('solo')];
  for (const allowance of [1,2]) {
    const p = plan(jobs,{allowance,maxParallel:1});
    assert.equal(p.status,'HOLD');
    assert.equal(p.assignments[0].required,false);
    assert.deepEqual(p.next,['solo']);
  }
  const shared = plan([...jobs,make('live',{dependsOn:['prep']})],{allowance:3,maxParallel:1});
  assert.equal(shared.assignments[0].required,true);
  assert.deepEqual(shared.next,['prep']);
  assert.deepEqual(plan([...jobs,make('live',{dependsOn:['prep']})],{allowance:2}).next,[]);
});
