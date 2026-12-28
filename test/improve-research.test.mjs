import assert from 'node:assert/strict';
import test from 'node:test';
import {fixture, text} from './improve-fixture.mjs';

const read = 'return await pi.read({path:π.path,offset:Number(π.offset),limit:160})';
const list = 'return await pi.ls(π.path)';
function begin(f, id, code = read) {
  const input = { code, payloads: { path: 'private-file', offset: '1' } };
  return f.emit('tool_call', { toolName:'fabric_exec', toolCallId:id, input });
}
function finish(f, id, variant = 'ok') {
  const child = {toolName:variant === 'listing' ? 'ls' : 'read', parentToolCallId:id, toolCallId:id+'/1',input:{path:'private-file',offset:1,limit:160}};
  if (variant !== 'missing') {
    assert.equal(f.emit('tool_call', child), undefined);
    const result = { content:[text(variant === 'blank' ? ' \n' : 'private-evidence')] };
    f.emit('tool_execution_end',{...child,result,isError:variant === 'child-error'});
  }
  f.emit('tool_execution_end',{toolName:'fabric_exec',toolCallId:id,isError:variant==='outer-error'});
}

test('grounded transfer requires an observed nonblank read and matching successful parent', { tags:['rewrite-grounding'] }, async () => {
  for (const variant of ['ok','no-call','listing','missing','child-error','outer-error','blank','late-child','corrected','python']) {
    const f = fixture(); f.state.draft = '  notes';
    if (variant === 'python') f.state.placement.kernel = 'python';
    const work = f.start('--mode=grounded Audit.');
    if (variant !== 'no-call') {
      const program = variant === 'listing' ? list : variant === 'python' ? 'return await pi.read(path=π.path,offset=int(π.offset),limit=160)' : read;
      assert.equal(begin(f,'t',program), undefined);
      if (variant === 'late-child') {
        finish(f, 't', 'missing');
        f.emit('tool_execution_end',{toolName:'read',toolCallId:'t/1',parentToolCallId:'t',result:{content:[text('late')]},isError:false});
      } else finish(f, 't', variant);
    }
    if (variant === 'corrected') f.emit('input',{text:'April instead.'});
    f.answer('Audit.'); f.settle(); await work;
    assert.deepEqual(f.editor, ['ok','python'].includes(variant) ? ['Audit.\n\n  notes'] : [], variant);
    assert.equal(f.status.at(-1), undefined); assert(!f.status.join('').includes('private'));
  }
});

test('lookup slots are charged before completion, never refunded or multiplied by children', { tags:['rewrite-budget'] }, async () => {
  for(const [mode,limit] of [['adaptive',4],['grounded',8]]) {
    const f=fixture(), work=f.start(`--mode=${mode} Audit.`);
    assert(begin(f,'bad','not allowed')?.block);
    for(let i=0;i<limit;i++) assert.equal(begin(f,`id${i}`),undefined);
    assert(begin(f,'extra')?.block);
    for(let i=limit-1;i>=0;i--) finish(f,`id${i}`,i===0?'child-error':'ok');
    assert(begin(f,'retry')?.block);
    f.answer('Audit.'); f.settle(); await work;
    assert.deepEqual(f.editor,['Audit.']);assert.match(f.notices.join(' '),/failed|unavailable|incomplete/i);
  }
});

test('a read diagnostic, image or truncation notice alone is not a grounding source', async () => {
  const cases = [
    { content: [text('Read image file x [image/png]\nCould not process image')] },
    { content: [text('Image'), {type: 'image'}] },
    { content: [text('Unsupported image')], details: {imageUnsupportedByModel: 'test'} },
    { content: [text('\n\n[5 more lines in file. Use offset=161 to continue.]')] },
    { content: [text('[Showing lines 1-2 of 9. Use offset=3 to continue.]')], details: {truncation: {content: '  '}} },
    { content: [text('Line too long')], details: {truncation: {firstLineExceedsLimit: true}} },
    { content: [{type: 'text'}], details: {truncation: {content: 'not returned'}} },
  ];
  for (const result of cases) {
    const f = fixture(), run = f.start('--mode=grounded Inspect.');
    assert.equal(begin(f, 'read'), undefined);
    const child = {toolName: 'read', parentToolCallId: 'read', toolCallId: 'read/1'};
    assert.equal(f.emit('tool_call', child), undefined);
    f.emit('tool_execution_end', {...child, isError: false, result});
    f.emit('tool_execution_end', {toolName: 'fabric_exec', toolCallId: 'read', isError: false});
    f.answer('Draft'); f.settle(); await run;
    assert.deepEqual(f.editor, []);
  }
});

test('a failed or mismatched nested result never confers credit on another root', async () => {
  const f=fixture(),work=f.start('--mode=grounded Audit.');
  assert.equal(begin(f,'a'),undefined); assert.equal(begin(f,'b'),undefined);
  assert(begin(f,'a')?.block);
  assert(f.emit('tool_call',{toolName:'ls',parentToolCallId:'a',toolCallId:'a/1',input:{path:'.'}})?.block);
  f.emit('tool_execution_end',{toolName:'read',toolCallId:'b/1',parentToolCallId:'b',result:{content:[text('not admitted')]},isError:false});
  finish(f,'b','missing'); finish(f,'a','outer-error');
  f.answer('Audit.');f.settle();await work;assert.deepEqual(f.editor,[]);
});

test('new assistant turns can reuse completed lookup IDs without refreshing budgets', {tags:['rewrite-budget']},async()=>{
  const f=fixture(), work=f.start('--mode=grounded Review the report.');
  for(let i=0;i<8;i++){
    f.emit('turn_start');
    assert.equal(begin(f,'toolcall0',i?read:list),undefined);
    finish(f,'toolcall0',i?'ok':'listing');
    assert(begin(f,'toolcall0')?.block);
    f.emit('turn_end',{outcome:'completed',message:{role:'assistant',stopReason:'toolUse'}});
  }
  f.emit('turn_start');
  assert.match(begin(f,'toolcall0').reason,/limit/);
  f.answer('Review the report.');f.settle();await work;
  assert.deepEqual(f.editor,['Review the report.']);
  const g=fixture(), next=g.start('--mode=grounded Review.');
  assert.equal(begin(g,'still-active'),undefined);
  g.emit('turn_start');
  assert(begin(g,'still-active')?.block);
  assert(g.emit('tool_call',{toolName:'read',parentToolCallId:'still-active',toolCallId:'late'})?.block);
  g.answer('Draft'); g.settle(); await next;
  assert.deepEqual(g.editor,[]);
});
