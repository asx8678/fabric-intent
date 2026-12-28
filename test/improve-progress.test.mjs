import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture, text } from './improve-fixture.mjs';
import { research } from '../skills/fabric-intent/pi/improve-research.mjs';
import { lookupLine } from '../skills/fabric-intent/pi/improve-progress.mjs';

test('research clock starts on admission, clips timeouts and is not extended by completion', () => {
  let time = 501.5;
  const r = research(8, () => time);
  assert(r.admit('x', 'ls', {timeout_ms:0}));
  time += 100_000;
  const first = {}, short = { timeout_ms: 12 }, final = {};
  assert.equal(r.admit('a', 'read', first), undefined); assert.equal(first.timeout_ms, 30000);
  time += 55000;
  assert.equal(r.admit('b', 'ls', short), undefined); assert.equal(short.timeout_ms, 12);
  r.finish({toolCallId:'b', toolName:'fabric_exec', isError:true});
  time += 4998.8;
  assert.equal(r.admit('c','read',final), undefined); assert.equal(final.timeout_ms, 1);
  time += 2;
  assert(r.admit('d','read',{}));
  assert.equal(r.child({parentToolCallId:'c',toolName:'read',toolCallId:'c/1'}),false);
  assert.equal(r.snapshot().used,3); assert(r.snapshot().limited);
  const delayed = research(4, () => time);
  assert.equal(delayed.admit('root', 'read', { timeout_ms: 20 }), undefined);
  time += 20;
  assert.equal(delayed.child({parentToolCallId:'root',toolName:'read',toolCallId:'root/1'}), false);
  assert.equal(delayed.snapshot().used, 1);
});

test('elapsed time advances while idle and rendering stops on settlement', async t => {
  t.mock.timers.enable({apis: ['setInterval']});
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const f = fixture();
  f.ctx.ui.setWidget = () => assert.fail('A single lookup should stay in the footer');
  const run = f.start('Review only.');
  now = 75_000;
  t.mock.timers.tick(1000);
  assert.match(f.status.at(-1), /75s$/);
  f.emit('tool_call', {toolName: 'fabric_exec', toolCallId: 'a', input: {code: 'return await pi.ls(π.path)', payloads: {path: '.'}}});
  f.emit('tool_execution_end', {toolName: 'fabric_exec', toolCallId: 'a', isError: true});
  assert.match(f.status.at(-1), /failed/);
  const delta = {assistantMessageEvent: {type: 'text_delta'}};
  f.emit('message_update', delta);
  const count = f.status.length;
  f.emit('message_update', delta);
  assert.equal(f.status.length, count, 'unchanged token updates should not redraw');
  f.answer('Draft'); f.settle(); await run;
  t.mock.timers.tick(3000);
  assert.equal(f.status.length, count + 1);
  assert.equal(f.status.at(-1), undefined);
});

test('progress counts roots in completion order, ignores unrelated events and cleans up every exit', {tags:['rewrite-progress']}, async () => {
  for(const exit of ['success','abort','navigation','shutdown']) {
    const f=fixture(), widgets=[];
    f.ctx.ui.setWidget=(key, factory)=>{assert.equal(key,'intent-improve');widgets.push(factory?.())};
    const run=f.start('Review only.');
    const frame=()=>widgets.at(-1).render(80)[0];
    const call=(id)=>({toolName:'fabric_exec',toolCallId:id,input:{code:'return await pi.ls(π.path)',payloads:{path:'private-path'}}});
    f.emit('tool_execution_start',call('x'));
    f.emit('tool_execution_end',{...call('x'),isError:true});
    assert.equal(widgets.length,0);
    for(const id of ['a','b']) {
      assert.equal(f.emit('tool_call',call(id)),undefined);
      assert.equal(f.emit('tool_call',{toolName:'ls',parentToolCallId:id,toolCallId:id+'/1'}),undefined);
    }
    assert.match(frame(),/2 active/);
    f.emit('tool_execution_end',{toolName:'ls',parentToolCallId:'b',toolCallId:'b/1',isError:true});
    f.emit('tool_execution_end',{...call('b'),isError:false});
    f.emit('tool_execution_end',{...call('b'),isError:true});
    assert.match(frame(),/1 active · 1 failed/);
    f.emit('tool_execution_end',{toolName:'ls',parentToolCallId:'a',toolCallId:'a/1',isError:false,result:{content:[text('private-text')]}});
    f.emit('tool_execution_end',{...call('a'),isError:false});
    assert.match(frame(),/1 completed · 0 active · 1 failed · 2\/4/);
    f.emit('message_update',{assistantMessageEvent:{type:'text_delta',delta:'(4) private'}});
    assert(!f.status.join('').includes('private'));assert(!frame().includes('private'));
    for(const width of [36,50,80,120,200,36]) {
      const lines=widgets.at(-1).render(width);
      assert.equal(lines.length,1); assert(lines[0].length<=width); assert.match(lines[0],/2\/4/);
    }
    if(exit==='navigation') f.emit('session_before_tree');
    if(exit==='shutdown') f.emit('session_shutdown');
    f.answer('Draft'); f.settle(exit==='abort'); await run;
    assert.equal(f.editor.length,Number(exit==='success'));
    assert.equal(widgets.at(-1),undefined);assert.equal(f.status.at(-1),undefined);
    assert.equal(widgets.filter(Boolean).length,1);
  }
  for (let width=0;width<100;width++) assert(lookupLine({used:8,limit:8,completed:2,active:3,failed:1,unknown:2},width).length<=width);
});
